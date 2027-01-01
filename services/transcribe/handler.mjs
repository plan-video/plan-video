// The ElevenLabs key stays on the server.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, openAsBlob } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { gameWords } from "./games.mjs";

const SCRIBE = "https://api.elevenlabs.io/v1/speech-to-text";
/** Hears clips once the month's ElevenLabs credits are spent. */
const WHISPER = "https://api.deepinfra.com/v1/openai/audio/transcriptions";
const WHISPER_MODEL = "openai/whisper-large-v3-turbo";
/** Credits held back, so clips already on their way still fit in the plan. */
const CREDITS_KEPT = 0.02;
const PLAN_CHECK_MS = 60_000;
/**
 * A scan hears a stream with Whisper, then ElevenLabs hears again only the stretches its clips are cut from,
 * for the captions people see. Each Whisper stretch comes with a receipt, good once for the same audio, so
 * that second hearing isn't counted twice and can't be had for audio no scan paid for.
 */
const RECEIPT_KEY = randomBytes(32);
const RECEIPT_MS = 2 * 3600_000;
const receiptsUsed = new Map();
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const STALL_MS = 30_000;
const SLOWEST_BYTES_PER_SECOND = 8 * 1024;

const PAUSE_SECONDS = 0.45;
/** Below this, Scribe gave the word under a 60% chance: the editor marks it to check. */
const UNSURE_LOGPROB = Math.log(0.6);
/** ElevenLabs takes 1,000. It charges about a fifth more for any, however many, and bills at least 20 seconds past 100. */
const MAX_KEYTERMS = 500;
const MAX_KEYTERM_CHARS = 50;
/** ElevenLabs refuses the whole clip over a keyterm with one of these, or with more than five words. */
const NOT_A_KEYTERM = /[<>{}[\]\\]|(?:\S+ ){5}/;
/** ISO 639-1 codes both Whisper and Scribe hear. Told nothing, Whisper can take an English gamer for Russian and write Russian. */
const LANGUAGES = new Set(
  "af am ar as az be bg bn bs ca cs cy da de el en es et fa fi fr gl gu ha he hi hr hu hy id is it ja ka kk km kn ko lb ln lo lt lv mi mk ml mn mr ms mt my ne nl no oc pa pl ps pt ro ru sd si sk sl sn so sq sr sv sw ta te tg th tl tr uk ur uz vi zh".split(" "),
);

const HOUR = 3600;
/** Hours of audio a month, by user_data.access_level; captionHours in apps/web/src/lib/plans.ts must match. A clip longer than what's left is refused. */
const MONTHLY_HOURS = { 1: 0.25, 2: 10, 3: 20, 4: 40 };
/** During a paid plan's free trial (user_data.trial_until), whatever the plan; TRIAL_CAPTION_HOURS in apps/web/src/lib/plans.ts must match. */
const TRIAL_HOURS = 1;
/**
 * Clip Studio's listening, kept apart from captions and marked `X-Caption-Use: scan` with SCAN_KEY by services/clips.
 * Before paying it's a lifetime meter: Free's one stream scan, then a free trial's 5 more, 36 minutes
 * each. On a paid plan it's monthly: 36 minutes for each of the plan's streams (user_data.streams, or SCANS_BY_LEVEL in
 * services/clips for a plan from before they were picked), and each bonus_scans.
 */
const SCAN_MINUTES = 36;
const FREE_SCAN_SECONDS = SCAN_MINUTES * 60;
const TRIAL_SCAN_SECONDS = (1 + 5) * SCAN_MINUTES * 60;
const MONTHLY_SCANS_BY_LEVEL = { 2: 30, 3: 100, 4: 200 };
const monthlyScanSeconds = (level, bonus = 0, streams = 0) => (((level === 2 && streams) || MONTHLY_SCANS_BY_LEVEL[Math.min(4, Math.trunc(level))]) + bonus) * SCAN_MINUTES * 60;
const allowanceFor = (level, trial = false) => Math.min((MONTHLY_HOURS[level] ?? MONTHLY_HOURS[level > 4 ? 4 : 1]) * HOUR, trial ? TRIAL_HOURS * HOUR : Infinity);

// Per person and server-wide. Each holds up to 100 MB of audio on disk while ElevenLabs
// works on it: 1.8 GB at most. ElevenLabs' Creator plan takes 20 at once.
const PERSON_SLOTS = 6;
const SERVER_SLOTS = 18;
const QUEUE_MAX = 40;
const HEADER_BYTES = 64 * 1024;
const WAV_HEADER_BYTES = 44;

const sessions = new Map();
const windows = new Map();
const counting = new Map();
// Seconds counted that ElevenLabs never transcribed (refused or unreachable) go back here:
// caption_usage only ever adds.
const unheard = new Map();

