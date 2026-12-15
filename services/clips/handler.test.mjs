import { test } from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough, Readable } from "node:stream";
import assert from "node:assert/strict";
import { readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { wav } from "./audio.mjs";
import { handleChannel, handleEmote, handleGif, handleMusic, handleScan, Limits, Line, scan, secondLook, sweepScans, tenorGif } from "./handler.mjs";

const VOD = "2940471411";
const env = { transcribeUrl: "http://transcribe.test/api/transcribe", agentUrl: "http://agent.test/api/agent/moments", scanKey: "scan-key" };
const user = { id: "u1", token: "t" };
const req = { headers: { "x-forwarded-for": "203.0.113.9" } };
const seconds = 1800;

/** Chat at a steady `perMinute` messages a minute through the broadcast. */
const chatAt = (perMinute) => Array.from({ length: (seconds / 60) * perMinute }, (_, i) => ({ t: Math.floor((i * 60) / perMinute), text: i % 9 ? "nice" : "LUL" }));

/** Twitch with twelve viewer clips (or `viewerClips` of them), transcription that spends the allowance after `allowance` stretches, and an agent picking from window 0. */
let made = 0;

function fakes({ allowance = Infinity, chat = [], length = seconds, viewerClips = true, game = "GTA", words = [{ text: "no", start: 10, end: 10.4 }, { text: "way!", start: 10.5, end: 11 }, { text: "later", start: 50, end: 51 }] } = {}) {
  const calls = { transcribe: 0, agent: null, agents: 0, headers: [], loudness: 0, chat: 0 };
  // Each its own broadcast, so no test reads another's kept chat.
  const id = String(Number(VOD) + ++made);
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    if (href === "https://gql.twitch.tv/gql") {
      const body = JSON.parse(init.body);
      const query = Array.isArray(body) ? "" : body.query;
      // `chat`, then a message after the broadcast ends, so reading it finishes at once.
      if (Array.isArray(body)) {
        calls.chat += 1;
        const from = body[0].variables.contentOffsetSeconds;
        const lines = [...chat, { t: length + 60, text: "gg" }].filter((line) => line.t >= from).sort((a, b) => a.t - b.t);
        const edges = lines.map((line, i) => ({ node: { id: `${line.t}-${i}`, contentOffsetSeconds: line.t, message: { fragments: [{ text: line.text }] } } }));
        return Response.json([{ data: { video: { comments: { edges } } } }]);
      }
      if (query.includes("videoPlaybackAccessToken")) return Response.json({ data: { videoPlaybackAccessToken: { value: "{}", signature: "s" } } });
      if (query.includes("clips(")) {
        if (!viewerClips) return Response.json({ data: { video: { clips: { edges: [] } } } });
        const starts = [700, 1200, 300, 100, 500, 900, 1000, 1400, 1550, 1700, 200, 1300];
        const edges = starts.slice(0, viewerClips === true ? starts.length : viewerClips).map((start, i) => ({ node: { slug: `Clip-${i}-slug`, title: `clip ${i}`, viewCount: 1000 - i * 50, durationSeconds: 30, videoOffsetSeconds: start + 30 } }));
        return Response.json({ data: { video: { clips: { edges } } } });
      }
      return Response.json({ data: { video: { id, title: game, lengthSeconds: length, language: "en", owner: { login: "lirik", displayName: "LIRIK" }, game: { name: game } } } });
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
      return Response.json([{ text: words.map((word) => word.text).join(" "), words }]);
    }
    if (href === env.agentUrl) {
      calls.agent = JSON.parse(init.body);
      calls.agents += 1;
      return Response.json({ moments: [{ window: 0, start: 5, end: 30, score: 88, title: "No way", caption: "#gta", reason: "A fail" }] });
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const sound = {
    measureLoudness: async () => (calls.loudness++, Array.from({ length }, () => -30)),
    usualLoudness: async () => -30,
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

test("each stretch's voices are its own, the quiet ones are named, and words fixed before are listened for", async () => {
  const words = [
    { text: "no", start: 10, end: 10.4, speaker: "speaker_0" },
    { text: "way!", start: 10.5, end: 11, speaker: "speaker_0", unsure: true },
    { text: "Spike", start: 20, end: 20.5, speaker: "speaker_1" },
    { text: "planted", start: 20.5, end: 21, speaker: "speaker_1" },
  ];
  const { calls, fetchImpl, sound } = fakes({ words });
  // The streamer at -12 dB, the game's announcer at -24.
  const loudAt = (second) => (second >= 10 && second < 11 ? -12 : second >= 20 && second < 21 ? -24 : null);
  const speechWav = async (audio, from, to) => {
    const samples = new Int16Array(Math.round((to - from) * 16000));
    for (let i = 0; i < samples.length; i++) {
      const db = loudAt(i / 16000);
      if (db !== null) samples[i] = Math.round(32767 * Math.SQRT2 * 10 ** (db / 20) * Math.sin(i / 7));
    }
    return wav(samples, 16000);
  };
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound: { ...sound, speechWav }, captionWords: ["Raze"] });

  const [moment] = result.moments;
  const from = moment.window.start;
  assert.deepEqual(moment.words.slice(0, 3), [
    { text: "no", start: from + 10, end: from + 10.4, speaker: `${from}.0` },
    { text: "way!", start: from + 10.5, end: from + 11, speaker: `${from}.0`, unsure: true },
    { text: "Spike", start: from + 20, end: from + 20.5, speaker: `${from}.1` },
  ]);
  assert.deepEqual(moment.quiet, [`${from}.1`]);
  assert.ok(result.heard.words.some((word) => word[0] === "way!" && word[3] === `${from}.0` && word[4] === 1));
  // Every stretch is a request of its own, so no two share a voice.
  assert.equal(new Set(result.heard.quiet).size, calls.transcribe);
  assert.equal(calls.headers[0]["X-Caption-Words"], encodeURIComponent('["Raze"]'));
  // Told the stream's language, Whisper can't hear an English streamer as Russian.
  assert.equal(calls.headers[0]["X-Caption-Language"], "en");
});

test("a spent caption allowance stops transcribing, and the clips come from what was heard", async () => {
  const { calls, fetchImpl, sound } = fakes({ allowance: 2 });
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  // Only the two heard and the six at a time under way when the refusal came are sent, not the rest.
  assert.ok(calls.transcribe <= 8, `${calls.transcribe} sent`);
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
  const steps = [];
  const result = await scan({ vod: VOD }, { req, user, env, say: (line) => line.step === "transcribing" && steps.push(line), clipWords: ["clip that"], fetchImpl, sound });
  // Every second of the broadcast was sent once, give or take the few seconds pieces overlap.
  const sent = heard.reduce((sum, [from, to]) => sum + (to - from), 0);
  assert.ok(sent >= seconds && sent < seconds + 4 * heard.length, `${sent} seconds sent`);
  // Its progress is counted in seconds heard, as the stretches aren't the same length.
  assert.equal(steps[0].heard, 0);
  assert.equal(steps.at(-1).heard, Math.round(sent));
  assert.equal(steps.at(-1).of, Math.round(sent));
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
  assert.ok(calls.headers.length > 0 && calls.headers.every((headers) => headers["X-Caption-Use"] === "scan" && headers["X-Scan-Key"] === "scan-key"));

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

test("a busy chat's stream isn't read whole; a slow chat's is, even with viewers' clips, and so is one with almost no chat", async () => {
  const busy = fakes({ chat: chatAt(10) });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: busy.fetchImpl, sound: busy.sound });
  assert.equal(busy.calls.loudness, 0);

  const slow = fakes({ chat: chatAt(3) });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: slow.fetchImpl, sound: slow.sound });
  assert.equal(slow.calls.loudness, 1);

  const quiet = fakes({ viewerClips: false, chat: [{ t: 300, text: "hi" }, { t: 900, text: "nice" }] });
  const parts = [];
  const say = (line) => line.step === "listening" && line.part && parts.at(-1) !== line.part && parts.push(line.part);
  await scan({ vod: VOD }, { req, user, env, say, fetchImpl: quiet.fetchImpl, sound: quiet.sound });
  assert.equal(quiet.calls.loudness, 1);
  // The page is told when listening moves on to the whole sound, which takes longer the longer the stream.
  assert.deepEqual(parts, ["chat", "loudness"]);
});

