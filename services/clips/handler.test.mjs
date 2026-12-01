import { test } from "node:test";
import assert from "node:assert/strict";

import { EventEmitter } from "node:events";
import { Readable } from "node:stream";

import { find, handleChannel, handleScan, scan } from "./handler.mjs";

const VOD = "2940471411";
const env = { transcribeUrl: "http://transcribe.test/api/transcribe", agentUrl: "http://agent.test/api/agent/moments", findUrl: "http://agent.test/api/agent/find" };
const user = { id: "u1", token: "t" };
const req = { headers: { "x-forwarded-for": "203.0.113.9" } };
const seconds = 1800;

/** Twitch with three viewer clips, transcription that spends the allowance after `allowance` stretches, and an agent picking from window 0. */
function fakes({ allowance = Infinity, stretches = [], chat = [], length = seconds } = {}) {
  const calls = { transcribe: 0, agent: null, headers: [], find: [] };
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    if (href === "https://gql.twitch.tv/gql") {
      const body = JSON.parse(init.body);
      const query = Array.isArray(body) ? "" : body.query;
      // `chat`, then a message after the broadcast ends, so reading it finishes at once.
      if (Array.isArray(body)) {
        const from = body[0].variables.contentOffsetSeconds;
        const lines = [...chat, { t: length + 60, text: "gg" }].filter((line) => line.t >= from).sort((a, b) => a.t - b.t);
        const edges = lines.map((line, i) => ({ node: { id: `${line.t}-${i}`, contentOffsetSeconds: line.t, message: { fragments: [{ text: line.text }] } } }));
        return Response.json([{ data: { video: { comments: { edges } } } }]);
      }
      if (query.includes("videoPlaybackAccessToken")) return Response.json({ data: { videoPlaybackAccessToken: { value: "{}", signature: "s" } } });
      if (query.includes("clips(")) {
        const edges = [700, 1200, 300, 100, 500, 900, 1000, 1400, 1550, 1700, 200, 1300].map((start, i) => ({ node: { title: `clip ${i}`, viewCount: 1000 - i * 50, durationSeconds: 30, videoOffsetSeconds: start } }));
        return Response.json({ data: { video: { clips: { edges } } } });
      }
      return Response.json({ data: { video: { id: VOD, title: "GTA", lengthSeconds: length, owner: { login: "lirik", displayName: "LIRIK" }, game: { name: "GTA" } } } });
    }
    if (href.startsWith("https://usher.ttvnw.net/")) return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,VIDEO="audio_only"\nhttps://cdn.test/a/audio_only/index.m3u8\n');
    if (href === "https://cdn.test/a/audio_only/index.m3u8") {
      const lines = ["#EXTM3U", '#EXT-X-MAP:URI="init-0.mp4"'];
      for (let i = 0; i < length / 10; i++) lines.push("#EXTINF:10.000,", `${i}.mp4`);
      return new Response(lines.join("\n"));
    }
    if (href === env.transcribeUrl) {
      calls.headers.push(init.headers);
      calls.transcribe += 1;
      if (calls.transcribe > allowance) return Response.json({ error: "You've used this month's 15 minutes of captions." }, { status: 402 });
      return Response.json([{ text: "no way", words: [{ text: "no", start: 10, end: 10.4 }, { text: "way!", start: 10.5, end: 11 }, { text: "later", start: 50, end: 51 }] }]);
    }
    if (href === env.findUrl) {
      const body = JSON.parse(init.body);
      calls.find.push(body);
      return Response.json(body.step === "locate" ? { stretches } : { moments: [{ window: 0, start: 65, end: 90, score: 70, title: "Found it", caption: "", reason: "The dog came in" }] });
    }
    if (href === env.agentUrl) {
      calls.agent = JSON.parse(init.body);
      return Response.json({ moments: [{ window: 0, start: 5, end: 30, score: 88, title: "No way", caption: "#gta", reason: "A fail" }] });
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const sound = {
    measureLoudness: async () => Array.from({ length }, () => -30),
    speechWav: async () => Buffer.alloc(64),
  };
  return { calls, fetchImpl, sound };
}

test("a moment comes back on the broadcast's timeline, with every word heard in its stretch", async () => {
  const { calls, fetchImpl, sound } = fakes();
  const lines = [];
  const result = await scan({ vod: VOD }, { req, user, env, say: (line) => lines.push(line), fetchImpl, sound });
  const firstWindow = calls.agent.windows[0];
  assert.equal(calls.agent.windows.length, calls.transcribe);
  assert.deepEqual(firstWindow.clips.map(({ title, views }) => ({ title, views })), [{ title: "clip 0", views: 1000 }]);
  const [moment] = result.moments;
  assert.ok(moment.start >= 640 && moment.start < 700, `starts at ${moment.start}`);
  assert.equal(moment.end - moment.start, 25);
  // Every word heard in the stretch, on the broadcast's timeline, so the clip can be lengthened with its captions.
  const from = moment.window.start;
  assert.equal(moment.window.end - from, 60);
  assert.deepEqual(moment.words, [{ text: "no", start: from + 10, end: from + 10.4 }, { text: "way!", start: from + 10.5, end: from + 11 }, { text: "later", start: from + 50, end: from + 51 }]);
  assert.equal(calls.headers[0].Authorization, "Bearer t");
  assert.equal(calls.headers[0]["X-Forwarded-For"], "203.0.113.9");
  assert.equal(lines.at(-1).step, "picking");
});

test("a spent caption allowance stops transcribing, and the clips come from what was heard", async () => {
  const { calls, fetchImpl, sound } = fakes({ allowance: 2 });
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  // Only stretches already under way when the refusal came are sent, not the other seven.
  assert.ok(calls.transcribe <= 5, `${calls.transcribe} sent`);
  assert.equal(calls.agent.windows.length, 2);
  assert.match(result.note, /15 minutes of captions/);
  assert.equal(result.moments.length, 1);
});

test("with no allowance left at all, the scan says so instead of asking the agent", async () => {
  const { calls, fetchImpl, sound } = fakes({ allowance: 0 });
  await assert.rejects(scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound }), (error) => error.status === 402 && /captions/.test(error.message));
  assert.equal(calls.agent, null);
});