export class Refused extends Error {
  /** `details` ride along in the answer, so the editor can say it in the person's language. */
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.body = { ...details, error: message };
  }
}

class Slots {
  constructor(size) {
    this.size = size;
    this.busy = 0;
    this.waiting = [];
  }

  async take() {
    if (this.busy < this.size) {
      this.busy += 1;
      return;
    }
    if (this.waiting.length >= QUEUE_MAX) throw new Busy(503, "Captions are busy. Try again in a moment.");
    await new Promise((resolve) => this.waiting.push(resolve));
  }

  give() {
    const next = this.waiting.shift();
    if (next) next();
    else this.busy -= 1;
  }

  get idle() {
    return this.busy === 0 && this.waiting.length === 0;
  }
}

const server = new Slots(SERVER_SLOTS);
const people = new Map();

/** Clips waiting in a person's line, or with no one named, in the server's. */
export const queued = (userId) => (userId === undefined ? server.waiting.length : (people.get(userId)?.waiting.length ?? 0));

async function inTurn(userId, work) {
  let mine = people.get(userId);
  if (!mine) {
    mine = new Slots(PERSON_SLOTS);
    people.set(userId, mine);
  }
  try {
    await mine.take();
    try {
      await server.take();
      try {
        return await work();
      } finally {
        server.give();
      }
    } finally {
      mine.give();
    }
  } finally {
    if (mine.idle) people.delete(userId);
  }
}

/** The editor waits a few seconds and sends the clip again. */
class Busy extends Refused {}

export function limit(name, max, seconds, message = "Too many captions at once. Wait a few minutes and try again.") {
  const now = Date.now();
  const entry = windows.get(name);
  if (!entry || entry.reset <= now) {
    windows.set(name, { count: 1, reset: now + seconds * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > max) throw new Refused(429, message);
}

// OAuth-client tokens (Claude's connector, say) carry `client_id` and only work at /mcp.
function grantedToApp(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))?.client_id != null;
  } catch {
    return false;
  }
}

export async function supabaseCall(env, path, token, init = {}) {
  return fetch(`${env.supabaseUrl}${path}`, {
    ...init,
    headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(5000),
  });
}

export async function userFor(req, env) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096 || grantedToApp(token)) throw new Refused(401, "Sign in to generate captions.");

  const cached = sessions.get(token);
  if (cached && cached.until > Date.now()) return cached.user;

  const res = await supabaseCall(env, "/auth/v1/user", token);
  if (!res.ok) throw new Refused(401, "Sign in to generate captions.");
  const user = await res.json();
  if (typeof user?.id !== "string") throw new Refused(401, "Sign in to generate captions.");

  if (env.requireInvite) {
    const access = await supabaseCall(env, "/rest/v1/rpc/has_access", token, { method: "POST", body: "{}" });
    if (!access.ok || (await access.json()) !== true) throw new Refused(403, "This account hasn't been let in yet.");
  }

  const [level, trial, bonus, streams] = await Promise.all([levelOf(env, user.id, token), inTrial(env, user.id, token), streamsIn(env, user.id, token, "bonus_scans"), streamsIn(env, user.id, token, "streams")]);
  const known = { id: user.id, token, level, trial, bonus, streams };
  if (sessions.size > 5000) sessions.clear();
  sessions.set(token, { user: known, until: Date.now() + 60_000 });
  return known;
}

/** What services/clips listens for: Clip Studio's scans and the stretches it hears again, and VOD Studio's whole streams. */
const CLIPS_USES = new Set(["scan", "scan-words", "vod"]);

const PERSON = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The person a stream scan from services/clips is for. A queued scan runs after their sign-in has run out, so
 * clips names them with SCAN_KEY instead; such a request can only listen for a scan, never make captions.
 */
async function scanPersonFor(req, env) {
  const person = String(req.headers["x-scan-person"] ?? "");
  const use = req.headers["x-caption-use"];
  if (!fromClips(req, env) || !PERSON.test(person) || !CLIPS_USES.has(use)) throw new Refused(401, "Sign in to generate captions.");
  const cached = sessions.get(`scan:${person}`);
  if (cached && cached.until > Date.now()) return cached.user;
  const res = await supabaseCall(env, "/rest/v1/rpc/scan_person", env.supabaseAnonKey, { method: "POST", body: JSON.stringify({ key: env.scanKey, person }) }).catch(() => null);
  if (!res?.ok) throw new Refused(503, "Captions aren't available right now. Try again in a moment.");
  const row = await res.json().catch(() => null);
  if (!row) throw new Refused(401, "Sign in to generate captions.");
  if (env.requireInvite && row.has_access !== true) throw new Refused(403, "This account hasn't been let in yet.");
  const known = {
    id: person,
    token: null,
    vouched: true,
    level: Number(row.access_level) || 1,
    trial: Date.parse(row.trial_until ?? "") > Date.now(),
    bonus: whole(row.bonus_scans),
    streams: whole(row.streams),
  };
  if (sessions.size > 5000) sessions.clear();
  sessions.set(`scan:${person}`, { user: known, until: Date.now() + 60_000 });
  return known;
}

