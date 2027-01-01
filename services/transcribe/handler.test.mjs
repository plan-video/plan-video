import { test } from "node:test";
import assert from "node:assert/strict";
import { Agent, createServer, request } from "node:http";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { PassThrough } from "node:stream";

import { gameWords } from "./games.mjs";
import { handleTranscribe, handleUsage, json, keytermsOf, queued, Refused, saveBody, wavSeconds, whisperTranscript } from "./handler.mjs";

const SUPABASE = "https://db.test";
/** What services/clips sends with its scans; transcribe reads X-Caption-Use only beside it. */
const SCAN_KEY = "scan-key";
const RATE = 16000;

function wavHeader(seconds) {
  const bytes = Math.round(seconds * RATE * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(36 + bytes, 4);
  head.write("WAVE", 8, "ascii");
  head.write("fmt ", 12, "ascii");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "ascii");
  head.writeUInt32LE(bytes, 40);
  return { head, bytes };
}

const tokenFor = (id) => `h.${Buffer.from(JSON.stringify({ sub: id })).toString("base64url")}.s`;
const idOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).sub;

// The usage count adds and answers in one step, as add_caption_seconds does. ElevenLabs reads
// the whole upload as a stream, waits for `state.hold` when a test sets one, and answers `status`.
const HELLO = [{ type: "word", text: "Hello.", start: 0, end: 0.5 }];

const WHISPER_HELLO = { segments: [{ start: 0, end: 0.5, no_speech_prob: 0, avg_logprob: -0.2 }], words: [{ word: " Hello.", start: 0, end: 0.5 }] };

function fakes({ level = 1, trialUntil = null, bonus = 0, streams = null, status = () => 200, admins = [], subscription = () => Response.json({}), words = HELLO, scribeAnswer = null, whisper = () => Response.json(WHISPER_HELLO) } = {}) {
  const usage = new Map();
  const scans = new Map();
  const monthScans = new Map();
  const state = { usage, scans, monthScans, heard: 0, running: 0, mostRunning: 0, uploaded: [], forms: [], whisperForms: [], hold: null };
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("http://127.0.0.1")) return real(input, init);
    const token = (init.headers?.Authorization ?? "").replace("Bearer ", "");
    if (url === `${SUPABASE}/auth/v1/user`) return Response.json({ id: idOf(token) });
    if (url.startsWith(`${SUPABASE}/rest/v1/user_data`)) return Response.json([{ access_level: level, trial_until: trialUntil, bonus_scans: bonus, streams }]);
    if (url === `${SUPABASE}/rest/v1/rpc/is_admin`) return Response.json(admins.includes(idOf(token)));
    if (url === "https://api.elevenlabs.io/v1/user/subscription") return subscription(init.headers["xi-api-key"]);
    if (url.startsWith(`${SUPABASE}/rest/v1/trial_scan_seconds`)) {
      const seconds = scans.get(idOf(token));
      return Response.json(seconds === undefined ? [] : [{ seconds }]);
    }
    if (url === `${SUPABASE}/rest/v1/rpc/add_trial_scan_seconds`) {
      const total = (scans.get(idOf(token)) ?? 0) + JSON.parse(init.body).amount;
      scans.set(idOf(token), total);
      return Response.json(total);
    }
    if (url.startsWith(`${SUPABASE}/rest/v1/scan_usage`)) {
      const seconds = monthScans.get(idOf(token));
      return Response.json(seconds === undefined ? [] : [{ seconds }]);
    }
    if (url === `${SUPABASE}/rest/v1/rpc/add_scan_seconds`) {
      const total = (monthScans.get(idOf(token)) ?? 0) + JSON.parse(init.body).amount;
      monthScans.set(idOf(token), total);
      return Response.json(total);
    }
    // What clips asks with SCAN_KEY for a person whose sign-in has run out.
    if (url.startsWith(`${SUPABASE}/rest/v1/rpc/`) && ["scan_person", "scan_seconds_used", "add_scan_seconds_for"].includes(url.split("/").at(-1))) {
      const { key, person, unpaid, amount } = JSON.parse(init.body);
      if (key !== SCAN_KEY) return Response.json({ message: "Wrong scan key." }, { status: 403 });
      const meter = unpaid ? scans : monthScans;
      if (url.endsWith("/scan_person")) return Response.json({ access_level: level, trial_until: trialUntil, bonus_scans: bonus, streams, has_access: true });
      if (url.endsWith("/scan_seconds_used")) return Response.json(meter.get(person) ?? 0);
      meter.set(person, (meter.get(person) ?? 0) + amount);
      return Response.json(meter.get(person));
    }
    if (url.startsWith(`${SUPABASE}/rest/v1/caption_usage`)) {
      const seconds = usage.get(idOf(token));
      return Response.json(seconds === undefined ? [] : [{ seconds }]);
    }
    if (url === `${SUPABASE}/rest/v1/rpc/add_caption_seconds`) {
      const { amount } = JSON.parse(init.body);
      const total = (usage.get(idOf(token)) ?? 0) + amount;
      usage.set(idOf(token), total);
      return Response.json(total);
    }
    if (url === "https://api.elevenlabs.io/v1/speech-to-text") {
      state.running += 1;
      state.mostRunning = Math.max(state.mostRunning, state.running);
      try {
        let size = 0;
        for await (const chunk of new Request(url, { method: "POST", body: init.body }).body) size += chunk.length;
        state.uploaded.push(size);
        state.forms.push(init.body);
        await state.hold;
        state.heard += 1;
        const code = status(state.heard);
        if (scribeAnswer) return scribeAnswer(state.heard);
        if (code !== 200) return Response.json({ detail: "No." }, { status: code });
        return Response.json({ words });
      } finally {
        state.running -= 1;
      }
    }
    if (url === "https://api.deepinfra.com/v1/openai/audio/transcriptions") {
      state.whisperForms.push(init.body);
      assert.equal(init.headers.Authorization, "Bearer whisper-key");
      return whisper(state.whisperForms.length);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  state.restore = () => {
    globalThis.fetch = real;
  };
  return state;
}