test("a chat too thin to go by neither picks the stretches heard nor steers the clips, and loudness does", async () => {
  const chat = [{ t: 308, text: "yo" }, { t: 908, text: "i got a new kitten today" }];
  const { calls, fetchImpl, sound } = fakes({ viewerClips: false, chat });
  const measureLoudness = async () => Array.from({ length: seconds }, (_, s) => (s >= 1500 && s < 1503 ? -10 : -30));
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound: { ...sound, measureLoudness } });
  assert.equal(calls.agent.thinChat, true);
  assert.ok(calls.agent.windows.slice(0, 2).some((window) => window.loudPeak), "the loudest stretch comes first");
  for (const window of calls.agent.windows) {
    assert.equal(window.chatPeak, null);
    assert.deepEqual(window.chat, []);
    assert.deepEqual(window.heat, []);
  }
});

test("a stretch heard gets its loudness, measured against the stream's usual level", async () => {
  const { calls, fetchImpl, sound } = fakes({ chat: chatAt(10) });
  // Quiet at -40 dB, then three loud seconds at -12 from 10 s in; the stream usually sits at -30.
  const speechWav = async (audio, from, to) => {
    const samples = new Int16Array(Math.round((to - from) * 16000));
    for (let i = 0; i < samples.length; i++) {
      const db = i >= 10 * 16000 && i < 13 * 16000 ? -12 : -40;
      samples[i] = Math.round(32767 * Math.SQRT2 * 10 ** (db / 20) * Math.sin(i / 7));
    }
    return wav(samples, 16000);
  };
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound: { ...sound, speechWav } });
  assert.deepEqual(calls.agent.windows[0].loudPeak, { at: 11, db: 18 });
});

test("a busy transcribe is asked again instead of losing the stretch", async () => {
  const { calls, fetchImpl, sound } = fakes();
  let busy = 1;
  const once = async (url, init) => (String(url) === env.transcribeUrl && busy-- > 0 ? (calls.transcribe++, Response.json({ error: "Captions are busy." }, { status: 503 })) : fetchImpl(url, init));
  const pauses = [];
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: once, sound, pause: async (ms) => pauses.push(ms) });
  assert.deepEqual(pauses, [2000]);
  assert.equal(calls.agent.windows.length, calls.transcribe - 1);
});

test("a second scan of the same broadcast doesn't read its chat again", async () => {
  const { calls, fetchImpl, sound } = fakes({ chat: [{ t: 400, text: "LUL" }] });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  const read = calls.chat;
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  assert.ok(read > 0);
  assert.equal(calls.chat, read);
});

test("scans past the limit wait their turn, hear how many are ahead as the line moves, and leaving frees the place", async () => {
  const line = new Line(1, 3);
  await line.take();
  const heard = { b: [], c: [], d: [] };
  const leave = new AbortController();
  const b = line.take(undefined, (ahead) => heard.b.push(ahead));
  let cIn = false;
  const c = line.take(undefined, (ahead) => heard.c.push(ahead)).then(() => (cIn = true));
  const d = line.take(leave.signal, (ahead) => heard.d.push(ahead));
  await assert.rejects(line.take(), { status: 503 });
  line.give();
  await b;
  leave.abort(new Error("closed"));
  await assert.rejects(d, /closed/);
  assert.deepEqual(heard, { b: [0], c: [1, 0, 0], d: [2, 1] });
  assert.equal(cIn, false);
  line.give();
  await c;
  assert.equal(cIn, true);
});

/** A request to /api/clips/scan from a signed-in page, and its response as the lines it was sent. */
function page(method, body) {
  const req = new PassThrough();
  req.end(body ? JSON.stringify(body) : "");
  Object.assign(req, { method, url: "/api/clips/scan", headers: { authorization: "Bearer page-token" } });
  const res = new EventEmitter();
  let text = "";
  let ended;
  const over = new Promise((resolve) => (ended = resolve));
  Object.assign(res, {
    headersSent: false,
    writableEnded: false,
    writeHead() {
      res.headersSent = true;
    },
    write(chunk) {
      text += chunk;
    },
    end(chunk = "") {
      text += chunk;
      res.writableEnded = true;
      ended();
    },
  });
  const lines = () => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { req, res, lines, over };
}