/** For the admin page: the ElevenLabs plan behind Auto-captions. Anyone not in public.admins is told the route doesn't exist. */
export async function handleUsage(req, res, env) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  // Before the admin check, so nobody can use the route to hammer the database or ElevenLabs.
  limit(`usage:${user.id}`, 30, 600);
  const admin = await supabaseCall(env, "/rest/v1/rpc/is_admin", user.token, { method: "POST", body: "{}" }).catch(() => null);
  if (!admin?.ok || (await admin.json().catch(() => false)) !== true) throw new Refused(404, "Unknown transcription route.");
  json(res, 200, await elevenLabsPlan(env));
}

const count = (value) => (Number.isFinite(Number(value)) && value !== null ? Number(value) : null);

/** Credits used and allowed this billing period, or `problem`: no-key, no-answer, no-permission or refused. */
export async function elevenLabsPlan(env) {
  if (!env.elevenLabsKey) return { problem: "no-key" };
  const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
    headers: { "xi-api-key": env.elevenLabsKey },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res) return { problem: "no-answer" };
  // A key limited to speech to text can't read its own subscription.
  if (res.status === 401 || res.status === 403) return { problem: "no-permission" };
  const plan = res.ok ? await res.json().catch(() => null) : null;
  if (!plan) return { problem: "refused", status: res.status };
  const reset = count(plan.next_character_count_reset_unix);
  return {
    tier: typeof plan.tier === "string" ? plan.tier.slice(0, 60) : null,
    status: typeof plan.status === "string" ? plan.status.slice(0, 60) : null,
    used: count(plan.character_count),
    limit: count(plan.character_limit),
    resetsAt: reset ? new Date(reset * 1000).toISOString() : null,
  };
}

/** An unreadable row counts as Free, so an outage never grants hours. */
async function levelOf(env, userId, token) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=access_level&id=eq.${userId}`, token).catch(() => null);
  if (!res?.ok) return 1;
  const [row] = await res.json().catch(() => []);
  return Number(row?.access_level) || 1;
}

// Read apart from the level, so a database without trial_until still gives the plan's hours.
async function inTrial(env, userId, token) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=trial_until&id=eq.${userId}`, token).catch(() => null);
  if (!res?.ok) return false;
  const [row] = await res.json().catch(() => []);
  return Date.parse(row?.trial_until ?? "") > Date.now();
}

const whole = (value) => Math.max(0, Math.trunc(Number(value) || 0));