test("a channel is only looked up for someone signed in", async () => {
  let asked = false;
  const anonymous = { method: "GET", url: "/api/clips/channel?source=twitch&name=lirik", headers: {} };
  await assert.rejects(handleChannel(anonymous, {}, env, async () => (asked = true)), { status: 401 });
  assert.equal(asked, false);
});

test("typing !clip in chat asks for a clip of that moment, without hearing the whole stream", async () => {
  const chat = [{ t: 1108, text: "!clip" }, { t: 1112, text: "!clip that was insane" }, { t: 1300, text: "nice" }];
  const { calls, fetchImpl, sound } = fakes({ chat });
  const heard = [];
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound: { ...sound, speechWav: async (audio, from, to) => (heard.push([from, to]), Buffer.alloc(64)) } });
  const custom = fakes({ chat: [{ t: 1108, text: "!clipthis" }, { t: 1500, text: "!clip" }] });
  const own = await scan({ vod: VOD }, { req, user, env, say: () => {}, chatCommands: ["!clipthis"], fetchImpl: custom.fetchImpl, sound: custom.sound });
  assert.deepEqual(custom.calls.agent.windows.filter((window) => window.said).map((window) => window.said[0].command), ["!clipthis"]);
  assert.equal(own.moments[0].command, "!clipthis");
  assert.deepEqual(heard[0], [1025, 1120]);
  assert.ok(heard.every(([from, to]) => to - from <= 95));
  // No stretch is heard twice: what stood out there is in the asked-for window already.
  heard.forEach(([from, to], i) => heard.slice(i + 1).forEach(([a, b]) => assert.ok(b <= from || a >= to, `${from}-${to} and ${a}-${b}`)));
  assert.deepEqual(calls.agent.windows[0].said, [{ phrase: "!clip", at: 75, by: "chat", command: "!clip", count: 2 }]);
  assert.ok(calls.agent.windows.slice(1).every((window) => !window.said));
  assert.equal(result.moments[0].typed, 2);
  assert.equal(result.moments[0].said, undefined);
  assert.equal(result.chatAsked, 1);
});