async function serve(env) {
  const handling = new Set();
  const server = createServer((req, res) => {
    const done = handleTranscribe(req, res, env).catch((error) => {
      if (error instanceof Refused) json(res, error.status, error.body);
      else json(res, 500, { error: String(error?.message ?? error) });
    });
    handling.add(done);
    done.finally(() => handling.delete(done));
  });
  server.requestTimeout = 360_000;
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/api/transcribe`,
    /** Every request handled to its end, past the answer: the temp folder is cleared after it. */
    handled: () => Promise.all(handling),
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

// Kept alive, as a browser's are: the server then reads past the rest of a refused upload
// instead of resetting the connection.
const agent = new Agent({ keepAlive: true });

function send(url, token, seconds, headers = {}) {
  const { head, bytes } = wavHeader(seconds);
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: "POST",
      agent,
      headers: { ...headers, Authorization: `Bearer ${token}`, "Content-Type": "audio/wav", "Content-Length": head.length + bytes },
    });
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") }));
    });
    req.on("error", (error) => (error.code === "ECONNRESET" || error.code === "EPIPE" ? resolve({ status: 0 }) : reject(error)));
    const block = Buffer.alloc(1024 * 1024);
    let left = bytes;
    const write = () => {
      while (left > 0) {
        const piece = left >= block.length ? block : block.subarray(0, left);
        left -= piece.length;
        if (!req.write(piece)) {
          req.once("drain", write);
          return;
        }
      }
      req.end();
    };
    req.write(head);
    write();
  });
}

/** Resolves once `done()` holds, looked at each turn of the event loop while uploads go on. */
async function until(done) {
  while (!done()) await new Promise((resolve) => setImmediate(resolve));
}

/** Sends the clips at once, holding ElevenLabs' answers until `ready(answered)` holds. */
async function heldBurst(run, clips, ready) {
  let open;
  run.fake.hold = new Promise((resolve) => (open = resolve));
  let answered = 0;
  const results = Promise.all(clips.map(([token, seconds]) => send(run.url, token, seconds).then((result) => (answered++, result))));
  await until(() => ready(answered));
  open();
  return results;
}

async function setup(options) {
  const fake = fakes(options);
  const tmpDir = await mkdtemp(join(tmpdir(), "transcribe-test-"));
  const env = { elevenLabsKey: options?.key ?? "key", whisperKey: options?.whisperKey ?? "", supabaseUrl: SUPABASE, supabaseAnonKey: "anon", requireInvite: false, tmpDir, scanKey: SCAN_KEY };
  const app = await serve(env);
  return {
    fake,
    tmpDir,
    url: app.url,
    handled: app.handled,
    async close() {
      agent.destroy();
      await app.close();
      fake.restore();
    },
  };
}

test("wavSeconds measures from the header and the file's whole length", () => {
  const { head, bytes } = wavHeader(600);
  assert.equal(wavSeconds(Buffer.concat([head, Buffer.alloc(bytes)])), 600);
  assert.equal(wavSeconds(head, head.length + bytes), 600);
  assert.equal(wavSeconds(Buffer.from("not a wav at all, not a wav at all, not a wav")), null);
});

test("wavSeconds bills every byte, whatever chunks a file is cut into", () => {
  const { head } = wavHeader(0);
  const chunk = (id, bytes) => {
    const header = Buffer.alloc(8);
    header.write(id, 0, "ascii");
    header.writeUInt32LE(bytes, 4);
    return Buffer.concat([header, Buffer.alloc(bytes + (bytes % 2))]);
  };
  const fmt = head.subarray(12, 36);
  const riff = head.subarray(0, 12);
  const hour = 3600 * RATE * 2;

  // Audio past a short `data` chunk would be heard but not counted.
  assert.equal(wavSeconds(Buffer.concat([riff, fmt, chunk("data", 2), chunk("data", hour)])), null);
  assert.equal(wavSeconds(Buffer.concat([riff, fmt, chunk("data", 2), chunk("LIST", 40)])), null);
  // A second `fmt ` could tell a decoder another rate than the one billed.
  assert.equal(wavSeconds(Buffer.concat([riff, fmt, fmt, chunk("data", 32000)])), null);
  // What a decoder skips over is billed too.
  assert.equal(wavSeconds(Buffer.concat([riff, fmt, chunk("LIST", 32000), chunk("data", 32000)])), 2.00025);

  for (const size of [0, 0xffffffff]) {
    const streamed = Buffer.concat([head, Buffer.alloc(32000)]);
    streamed.writeUInt32LE(size, 40);
    assert.equal(wavSeconds(streamed), 1);
    // Measured from the start of the file, as the upload gives it.
    assert.equal(wavSeconds(streamed.subarray(0, 44), 44 + hour), 3600);
  }

  const odd = Buffer.concat([riff, fmt, chunk("data", 32001)]);
  assert.equal(odd.length, 44 + 32002);
  assert.ok(wavSeconds(odd) > 1);
  // A size past what arrived is a file cut short: only what arrived counts.
  const cut = Buffer.concat([head, Buffer.alloc(32000)]);
  cut.writeUInt32LE(64000, 40);
  assert.equal(wavSeconds(cut), 1);
});

test("an extensible-format WAV, whose real encoding the header doesn't show, isn't accepted", () => {
  const wav = Buffer.alloc(44 + 32000);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVE", 8); wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(32000, 40);
  assert.equal(wavSeconds(wav, wav.length), 1);
  wav.writeUInt16LE(0xfffe, 20);
  assert.equal(wavSeconds(wav, wav.length), null);
});

test("an upload that stalls or only trickles is dropped, so it can't hold a slot", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 });
  const dir = mkdtempSync(join(tmpdir(), "stall-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let uploads = 0;
  const upload = async (feed) => {
    const req = new PassThrough();
    const file = join(dir, `${uploads++}.wav`);
    const saving = saveBody(req, file, 1_000_000).then(() => "saved", (error) => error.message);
    await feed(req, file);
    return saving;
  };
  const ticks = async (seconds, each) => {
    for (let i = 0; i < seconds; i += 5) {
      await each?.();
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(5000);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  // The clock is fake but the disk isn't: `drain` comes while bytes still wait in the pipe, so a slow disk
  // would look like a stall. Each write is waited on until it is in the file, or the upload was dropped.
  const onDisk = (file) => {
    try {
      return statSync(file).size;
    } catch {
      return 0;
    }
  };
  const steady = async (req, file) => {
    let sent = 0;
    await ticks(35, async () => {
      req.write(Buffer.alloc(60_000));
      sent += 60_000;
      await until(() => req.destroyed || onDisk(file) >= sent);
    });
    req.end();
  };
  assert.match(await upload(() => ticks(35)), /didn't arrive/);
  assert.match(await upload((req) => ticks(35, () => req.write(Buffer.alloc(10)))), /didn't arrive/);
  assert.equal(await upload(steady), "saved");
});

test("a burst of clips sent at once can't each pass on the same old total", async () => {
  const run = await setup();
  try {
    const token = tokenFor("burst");
    // Free has 15 minutes. Every clip is either at ElevenLabs or answered before any is heard.
    const results = await heldBurst(run, Array.from({ length: 10 }, () => [token, 600]), (answered) => run.fake.running + answered === 10);
    const heard = results.filter((result) => result.status === 200).length;
    assert.equal(heard, 1, JSON.stringify(results.map((result) => result.status)));
    assert.equal(run.fake.heard, 1);
    assert.equal(results.filter((result) => result.status === 402).length, 9);
    // Refused clips aren't counted: only the one heard is.
    assert.equal(run.fake.usage.get("burst"), 600);
    // The 5 minutes left still take a clip that fits, then nothing more.
    assert.equal((await send(run.url, token, 300)).status, 200);
    assert.equal((await send(run.url, token, 1)).status, 402);
    assert.equal(run.fake.heard, 2);
    assert.equal(run.fake.usage.get("burst"), 900);
  } finally {
    await run.close();
  }
});

test("seconds ElevenLabs never transcribed go back to the person", async () => {
  const run = await setup({ status: (n) => (n === 1 ? 500 : 200) });
  try {
    const token = tokenFor("refund");
    assert.equal((await send(run.url, token, 600)).status, 500);
    // 600 s counted, but given back: the whole 15 minutes are still there.
    assert.equal((await send(run.url, token, 900)).status, 200);
    assert.equal((await send(run.url, token, 1)).status, 402);
  } finally {
    await run.close();
  }
});

test("ElevenLabs refusing plan.video's key is a 502 that doesn't repeat what ElevenLabs said", async () => {
  const run = await setup({ status: (n) => (n === 1 ? 401 : 200) });
  try {
    const refused = await send(run.url, tokenFor("key"), 60);
    assert.equal(refused.status, 502);
    assert.doesNotMatch(refused.body.error, /No\./);
  } finally {
    await run.close();
  }
});

test("a clip longer than what's left is refused whole, says what's left, and counts nothing", async () => {
  const run = await setup();
  try {
    const token = tokenFor("long");
    assert.equal((await send(run.url, token, 600)).status, 200);
    const refused = await send(run.url, token, 1200);
    assert.equal(refused.status, 402);
    assert.match(refused.body.error, /^This clip is 20 minutes long, and 5 minutes of captions are left this month\./);
    const { code, trial, allowance, clip, left } = refused.body;
    assert.deepEqual({ code, trial, allowance, clip, left }, { code: "captions_short", trial: false, allowance: 900, clip: 1200, left: 300 });
    assert.equal(run.fake.heard, 1);
    assert.equal(run.fake.usage.get("long"), 600);
    // A clip that fits exactly still goes.
    assert.equal((await send(run.url, token, 300)).status, 200);
  } finally {
    await run.close();
  }
});

test("a free trial gives an hour of captions whatever the plan, and the plan's hours once it's over", async () => {
  const trial = await setup({ level: 4, trialUntil: new Date(Date.now() + 86_400_000).toISOString() });
  try {
    trial.fake.usage.set("trial", 3600);
    const refused = await send(trial.url, tokenFor("trial"), 10);
    assert.equal(refused.status, 402);
    assert.match(refused.body.error, /free trial's 1 hour of captions/);
    const { code, trial: inTrial, allowance } = refused.body;
    assert.deepEqual({ code, inTrial, allowance }, { code: "captions_spent", inTrial: true, allowance: 3600 });
    assert.equal(trial.fake.heard, 0);

    // Clip Studio's listening has its own 3.6 hours (6 scans of 36 minutes), apart from the spent captions.
    const scan = { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY };
    assert.equal((await send(trial.url, tokenFor("trial"), 60, scan)).status, 200);
    assert.equal(trial.fake.scans.get("trial"), 60);
    assert.equal(trial.fake.usage.get("trial"), 3600);
    trial.fake.scans.set("trial", 5 * 36 * 60);
    assert.equal((await send(trial.url, tokenFor("trial"), 60, scan)).status, 200, "the sixth scan, after Free's, still hears");
    trial.fake.scans.set("trial", 6 * 36 * 60 - 30);
    const listened = await send(trial.url, tokenFor("trial"), 60, scan);
    assert.equal(listened.status, 402);
    assert.equal(listened.body.code, "scans_spent");
    assert.equal(trial.fake.scans.get("trial"), 6 * 36 * 60 - 30);
  } finally {
    await trial.close();
  }
  const over = await setup({ level: 4, trialUntil: new Date(Date.now() - 1000).toISOString() });
  try {
    over.fake.usage.set("over", 3600);
    assert.equal((await send(over.url, tokenFor("over"), 10)).status, 200);
    assert.equal(over.fake.usage.get("over"), 3610);
  } finally {
    await over.close();
  }
});

test("only services/clips can spend Clip Studio's listening: a browser's scan header is refused, captions untouched", async () => {
  const run = await setup({ level: 2 });
  try {
    for (const headers of [{ "X-Caption-Use": "scan" }, { "X-Caption-Use": "scan", "X-Scan-Key": "guess" }, { "X-Caption-Use": "scan-words", "X-Words-Receipt": "1.x" }]) {
      const refused = await send(run.url, tokenFor("browser"), 60, headers);
      assert.equal(refused.status, 403, JSON.stringify(headers));
    }
    assert.equal(run.fake.heard, 0);
    assert.equal(run.fake.monthScans.get("browser"), undefined);
    assert.equal(run.fake.usage.get("browser"), undefined);
    assert.equal((await send(run.url, tokenFor("browser"), 60)).status, 200, "plain captions still work");
  } finally {
    await run.close();
  }
});

test("a queued scan from clips is heard for the person it names, with no sign-in; never without the key, and never for captions", async () => {
  const person = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";
  const vouched = { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Person": person };
  const creator = await setup({ level: 2 });
  try {
    assert.equal((await send(creator.url, "expired", 60, vouched)).status, 200);
    assert.equal(creator.fake.monthScans.get(person), 60, "counted on the person's monthly scan meter");
    for (const headers of [{ ...vouched, "X-Scan-Key": "guess" }, { "X-Scan-Key": SCAN_KEY, "X-Scan-Person": person }, { ...vouched, "X-Scan-Person": "not-a-person" }]) {
      assert.equal((await send(creator.url, "expired", 60, headers)).status, 401, JSON.stringify(headers));
    }
    assert.equal(creator.fake.monthScans.get(person), 60);
    assert.equal(creator.fake.usage.size, 0, "no captions were made");
    creator.fake.monthScans.set(person, 30 * 36 * 60);
    const spent = await send(creator.url, "expired", 60, vouched);
    assert.equal(spent.status, 402);
    assert.equal(spent.body.code, "scans_spent");
  } finally {
    await creator.close();
  }
  const trial = await setup({ level: 2, trialUntil: new Date(Date.now() + 86_400_000).toISOString() });
  const trying = "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
  try {
    assert.equal((await send(trial.url, "expired", 60, { ...vouched, "X-Scan-Person": trying })).status, 200);
    assert.equal(trial.fake.scans.get(trying), 60, "a trial's scan counts on the unpaid meter");
    assert.equal(trial.fake.monthScans.size, 0);
  } finally {
    await trial.close();
  }
});

test("VOD Studio's whole streams are heard by Whisper for the person clips names, on no meter; never without the key", async () => {
  const person = "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";
  const vod = { "X-Caption-Use": "vod", "X-Scan-Key": SCAN_KEY, "X-Scan-Person": person };
  const run = await setup({ level: 2, whisperKey: "whisper-key" });
  try {
    run.fake.monthScans.set(person, 30 * 36 * 60);
    assert.equal((await send(run.url, "expired", 600, vod)).status, 200, "a spent scan allowance doesn't stop it: the stream was counted once in vod_usage");
    assert.equal(run.fake.whisperForms.length, 1, "Whisper heard it");
    assert.equal(run.fake.forms.length, 0, "ElevenLabs didn't");
    assert.equal(run.fake.monthScans.get(person), 30 * 36 * 60);
    assert.equal(run.fake.usage.size, 0);
    for (const headers of [{ ...vod, "X-Scan-Key": "guess" }, { "X-Caption-Use": "vod", "X-Scan-Person": person }]) {
      assert.equal((await send(run.url, "expired", 60, headers)).status, 401, JSON.stringify(headers));
    }
    assert.equal((await send(run.url, tokenFor("browser"), 60, { "X-Caption-Use": "vod" })).status, 403, "a signed-in page can't listen this way");
  } finally {
    await run.close();
  }
  const bare = await setup({ level: 2 });
  try {
    assert.equal((await send(bare.url, "expired", 60, vod)).status, 503, "without Whisper there's nothing cheap to hear a whole stream with");
    assert.equal(bare.fake.forms.length, 0);
  } finally {
    await bare.close();
  }
});

test("a paid plan's scans hear 36 minutes a stream each month, apart from its captions", async () => {
  const scan = { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY };
  const creator = await setup({ level: 2 });
  try {
    creator.fake.usage.set("creator", 10 * 3600);
    assert.equal((await send(creator.url, tokenFor("creator"), 60, scan)).status, 200, "spent captions don't stop a scan");
    assert.equal(creator.fake.monthScans.get("creator"), 60);
    assert.equal(creator.fake.usage.get("creator"), 10 * 3600);
    assert.equal(creator.fake.scans.size, 0);
    creator.fake.monthScans.set("creator", 30 * 36 * 60 - 30);
    const listened = await send(creator.url, tokenFor("creator"), 60, scan);
    assert.equal(listened.status, 402);
    assert.equal(listened.body.code, "scans_spent");
    assert.equal(listened.body.allowance, 30 * 36 * 60);
    assert.match(listened.body.error, /this month's 18 hours of stream listening/);
    assert.equal(creator.fake.monthScans.get("creator"), 30 * 36 * 60 - 30);
  } finally {
    await creator.close();
  }
  const picked = await setup({ level: 2, streams: 50, bonus: 10 });
  try {
    for (const extra of [scan, { ...scan, "X-Scan-Person": "00000000-0000-4000-8000-000000000050" }]) {
      const person = extra["X-Scan-Person"] ?? "picked";
      picked.fake.monthScans.set(person, 60 * 36 * 60 - 30);
      assert.equal((await send(picked.url, tokenFor("picked"), 60, extra)).body.allowance, 60 * 36 * 60, "the streams Creator was bought with, and the bonus");
    }
  } finally {
    await picked.close();
  }
  const pro = await setup({ level: 3 });
  try {
    pro.fake.monthScans.set("pro", 30 * 36 * 60);
    assert.equal((await send(pro.url, tokenFor("pro"), 60, scan)).status, 200, "Pro hears 100 streams' worth");
  } finally {
    await pro.close();
  }
  const bonus = await setup({ level: 2, bonus: 10 });
  try {
    bonus.fake.monthScans.set("bonus", 30 * 36 * 60);
    assert.equal((await send(bonus.url, tokenFor("bonus"), 60, scan)).status, 200, "bonus streams hear 36 minutes each too");
  } finally {
    await bonus.close();
  }
});

test("Free's one stream scan hears 36 minutes on the scan meter, apart from its 15 minutes of captions", async () => {
  const free = await setup({ level: 1 });
  try {
    const scan = { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY };
    free.fake.usage.set("free", 900);
    assert.equal((await send(free.url, tokenFor("free"), 60, scan)).status, 200);
    assert.equal(free.fake.scans.get("free"), 60);
    assert.equal(free.fake.usage.get("free"), 900);
    free.fake.scans.set("free", 36 * 60 - 30);
    const listened = await send(free.url, tokenFor("free"), 60, scan);
    assert.equal(listened.status, 402);
    assert.equal(listened.body.code, "scans_spent");
    assert.equal(listened.body.allowance, 36 * 60);
    assert.equal(free.fake.scans.get("free"), 36 * 60 - 30);
  } finally {
    await free.close();
  }
});

test("one person runs six at a time, and the rest wait their turn", async () => {
  const run = await setup({ level: 4 });
  try {
    const token = tokenFor("queue");
    const results = await heldBurst(run, Array.from({ length: 10 }, () => [token, 5]), () => run.fake.running === 6 && queued("queue") === 4);
    assert.deepEqual(results.map((result) => result.status), Array(10).fill(200));
    assert.equal(run.fake.mostRunning, 6);
    assert.equal(run.fake.usage.get("queue"), 50);
  } finally {
    await run.close();
  }
});

test("past the line the server can hold, a clip is told to come back, and nothing is counted", async () => {
  const run = await setup({ level: 4 });
  try {
    // 66 people at once: 18 are heard, 40 wait their turn, 8 are told to retry.
    const results = await heldBurst(run, Array.from({ length: 66 }, (_, i) => [tokenFor(`crowd-${i}`), 1]), (answered) => run.fake.running === 18 && queued() === 40 && answered === 8);
    const busy = results.filter((result) => result.status === 503);
    assert.equal(results.filter((result) => result.status === 200).length, 58);
    assert.equal(busy.length, 8);
    for (const result of busy) assert.equal(result.body.retryAfter, 5);
    assert.equal(run.fake.mostRunning, 18);
    assert.equal(run.fake.usage.size, 58);
  } finally {
    await run.close();
  }
});

test("the audio waits on disk, never whole in memory, and is deleted after", async () => {
  const run = await setup({ level: 4 });
  try {
    const token = tokenFor("big");
    globalThis.gc?.();
    const base = process.memoryUsage();
    let peak = 0;
    const sampler = setInterval(() => {
      const now = process.memoryUsage();
      peak = Math.max(peak, now.arrayBuffers - base.arrayBuffers, now.external - base.external);
    }, 5);
    // 50 minutes at 16 kHz: about 96 MB, just under the cap.
    const result = await send(run.url, token, 3000);
    clearInterval(sampler);
    assert.equal(result.status, 200);
    assert.equal(run.fake.uploaded.at(-1) > 96_000_000, true);
    assert.ok(peak < 40 * 1024 * 1024, `held ${Math.round(peak / 1024 / 1024)} MB at once`);
    await run.handled();
    assert.deepEqual(await readdir(run.tmpDir), []);
  } finally {
    await run.close();
  }
});

test("audio past 100 MB is refused, counted for nothing and not left on disk", async () => {
  const run = await setup({ level: 4 });
  try {
    const result = await send(run.url, tokenFor("huge"), 3300);
    assert.notEqual(result.status, 200);
    assert.equal(run.fake.heard, 0);
    assert.equal(run.fake.usage.get("huge"), undefined);
    await run.handled();
    assert.deepEqual(await readdir(run.tmpDir), []);
  } finally {
    await run.close();
  }
});

test("admins see the ElevenLabs plan's credits; to anyone else the route doesn't exist", async () => {
  const plans = [
    Response.json({ tier: "creator", status: "active", character_count: 61_000, character_limit: 100_000, next_character_count_reset_unix: 1_766_000_000 }),
    Response.json({ detail: { status: "missing_permissions" } }, { status: 401 }),
  ];
  const fake = fakes({ admins: ["boss"], subscription: (key) => (assert.equal(key, "el-key"), plans.shift()) });
  const env = { elevenLabsKey: "el-key", supabaseUrl: SUPABASE, supabaseAnonKey: "anon", requireInvite: false };
  const server = createServer((req, res) =>
    handleUsage(req, res, env).catch((error) => json(res, error.status ?? 500, { error: error.message })),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const ask = (id) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/transcribe/usage`, { headers: { Authorization: `Bearer ${tokenFor(id)}` } }).then(async (res) => ({ status: res.status, body: await res.json() }));
  try {
    assert.equal((await ask("someone")).status, 404);
    assert.deepEqual((await ask("boss")).body, { tier: "creator", status: "active", used: 61_000, limit: 100_000, resetsAt: new Date(1_766_000_000_000).toISOString() });
    assert.deepEqual((await ask("boss")).body, { problem: "no-permission" });
    // 30 in 10 minutes for each person, counted before the admin check.
    for (let done = 0; done < 30; done++) assert.equal((await ask("other")).status, 404);
    assert.equal((await ask("other")).status, 429);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fake.restore();
  }
});