/** Signed in as one person, a scan whose hearing waits until `go()`; `deaf` hearing doesn't stop when the scan does. */
function heldScan({ deaf = false } = {}) {
  const { calls, fetchImpl, sound } = fakes();
  let go;
  const gate = new Promise((resolve) => (go = resolve));
  let entered;
  const hearing = new Promise((resolve) => (entered = resolve));
  // Like the real one, reading a stretch stops when the scan does.
  const speechWav = async (audio, from, to, options) => {
    entered();
    await new Promise((resolve, reject) => {
      void gate.then(resolve);
      if (!deaf) options?.signal?.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
    return sound.speechWav(audio, from, to, options);
  };
  const held = { ...sound, speechWav };
  const supabase = "http://supabase.test";
  const real = globalThis.fetch;
  // Signed in on Creator, with no streams counted yet this month.
  const database = { "/auth/v1/user": { id: "u-page" }, "/rest/v1/user_data": [{ access_level: 2, trial_until: null }], "/rest/v1/clip_scans": [], "/rest/v1/rpc/count_clip_scan": 1, "/rest/v1/rpc/note_clips_ready": null };
  const noted = [];
  let countedOne;
  // Counted just before the scan says it's done.
  const counted = new Promise((resolve) => (countedOne = resolve));
  globalThis.fetch = async (url, init) => {
    const { origin, pathname } = new URL(url);
    if (origin !== supabase) return real(url, init);
    if (pathname === "/rest/v1/rpc/note_clips_ready") noted.push(JSON.parse(init.body));
    if (pathname === "/rest/v1/rpc/count_clip_scan") countedOne();
    return Response.json(database[pathname]);
  };
  const pageEnv = { ...env, supabaseUrl: supabase, supabaseAnonKey: "anon", requireInvite: false };
  const send = (method, body) => {
    const call = page(method, body);
    const done = handleScan(call.req, call.res, pageEnv, fetchImpl, { sound: held, pause: async () => {} });
    return { ...call, done };
  };
  return { calls, go, hearing, send, noted, counted, restore: () => (globalThis.fetch = real) };
}

test("a scan carries on when the page closes, and a page opened later joins it and gets the clips", async () => {
  const { calls, go, hearing, send, noted, restore } = heldScan();
  try {
    const first = send("POST", { link: `https://www.twitch.tv/videos/${VOD}` });
    await hearing;
    first.res.emit("close");
    const asked = send("GET");
    await asked.over;
    assert.deepEqual(asked.lines()[0].scan.done, false);
    assert.equal(asked.lines()[0].scan.link, `https://www.twitch.tv/videos/${VOD}`);

    const again = send("POST", { link: asked.lines()[0].scan.link });
    go();
    await again.over;
    assert.equal(again.lines().at(-1).type, "done");
    assert.equal(again.lines().at(-1).moments[0].title, "No way");
    assert.ok(!first.lines().some((line) => line.type === "done"));
    // One scan, heard once: the second page joined it.
    assert.equal(calls.agent.windows.length, calls.transcribe);
    const after = send("GET");
    await after.over;
    assert.equal(after.lines()[0].scan, null);
    // Noted with the page open, so the database can skip it for people who only want it when away.
    assert.equal(noted.length, 1);
    assert.equal(noted[0].clip_count, 1);
    assert.equal(noted[0].page_open, true);
  } finally {
    restore();
  }
});

test("a scan that finishes with no page open is emailed too, and its clips wait two days for the next page", async () => {
  const { calls, go, hearing, send, noted, counted, restore } = heldScan();
  try {
    const first = send("POST", { link: `https://www.twitch.tv/videos/${VOD}`, again: true });
    await hearing;
    first.res.emit("close");
    go();
    await counted;
    for (let turn = 0; turn < 50 && !noted.length; turn++) await new Promise(setImmediate);
    assert.equal(noted.length, 1);
    assert.equal(noted[0].broadcast, first.lines().find((line) => line.type === "video").video.id);
    assert.equal(noted[0].clip_count, 1);
    assert.deepEqual(noted[0].best_titles, ["No way"]);
    assert.equal(noted[0].page_open, false);

    sweepScans(Date.now() + 47 * 3600_000);
    const later = send("POST", { link: `https://www.twitch.tv/videos/${VOD}` });
    await later.over;
    assert.equal(later.lines().at(-1).moments[0].title, "No way");
    assert.equal(calls.agents, 1);
    assert.equal(noted.length, 1);
  } finally {
    restore();
  }
});

test("clips nobody came back for are let go after two days, so the same link scans afresh", async () => {
  const { calls, go, hearing, send, counted, restore } = heldScan();
  try {
    const first = send("POST", { link: `https://www.twitch.tv/videos/${VOD}`, again: true });
    await hearing;
    first.res.emit("close");
    go();
    await counted;
    for (let turn = 0; turn < 50; turn++) await new Promise(setImmediate);

    sweepScans(Date.now() + 49 * 3600_000);
    const later = send("POST", { link: `https://www.twitch.tv/videos/${VOD}` });
    await later.over;
    assert.equal(later.lines().at(-1).type, "done");
    assert.equal(calls.agents, 2);
  } finally {
    restore();
  }
});

test("stopping a scan ends it for every page, before anything more is heard or picked", async () => {
  const { calls, go, hearing, send, restore } = heldScan();
  try {
    const first = send("POST", { link: `https://www.twitch.tv/videos/${VOD}`, again: true });
    await hearing;
    const stop = send("DELETE");
    await stop.over;
    await first.over;
    assert.match(first.lines().at(-1).error, /stopped/);
    go();
    // Let anything still running after the stop come through.
    for (let turn = 0; turn < 50; turn++) await new Promise(setImmediate);
    const asked = send("GET");
    await asked.over;
    assert.equal(asked.lines()[0].scan, null);
    assert.equal(calls.transcribe, 0);
    assert.equal(calls.agent, null);
  } finally {
    restore();
  }
});

test("after a stop, another stream can be scanned at once, even while a step that didn't hear the stop is still running", async () => {
  const { calls, go, hearing, send, restore } = heldScan({ deaf: true });
  try {
    const first = send("POST", { link: `https://www.twitch.tv/videos/${VOD}`, again: true });
    await hearing;
    const stop = send("DELETE");
    await stop.over;
    await first.over;

    const next = send("POST", { link: `https://www.twitch.tv/videos/${VOD}`, again: true });
    go();
    await next.over;
    assert.equal(next.lines().at(-1).type, "done", JSON.stringify(next.lines().at(-1)));
    for (let turn = 0; turn < 50; turn++) await new Promise(setImmediate);
    // The stopped scan never got as far as picking.
    assert.equal(calls.agents, 1);
  } finally {
    restore();
  }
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

test("a Valorant stream's multi-kills each become a clip holding every kill, without listening for more, and other games aren't read", async () => {
  const { calls, fetchImpl, sound } = fakes({ game: "VALORANT" });
  const heard = [];
  sound.speechWav = async (audio, from, to) => (heard.push([from, to]), Buffer.alloc(64));
  const lines = [];
  let release;
  const held = new Promise((resolve) => (release = resolve));
  // Still reading when everything else has been heard. The agent picks 5–30 s into window 0, which is the first
  // multi-kill's: its last kill is later.
  const multiKills = async (id, length, { onShare }) => {
    onShare(0.5);
    await held;
    return [{ kills: [1000, 1004.2, 1041] }, { kills: [1500, 1502, 1505, 1509, 1511] }];
  };
  const say = (line) => {
    lines.push(line);
    if (line.step === "transcribing" && line.done === line.total) release();
  };
  const result = await scan({ vod: VOD }, { req, user, env, say, fetchImpl, sound, multiKills });

  // The stretches that stood out cover the first multi-kill, so it goes to the agent with their words.
  assert.deepEqual(calls.agent.windows[0].kills, [15, 19.2, 56]);
  assert.equal(calls.agent.windows.filter((window) => window.kills).length, 1);
  const [three, ace] = [3, 5].map((count) => result.moments.find((moment) => moment.kills === count));
  assert.ok(three.start <= 997 && three.end >= 1044, `${three.start}–${three.end}`);
  assert.equal(three.title, "No way");
  assert.notEqual(three.heard, false);
  // The ace's end wasn't heard, and isn't listened for: a clip of its own, captioned when it's made.
  assert.ok(heard.every(([from, to]) => to <= 1510 || from >= 1535), JSON.stringify(heard));
  assert.deepEqual([ace.start, ace.end, ace.title, ace.score, ace.heard], [1497, 1514, "ACE", 70, false]);
  // Each kill's broadcast second comes along, so the clip can show when they happen.
  assert.deepEqual([three.killTimes, ace.killTimes], [[1000, 1004.2, 1041], [1500, 1502, 1505, 1509, 1511]]);
  assert.deepEqual(lines.find((line) => line.step === "kills"), { type: "step", step: "kills", share: 0.5 });

  const other = fakes();
  let read = 0;
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: other.fetchImpl, sound: other.sound, multiKills: async () => (read++, []) });
  assert.equal(read, 0);
});

test("the agent doesn't read a Valorant stream's voice lines, and a stretch where only they talk isn't asked about", async () => {
  const ult = [{ text: "Get", start: 2, end: 2.2 }, { text: "out", start: 2.2, end: 2.4 }, { text: "of", start: 2.4, end: 2.5 }, { text: "my", start: 2.5, end: 2.6 }, { text: "way!", start: 2.6, end: 3 }];
  const streamer = [{ text: "no", start: 10, end: 10.4 }, { text: "way!", start: 10.5, end: 11 }];
  const texts = (words) => words.map((word) => word.text).join(" ");

  const mixed = fakes({ game: "VALORANT", words: [...ult, ...streamer] });
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: mixed.fetchImpl, sound: mixed.sound, find: "viral" });
  assert.ok(mixed.calls.agent.windows.every((window) => texts(window.words) === "no way!"));
  // Captions keep every word.
  assert.equal(texts(result.moments[0].words), "Get out of my way! no way!");

  const only = fakes({ game: "VALORANT", words: ult });
  await assert.rejects(scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: only.fetchImpl, sound: only.sound, find: "viral" }), { status: 422 });
  assert.equal(only.calls.agents, 0);

  const other = fakes({ words: ult });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: other.fetchImpl, sound: other.sound });
  assert.equal(texts(other.calls.agent.windows[0].words), "Get out of my way!");
});