/** Transcription that hears "clip that" at `at` seconds into the broadcast, and nothing else. */
function sayingAt(at, { allowance = Infinity, chat = [], length } = {}) {
  const { calls, fetchImpl, sound } = fakes({ chat, length });
  sound.speechWav = async (audio, from, to) => Buffer.from(JSON.stringify([from, to]));
  const heard = [];
  const withSpeech = async (url, init = {}) => {
    if (String(url) !== env.transcribeUrl) return fetchImpl(url, init);
    calls.transcribe += 1;
    if (calls.transcribe > allowance) return Response.json({ error: "You've used this month's 10 hours of captions." }, { status: 402 });
    const [from, to] = JSON.parse(init.body.toString());
    heard.push([from, to]);
    calls.headers.push(init.headers);
    const words = from <= at && at + 1 < to ? [{ text: "clip", start: at - from, end: at - from + 0.3 }, { text: "that!", start: at - from + 0.3, end: at - from + 0.6 }] : [{ text: "hmm", start: 1, end: 1.5 }];
    return Response.json([{ text: "", words }]);
  };
  return { calls, heard, fetchImpl: withSpeech, sound };
}

test("listening for clip words hears the whole stream once and asks the agent for each moment the streamer marked", async () => {
  const { calls, heard, fetchImpl, sound } = sayingAt(1100);
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, clipWords: ["clip that"], fetchImpl, sound });
  // Every second of the broadcast was sent once, give or take the few seconds pieces overlap.
  const sent = heard.reduce((sum, [from, to]) => sum + (to - from), 0);
  assert.ok(sent >= seconds && sent < seconds + 4 * heard.length, `${sent} seconds sent`);
  const [first, ...others] = calls.agent.windows;
  assert.deepEqual(first.said, [{ phrase: "clip that", at: 75 }]);
  assert.ok(first.words.some((word) => word.text === "clip" && word.start === 75));
  assert.ok(others.every((window) => !window.said));
  assert.deepEqual(result.listened, { words: ["clip that"], found: 1, until: seconds });
  assert.equal(result.moments[0].said, "clip that");
  assert.equal(result.moments[0].window.start, 1025);
});

test("with clip words on, chat's !clip and the streamer's words mark the same stretch together", async () => {
  const { calls, fetchImpl, sound } = sayingAt(1100, { chat: [{ t: 1110, text: "!clip" }, { t: 400, text: "!clip" }] });
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, clipWords: ["clip that"], fetchImpl, sound });
  const marked = calls.agent.windows.filter((window) => window.said);
  assert.deepEqual(marked.map((window) => window.said), [[{ phrase: "!clip", at: 75, by: "chat", command: "!clip", count: 1 }], [{ phrase: "clip that", at: 75 }, { phrase: "!clip", at: 77, by: "chat", command: "!clip", count: 1 }]]);
  assert.equal(result.chatAsked, 2);
  assert.deepEqual(result.listened, { words: ["clip that"], found: 1, until: seconds });
});

test("a free trial's scan hears at most 36 minutes of a stream, and marks it as a scan", async () => {
  const { heard, calls, fetchImpl, sound } = sayingAt(1100, { length: 3600 });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, clipWords: ["clip that"], trial: true, fetchImpl, sound });
  const sent = (stretches) => stretches.reduce((sum, [from, to]) => sum + (to - from), 0);
  assert.ok(sent(heard) <= 36 * 60, `${sent(heard)} seconds sent`);
  assert.ok(calls.headers.length > 0 && calls.headers.every((headers) => headers["X-Caption-Use"] === "scan"));

  const paid = sayingAt(1100, { length: 3600 });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, clipWords: ["clip that"], fetchImpl: paid.fetchImpl, sound: paid.sound });
  assert.ok(sent(paid.heard) >= 3600, `${sent(paid.heard)} seconds sent on a paid plan`);
});

test("without clip words only the stretches that stood out are heard", async () => {
  const { calls, heard, fetchImpl, sound } = sayingAt(1100);
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  assert.ok(heard.every(([from, to]) => to - from <= 60));
  assert.ok(calls.agent.windows.every((window) => !window.said));
  assert.equal(result.listened, undefined);
});