test("each word keeps who said it and whether Scribe was sure, and a new voice starts a new line", async () => {
  const words = [
    { type: "word", text: "Spike", start: 0, end: 0.3, speaker_id: "speaker_2", logprob: -0.05 },
    { type: "spacing", text: " ", start: 0.3, end: 0.32, speaker_id: "speaker_2" },
    { type: "word", text: "down", start: 0.32, end: 0.6, speaker_id: "speaker_2", logprob: -0.9 },
    { type: "word", text: "nice", start: 0.7, end: 1, speaker_id: "speaker_0", logprob: -0.1 },
  ];
  const run = await setup({ level: 2, words });
  try {
    const { status, body } = await send(run.url, tokenFor("voices"), 2);
    assert.equal(status, 200);
    assert.deepEqual(body, [
      { text: "Spike down", words: [{ text: "Spike", start: 0, end: 0.3, speaker: "speaker_2" }, { text: "down", start: 0.32, end: 0.6, speaker: "speaker_2", unsure: true }] },
      { text: "nice", words: [{ text: "nice", start: 0.7, end: 1, speaker: "speaker_0" }] },
    ]);
    assert.equal(run.fake.forms[0].get("diarize"), "true");
  } finally {
    await run.close();
  }
});

test("words the person fixed before go to ElevenLabs as keyterms, and none are sent without them", async () => {
  const run = await setup({ level: 2 });
  try {
    const fixed = encodeURIComponent(JSON.stringify(["Hookah", "hookah", "Çok güzel", "x".repeat(51), "one two three four five six", "<3", 7]));
    assert.equal((await send(run.url, tokenFor("terms"), 2, { "X-Caption-Words": fixed })).status, 200);
    assert.equal((await send(run.url, tokenFor("terms"), 2)).status, 200);
    assert.deepEqual(run.fake.forms[0].getAll("keyterms"), ["Hookah", "Çok güzel"]);
    // Keyterms cost extra on ElevenLabs, per request.
    assert.deepEqual(run.fake.forms[1].getAll("keyterms"), []);
  } finally {
    await run.close();
  }
});