test("viewers' clips weigh the clips only when there are a few, and a clip asked for over a multi-kill is told its kills", async () => {
  const many = fakes();
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: many.fetchImpl, sound: many.sound });
  assert.equal(many.calls.agent.mostViews, 1000);
  const two = fakes({ viewerClips: 2 });
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: two.fetchImpl, sound: two.sound });
  assert.equal(two.calls.agent.mostViews, 0);

  const asked = fakes({ game: "VALORANT", chat: [{ t: 1512, text: "!clip" }] });
  const multiKills = async () => [{ kills: [1500, 1502, 1505, 1509, 1511] }];
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: asked.fetchImpl, sound: asked.sound, multiKills });
  const window = asked.calls.agent.windows.find((each) => each.said);
  assert.equal(window.kills.length, 5);
  assert.equal(asked.calls.agent.windows.filter((each) => each.kills).length, 1);
});

test("highlights alone read only the killfeed of the part asked for, and viral moments alone never read it", async () => {
  const { calls, fetchImpl, sound } = fakes({ game: "VALORANT" });
  const asked = [];
  const multiKills = async (id, until, { from }) => (asked.push([from, until]), [{ kills: [700, 702, 705] }]);
  const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound, multiKills, find: "highlights", range: { from: 600, to: 1200 } });
  assert.deepEqual(asked, [[600, 1200]]);
  assert.deepEqual([calls.transcribe, calls.agents, calls.chat], [0, 0, 0]);
  assert.deepEqual(result.moments.map(({ start, end, title, kills, heard }) => [start, end, title, kills, heard]), [[697, 712, "3K", 3, false]]);
  assert.deepEqual(result.moments[0].killTimes, [700, 702, 705]);

  const none = fakes({ game: "VALORANT" });
  await assert.rejects(scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: none.fetchImpl, sound: none.sound, multiKills: async () => [], find: "highlights" }), { status: 422 });
  // Looking again, finding none is an answer: the clips found before are found afresh, to nothing.
  const again = fakes({ game: "VALORANT" });
  assert.deepEqual((await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: again.fetchImpl, sound: again.sound, multiKills: async () => [], find: "highlights", again: true })).moments, []);
  const other = fakes();
  await assert.rejects(scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: other.fetchImpl, sound: other.sound, multiKills, find: "highlights" }), { status: 422 });

  const viral = fakes({ game: "VALORANT" });
  asked.length = 0;
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: viral.fetchImpl, sound: viral.sound, multiKills, find: "viral" });
  assert.deepEqual(asked, []);
});

test("a scan of part of a stream hears only stretches inside it", async () => {
  const { calls, fetchImpl, sound } = fakes();
  const heard = [];
  const speechWav = async (audio, from, to) => (heard.push([from, to]), Buffer.alloc(64));
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound: { ...sound, speechWav }, range: { from: 600, to: 1200 } });
  assert.ok(calls.transcribe > 0);
  assert.ok(heard.every(([from, to]) => from >= 600 && to <= 1200), JSON.stringify(heard));
});

test("a pick cut well apart from chat's loudest reaction is asked about again, and replaced only by one that holds it", async () => {
  // Chat erupts 10 s into the window (typed 8 s later); the first pick sat on its last 15 seconds.
  const sent = [{ window: { start: 1000, end: 1060 } }, { window: { start: 2000, end: 2060 } }];
  const messages = [];
  for (let s = 900; s < 2200; s += 4) messages.push({ t: s, text: "hi" });
  for (let i = 0; i < 30; i++) messages.push({ t: 1010 + 8 + (i % 4), text: "LMFAO" }, { t: 2010 + 8 + (i % 4), text: "LMFAO" });
  const windows = [{ length: 60 }, { length: 60 }];
  const first = [
    { window: 0, start: 40, end: 58, title: "callouts" },
    { window: 1, start: 0, end: 20, title: "already on it" },
  ];
  const asked = [];
  const answer = (moments) => async (list) => (asked.push(list), moments);

  const better = await secondLook(first, sent, windows, { messages }, answer([{ window: 0, start: 2, end: 18, title: "the blunder" }]));
  assert.deepEqual(better.map((moment) => moment.title), ["the blunder", "already on it"]);
  assert.deepEqual(better[0].window, 0);
  // Only the pick apart from the reaction was asked about, with the reaction pointed out.
  assert.deepEqual(asked[0], [{ length: 60, focus: { start: 0, end: 14 } }]);

  const stillOff = await secondLook(first, sent, windows, { messages }, answer([{ window: 0, start: 38, end: 58, title: "callouts again" }]));
  assert.deepEqual(stillOff, first);
  const failed = await secondLook(first, sent, windows, { messages }, async () => {
    throw new Error("busy");
  });
  assert.deepEqual(failed, first);
  // Viewers already clipped it: not asked about again.
  asked.length = 0;
  await secondLook(first, sent, windows, { messages, clips: [{ start: 1040, duration: 18, views: 5 }] }, answer([]));
  assert.deepEqual(asked, []);
});