test("when the captions run out while listening, the scan says how far it got", async () => {
  const { fetchImpl, sound } = sayingAt(1100, { allowance: 14 });
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, clipWords: ["clip that"], fetchImpl, sound });
  assert.ok(result.listened.until < seconds, `until ${result.listened.until}`);
  assert.match(result.note, /10 hours/);
});

test("a find hears only the unheard parts of where it was pointed, and hands back what it heard", async () => {
  const { calls, fetchImpl, sound } = fakes({ stretches: [{ start: 600, end: 720 }] });
  const steps = [];
  const heard = { words: [["hello", 610, 610.5]], spans: [[580, 660]] };
  const result = await find(VOD, { req, user, env, say: (line) => steps.push(line.step), query: "when the dog came in", language: "en", heard, fetchImpl, sound });

  const [locate, pick] = calls.find;
  assert.equal(locate.query, "when the dog came in");
  assert.ok(locate.lines.some((line) => line.startsWith("[10:00]") && line.endsWith("said: hello")), locate.lines.join("\n"));
  // 600 to 660 was heard already, so only 660 to 720 costs caption time.
  assert.equal(calls.transcribe, 1);
  assert.deepEqual(pick.windows[0].words.map((word) => [word.text, word.start]), [["hello", 10], ["no", 70], ["way!", 70.5], ["later", 110]]);
  assert.deepEqual(result.heard, { words: [["no", 670, 670.4], ["way!", 670.5, 671], ["later", 710, 711]], spans: [[660, 720]] });
  assert.deepEqual(result.moments.map(({ start, end, title }) => [start, end, title]), [[665, 690, "Found it"]]);
  assert.deepEqual(result.moments[0].window, { start: 600, end: 720 });
  assert.equal(steps.at(-1), "picking");

  // The stream's chat and loudness are kept, so the next find doesn't listen again.
  const again = [];
  await find(VOD, { req, user, env, say: (line) => again.push(line.step), query: "x", heard: result.heard, fetchImpl, sound });
  assert.ok(!again.includes("listening"), again.join());
});

test("a find pointed nowhere comes back empty without transcribing or picking", async () => {
  const { calls, fetchImpl, sound } = fakes({ stretches: [] });
  const result = await find(VOD, { req, user, env, say: () => {}, query: "a dragon", heard: null, fetchImpl, sound });
  assert.deepEqual(result.moments, []);
  assert.equal(calls.transcribe, 0);
  assert.equal(calls.find.length, 1);
});

test("a find with no caption time left and nothing heard says so", async () => {
  const { calls, fetchImpl, sound } = fakes({ allowance: 0, stretches: [{ start: 100, end: 200 }] });
  await assert.rejects(find(VOD, { req, user, env, say: () => {}, query: "x", heard: null, fetchImpl, sound }), (error) => error.status === 402 && /captions/.test(error.message));
  assert.equal(calls.find.length, 1);
});

test("each window goes to the agent with its frames, and one whose frames fail goes without", async () => {
  const { calls, fetchImpl, sound } = fakes();
  const asked = [];
  const sheetOf = async (id, start, end) => {
    asked.push([id, start, end]);
    if (asked.length === 2) throw new Error("no picture");
    return { image: "/9j/frames", every: (end - start) / 12 };
  };
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound, sheetOf });
  assert.equal(asked.length, calls.agent.windows.length);
  assert.deepEqual(calls.agent.windows[0].frames, { image: "/9j/frames", every: 5 });
  assert.equal(calls.agent.windows.filter((window) => window.frames).length, calls.agent.windows.length - 1);
});

/**
 * POSTs a scan of `link` through handleScan for someone with `row` in user_data and `counted` trial
 * scans, and returns the answer and the streams it counted.
 */
