// Voiceovers: typed words read aloud by an ElevenLabs voice, counted by the character.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Refused, json, limit, oneAtATime, resetDay, supabaseCall, thisMonth, userFor } from "./handler.mjs";

const TTS = "https://api.elevenlabs.io/v1/text-to-speech";
/** Half the credits of Eleven v4 a character, with word times. Not Flash v2.5: it garbles some voices (Charlie drones on). */
const MODEL = "eleven_v4_turbo";

/** The voices the editors offer; VOICES in apps/web/src/lib/voiceover.ts must match. */
export const VOICES = new Set([
  "TX3LPaxmHKxFdv7VOQHJ",
  "cgSgspJ2msm6clMCkdW9",
  "nPczCjzI2devNBz1zQrb",
  "FGY2WhTYpPnrIDTdsKH5",
  "IKne3meq5aSn9XLyUdCD",
  "EXAVITQu4vr4xnSDxMaL",
  "JBFqnCBsd6RMkjVDRZzb",
  "Xb7hH8MSUJpSbSDYk0k2",
]);

export const MOST_CHARACTERS = 1000;
const MOST_BODY_BYTES = 16 * 1024;
/** Speech runs about 900 characters a minute; plans are told minutes. */
export const CHARACTERS_A_MINUTE = 1000;
/** By user_data.access_level; voiceMinutes in apps/web/src/lib/voiceover.ts must match. */
const MONTHLY_MINUTES = { 1: 1, 2: 20, 3: 50, 4: 100 };
const TRIAL_MINUTES = 5;

export const voiceAllowance = (level, trial = false) =>
  (trial ? TRIAL_MINUTES : (MONTHLY_MINUTES[Math.min(4, Math.max(1, Math.trunc(level) || 1))] ?? MONTHLY_MINUTES[1])) * CHARACTERS_A_MINUTE;

// Characters counted that ElevenLabs never spoke go back here: voice_usage only ever adds.
const unspoken = new Map();
const unspokenKey = (user) => `${user.id}:${thisMonth()}`;

/** Refuses when the count can't be read, since every voice costs. */
async function usedCharacters(env, user) {
  const res = await supabaseCall(env, `/rest/v1/voice_usage?select=characters&user_id=eq.${user.id}&month=eq.${thisMonth()}`, user.token).catch(() => null);
  if (!res?.ok) throw new Refused(503, "Voiceovers aren't available right now. Try again in a moment.");
  const [row] = await res.json().catch(() => []);
  return (Number(row?.characters) || 0) - (unspoken.get(unspokenKey(user)) ?? 0);
}

async function countCharacters(env, user, amount) {
  const res = await supabaseCall(env, "/rest/v1/rpc/add_voice_characters", user.token, { method: "POST", body: JSON.stringify({ amount }) }).catch(() => null);
  const total = res?.ok ? Number(await res.json().catch(() => NaN)) : NaN;
  if (!Number.isFinite(total)) {
    console.error(`voice: couldn't count ${amount} characters for ${user.id} (${res?.status ?? "no answer"})`);
    throw new Refused(503, "Voiceovers aren't available right now. Try again in a moment.");
  }
  return total - amount - (unspoken.get(unspokenKey(user)) ?? 0);
}

function giveBack(user, amount) {
  const key = unspokenKey(user);
  if (unspoken.size > 5000) unspoken.clear();
  unspoken.set(key, (unspoken.get(key) ?? 0) + amount);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MOST_BODY_BYTES) throw new Refused(413, `Keep a voiceover under ${MOST_CHARACTERS.toLocaleString("en")} characters.`);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refused(400, "Send the words and the voice as JSON.");
  }
}

/** Words as the person typed them, each from its first letter to its last, in seconds. */
export function wordsOf(alignment) {
  const characters = Array.isArray(alignment?.characters) ? alignment.characters : [];
  const starts = alignment?.character_start_times_seconds ?? [];
  const ends = alignment?.character_end_times_seconds ?? [];
  const words = [];
  let current = null;
  characters.forEach((character, index) => {
    const start = Number(starts[index]);
    const end = Number(ends[index]);
    if (typeof character !== "string" || /\s/.test(character) || !Number.isFinite(start) || !Number.isFinite(end)) {
      if (current) words.push(current);
      current = null;
      return;
    }
    if (current) {
      current.text += character;
      current.end = end;
    } else current = { text: character, start, end };
  });
  if (current) words.push(current);
  return words.map((word) => ({ text: word.text, start: Math.round(word.start * 1000) / 1000, end: Math.round(Math.max(word.start, word.end) * 1000) / 1000 }));
}