/**
 * POSTs a scan of `link` through handleScan for someone with `row` in user_data, and `counted` streams
 * in the table their plan counts in, and returns the answer and the streams it counted.
 */
async function scanAs(t, { row, counted = [], link = `https://www.twitch.tv/videos/${VOD}`, length, clipWords, email = "someone@gmail.com", identities = [], metadata = {}, ip = "198.51.100.7", taken = [], countAnswer = 200 }) {
  const counts = [];
  const claims = [];
  const months = [];
  const person = `u-${Math.random().toString(36).slice(2)}`;
  let countTries = 0;
  const db = { supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    // A person of their own, so no earlier test's scan or result is kept for them.
    if (pathname === "/auth/v1/user") return Response.json({ id: person, email, identities, user_metadata: metadata });
    if (pathname === "/rest/v1/user_data") return row ? Response.json([row]) : new Response("down", { status: 503 });
    if (pathname === "/rest/v1/trial_clip_scans" || pathname === "/rest/v1/clip_scans") {
      if (searchParams.has("month")) months.push(searchParams.get("month"));
      return Response.json(counted.map((stream) => ({ stream })));
    }
    if (pathname === "/rest/v1/rpc/count_trial_scan" || pathname === "/rest/v1/rpc/count_clip_scan") {
      const { key, person: whose, broadcast } = JSON.parse(init.body);
      assert.equal(key, "scan-key", "the count carries SCAN_KEY");
      assert.equal(whose, person, "the count names the person");
      assert.equal(init.headers.Authorization, "Bearer anon", "the count doesn't hang on the person's sign-in");
      countTries += 1;
      if (countAnswer !== 200) return Response.json({ message: "no" }, { status: countAnswer });
      counts.push([pathname.slice("/rest/v1/rpc/".length), broadcast]);
      return Response.json(counted.length + counts.length);
    }
    if (pathname === "/rest/v1/rpc/claim_free_scan_network") {
      const { key, address } = JSON.parse(init.body);
      assert.equal(key, "scan-key", "the claim carries SCAN_KEY");
      claims.push(address);
      return Response.json(!taken.includes(address));
    }
    throw new Error(`unexpected database call ${pathname}`);
  });
  const { calls, fetchImpl, sound } = fakes({ length });
  let heard = 0;
  const speechWav = sound.speechWav;
  sound.speechWav = async (audio, from, to, options) => ((heard += to - from), speechWav(audio, from, to, options));
  const call = page("POST", { link, clipWords });
  call.req.headers = { authorization: `Bearer ${Math.random().toString(36).slice(2)}`, "x-forwarded-for": `10.9.9.9, ${ip}` };
  let refused = null;
  await handleScan(call.req, call.res, { ...env, ...db }, fetchImpl, { sound, pause: async () => {} }).catch((error) => (refused = error));
  if (!refused) await call.over;
  return { refused, done: call.lines().find((line) => line.type === "done"), error: call.lines().find((line) => line.type === "error"), counts, countTries, claims, months, scanned: calls.transcribe > 0, heard };
}

const trial = (level = 2) => ({ access_level: level, trial_until: new Date(Date.now() + 86_400_000).toISOString() });

test("Free finds clips in one stream, hearing at most 36 minutes, and can scan that one again", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const first = await scanAs(t, { row: free, length: 3600, clipWords: ["clip that"] });
  assert.ok(first.done, "the first stream scans on Free");
  assert.deepEqual(first.counts, [["count_trial_scan", first.done.video.id]]);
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

test("Free's scan needs a big provider's inbox or a Google Workspace sign-in, but a free trial finds clips with any", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const workspace = (email, hd) => [{ provider: "google", identity_data: { email, custom_claims: { hd } } }];

  const burner = await scanAs(t, { row: free, email: "pul4422@newinbox.test" });
  assert.equal(burner.refused?.status, 402);
  assert.equal(burner.refused.body.code, "clips_free_email");
  assert.equal(burner.scanned, false);

  for (const email of ["someone@hotmail.dk", "Someone@Yahoo.co.in", "someone@proton.me"]) {
    t.mock.restoreAll();
    assert.ok((await scanAs(t, { row: free, email })).done, `${email} scans`);
  }

  t.mock.restoreAll();
  assert.ok((await scanAs(t, { row: free, email: "me@drulk.tv", identities: workspace("me@drulk.tv", "drulk.tv") })).done, "a Workspace sign-in scans");

  t.mock.restoreAll();
  assert.ok((await scanAs(t, { row: free, email: "me@brand.tv", identities: workspace("me@brand.tv", "agency.com") })).done, "so does one at a Workspace's second domain");

  t.mock.restoreAll();
  const claimed = await scanAs(t, { row: free, email: "me@newinbox.test", identities: workspace("me@gmail.com", "newinbox.test"), metadata: { custom_claims: { hd: "newinbox.test" } } });
  assert.equal(claimed.refused?.body.code, "clips_free_email", "only Google's own claim for this address counts");

  t.mock.restoreAll();
  assert.equal((await scanAs(t, { row: free, email: "me@gmail.com.newinbox.test" })).refused?.body.code, "clips_free_email");

  t.mock.restoreAll();
  assert.ok((await scanAs(t, { row: trial(), email: "pul4422@newinbox.test" })).done, "a free trial scans with any email address");
});