test("a video of a game is listened to for that game's words, after the person's own", async () => {
  const run = await setup({ level: 2 });
  const about = (...names) => ({ "X-Caption-About": encodeURIComponent(JSON.stringify(names)) });
  try {
    const heardFor = async (headers) => {
      assert.equal((await send(run.url, tokenFor("games"), 2, headers)).status, 200);
      return run.fake.forms.at(-1).getAll("keyterms");
    };
    const valorant = await heardFor({ ...about("VALORANT", "back to League of Legends soon"), "X-Caption-Words": encodeURIComponent('["Tarzaned","raze"]') });
    assert.deepEqual(valorant.slice(0, 3), ["Tarzaned", "raze", "Jett"]);
    assert.ok(!valorant.includes("Raze") && !valorant.includes("ganked"), "each word once, and the category decides over the title");
    assert.ok((await heardFor(about("Just Chatting", "League of Legends with viewers"))).includes("ganked"), "a category that's no game leaves it to the title");
    assert.deepEqual(await heardFor(about("Just Chatting", "Physics 2.mp4", 7)), [], "nothing is paid for when it names no game");
  } finally {
    await run.close();
  }
});

test("every game's words are ones ElevenLabs takes: it refuses the whole clip over one that isn't", () => {
  for (const game of ["VALORANT", "League of Legends", "Dota 2", "Deadlock", "Counter-Strike", "Overwatch", "Marvel Rivals", "Apex Legends", "Fortnite", "Call of Duty: Warzone", "Rainbow Six Siege", "Rocket League"]) {
    const words = gameWords([game]);
    assert.ok(words.length > 20 && words.length <= 400, game);
    for (const word of words) assert.ok(word && word.length <= 50 && word.split(" ").length <= 5 && !/[<>{}[\]\\]/.test(word), `${game}: ${word}`);
  }
});

