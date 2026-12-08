import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { json, Refused } from "./handler.mjs";
import { CHARACTERS_A_MINUTE, handleVoice, handleVoiceSample, wordsOf } from "./voice.mjs";

const SUPABASE = "https://db.test";
const VOICE = "TX3LPaxmHKxFdv7VOQHJ";

const tokenFor = (id) => `h.${Buffer.from(JSON.stringify({ sub: id })).toString("base64url")}.s`;
const idOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).sub;

/** ElevenLabs times each character 0.1 s apart; `status` answers each spoken request, `hold` keeps one in flight. */
function fakes({ level = 1, trialUntil = null, status = () => 200 } = {}) {
  const usage = new Map();
  const state = { usage, spoken: 0, samples: 0, hold: null };
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("http://127.0.0.1")) return real(input, init);
    const token = (init.headers?.Authorization ?? "").replace("Bearer ", "");
    if (url === `${SUPABASE}/auth/v1/user`) return Response.json({ id: idOf(token) });
    if (url.startsWith(`${SUPABASE}/rest/v1/user_data`)) return Response.json([{ access_level: level, trial_until: trialUntil }]);
    if (url.startsWith(`${SUPABASE}/rest/v1/voice_usage`)) {
      const characters = usage.get(idOf(token));
      return Response.json(characters === undefined ? [] : [{ characters }]);
    }
    if (url === `${SUPABASE}/rest/v1/rpc/add_voice_characters`) {
      const total = (usage.get(idOf(token)) ?? 0) + JSON.parse(init.body).amount;
      usage.set(idOf(token), total);
      return Response.json(total);
    }
    if (url.startsWith(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps`)) {
      await state.hold;
      state.spoken += 1;
      const code = status(state.spoken);
      if (code !== 200) return Response.json({ detail: "No." }, { status: code });
      const { text } = JSON.parse(init.body);
      const characters = [...text];
      return Response.json({
        audio_base64: Buffer.from("mp3").toString("base64"),
        alignment: { characters, character_start_times_seconds: characters.map((_, i) => i / 10), character_end_times_seconds: characters.map((_, i) => (i + 1) / 10) },
      });
    }
    if (url.startsWith(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?`)) {
      state.samples += 1;
      return new Response(Buffer.from("sample"), { headers: { "Content-Type": "audio/mpeg" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  state.restore = () => {
    globalThis.fetch = real;
  };
  return state;
}

async function serve(env) {
  const server = createServer((req, res) => {
    const handle = req.url.startsWith("/api/transcribe/voice/sample") ? handleVoiceSample : handleVoice;
    handle(req, res, env).catch((error) => {
      if (error instanceof Refused) json(res, error.status, error.body);
      else json(res, 500, { error: String(error?.message ?? error) });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/transcribe/voice`;
  return {
    speak: (user, body) =>
      fetch(base, { method: "POST", headers: { Authorization: `Bearer ${tokenFor(user)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    sample: (query) => fetch(`${base}/sample?${query}`),
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

const env = (extra = {}) => ({ voiceKey: "key", supabaseUrl: SUPABASE, supabaseAnonKey: "anon", requireInvite: false, ...extra });

async function withService(options, run) {
  const state = fakes(options);
  const tmp = mkdtempSync(join(tmpdir(), "voice-test-"));
  const service = await serve(env({ tmpDir: tmp }));
  try {
    await run(service, state);
  } finally {
    await service.close();
    state.restore();
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("a voiceover counts its characters and comes back with each word timed", async () => {
  await withService({}, async (service, state) => {
    const res = await service.speak("u-words", { text: "  Wait   for it ", voice: VOICE });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(Buffer.from(body.audio, "base64").toString(), "mp3");
    assert.deepEqual(body.words, [
      { text: "Wait", start: 0, end: 0.4 },
      { text: "for", start: 0.5, end: 0.8 },
      { text: "it", start: 0.9, end: 1.1 },
    ]);
    assert.equal(state.usage.get("u-words"), "Wait for it".length);
    assert.equal(body.left, CHARACTERS_A_MINUTE - "Wait for it".length);
  });
});

test("words longer than what's left are refused whole, say what's left, and count nothing", async () => {
  await withService({}, async (service, state) => {
    state.usage.set("u-short", CHARACTERS_A_MINUTE - 5);
    const res = await service.speak("u-short", { text: "Too many words", voice: VOICE });
    assert.equal(res.status, 402);
    const body = await res.json();
    assert.equal(body.code, "voice_short");
    assert.equal(body.left, 5);
    assert.equal(state.usage.get("u-short"), CHARACTERS_A_MINUTE - 5);
    assert.equal(state.spoken, 0);

    state.usage.set("u-short", CHARACTERS_A_MINUTE);
    const spent = await service.speak("u-short", { text: "Hi", voice: VOICE });
    assert.equal(spent.status, 402);
    assert.equal((await spent.json()).code, "voice_spent");
  });
});

test("characters ElevenLabs never spoke go back to the person", async () => {
  await withService({ status: (n) => (n === 1 ? 500 : 200) }, async (service, state) => {
    state.usage.set("u-back", CHARACTERS_A_MINUTE - 10);
    assert.equal((await service.speak("u-back", { text: "Ten chars!", voice: VOICE })).status, 502);
    // Counted in the database, given back in memory: the same ten characters still fit.
    assert.equal((await service.speak("u-back", { text: "Ten chars!", voice: VOICE })).status, 200);
    assert.equal((await service.speak("u-back", { text: "x", voice: VOICE })).status, 402);
  });
});

test("a burst sent at once can't each pass on the same old total", async () => {
  await withService({}, async (service, state) => {
    state.usage.set("u-burst", CHARACTERS_A_MINUTE - 100);
    const text = "a".repeat(60);
    const answers = await Promise.all([1, 2, 3].map(() => service.speak("u-burst", { text, voice: VOICE })));
    assert.deepEqual(answers.map((res) => res.status).sort(), [200, 402, 402]);
    assert.equal(state.usage.get("u-burst"), CHARACTERS_A_MINUTE - 40);
  });
});

test("a paid plan has its own minutes, and a free trial has five whatever the plan", async () => {
  await withService({ level: 2 }, async (service, state) => {
    state.usage.set("u-paid", 19 * CHARACTERS_A_MINUTE);
    assert.equal((await service.speak("u-paid", { text: "Still room", voice: VOICE })).status, 200);
  });
  await withService({ level: 4, trialUntil: new Date(Date.now() + 86_400_000).toISOString() }, async (service, state) => {
    state.usage.set("u-trial", 5 * CHARACTERS_A_MINUTE);
    const res = await service.speak("u-trial", { text: "Hi", voice: VOICE });
    assert.equal(res.status, 402);
    assert.equal((await res.json()).trial, true);
  });
});

test("an unknown voice, no words or too many are refused before anything is counted", async () => {
  await withService({}, async (service, state) => {
    assert.equal((await service.speak("u-bad", { text: "Hi", voice: "someone-else" })).status, 400);
    assert.equal((await service.speak("u-bad", { text: "   ", voice: VOICE })).status, 400);
    assert.equal((await service.speak("u-bad", { text: "a".repeat(1001), voice: VOICE })).status, 400);
    assert.equal(state.usage.get("u-bad"), undefined);
    assert.equal(state.spoken, 0);
  });
});

test("a signed-out request is refused", async () => {
  await withService({}, async (service) => {
    const res = await fetch((await service.speak("u", { text: "", voice: VOICE })).url, { method: "POST", body: "{}" });
    assert.equal(res.status, 401);
  });
});

test("a voice's sample is made once and kept, and only for the voices offered", async () => {
  await withService({}, async (service, state) => {
    for (let i = 0; i < 3; i++) {
      const res = await service.sample(`voice=${VOICE}&lang=nl`);
      assert.equal(res.status, 200);
      assert.equal(Buffer.from(await res.arrayBuffer()).toString(), "sample");
    }
    assert.equal(state.samples, 1);
    assert.equal((await service.sample("voice=someone-else")).status, 404);
  });
});

test("words follow the typed text's letters, and spaces only part them", () => {
  const characters = [..."Hi,  you"];
  const words = wordsOf({
    characters,
    character_start_times_seconds: characters.map((_, i) => i * 0.1),
    character_end_times_seconds: characters.map((_, i) => i * 0.1 + 0.05),
  });
  assert.deepEqual(words, [
    { text: "Hi,", start: 0, end: 0.25 },
    { text: "you", start: 0.5, end: 0.75 },
  ]);
  assert.deepEqual(wordsOf(undefined), []);
});