test("Free's scan goes to one account per inbox, however its address is spelled", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const first = await scanAs(t, { row: free, email: "Pul.Ka@gmail.com" });
  assert.ok(first.done);
  const inbox = first.claims.find((claim) => claim.startsWith("inbox:"));
  assert.ok(inbox && !inbox.includes("pul"), "the inbox is claimed, hashed");

  for (const email of ["pulka+2@gmail.com", "p.u.l.k.a@googlemail.com"]) {
    t.mock.restoreAll();
    const again = await scanAs(t, { row: free, email, taken: [inbox] });
    assert.equal(again.refused?.body.code, "clips_free_spent", `${email} is the same inbox`);
    assert.equal(again.scanned, false);
  }

  t.mock.restoreAll();
  const outlook = (await scanAs(t, { row: free, email: "pul.ka@outlook.com" })).claims.find((claim) => claim.startsWith("inbox:"));
  t.mock.restoreAll();
  assert.ok((await scanAs(t, { row: free, email: "pulka@outlook.com", taken: [outlook] })).done, "dots only fold away at Gmail");
  t.mock.restoreAll();
  assert.equal((await scanAs(t, { row: free, email: "pul.ka+clips@outlook.com", taken: [outlook] })).refused?.body.code, "clips_free_spent");

  t.mock.restoreAll();
  assert.deepEqual((await scanAs(t, { row: trial(), email: "pulka+2@gmail.com", taken: [inbox] })).claims, [], "a free trial claims nothing");
});

const networks = (scan) => scan.claims.filter((claim) => !claim.startsWith("inbox:"));

test("Free's scan goes to one account per connection, but a free trial still finds clips", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const taken = await scanAs(t, { row: free, ip: "203.0.113.5", taken: ["203.0.113.5"] });
  assert.equal(taken.refused?.status, 402);
  assert.equal(taken.refused.body.code, "clips_free_network");
  assert.equal(taken.scanned, false);

  t.mock.restoreAll();
  const first = await scanAs(t, { row: free, ip: "2001:db8:aa:bb:1:2:3:4" });
  assert.ok(first.done, "a connection's first account scans");
  assert.deepEqual(networks(first), ["2001:db8:aa:bb::/64"], "the last hop counts, and IPv6 by its /64");

  t.mock.restoreAll();
  const again = await scanAs(t, { row: free, counted: [VOD], ip: "203.0.113.5", taken: ["203.0.113.5"] });
  assert.ok(again.done, "the stream already counted scans again");

  t.mock.restoreAll();
  const trialing = await scanAs(t, { row: trial(), ip: "203.0.113.5", taken: ["203.0.113.5"] });
  assert.ok(trialing.done, "a free trial scans from any connection");
  assert.deepEqual(trialing.claims, []);

  t.mock.restoreAll();
  const inside = await scanAs(t, { row: free, ip: "10.0.0.2", taken: ["10.0.0.2"] });
  assert.ok(inside.done, "a private address is a proxy, not a person, so it's never claimed");
  assert.deepEqual(networks(inside), []);
});