/** One of user_data's counts of streams, read apart too, so a database without it still gives the plan's. */
async function streamsIn(env, userId, token, column) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=${column}&id=eq.${userId}`, token).catch(() => null);
  if (!res?.ok) return 0;
  const [row] = await res.json().catch(() => []);
  return whole(row?.[column]);
}

/** UTC, as caption_usage keys it. */
export function thisMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

/** What a request counts against: the month's captions, or stream listening for Clip Studio. */
const CAPTIONS = { table: "caption_usage", add: "add_caption_seconds", monthly: true };
const UNPAID_SCANS = { table: "trial_scan_seconds", add: "add_trial_scan_seconds", monthly: false };
const MONTHLY_SCANS = { table: "scan_usage", add: "add_scan_seconds", monthly: true };

const unheardKey = (user, meter) => `${user.id}:${meter.monthly ? thisMonth() : meter.table}`;

/** Refuses when the count can't be read, since every caption costs. */
async function usedSeconds(env, user, meter) {
  if (user.vouched) {
    const res = await supabaseCall(env, "/rest/v1/rpc/scan_seconds_used", env.supabaseAnonKey, { method: "POST", body: JSON.stringify({ key: env.scanKey, person: user.id, unpaid: meter === UNPAID_SCANS }) }).catch(() => null);
    const used = res?.ok ? Number(await res.json().catch(() => NaN)) : NaN;
    if (!Number.isFinite(used)) throw new Refused(503, "Captions aren't available right now. Try again in a moment.");
    return used - (unheard.get(unheardKey(user, meter)) ?? 0);
  }
  const month = meter.monthly ? `&month=eq.${thisMonth()}` : "";
  const res = await supabaseCall(env, `/rest/v1/${meter.table}?select=seconds&user_id=eq.${user.id}${month}`, user.token).catch(() => null);
  if (!res?.ok) throw new Refused(503, "Captions aren't available right now. Try again in a moment.");
  const [row] = await res.json().catch(() => []);
  return (Number(row?.seconds) || 0) - (unheard.get(unheardKey(user, meter)) ?? 0);
}

// One clip per person at a time, so checking what's left and counting a clip can't
// interleave: a burst of clips would otherwise all pass on the same old total.
export async function oneAtATime(userId, work) {
  const previous = counting.get(userId) ?? Promise.resolve();
  let release;
  const mine = new Promise((resolve) => (release = resolve));
  const tail = previous.then(() => mine);
  counting.set(userId, tail);
  await previous;
  try {
    return await work();
  } finally {
    release();
    if (counting.get(userId) === tail) counting.delete(userId);
  }
}

async function countSeconds(env, user, amount, meter) {
  const res = user.vouched
    ? await supabaseCall(env, "/rest/v1/rpc/add_scan_seconds_for", env.supabaseAnonKey, { method: "POST", body: JSON.stringify({ key: env.scanKey, person: user.id, amount, unpaid: meter === UNPAID_SCANS }) }).catch(() => null)
    : await supabaseCall(env, `/rest/v1/rpc/${meter.add}`, user.token, { method: "POST", body: JSON.stringify({ amount }) }).catch(() => null);
  const total = res?.ok ? Number(await res.json().catch(() => NaN)) : NaN;
  if (!Number.isFinite(total)) {
    console.error(`transcribe: couldn't count ${amount}s of captions for ${user.id} (${res?.status ?? "no answer"})`);
    throw new Refused(503, "Captions aren't available right now. Try again in a moment.");
  }
  return total - amount - (unheard.get(unheardKey(user, meter)) ?? 0);
}

function giveBack(user, amount, meter) {
  const key = unheardKey(user, meter);
  if (unheard.size > 5000) unheard.clear();
  unheard.set(key, (unheard.get(key) ?? 0) + amount);
}

function span(seconds, round) {
  const minutes = round(seconds / 60);
  if (minutes < 1) return "less than a minute";
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return `${round(minutes / 60)} hours`;
}

function hours(seconds) {
  if (seconds < HOUR) return `${Math.round(seconds / 60)} minutes`;
  const value = seconds / HOUR;
  return `${value} hour${value === 1 ? "" : "s"}`;
}