async function scanAs(t, { row, counted = [], link = `https://www.twitch.tv/videos/${VOD}`, length, clipWords }) {
  const counts = [];
  const person = `u-${Math.random().toString(36).slice(2)}`;
  const db = { supabaseUrl: "https://db.test", supabaseAnonKey: "anon" };
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const { pathname } = new URL(url);
    // A person of their own, so no earlier test's result is kept for them.
    if (pathname === "/auth/v1/user") return Response.json({ id: person });
    if (pathname === "/rest/v1/user_data") return row ? Response.json([row]) : new Response("down", { status: 503 });
    if (pathname === "/rest/v1/trial_clip_scans") return Response.json(counted.map((stream) => ({ stream })));
    if (pathname === "/rest/v1/rpc/count_trial_scan") {
      counts.push(JSON.parse(init.body).broadcast);
      return Response.json(counted.length + counts.length);
    }
    throw new Error(`unexpected database call ${pathname}`);
  });
  const { calls, fetchImpl, sound } = fakes({ length });
  let heard = 0;
  sound.speechWav = async (audio, from, to) => ((heard += to - from), Buffer.alloc(64));
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ link, clipWords }))]), {
    method: "POST",
    headers: { authorization: `Bearer ${Math.random().toString(36).slice(2)}` },
  });
  const res = Object.assign(new EventEmitter(), { writableEnded: false, status: 200, text: "", writeHead: (code) => (res.status = code), write: (part) => (res.text += part), end: (part = "") => ((res.text += part), (res.writableEnded = true)) });
  let refused = null;
  await handleScan(req, res, { ...env, ...db }, fetchImpl, sound).catch((error) => (refused = error));
  const lines = res.text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { refused, done: lines.find((line) => line.type === "done"), counts, scanned: calls.transcribe > 0, heard };
}

const trial = (level = 2) => ({ access_level: level, trial_until: new Date(Date.now() + 86_400_000).toISOString() });

test("Free finds clips in one stream, hearing at most 36 minutes, and can scan that one again", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const first = await scanAs(t, { row: free, length: 3600, clipWords: ["clip that"] });
  assert.ok(first.done, "the first stream scans on Free");
  assert.deepEqual(first.counts, [VOD]);
  assert.ok(first.heard <= 36 * 60, `${first.heard} seconds heard`);

  t.mock.restoreAll();
  const second = await scanAs(t, { row: free, counted: ["1"] });
  assert.equal(second.refused?.status, 402);
  assert.equal(second.refused.body.code, "clips_free_spent");
  assert.equal(second.scanned, false);

  t.mock.restoreAll();
  const again = await scanAs(t, { row: free, counted: [VOD] });
  assert.ok(again.done, "the free stream scans again");
});

test("an unreadable plan finds no clips", async (t) => {
  const down = await scanAs(t, { row: null });
  assert.equal(down.refused?.status, 402);
  assert.equal(down.refused.body.code, "clips_plan");
  assert.equal(down.scanned, false);
});

test("a free trial finds clips in 5 streams on top of the free one, and can scan a counted one again", async (t) => {
  const fifth = await scanAs(t, { row: trial(), counted: ["free", "1", "2", "3", "4"] });
  assert.ok(fifth.done, "the trial's fifth stream scans after the free one");
  assert.deepEqual(fifth.counts, [VOD]);

  t.mock.restoreAll();
  const spent = await scanAs(t, { row: trial(4), counted: ["free", "1", "2", "3", "4", "5"] });
  assert.equal(spent.refused?.status, 402);
  assert.equal(spent.refused.body.code, "clips_trial_spent");
  assert.equal(spent.refused.body.allowance, 5);
  assert.equal(spent.scanned, false);

  t.mock.restoreAll();
  const again = await scanAs(t, { row: trial(), counted: ["free", "1", "2", "3", "4", VOD] });
  assert.ok(again.done, "a counted stream scans again");
});

test("a paid plan finds clips without counting, and a trial that ended counts as paid", async (t) => {
  const paid = await scanAs(t, { row: { access_level: 2, trial_until: null }, counted: ["1", "2", "3", "4", "5"] });
  assert.ok(paid.done);
  assert.deepEqual(paid.counts, []);

  t.mock.restoreAll();
  const ended = await scanAs(t, { row: { access_level: 2, trial_until: new Date(Date.now() - 1000).toISOString() }, counted: ["1", "2", "3", "4", "5"] });
  assert.ok(ended.done);
});