test("scans sent at once get one free scan, not one each", async (t) => {
  const person = `u-${Math.random().toString(36).slice(2)}`;
  let open;
  const planRead = new Promise((resolve) => (open = resolve));
  // Opens the plan read once every scan has either reached it or been turned away.
  let reads = 0;
  let settled = 0;
  let allIn;
  const arrived = new Promise((resolve) => (allIn = resolve));
  const tally = () => reads + settled >= 3 && allIn();
  t.mock.method(globalThis, "fetch", async (url) => {
    const { pathname } = new URL(url);
    if (pathname === "/auth/v1/user") return Response.json({ id: person, email: "someone@gmail.com" });
    if (pathname === "/rest/v1/user_data") {
      reads += 1;
      tally();
      await planRead;
      return Response.json([{ access_level: 1, trial_until: null }]);
    }
    if (pathname === "/rest/v1/trial_clip_scans") return Response.json([]);
    if (pathname === "/rest/v1/rpc/claim_free_scan_network") return Response.json(true);
    if (pathname === "/rest/v1/rpc/count_trial_scan") return Response.json(1);
    throw new Error(`unexpected database call ${pathname}`);
  });
  const { fetchImpl, sound } = fakes();
  const db = { ...env, supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
  const calls = [1, 2, 3].map((n) => {
    const call = page("POST", { link: `https://www.twitch.tv/videos/${Number(VOD) + 1000 + n}` });
    call.req.headers = { authorization: "Bearer same-person", "x-forwarded-for": "198.51.100.7" };
    const done = handleScan(call.req, call.res, db, fetchImpl, { sound, pause: async () => {} }).then(
      () => null,
      (error) => error,
    );
    void done.then(() => (settled += 1, tally()));
    return { call, done };
  });
  await arrived;
  open();
  const refused = await Promise.all(calls.map((c) => c.done));
  assert.equal(reads, 1, "only one scan was checked against the plan");
  assert.deepEqual(refused.map((error) => error?.status ?? null).sort(), [409, 409, null]);
  const started = calls[refused.indexOf(null)];
  await started.call.over;
  assert.ok(started.call.lines().find((line) => line.type === "done"));
});

test("a refused scan doesn't hold the person's place", async (t) => {
  const free = { access_level: 1, trial_until: null };
  const person = `u-${Math.random().toString(36).slice(2)}`;
  let counted = ["1"];
  t.mock.method(globalThis, "fetch", async (url) => {
    const { pathname } = new URL(url);
    if (pathname === "/auth/v1/user") return Response.json({ id: person, email: "someone@gmail.com" });
    if (pathname === "/rest/v1/user_data") return Response.json([free]);
    if (pathname === "/rest/v1/trial_clip_scans") return Response.json(counted.map((stream) => ({ stream })));
    if (pathname === "/rest/v1/rpc/claim_free_scan_network") return Response.json(true);
    if (pathname === "/rest/v1/rpc/count_trial_scan") return Response.json(1);
    throw new Error(`unexpected database call ${pathname}`);
  });
  const { fetchImpl, sound } = fakes();
  const db = { ...env, supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
  const send = () => {
    const call = page("POST", { link: `https://www.twitch.tv/videos/${VOD}` });
    call.req.headers = { authorization: "Bearer refused-person", "x-forwarded-for": "198.51.100.7" };
    return { call, done: handleScan(call.req, call.res, db, fetchImpl, { sound, pause: async () => {} }).then(() => null, (error) => error) };
  };
  assert.equal((await send().done)?.body?.code, "clips_free_spent");
  counted = [];
  const next = send();
  assert.equal(await next.done, null, "the refusal left no scan running");
  await next.call.over;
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
  assert.deepEqual(fifth.counts, [["count_trial_scan", fifth.done.video.id]]);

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

test("a paid plan finds clips in its streams for the month, can scan a counted one again, and a trial that ended counts as paid", async (t) => {
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  const creator = { access_level: 2, trial_until: null };
  const streams = (count) => Array.from({ length: count }, (_, i) => `s${i}`);
  const last = await scanAs(t, { row: creator, counted: streams(29), length: 3600, clipWords: ["clip that"] });
  assert.ok(last.done, "Creator's 30th stream scans");
  assert.deepEqual(last.counts, [["count_clip_scan", last.done.video.id]]);
  assert.deepEqual(last.months, [`eq.${month}`]);
  assert.ok(last.heard > 36 * 60, "a paid scan isn't held to an unpaid scan's 36 minutes");

  t.mock.restoreAll();
  const spent = await scanAs(t, { row: creator, counted: streams(30) });
  assert.equal(spent.refused?.status, 402);
  assert.equal(spent.refused.body.code, "clips_month_spent");
  assert.equal(spent.refused.body.allowance, 30);
  const now = new Date();
  assert.equal(spent.refused.body.resets, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString());
  assert.equal(spent.scanned, false);

  t.mock.restoreAll();
  const again = await scanAs(t, { row: creator, counted: [...streams(29), VOD] });
  assert.ok(again.done, "a stream counted this month scans again");

  t.mock.restoreAll();
  const pro = await scanAs(t, { row: { access_level: 3, trial_until: null }, counted: streams(99) });
  assert.ok(pro.done, "Pro's 100th stream scans");
  t.mock.restoreAll();
  const proSpent = await scanAs(t, { row: { access_level: 3, trial_until: null }, counted: streams(100) });
  assert.equal(proSpent.refused?.body.allowance, 100);

  t.mock.restoreAll();
  const bonus = await scanAs(t, { row: { ...creator, bonus_scans: 10 }, counted: streams(39) });
  assert.ok(bonus.done, "a plan started without its trial scans its 10 bonus streams too");
  t.mock.restoreAll();
  const bonusSpent = await scanAs(t, { row: { ...creator, bonus_scans: 10 }, counted: streams(40) });
  assert.equal(bonusSpent.refused?.body.allowance, 40);

  t.mock.restoreAll();
  const ended = await scanAs(t, { row: { access_level: 2, trial_until: new Date(Date.now() - 1000).toISOString() }, counted: streams(5) });
  assert.ok(ended.done);
  assert.deepEqual(ended.counts, [["count_clip_scan", ended.done.video.id]]);
});

test("a scan the database refuses to count isn't handed over", async (t) => {
  const refused = await scanAs(t, { row: { access_level: 2, trial_until: null }, countAnswer: 403 });
  assert.ok(refused.scanned);
  assert.equal(refused.done, undefined);
  assert.match(refused.error?.error, /couldn't be saved to your plan/);
});

test("a database briefly away is asked again, and doesn't cost the person a finished scan", async (t) => {
  const away = await scanAs(t, { row: { access_level: 2, trial_until: null }, countAnswer: 503 });
  assert.ok(away.done);
  assert.equal(away.countTries, 3);
});

test("a database without the counting function yet still hands over the scan", async (t) => {
  const missing = await scanAs(t, { row: { access_level: 2, trial_until: null }, countAnswer: 404 });
  assert.ok(missing.done);
  assert.equal(missing.countTries, 1);
});

test("a Tenor post's number gives its GIF file, asked of tenor.com only and never followed elsewhere", async () => {
  const asked = [];
  const tenor = (location, status = 302) => async (url, init) => {
    asked.push([String(url), init.redirect]);
    return new Response(null, { status, headers: location ? { location } : {} });
  };
  assert.equal(await tenorGif("7523542997650649169", tenor("https://media1.tenor.com/m/aGj-frNYMFEAAAAC/cat-cat-dance.gif")), "https://media1.tenor.com/m/aGj-frNYMFEAAAAC/cat-cat-dance.gif");
  assert.deepEqual(asked, [["https://tenor.com/view/7523542997650649169.gif", "manual"]]);
  // Kept, so asking again doesn't go back to Tenor.
  assert.equal(await tenorGif("7523542997650649169", tenor(null)), "https://media1.tenor.com/m/aGj-frNYMFEAAAAC/cat-cat-dance.gif");
  assert.equal(asked.length, 1);

  for (const location of ["https://evil.test/a.gif", "http://media.tenor.com/a.gif", "https://media.tenor.com.evil.test/a.gif", null]) await assert.rejects(tenorGif("12", tenor(location)), { status: 404 });
  await assert.rejects(tenorGif("13", tenor(null, 404)), { status: 404 });
  await assert.rejects(tenorGif("14", async () => Promise.reject(new Error("offline"))), { status: 404 });
  const before = asked.length;
  for (const id of ["", "abc", "12/../x", "1".repeat(25)]) await assert.rejects(tenorGif(id, tenor("https://media.tenor.com/a.gif")), { status: 400 });
  assert.equal(asked.length, before, "a bad number is refused without asking Tenor");
});

test("the stretches the clips are cut from are heard again on their receipts, and a refused one keeps the first words", async () => {
  for (const refused of [false, true]) {
    const { calls, fetchImpl, sound } = fakes();
    const asked = [];
    const better = [{ text: "Tarzaned", start: 10, end: 10.6, speaker: "speaker_1" }];
    const withReceipts = async (url, init) => {
      if (String(url) !== env.transcribeUrl) return fetchImpl(url, init);
      if (init.headers["X-Caption-Use"] === "scan-words") {
        asked.push(init.headers["X-Words-Receipt"]);
        assert.equal(init.headers["X-Caption-Language"], "en");
        return refused ? Response.json({ error: "spent" }, { status: 409 }) : Response.json([{ text: "Tarzaned", words: better }]);
      }
      const res = await fetchImpl(url, init);
      return new Response(res.body, { status: res.status, headers: { "Content-Type": "application/json", "X-Words-Receipt": `r${calls.transcribe}` } });
    };
    const result = await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: withReceipts, sound });
    const [moment] = result.moments;
    const from = moment.window.start;
    // Only the one stretch the clip is cut from, out of all the stretches heard.
    assert.ok(calls.transcribe > 1);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /^r\d+$/);
    if (refused) assert.equal(moment.words[0].text, "no");
    else {
      assert.deepEqual(moment.words, [{ text: "Tarzaned", start: from + 10, end: from + 10.6, speaker: `${from}.1` }]);
      assert.ok(result.heard.words.some((word) => word[0] === "Tarzaned"));
      assert.ok(!result.heard.words.some((word) => word[0] === "no" && word[1] >= from && word[1] < moment.window.end));
    }
  }
});

test("without receipts nothing is heard twice", async () => {
  const { calls, fetchImpl, sound } = fakes();
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound });
  assert.ok(calls.headers.every((headers) => headers["X-Caption-Use"] === "scan"));
});