test("the stream's language goes to Whisper and ElevenLabs, so neither hears it as another; one they don't know is left out", async () => {
  const run = await setup({ level: 2, key: "language-key", whisperKey: "whisper-key" });
  try {
    const token = tokenFor("language");
    const scan = await send(run.url, token, 60, { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Caption-Language": "en-US" });
    assert.equal(run.fake.whisperForms[0].get("language"), "en");
    await send(run.url, token, 60, { "X-Caption-Use": "scan-words", "X-Scan-Key": SCAN_KEY, "X-Words-Receipt": scan.headers["x-words-receipt"], "X-Caption-Language": "en-US" });
    assert.equal(run.fake.forms[0].get("language_code"), "en");

    assert.equal((await send(run.url, token, 2, { "X-Caption-Language": "TR" })).status, 200);
    assert.equal(run.fake.forms[1].get("language_code"), "tr");
    // Twitch's "other" and "asl" (sign language) aren't languages either model hears.
    for (const language of ["other", "asl", "", "English"]) await send(run.url, token, 2, { "X-Caption-Language": language });
    await send(run.url, token, 2);
    assert.deepEqual(run.fake.forms.slice(2).map((form) => form.get("language_code")), [null, null, null, null, null]);
  } finally {
    await run.close();
  }
});

test("if ElevenLabs refuses the language it was told, the clip is heard again without one", async () => {
  const run = await setup({ level: 2, key: "scribe-language-key", status: (n) => (n === 1 ? 400 : 200) });
  try {
    assert.equal((await send(run.url, tokenFor("scribe-language"), 2, { "X-Caption-Language": "en" })).status, 200);
    assert.deepEqual(run.fake.forms.map((form) => form.get("language_code")), ["en", null]);
  } finally {
    await run.close();
  }
});

test("when ElevenLabs hears nothing and wasn't told the language, it's asked once more in the one it guessed, and counted once", async () => {
  const nothing = { language_code: "eng", language_probability: 0.12, words: [] };
  const cases = [
    { name: "shouts", answers: [nothing, { words: HELLO }], languages: [null, "eng"], lines: 1 },
    { name: "nobody-talks", answers: [nothing, nothing], languages: [null, "eng"], lines: 0 },
    { name: "told", headers: { "X-Caption-Language": "en" }, answers: [nothing], languages: ["en"], lines: 0 },
    { name: "guess-refused", answers: [nothing, 400, nothing], languages: [null, "eng", null], lines: 0 },
    { name: "second-fails", answers: [nothing, 500], languages: [null, "eng"], lines: 0 },
  ];
  for (const { name, headers, answers, languages, lines } of cases) {
    const scribeAnswer = (n) => (typeof answers[n - 1] === "number" ? Response.json({ detail: "No." }, { status: answers[n - 1] }) : Response.json(answers[n - 1]));
    const run = await setup({ level: 2, key: `${name}-key`, scribeAnswer });
    try {
      const { status, body } = await send(run.url, tokenFor(name), 15, headers);
      assert.equal(status, 200, name);
      assert.equal(body.length, lines, name);
      assert.deepEqual(run.fake.forms.map((form) => form.get("language_code")), languages, name);
      assert.equal(run.fake.usage.get(name), 15, name);
    } finally {
      await run.close();
    }
  }
});

test("if Whisper refuses the language it was told, the stretch is heard again without one", async () => {
  const run = await setup({ level: 2, key: "language-refused-key", whisperKey: "whisper-key", whisper: (n) => (n === 1 ? Response.json({ detail: "bad language" }, { status: 422 }) : Response.json(WHISPER_HELLO)) });
  try {
    assert.equal((await send(run.url, tokenFor("language-refused"), 60, { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Caption-Language": "en" })).status, 200);
    assert.deepEqual(run.fake.whisperForms.map((form) => form.get("language")), ["en", null]);
  } finally {
    await run.close();
  }
});

test("a malformed or oversized keyterm list is no keyterms", () => {
  assert.deepEqual(keytermsOf("%E0%A4%A"), []);
  assert.deepEqual(keytermsOf(encodeURIComponent('{"a":1}')), []);
  assert.deepEqual(keytermsOf("x".repeat(20_000)), []);
  assert.equal(keytermsOf(encodeURIComponent(JSON.stringify(Array.from({ length: 900 }, (_, i) => `word${i}`)))).length, 500);
});

test("once this month's ElevenLabs credits are spent, clips are heard by Whisper and counted the same", async () => {
  const run = await setup({
    level: 2,
    key: "spent-key",
    whisperKey: "whisper-key",
    subscription: () => Response.json({ character_count: 119_000, character_limit: 120_000 }),
  });
  try {
    const { status, body } = await send(run.url, tokenFor("whisper"), 60, { "X-Caption-Words": encodeURIComponent(JSON.stringify(["Tarzaned"])) });
    assert.equal(status, 200);
    assert.deepEqual(body, [{ text: "Hello.", words: [{ text: "Hello.", start: 0, end: 0.5 }] }]);
    assert.equal(run.fake.heard, 0);
    assert.equal(run.fake.whisperForms[0].get("model"), "openai/whisper-large-v3-turbo");
    assert.equal(run.fake.whisperForms[0].get("prompt"), null, "names in Whisper's prompt make it repeat them in place of the talk");
    assert.equal(run.fake.usage.get("whisper"), 60);
  } finally {
    await run.close();
  }
});

test("with credits left, or no Whisper key, ElevenLabs hears the clip", async () => {
  for (const options of [
    { key: "fresh-key", whisperKey: "whisper-key", subscription: () => Response.json({ character_count: 1_000, character_limit: 120_000 }) },
    { key: "no-whisper-key", subscription: () => Response.json({ character_count: 120_000, character_limit: 120_000 }) },
  ]) {
    const run = await setup({ level: 2, ...options });
    try {
      assert.equal((await send(run.url, tokenFor("scribe"), 60)).status, 200);
      assert.equal(run.fake.heard, 1);
      assert.equal(run.fake.whisperForms.length, 0);
    } finally {
      await run.close();
    }
  }
});

test("ElevenLabs refusing for quota hands the same clip to Whisper, and the next ones skip ElevenLabs", async () => {
  const run = await setup({
    level: 2,
    key: "quota-key",
    whisperKey: "whisper-key",
    // A key limited to speech to text can't read its plan, so the refusal is the only sign.
    subscription: () => Response.json({ detail: { status: "missing_permissions" } }, { status: 401 }),
    scribeAnswer: () => Response.json({ detail: { status: "quota_exceeded", message: "This request exceeds your quota." } }, { status: 401 }),
  });
  try {
    assert.equal((await send(run.url, tokenFor("quota"), 60)).status, 200);
    assert.equal((await send(run.url, tokenFor("quota"), 30)).status, 200);
    assert.equal(run.fake.heard, 1);
    assert.equal(run.fake.whisperForms.length, 2);
    assert.equal(run.fake.usage.get("quota"), 90);
  } finally {
    await run.close();
  }
});

test("Whisper failing gives the seconds back, like ElevenLabs failing", async () => {
  const run = await setup({
    key: "spent-key-2",
    whisperKey: "whisper-key",
    subscription: () => Response.json({ character_count: 120_000, character_limit: 120_000 }),
    whisper: (n) => (n === 1 ? Response.json({ detail: "busy" }, { status: 500 }) : Response.json(WHISPER_HELLO)),
  });
  try {
    const token = tokenFor("whisper-refund");
    assert.equal((await send(run.url, token, 600)).status, 502);
    assert.equal((await send(run.url, token, 900)).status, 200);
  } finally {
    await run.close();
  }
});

test("Whisper's sound tags, stock lines in silence and shouting don't reach captions", () => {
  const payload = {
    segments: [
      { start: 0, end: 2, no_speech_prob: 0.01, avg_logprob: -0.3 },
      { start: 2, end: 3, no_speech_prob: 0.02, avg_logprob: -0.4 },
      { start: 3, end: 5, no_speech_prob: 0.05, avg_logprob: -0.3 },
      { start: 5, end: 7, no_speech_prob: 0.9, avg_logprob: -1.4 },
    ],
    words: [
      { word: " You're", start: 0, end: 0.3 },
      { word: " lost", start: 0.3, end: 0.6 },
      { word: " -", start: 0.6, end: 0.65 },
      { word: " *thud", start: 0.7, end: 0.9 },
      { word: " *", start: 0.9, end: 1 },
      { word: " [Music]", start: 1, end: 1.5 },
      { word: " Thank", start: 2, end: 2.4 },
      { word: " you.", start: 2.4, end: 2.8 },
      { word: " I", start: 3, end: 3.1 },
      { word: " THOUGHT", start: 3.1, end: 3.5 },
      { word: " I", start: 3.5, end: 3.6 },
      { word: " KILLED", start: 3.6, end: 4 },
      { word: " HIM!", start: 4, end: 4.4 },
      { word: " bye", start: 5.5, end: 6 },
    ],
  };
  const loop = Array.from({ length: 4 }, () => ["I'M", "GOING", "TO", "GET", "A", "LITTLE", "BIT."]).flat();
  payload.words.push(...loop.map((word) => ({ word: ` ${word}`, start: 8.86, end: 8.86 })));
  payload.words.unshift({ word: " Flip", start: 0.2, end: 0.2 }, { word: " it", start: 0.2, end: 0.2 });
  assert.deepEqual(whisperTranscript({ segments: [], words: [{ word: " gg", start: 0, end: 0.3 }] })[0].text, "gg");
  assert.deepEqual(whisperTranscript(payload).flatMap((segment) => segment.words.map((word) => word.text)), ["You're", "Flip", "it", "lost", "I", "thought", "I", "killed", "him!"]);
});

test("a scan hears its stretches with Whisper, and ElevenLabs hears a stretch again once, on its receipt, uncounted", async () => {
  const words = [{ type: "word", text: "Tarzaned", start: 0, end: 0.5, speaker_id: "speaker_1" }];
  const run = await setup({ level: 2, key: "receipt-key", whisperKey: "whisper-key", words });
  try {
    const token = tokenFor("rehear");
    const scan = { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY };
    const first = await send(run.url, token, 60, scan);
    assert.equal(first.status, 200);
    assert.equal(run.fake.whisperForms.length, 1);
    assert.equal(run.fake.heard, 0);
    assert.equal(run.fake.monthScans.get("rehear"), 60);
    const receipt = first.headers["x-words-receipt"];
    assert.ok(receipt);

    const again = (who, seconds, headers) => send(run.url, who, seconds, { "X-Caption-Use": "scan-words", "X-Scan-Key": SCAN_KEY, ...headers });
    assert.equal((await again(token, 61, { "X-Words-Receipt": receipt })).status, 403, "other audio");
    assert.equal((await again(tokenFor("someone-else"), 60, { "X-Words-Receipt": receipt })).status, 403, "someone else");
    assert.equal((await again(token, 60, {})).status, 403, "no receipt");
    assert.equal(run.fake.heard, 0);

    const better = await again(token, 60, { "X-Words-Receipt": receipt });
    assert.equal(better.status, 200);
    assert.deepEqual(better.body, [{ text: "Tarzaned", words: [{ text: "Tarzaned", start: 0, end: 0.5, speaker: "speaker_1" }] }]);
    assert.equal(run.fake.heard, 1);
    assert.equal(run.fake.monthScans.get("rehear"), 60);
    assert.equal((await again(token, 60, { "X-Words-Receipt": receipt })).status, 403, "used once");
  } finally {
    await run.close();
  }
});

test("with the month's ElevenLabs credits spent, a scan's stretch isn't heard again", async () => {
  const run = await setup({ level: 2, key: "receipt-spent-key", whisperKey: "whisper-key", subscription: () => Response.json({ character_count: 120_000, character_limit: 120_000 }) });
  try {
    const token = tokenFor("rehear-spent");
    const { headers } = await send(run.url, token, 60, { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY });
    assert.equal((await send(run.url, token, 60, { "X-Caption-Use": "scan-words", "X-Scan-Key": SCAN_KEY, "X-Words-Receipt": headers["x-words-receipt"] })).status, 409);
    assert.equal(run.fake.heard, 0);
  } finally {
    await run.close();
  }
});

test("without a Whisper key a scan is heard by ElevenLabs, with no receipt", async () => {
  const run = await setup({ level: 2 });
  try {
    const { status, headers } = await send(run.url, tokenFor("scribe-scan"), 60, { "X-Caption-Use": "scan", "X-Scan-Key": SCAN_KEY, "X-Scan-Key": SCAN_KEY });
    assert.equal(status, 200);
    assert.equal(run.fake.heard, 1);
    assert.equal(headers["x-words-receipt"], undefined);
  } finally {
    await run.close();
  }
});