export async function handleVoice(req, res, env) {
  if (req.method !== "POST") throw new Refused(405, "Use POST.");
  if (!env.voiceKey) throw new Refused(503, "Voiceovers aren't set up on the server yet.");

  const user = await userFor(req, env);
  limit(`voice:${user.id}`, 60, 600, "Too many voiceovers at once. Wait a few minutes and try again.");

  const body = await readJson(req);
  const text = typeof body?.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
  const voice = typeof body?.voice === "string" ? body.voice : "";
  if (!text) throw new Refused(400, "Type what the voice should say.");
  const amount = [...text].length;
  if (amount > MOST_CHARACTERS) throw new Refused(400, `Keep a voiceover under ${MOST_CHARACTERS.toLocaleString("en")} characters.`);
  if (!VOICES.has(voice)) throw new Refused(400, "Pick one of the voices.");

  const allowance = voiceAllowance(user.level, user.trial);
  const spent = { code: "voice_spent", trial: user.trial, allowance };
  const refuseSpent = () => {
    if (user.trial) throw new Refused(402, "You've used the free trial's voiceover. Your plan's full minutes start when the trial ends.", spent);
    throw new Refused(402, `You've used this month's voiceover. It comes back on ${resetDay()}.`, spent);
  };

  let before = 0;
  // One request per person at a time, so a burst can't each pass on the same old total.
  await oneAtATime(user.id, async () => {
    const used = await usedCharacters(env, user);
    before = used;
    if (used >= allowance) refuseSpent();
    if (used + amount > allowance) {
      throw new Refused(402, `That's ${amount} characters, and ${allowance - used} are left this month. Shorten it, or wait until ${resetDay()}.`, {
        code: "voice_short",
        trial: user.trial,
        allowance,
        text: amount,
        left: allowance - used,
      });
    }
    // Another server on the same database could have counted one in between.
    if ((await countCharacters(env, user, amount)) + amount > allowance) {
      giveBack(user, amount);
      refuseSpent();
    }
  });

  let spoken;
  try {
    spoken = await fetch(`${TTS}/${voice}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": env.voiceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: MODEL }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    giveBack(user, amount);
    throw new Refused(502, "Couldn't reach the voice service. Try again in a moment.");
  }
  const payload = await spoken.json().catch(() => null);
  const audio = typeof payload?.audio_base64 === "string" ? payload.audio_base64 : "";
  if (!spoken.ok || !audio) {
    giveBack(user, amount);
    console.error(`voice: ElevenLabs answered ${spoken.status}: ${typeof payload?.detail === "string" ? payload.detail : (payload?.detail?.message ?? "no audio")}`);
    throw new Refused(502, "Voiceovers aren't available right now. Try again in a moment.");
  }

  const words = wordsOf(payload.alignment);
  json(res, 200, { audio, words, seconds: words.at(-1)?.end ?? 0, left: Math.max(0, allowance - before - amount) });
}

/** One short line a voice says in the person's language, so it can be heard before any words are typed. */
const SAMPLE_LINES = {
  en: "Hi! This is how I'll sound in your videos.",
  de: "Hallo! So klinge ich in deinen Videos.",
  es: "¡Hola! Así sonaré en tus vídeos.",
  fr: "Salut ! Voilà ma voix dans tes vidéos.",
  it: "Ciao! Ecco come suonerò nei tuoi video.",
  ja: "こんにちは！あなたの動画では、こんな声になります。",
  ko: "안녕하세요! 영상에서는 이런 목소리로 들려요.",
  nl: "Hoi! Zo klink ik in je video's.",
  pl: "Cześć! Tak zabrzmi mój głos w twoich filmach.",
  "pt-BR": "Oi! É assim que eu vou soar nos seus vídeos.",
  tr: "Merhaba! Videolarında sesim böyle olacak.",
  "zh-CN": "你好！这就是我在你视频里的声音。",
};

// Every voice in every language is one file, made once and kept: a few dozen at most, so it's open to guests too.
const samples = new Map();

async function sample(env, voice, lang) {
  const file = join(env.tmpDir || tmpdir(), "plan-video-voice-samples", `${voice}-${lang}-${MODEL}.mp3`);
  const kept = await readFile(file).catch(() => null);
  if (kept?.length) return kept;
  const res = await fetch(`${TTS}/${voice}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": env.voiceKey, "Content-Type": "application/json" },
    body: JSON.stringify({ text: SAMPLE_LINES[lang], model_id: MODEL }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs answered ${res.status}`);
  const made = Buffer.from(await res.arrayBuffer());
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, made).catch(() => {});
  return made;
}

export async function handleVoiceSample(req, res, env) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  if (!env.voiceKey) throw new Refused(503, "Voiceovers aren't set up on the server yet.");
  const query = new URL(req.url ?? "", "http://localhost").searchParams;
  const voice = query.get("voice") ?? "";
  const lang = Object.hasOwn(SAMPLE_LINES, query.get("lang") ?? "") ? query.get("lang") : "en";
  if (!VOICES.has(voice)) throw new Refused(404, "Unknown voice.");

  const key = `${voice}-${lang}-${MODEL}`;
  let made = samples.get(key);
  if (!made) {
    made = sample(env, voice, lang);
    samples.set(key, made);
    // A failure is forgotten after a minute, so it's asked again then, not on every click.
    made.catch((error) => {
      console.error(`voice: couldn't make the ${key} sample: ${error.message}`);
      setTimeout(() => samples.delete(key), 60_000).unref?.();
    });
  }
  const audio = await made.catch(() => null);
  if (!audio) throw new Refused(502, "Couldn't play this voice right now. Try again in a moment.");
  res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length, "Cache-Control": "public, max-age=2592000", "X-Content-Type-Options": "nosniff" });
  res.end(audio);
}