test("a Kick emote is read from Kick's emote files only, sent as the picture it is, and kept", async () => {
  const asked = [];
  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(20)]);
  const kick = (bytes, status = 200) => async (url) => {
    asked.push(String(url));
    return new Response(bytes, { status, headers: { "content-type": "binary/octet-stream" } });
  };
  const ask = async (query, fetchImpl) => {
    const res = { writeHead(status, headers) { Object.assign(this, { status, headers }); }, end(body) { this.body = body; } };
    await handleEmote({ method: "GET", url: `/api/clips/emote?${query}`, headers: { "x-forwarded-for": "203.0.113.9" } }, res, env, fetchImpl);
    return res;
  };
  const sent = await ask("kick=37226", kick(gif));
  assert.deepEqual([sent.status, sent.headers["Content-Type"], sent.body.length], [200, "image/gif", 26]);
  assert.deepEqual(asked, ["https://files.kick.com/emotes/37226/fullsize"]);
  assert.equal((await ask("kick=37226", kick(null, 500))).status, 200, "kept, so Kick isn't asked again");
  assert.equal(asked.length, 1);

  await assert.rejects(ask("kick=1", kick("<html>not a picture</html>")), { status: 404 });
  await assert.rejects(ask("kick=2", kick(null, 404)), { status: 404 });
  for (const query of ["kick=../x", "kick=", "twitch=1"]) await assert.rejects(ask(query, kick(gif)), { status: 400 });
});

test("emotes asked from many addresses don't reset anyone's other limits, and one IPv6 /64 is one address", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ id: "u-gifs" }));
  const db = { ...env, supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
  const tenor = async () => new Response(null, { status: 302, headers: { location: "https://media.tenor.com/a.gif" } });
  const gif = () => {
    const res = { headersSent: false, writableEnded: false, writeHead() {}, end() { this.writableEnded = true; } };
    return handleGif({ method: "GET", url: "/api/clips/gif?tenor=99", headers: { authorization: "Bearer gif-person" } }, res, db, tenor);
  };
  const emote = (address) => {
    const res = { writeHead() {}, end() {} };
    return handleEmote({ method: "GET", url: "/api/clips/emote?kick=404", headers: { "x-forwarded-for": address } }, res, env, async () => new Response(null, { status: 404 }));
  };
  for (let i = 0; i < 300; i++) await gif();
  await assert.rejects(gif(), { status: 429 });
  for (let i = 0; i < 10_001; i++) await assert.rejects(emote(`198.18.${i >> 8}.${i & 255}`), { status: 404 });
  await assert.rejects(gif(), { status: 429 }, "the person's hour still counts");

  for (let i = 0; i < 3000; i++) await assert.rejects(emote(`2001:db8:1:2::${i.toString(16)}`), { status: 404 });
  await assert.rejects(emote("2001:db8:1:2:ffff::1"), { status: 429 });
});

test("a full limiter lets go of ended windows first, then the oldest, never of everyone at once", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const limits = new Limits(3);
  const once = (name, seconds = 3600) => limits.count(name, 1, seconds, "Too many.");
  once("old");
  once("brief", 60);
  once("kept");
  t.mock.timers.tick(61_000);
  once("new");
  assert.throws(() => once("old"), { status: 429 }, "the ended window went first");
  once("newer");
  assert.throws(() => once("kept"), { status: 429 });
  once("old");
});

test("a stopped scan calls off its requests in flight, and doesn't ask the agent once it's stopped", async () => {
  for (const held of [env.transcribeUrl, env.agentUrl]) {
    const { fetchImpl, sound } = fakes();
    const stop = new AbortController();
    const signals = [];
    let entered;
    const asked = new Promise((resolve) => (entered = resolve));
    const holding = async (url, init) => {
      if (String(url) !== held) return fetchImpl(url, init);
      signals.push(init.signal);
      entered();
      if (init.signal.aborted) throw init.signal.reason;
      return new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
    };
    const scanning = scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: holding, sound, signal: stop.signal });
    await asked;
    stop.abort(new Error("Stopped."));
    assert.ok(signals.every((signal) => signal.aborted), `${held} was still asked`);
    await assert.rejects(scanning, /Stopped/);
  }

  const { calls, fetchImpl, sound } = fakes();
  const stop = new AbortController();
  const sheetOf = async () => (stop.abort(new Error("Stopped.")), null);
  await assert.rejects(scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl, sound, sheetOf, signal: stop.signal }), /Stopped/);
  assert.equal(calls.agents, 0);
});

test("music from a link is sent with its title, and a failed read frees its place and its folder", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    if (new URL(url).pathname === "/auth/v1/user") return Response.json({ id: `u-${Math.random().toString(36).slice(2)}`, email: "someone@gmail.com" });
    throw new Error(`unexpected call ${url}`);
  });
  const db = { ...env, supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false, tmpDir: tmpdir() };
  const dirs = [];
  const ask = (read) => {
    const res = new PassThrough();
    const sent = [];
    res.on("data", (chunk) => sent.push(chunk));
    res.writeHead = (status, headers) => Object.assign(res, { status, headers });
    const req = { method: "GET", url: "/api/clips/music?link=https%3A%2F%2Fyoutu.be%2FjNQXAC9IVRw", headers: { authorization: "Bearer music-person" } };
    const done = handleMusic(req, res, db, {
      read: async (link, dir) => {
        dirs.push(dir);
        return read(link, dir);
      },
    });
    return { res, done, body: () => Buffer.concat(sent).toString() };
  };
  // More failures than the line has places: a leaked place would leave the last read waiting forever.
  for (let i = 0; i < 4; i++) await assert.rejects(ask(async () => Promise.reject(Object.assign(new Error("YouTube couldn't be read."), { status: 502 }))).done, { status: 502 });
  const ok = ask(async (link, dir) => {
    assert.equal(link.url, "https://www.youtube.com/watch?v=jNQXAC9IVRw");
    const path = join(dir, "music.m4a");
    await writeFile(path, "sound");
    return { title: "Ünïcode – song", path };
  });
  await ok.done;
  assert.equal(ok.res.status, 200);
  assert.equal(decodeURIComponent(ok.res.headers["X-Music-Title"]), "Ünïcode – song");
  assert.equal(ok.body(), "sound");
  const left = new Set(await readdir(tmpdir()));
  assert.deepEqual(dirs.filter((dir) => left.has(dir.split("/").pop())), [], "every folder was removed");
});

test("music is only read for someone signed in, and only from YouTube or SoundCloud", async (t) => {
  let read = false;
  const anonymous = { method: "GET", url: "/api/clips/music?link=https%3A%2F%2Fyoutu.be%2FjNQXAC9IVRw", headers: {} };
  await assert.rejects(handleMusic(anonymous, new PassThrough(), env, { read: async () => (read = true) }), { status: 401 });
  t.mock.method(globalThis, "fetch", async () => Response.json({ id: "u-link", email: "someone@gmail.com" }));
  const db = { ...env, supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
  const elsewhere = { method: "GET", url: "/api/clips/music?link=http%3A%2F%2F169.254.169.254%2Flatest", headers: { authorization: "Bearer link-person" } };
  await assert.rejects(handleMusic(elsewhere, new PassThrough(), db, { read: async () => (read = true) }), { status: 400 });
  assert.equal(read, false);
});
