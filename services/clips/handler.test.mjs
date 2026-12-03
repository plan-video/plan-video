import { test } from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import assert from "node:assert/strict";

import { wav } from "./audio.mjs";
import { find, handleChannel, handleScan, Line, scan, secondLook } from "./handler.mjs";

const VOD = "2940471411";
const env = { transcribeUrl: "http://transcribe.test/api/transcribe", agentUrl: "http://agent.test/api/agent/moments", findUrl: "http://agent.test/api/agent/find" };
const user = { id: "u1", token: "t" };
const req = { headers: { "x-forwarded-for": "203.0.113.9" } };
const seconds = 1800;

/** Twitch with three viewer clips, transcription that spends the allowance after `allowance` stretches, and an agent picking from window 0. */
let made = 0;

function fakes({ allowance = Infinity, stretches = [], chat = [], viewerClips = true, words = [{ text: "no", start: 10, end: 10.4 }, { text: "way!", start: 10.5, end: 11 }, { text: "later", start: 50, end: 51 }] } = {}) {
  const calls = { transcribe: 0, agent: null, agents: 0, headers: [], find: [], loudness: 0, chat: 0 };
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
        const lines = [...chat, { t: seconds + 60, text: "gg" }].filter((line) => line.t >= from).sort((a, b) => a.t - b.t);
        const edges = lines.map((line, i) => ({ node: { id: `${line.t}-${i}`, contentOffsetSeconds: line.t, message: { fragments: [{ text: line.text }] } } }));
        return Response.json([{ data: { video: { comments: { edges } } } }]);
      }
      if (query.includes("videoPlaybackAccessToken")) return Response.json({ data: { videoPlaybackAccessToken: { value: "{}", signature: "s" } } });
      if (query.includes("clips(")) {
        if (!viewerClips) return Response.json({ data: { video: { clips: { edges: [] } } } });
        const edges = [700, 1200, 300, 100, 500, 900, 1000, 1400, 1550, 1700, 200, 1300].map((start, i) => ({ node: { slug: `Clip-${i}-slug`, title: `clip ${i}`, viewCount: 1000 - i * 50, durationSeconds: 30, videoOffsetSeconds: start + 30 } }));
        return Response.json({ data: { video: { clips: { edges } } } });
      }
      return Response.json({ data: { video: { id, title: "GTA", lengthSeconds: seconds, owner: { login: "lirik", displayName: "LIRIK" }, game: { name: "GTA" } } } });
    }
    if (href.startsWith("https://usher.ttvnw.net/")) return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,VIDEO="audio_only"\nhttps://cdn.test/a/audio_only/index.m3u8\n');
    if (href === "https://cdn.test/a/audio_only/index.m3u8") {
      const lines = ["#EXTM3U", '#EXT-X-MAP:URI="init-0.mp4"'];
      for (let i = 0; i < seconds / 10; i++) lines.push("#EXTINF:10.000,", `${i}.mp4`);
      return new Response(lines.join("\n"));
    }
    if (href === env.transcribeUrl) {
      calls.headers.push(init.headers);
      calls.transcribe += 1;
      if (calls.transcribe > allowance) return Response.json({ error: "You've used this month's 15 minutes of captions." }, { status: 402 });
      return Response.json([{ text: words.map((word) => word.text).join(" "), words }]);
    }
    if (href === env.findUrl) {
      const body = JSON.parse(init.body);
      calls.find.push(body);
      return Response.json(body.step === "locate" ? { stretches } : { moments: [{ window: 0, start: 65, end: 90, score: 70, title: "Found it", caption: "", reason: "The dog came in" }] });
    }
    if (href === env.agentUrl) {
      calls.agent = JSON.parse(init.body);
      calls.agents += 1;
      return Response.json({ moments: [{ window: 0, start: 5, end: 30, score: 88, title: "No way", caption: "#gta", reason: "A fail" }] });
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const sound = {
    measureLoudness: async () => (calls.loudness++, Array.from({ length: seconds }, () => -30)),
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
function sayingAt(at, { allowance = Infinity, chat = [] } = {}) {
  const { calls, fetchImpl, sound } = fakes({ chat });
  sound.speechWav = async (audio, from, to) => Buffer.from(JSON.stringify([from, to]));
  const heard = [];
  const withSpeech = async (url, init = {}) => {
    if (String(url) !== env.transcribeUrl) return fetchImpl(url, init);
    calls.transcribe += 1;
    if (calls.transcribe > allowance) return Response.json({ error: "You've used this month's 10 hours of captions." }, { status: 402 });
    const [from, to] = JSON.parse(init.body.toString());
    heard.push([from, to]);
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

test("a stream with chat or viewers' clips to go by isn't read whole; one with almost neither is", async () => {
  const lively = fakes();
  await scan({ vod: VOD }, { req, user, env, say: () => {}, fetchImpl: lively.fetchImpl, sound: lively.sound });
  assert.equal(lively.calls.loudness, 0);

  const quiet = fakes({ viewerClips: false, chat: [{ t: 300, text: "hi" }, { t: 900, text: "nice" }] });
  const parts = [];
  const say = (line) => line.step === "listening" && line.part && parts.at(-1) !== line.part && parts.push(line.part);
  await scan({ vod: VOD }, { req, user, env, say, fetchImpl: quiet.fetchImpl, sound: quiet.sound });
  assert.equal(quiet.calls.loudness, 1);
  // The page is told when listening moves on to the whole sound, which takes longer the longer the stream.
  assert.deepEqual(parts, ["chat", "loudness"]);
});

test("a stretch heard gets its loudness, measured against the stream's usual level", async () => {
  const { calls, fetchImpl, sound } = fakes();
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
  globalThis.fetch = async (url, init) => (String(url).startsWith(supabase) ? Response.json({ id: "u-page" }) : real(url, init));
  const pageEnv = { ...env, supabaseUrl: supabase, supabaseAnonKey: "anon", requireInvite: false };
  const send = (method, body) => {
    const call = page(method, body);
    const done = handleScan(call.req, call.res, pageEnv, fetchImpl, { sound: held, pause: async () => {} });
    return { ...call, done };
  };
  return { calls, go, hearing, send, restore: () => (globalThis.fetch = real) };
}

test("a scan carries on when the page closes, and a page opened later joins it and gets the clips", async () => {
  const { calls, go, hearing, send, restore } = heldScan();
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