export function resetDay() {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return next.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

// The editor only sends 16-bit PCM mono, so anything else is refused rather than measured.
// `audio` can be the start of the file, with `total` its whole length in bytes.
// Billed by the file's size past a plain header: a decoder may hear any byte, wherever a chunk says it ends.
export function wavSeconds(audio, total = audio.length) {
  if (audio.length < WAV_HEADER_BYTES || audio.toString("ascii", 0, 4) !== "RIFF" || audio.toString("ascii", 8, 12) !== "WAVE") return null;
  let byteRate = 0;
  let offset = 12;
  while (offset + 8 <= audio.length) {
    const id = audio.toString("ascii", offset, offset + 4);
    const size = audio.readUInt32LE(offset + 4);
    const body = offset + 8;
    const end = body + size + (size % 2);
    if (id === "fmt ") {
      if (byteRate || size < 16 || body + 16 > audio.length) return null;
      const format = audio.readUInt16LE(body);
      const channels = audio.readUInt16LE(body + 2);
      const sampleRate = audio.readUInt32LE(body + 4);
      const bits = audio.readUInt16LE(body + 14);
      if (format !== 1 || channels !== 1 || bits !== 16 || sampleRate < 8000 || sampleRate > 192000) return null;
      byteRate = sampleRate * 2;
    } else if (id === "data") {
      if (!byteRate) return null;
      // A streamed WAV can leave the size at 0 or all ones. Any other must reach the end of the file.
      if (size !== 0 && end < total) return null;
      return (total - WAV_HEADER_BYTES) / byteRate;
    }
    offset = end;
  }
  return null;
}

export async function handleTranscribe(req, res, env) {
  if (req.method !== "POST") {
    json(res, 405, { error: "Use POST." });
    return;
  }
  if (!env.elevenLabsKey) {
    json(res, 503, { error: "Captions aren't set up on the server yet." });
    return;
  }

  const user = req.headers["x-scan-person"] ? await scanPersonFor(req, env) : await userFor(req, env);
  // A scene is sent once per audible clip, and once more as a mix if a clip can't be read. A stream scan
  // sends up to 36 stretches, or a long stream in 10-minute pieces when it listens for clip words.
  limit(`transcribe:${user.id}`, 240, 600);
  try {
    await inTurn(user.id, () => transcribe(req, res, env, user));
  } catch (error) {
    if (!(error instanceof Busy)) throw error;
    // Nothing was counted; `retryAfter` makes the editor resend on its own.
    json(res, 503, { error: error.message, retryAfter: 5 });
  }
}

/** Scans reach this service under the person's own sign-in, so only the key services/clips holds marks one. */
function fromClips(req, env) {
  const sent = Buffer.from(String(req.headers["x-scan-key"] ?? ""));
  const key = Buffer.from(env.scanKey ?? "");
  return key.length > 0 && sent.length === key.length && timingSafeEqual(sent, key);
}

async function transcribe(req, res, env, user) {
  const use = req.headers["x-caption-use"];
  if (CLIPS_USES.has(use) && !fromClips(req, env)) throw new Refused(403, "Only Clip Studio's stream scans listen this way.");
  if (use === "scan-words") return hearAgain(req, res, env, user);
  if (use === "vod") return hearStream(req, res, env);
  const unpaid = user.trial || !(user.level >= 2);
  const scanning = use === "scan";
  const meter = !scanning ? CAPTIONS : unpaid ? UNPAID_SCANS : MONTHLY_SCANS;
  const allowance =
    meter === UNPAID_SCANS ? (user.trial ? TRIAL_SCAN_SECONDS : FREE_SCAN_SECONDS) : meter === MONTHLY_SCANS ? monthlyScanSeconds(user.level, user.bonus, user.streams) : allowanceFor(user.level, user.trial);
  const spent = { code: meter === CAPTIONS ? "captions_spent" : "scans_spent", trial: user.trial, allowance };
  const refuseSpent = () => {
    if (meter === UNPAID_SCANS && user.trial) throw new Refused(402, `You've used the ${hours(allowance)} of stream listening in your free trial. Start your plan now to hear more.`, spent);
    if (meter === UNPAID_SCANS) throw new Refused(402, `You've used your free scan's ${hours(allowance)} of stream listening. Start a free trial to hear more.`, spent);
    if (meter === MONTHLY_SCANS) throw new Refused(402, `You've used this month's ${hours(allowance)} of stream listening. It comes back on ${resetDay()}.`, spent);
    if (user.trial) throw new Refused(402, `You've used the free trial's ${hours(allowance)} of captions. Your plan's full hours start when the trial ends.`, spent);
    throw new Refused(402, `You've used this month's ${hours(allowance)} of captions. They come back on ${resetDay()}.`, spent);
  };
  // Checked before the audio is read, so a spent allowance doesn't take an upload.
  if ((await usedSeconds(env, user, meter)) >= allowance) refuseSpent();

  // The audio waits on disk, not in memory: a few uploads at once would fill the server's.
  const dir = await mkdtemp(join(env.tmpDir || tmpdir(), "transcribe-"));
  try {
    const file = join(dir, "audio.wav");
    const size = await saveBody(req, file, MAX_AUDIO_BYTES);
    if (size === 0) {
      json(res, 400, { error: "There was no audio to transcribe." });
      return;
    }
    const seconds = wavSeconds(await readHead(file, HEADER_BYTES), size);
    if (seconds === null) {
      json(res, 415, { error: "Captions need the scene's audio as 16-bit mono WAV." });
      return;
    }

    // Counted by the file's length before ElevenLabs is asked, so it can't be heard for free.
    const amount = Math.min(7200, Math.max(1, Math.ceil(seconds)));
    await oneAtATime(user.id, async () => {
      const used = await usedSeconds(env, user, meter);
      if (used >= allowance || (meter !== CAPTIONS && used + amount > allowance)) refuseSpent();
      if (used + amount > allowance) {
        throw new Refused(
          402,
          `This clip is ${span(amount, Math.ceil)} long, and ${span(allowance - used, Math.floor)} of captions ${allowance - used < 60 ? "is" : "are"} left this month. Shorten it, or wait until ${resetDay()}.`,
          { code: "captions_short", trial: user.trial, allowance, clip: amount, left: allowance - used },
        );
      }
      // Another server on the same database could have counted a clip in between.
      if ((await countSeconds(env, user, amount, meter)) + amount > allowance) {
        giveBack(user, amount, meter);
        refuseSpent();
      }
    });

    const audio = await openAsBlob(file, { type: "audio/wav" });
    const hints = hintsOf(req);
    let heard = (scanning && env.whisperKey) || (env.whisperKey && (await creditsSpent(env))) ? null : await askScribe(env, audio, hints);
    if (!heard || (heard.quota && env.whisperKey)) {
      if (heard?.quota) markSpent(env);
      heard = await askWhisper(env, audio, hints);
    }
    if (heard.segments) {
      json(res, 200, heard.segments, scanning && heard.whisper ? { "X-Words-Receipt": receiptFor(user, await shaOf(file)) } : {});
      return;
    }
    giveBack(user, amount, meter);
    json(res, heard.status, { error: heard.error });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** A request the service calls malformed; with a language in it, likely one it doesn't take. */
const refusedLanguage = (language, status) => !!language && (status === 400 || status === 422);

/** `{ segments }`, `{ status, error }` to answer with, or `{ quota }` when the plan's credits ran out. */
async function askScribe(env, audio, hints) {
  let scribe;
  try {
    scribe = await fetch(SCRIBE, {
      method: "POST",
      headers: { "xi-api-key": env.elevenLabsKey },
      body: scribeForm(audio, hints),
      signal: AbortSignal.timeout(300_000),
    });
  } catch {
    return { status: 502, error: "Couldn't reach the transcription service. Try again in a moment." };
  }
  const payload = await scribe.json().catch(() => null);
  if (scribe.ok) {
    const segments = toTranscript(payload);
    const guess = payload?.language_code;
    if (segments.length || hints.language || hints.guessed || typeof guess !== "string" || !guess) return { segments };
    // Too unsure of the language, as with a few shouts over a game, Scribe writes nothing. Told its own guess, it writes them.
    const again = await askScribe(env, audio, { ...hints, language: guess, guessed: true });
    return again.segments ? again : { segments };
  }
  console.error(`transcribe: ElevenLabs answered ${scribe.status}: ${errorOf(payload) ?? "no detail"}`);
  if (refusedLanguage(hints.language, scribe.status)) return askScribe(env, audio, { ...hints, language: null });
  const quota = payload?.detail?.status === "quota_exceeded";
  // 401 from ElevenLabs is our key, not the user's sign-in.
  if (quota || scribe.status === 401 || scribe.status === 403) return { quota, status: 502, error: "Captions aren't available right now. Try again in a moment." };
  return { status: scribe.status, error: errorOf(payload) || `The transcription service refused the audio (${scribe.status}).` };
}

/** Takes no keyterms: DeepInfra's Whisper has only a prompt, and even three names in it make it write them over and over in place of the talk. */
async function askWhisper(env, audio, { language = null } = {}) {
  const form = new FormData();
  form.set("model", WHISPER_MODEL);
  if (language) form.set("language", language);
  form.set("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  form.set("file", audio, "audio.wav");
  let answer;
  try {
    answer = await fetch(WHISPER, { method: "POST", headers: { Authorization: `Bearer ${env.whisperKey}` }, body: form, signal: AbortSignal.timeout(300_000) });
  } catch {
    return { status: 502, error: "Couldn't reach the transcription service. Try again in a moment." };
  }
  const payload = await answer.json().catch(() => null);
  if (answer.ok && payload) return { segments: whisperTranscript(payload), whisper: true };
  console.error(`transcribe: DeepInfra answered ${answer.status}: ${errorOf(payload) ?? "no detail"}`);
  if (refusedLanguage(language, answer.status)) return askWhisper(env, audio);
  return { status: 502, error: "Captions aren't available right now. Try again in a moment." };
}

/** ElevenLabs on a stretch a scan heard with Whisper: uncounted, since the scan counted it. 409 when the month's credits are spent. */
/**
 * A piece of a whole stream VOD Studio listens to, by Whisper only. It's on no meter here: services/clips only
 * listens to a stream once it's counted against the month's VOD allowance (vod_usage).
 */
async function hearStream(req, res, env) {
  if (!env.whisperKey) {
    json(res, 503, { error: "VOD Studio's listening isn't set up on the server yet." });
    return;
  }
  const dir = await mkdtemp(join(env.tmpDir || tmpdir(), "transcribe-"));
  try {
    const file = join(dir, "audio.wav");
    const size = await saveBody(req, file, MAX_AUDIO_BYTES);
    if (wavSeconds(await readHead(file, HEADER_BYTES), size) === null) {
      json(res, 415, { error: "Captions need the scene's audio as 16-bit mono WAV." });
      return;
    }
    const heard = await askWhisper(env, await openAsBlob(file, { type: "audio/wav" }), hintsOf(req));
    if (heard.segments) json(res, 200, heard.segments);
    else json(res, heard.status, { error: heard.error });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function hearAgain(req, res, env, user) {
  const dir = await mkdtemp(join(env.tmpDir || tmpdir(), "transcribe-"));
  try {
    const file = join(dir, "audio.wav");
    const size = await saveBody(req, file, MAX_AUDIO_BYTES);
    if (wavSeconds(await readHead(file, HEADER_BYTES), size) === null) {
      json(res, 415, { error: "Captions need the scene's audio as 16-bit mono WAV." });
      return;
    }
    if (!takeReceipt(req.headers["x-words-receipt"], user, await shaOf(file))) throw new Refused(403, "Only a scan's own stretches are heard again.");
    if (await creditsSpent(env)) {
      json(res, 409, { error: "This month's ElevenLabs credits are spent." });
      return;
    }
    const heard = await askScribe(env, await openAsBlob(file, { type: "audio/wav" }), hintsOf(req));
    if (heard.quota) markSpent(env);
    if (heard.segments) json(res, 200, heard.segments);
    else json(res, heard.status, { error: heard.error });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const signed = (user, sha, until) => createHmac("sha256", RECEIPT_KEY).update(`${user.id}:${sha}:${until}`).digest("base64url");

function receiptFor(user, sha) {
  const until = Date.now() + RECEIPT_MS;
  return `${until}.${signed(user, sha, until)}`;
}

function takeReceipt(receipt, user, sha) {
  const now = Date.now();
  for (const [used, until] of receiptsUsed) if (until <= now) receiptsUsed.delete(used);
  const [until, mac] = typeof receipt === "string" ? receipt.split(".") : [];
  if (!(Number(until) > now) || !mac || receiptsUsed.has(receipt)) return false;
  const want = Buffer.from(signed(user, sha, Number(until)));
  const got = Buffer.from(mac);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false;
  receiptsUsed.set(receipt, Number(until));
  return true;
}

async function shaOf(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

const plans = new Map();

/** Whether the ElevenLabs plan is nearly out of this month's credits. A plan that can't be read isn't, until Scribe says so. */
async function creditsSpent(env) {
  const known = plans.get(env.elevenLabsKey);
  if (known && known.until > Date.now()) return known.spent;
  const plan = await elevenLabsPlan(env);
  const spent = plan.used !== null && plan.limit > 0 && plan.used >= plan.limit * (1 - CREDITS_KEPT);
  plans.set(env.elevenLabsKey, { spent, until: Date.now() + PLAN_CHECK_MS });
  return spent;
}

// Asked again after a while, since the credits come back on the plan's own day, not the 1st.
function markSpent(env) {
  plans.set(env.elevenLabsKey, { spent: true, until: Date.now() + 10 * PLAN_CHECK_MS });
}

const LOOPED_WORDS = 6;
const SOUND_TAG = /^[*([].*[*)\]]$/;
/** Lines Whisper makes up over silence or music. Dropped only when they're all a segment says. */
const STOCK_LINES = new Set(["thank you", "thank you so much", "thanks for watching", "thank you for watching", "you", "bye", "bye bye"]);
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, "").replace(/\s+/g, " ").trim();

/** Whisper's words in Scribe's shape: no speakers, no confidence. */
export function whisperTranscript(payload) {
  const segments = (Array.isArray(payload?.segments) ? payload.segments : []).filter((segment) => typeof segment?.start === "number" && typeof segment?.end === "number");
  const kept = [];
  let inTag = false;
  for (const word of Array.isArray(payload?.words) ? payload.words : []) {
    const text = typeof word?.word === "string" ? word.word.trim() : "";
    if (!text || typeof word.start !== "number" || typeof word.end !== "number") continue;
    // "*thud *" arrives as two words.
    const opens = /^[*([]/.test(text) && !SOUND_TAG.test(text);
    if (inTag || opens || SOUND_TAG.test(text)) {
      inTag = (inTag || opens) && !/[*)\]]$/.test(text);
      continue;
    }
    // A lone "-" marks a new voice.
    if (/[\p{L}\p{N}]/u.test(text)) kept.push({ text, start: word.start, end: Math.max(word.start, word.end) });
  }
  // A line Whisper loops on lands all at one instant; real speech moves on within a few words.
  const atOnce = new Map();
  for (const word of kept) atOnce.set(word.start, (atOnce.get(word.start) ?? 0) + 1);
  const words = kept.filter((word) => atOnce.get(word.start) < LOOPED_WORDS).sort((x, y) => x.start - y.start);
  const groups = [];
  for (const word of words) {
    const segment = segments.find((each) => word.start >= each.start && word.start < each.end);
    if (segment && segment.no_speech_prob > 0.6 && segment.avg_logprob < -1) continue;
    if (!groups.length || groups.at(-1).segment !== segment) groups.push({ segment, words: [] });
    groups.at(-1).words.push(word);
  }
  return toTranscript({
    words: groups.flatMap(({ words: group }) => {
      if (STOCK_LINES.has(plain(group.map((word) => word.text).join(" ")))) return [];
      const letters = group.map((word) => word.text).join("").replace(/[^\p{L}]/gu, "");
      const shouted = letters.length > 3 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
      return group.map((word) => ({ type: "word", ...word, text: shouted && word.text !== "I" ? word.text.toLowerCase() : word.text }));
    }),
  });
}

export function scribeForm(audio, { keyterms = [], language = null } = {}) {
  const form = new FormData();
  form.set("model_id", "scribe_v3");
  if (language) form.set("language_code", language);
  form.set("file", audio, "audio");
  form.set("timestamps_granularity", "word");
  // Captions show what was said. "(gunshots)" is not a word.
  form.set("tag_audio_events", "false");
  // Game sound, teammates and the creator are told apart, so the editor can drop a voice.
  form.set("diarize", "true");
  for (const term of keyterms) form.append("keyterms", term);
  return form;
}

export function toTranscript(payload) {
  const words = wordsOf(payload?.words);
  const segments = [];
  let current = [];
  const flush = () => {
    if (current.length === 0) return;
    segments.push({ text: current.map((word) => word.text).join(" "), words: current });
    current = [];
  };

  for (const word of words) {
    const previous = current[current.length - 1];
    if (previous && (word.start - previous.end > PAUSE_SECONDS || word.speaker !== previous.speaker)) flush();
    current.push(word);
    if (/[.!?]$/.test(word.text)) flush();
  }
  flush();
  return segments;
}

/** The spoken language a stream says it's in, such as Twitch's "en" or YouTube's "en-US", as a code both models know; null otherwise. */
function languageOf(header) {
  const code = typeof header === "string" ? header.trim().toLowerCase().split(/[-_]/)[0] : "";
  return LANGUAGES.has(code) ? code : null;
}

const hintsOf = (req) => ({ keyterms: keytermsOf(req.headers["x-caption-words"], req.headers["x-caption-about"]), language: languageOf(req.headers["x-caption-language"]) });

/** A header holding a URI-encoded JSON list; anything malformed is an empty one. */
function listOf(header) {
  if (typeof header !== "string" || header.length === 0 || header.length > 16_384) return [];
  try {
    const list = JSON.parse(decodeURIComponent(header));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * What to listen for: `words` the person fixed before, then those of the game the video is of. `about` is what says
 * which, the surest first: its category, its title, its file's name.
 */
export function keytermsOf(words, about) {
  const seen = new Set();
  const terms = [];
  for (const item of [...listOf(words), ...gameWords(listOf(about))]) {
    const term = typeof item === "string" ? item.replace(/\s+/g, " ").trim() : "";
    if (!term || term.length > MAX_KEYTERM_CHARS || NOT_A_KEYTERM.test(term) || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    terms.push(term);
    if (terms.length === MAX_KEYTERMS) break;
  }
  return terms;
}

function wordsOf(words) {
  return (Array.isArray(words) ? words : []).flatMap((word) => {
    const text = typeof word?.text === "string" ? word.text.trim() : "";
    if (word?.type !== "word" || !text || typeof word.start !== "number" || typeof word.end !== "number") return [];
    const speaker = typeof word.speaker_id === "string" ? word.speaker_id.slice(0, 40) : undefined;
    const unsure = typeof word.logprob === "number" && word.logprob < UNSURE_LOGPROB;
    return [{ text, start: word.start, end: word.end, ...(speaker ? { speaker } : {}), ...(unsure ? { unsure } : {}) }];
  });
}

function errorOf(payload) {
  const detail = payload?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((item) => item?.msg).filter(Boolean).join("; ") || undefined;
  return typeof detail?.message === "string" ? detail.message : undefined;
}

export async function saveBody(req, file, max) {
  let size = 0;
  const started = Date.now();
  let last = started;
  // A slot is held while this runs, so a sender has to keep sending. The floor is far under what speech audio needs.
  const watch = setInterval(() => {
    const at = Date.now();
    if (at - last >= STALL_MS || (at - started >= STALL_MS && size / ((at - started) / 1000) < SLOWEST_BYTES_PER_SECOND)) req.destroy(new Error("stalled"));
  }, 5000);
  watch.unref?.();
  const cap = new Transform({
    transform(chunk, _encoding, done) {
      size += chunk.length;
      last = Date.now();
      if (size > max) done(new Refused(413, "The scene audio is too large to transcribe."));
      else done(null, chunk);
    },
  });
  try {
    await pipeline(req, cap, createWriteStream(file));
  } catch (error) {
    req.destroy();
    if (error instanceof Refused) throw error;
    throw new Refused(400, "The audio didn't arrive in full. Try again.");
  } finally {
    clearInterval(watch);
  }
  return size;
}

async function readHead(file, bytes) {
  const handle = await open(file, "r");
  try {
    const head = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(head, 0, bytes, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export function json(res, status, body, headers = {}) {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(payload);
}
