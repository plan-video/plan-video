// Finds the moments of a past Twitch, Kick or YouTube broadcast worth a short clip, and hands over just
// those stretches.
// The speech goes through /api/transcribe and the picking through /api/agent/moments, each under the
// person's own sign-in, so the caption allowance and the agent's spending caps count as they always do.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { BlockList, isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { measureLoudness, speechWav, usualLoudness, wavLoudness } from "./audio.mjs";
import { contactSheet } from "./frames.mjs";
import { joinSpans, keepSignals, keptSignals, unheard, voiceOf } from "./find.mjs";
import { findMultiKills, isValorant } from "./kills.mjs";
import { chatCommandsOf, clipWordsOf, findSaid, findTyped, markedWindows, MOST_MARKED, restOfStream } from "./said.mjs";
import { StreamError } from "./hls.mjs";
import { kickVideoId } from "./kick.mjs";
import { musicFromLink, parseMusicLink } from "./music.mjs";
import { inboxOf, knownInbox } from "./inboxes.mjs";
import { apart, chatSummary, pickWindows, reactionIn, reactions, slowChat, thinChat, usual, viewersCut, wholeSentences, withReaction } from "./signals.mjs";
import { withoutVoiceLines } from "./voice-lines.mjs";
import { quietSpeakers } from "./voices.mjs";
import { heatAlong, rankedWindows } from "./window-model.mjs";
import { Played, sendPlayed } from "./played.mjs";
import { lookUp, openSource, parseChannel, parseLink, readChannel, readStreamClips, sourceOfId, stretchChat, writeStretch } from "./sources.mjs";

const MIN_SECONDS = 60;
const MAX_SECONDS = 14 * 3600;
const WINDOWS = 36;
const TRANSCRIBE_AT_ONCE = 6;
/** Past the first ten, viewers clipped under one in ten of what a scan found. */
const MOMENTS = 10;
/** What the agent takes at once. */
const MOST_SENT = 40;
const MAX_CLIP_SECONDS = 120;
/** Heard around a multi-kill: what led up to it, and the reaction after. */
const KILLS_LEAD = 15;
const KILLS_TAIL = 12;
const KILLS_WINDOW = 60;
/** A multi-kill's clip starts this long before its first kill and ends this long after its last. */
const KILL_ROOM = 3;
/** Scans and finds running at once; more wait their turn. Each holds its broadcast's chat in memory. */
const SERVER_SCANS = 4;
const MOST_WAITING = 30;
/** Reading a whole broadcast's sound keeps a core busy for about a minute an 8-hour stream. */
const WHOLE_SOUND_AT_ONCE = 1;
/** Fewer viewer clips than this aren't enough to weigh clips by. */
const FEW_CLIPS = 3;
/** Transcribe's line was full: asked again after this, then twice as long. */
const BUSY_WAIT_MS = 2000;
const BUSY_TRIES = 5;
const RESULT_HOURS = 6;
/** Clips found while no page was open wait this long for one to collect them; the email about them links there. */
const UNSEEN_HOURS = 48;
const CHANNEL_MINUTES = 5;
/** Streams Free finds clips in, ever; the Free plan's clipScans in apps/web/src/lib/plans.ts must match. */
const FREE_SCANS = 1;
/** Streams a free trial finds clips in on top of Free's; TRIAL_CLIP_SCANS in apps/web/src/lib/plans.ts must match. */
const TRIAL_SCANS = 5;
/** What a scan before paying hears at most, so they fit SCAN_MINUTES in services/transcribe. */
const TRIAL_LISTEN_SECONDS = 36 * 60;
/** Streams each paid plan finds clips in a calendar month (UTC), by access level; clipScans in apps/web/src/lib/plans.ts must match. */
const SCANS_BY_LEVEL = { 2: 30, 3: 100, 4: 200 };

export class Refused extends Error {
  /** `details` ride along in the answer, so the dashboard can say it in the person's language. */
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.body = { ...details, error: message };
  }
}

const sessions = new Map();
/** Each person's one scan or find at a time, by its owner, so a stopped one's late finish frees no one else's. */
const scanning = new Map();
const results = new Map();
const channels = new Map();
const viewerClips = new Map();
const lookedUp = new Map();
const stretchChats = new Map();

/** Work that takes its turn, first come first served. */
export class Line {
  constructor(size, most = Infinity) {
    this.size = size;
    this.most = most;
    this.busy = 0;
    this.waiting = [];
  }

  /** Resolves on this one's turn; `onAhead` hears how many wait in front of it as the line moves. */
  async take(signal, onAhead) {
    if (this.busy < this.size && !this.waiting.length) {
      this.busy += 1;
      return;
    }
    if (this.waiting.length >= this.most) throw new Refused(503, "Lots of people are finding clips right now. Try again in a few minutes.");
    await new Promise((resolve, reject) => {
      const entry = { resolve, onAhead };
      const leave = () => {
        this.waiting.splice(this.waiting.indexOf(entry), 1);
        this.tell();
        reject(signal.reason ?? new Error("Stopped."));
      };
      entry.resolve = () => {
        signal?.removeEventListener("abort", leave);
        resolve();
      };
      this.waiting.push(entry);
      signal?.addEventListener("abort", leave, { once: true });
      onAhead?.(this.waiting.length - 1);
    });
  }

  give() {
    const next = this.waiting.shift();
    if (!next) {
      this.busy -= 1;
      return;
    }
    next.resolve();
    this.tell();
  }

  tell() {
    this.waiting.forEach((entry, index) => entry.onAhead?.(index));
  }
}

const scanLine = new Line(SERVER_SCANS, MOST_WAITING);
const wholeSoundLine = new Line(WHOLE_SOUND_AT_ONCE);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stopsWith = (signal, ms) => AbortSignal.any([signal, AbortSignal.timeout(ms)].filter(Boolean));

/** Counts by name in windows of time. Full, it lets go of ended windows, then the oldest, so a flood of new names resets no one else's. */
export class Limits {
  constructor(most = 10_000) {
    this.most = most;
    this.windows = new Map();
  }

  count(name, max, seconds, message) {
    const now = Date.now();
    const entry = this.windows.get(name);
    if (!entry || entry.reset <= now) {
      this.windows.delete(name);
      if (this.windows.size >= this.most) {
        for (const [old, { reset }] of this.windows) if (reset <= now) this.windows.delete(old);
        for (const old of this.windows.keys()) {
          if (this.windows.size < this.most) break;
          this.windows.delete(old);
        }
      }
      this.windows.set(name, { count: 1, reset: now + seconds * 1000 });
      return;
    }
    entry.count += 1;
    if (entry.count > max) throw new Refused(429, message);
  }
}

const people = new Limits();
/** Emotes are asked without a sign-in, so their counts are kept apart from people's. */
const addresses = new Limits();
const limit = (name, max, seconds, message) => people.count(name, max, seconds, message);

// OAuth-client tokens (Claude's connector, say) carry `client_id` and only work at /mcp.
function grantedToApp(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))?.client_id != null;
  } catch {
    return false;
  }
}

async function supabaseCall(env, path, token, init = {}) {
  return fetch(`${env.supabaseUrl}${path}`, {
    ...init,
    headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(5000),
  });
}

async function userFor(req, env) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096 || grantedToApp(token)) throw new Refused(401, "Sign in to find clips.");
  const cached = sessions.get(token);
  if (cached && cached.until > Date.now()) return cached.user;
  const res = await supabaseCall(env, "/auth/v1/user", token).catch(() => null);
  if (!res?.ok) throw new Refused(401, "Sign in to find clips.");
  const user = await res.json().catch(() => null);
  if (typeof user?.id !== "string") throw new Refused(401, "Sign in to find clips.");
  if (env.requireInvite) {
    const access = await supabaseCall(env, "/rest/v1/rpc/has_access", token, { method: "POST", body: "{}" }).catch(() => null);
    if (!access?.ok || (await access.json()) !== true) throw new Refused(403, "This account hasn't been let in yet.");
  }
  const known = { id: user.id, inbox: knownInbox(user) ? inboxOf(user.email) : null, token };
  if (sessions.size > 5000) sessions.clear();
  sessions.set(token, { user: known, until: Date.now() + 60_000 });
  return known;
}

function readJson(req, max = 8 * 1024) {
  return new Promise((resolve, reject) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > max) {
        reject(new Refused(413, "That's too long."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(text || "{}"));
      } catch {
        reject(new Refused(400, "Not JSON."));
      }
    });
    req.on("error", reject);
  });
}

/** A broadcast link's id as the browser keeps it (see sourceOfId); null for a channel's latest broadcast. */
function broadcastOf(link) {
  if (!link.vod) return null;
  if (link.source === "kick") return kickVideoId(link.channel, link.vod);
  return link.source === "twitch" ? link.vod : `yt:${link.vod}`;
}

/** UTC months, as clip_scans keys them. */
const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

function nextMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

/** The streams counted at `path` for the person, or a 503 when they can't be read. */
async function countedStreams(env, user, path) {
  const res = await supabaseCall(env, path, user.token).catch(() => null);
  if (!res?.ok) throw new Refused(503, "Finding clips isn't available right now. Try again in a moment.");
  return ((await res.json().catch(() => null)) ?? []).map((scanned) => scanned.stream);
}

/** user_data.bonus_scans, read apart so a database without it still gives the plan's streams. */
async function bonusScans(env, user) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=bonus_scans&id=eq.${user.id}`, user.token).catch(() => null);
  const [row] = res?.ok ? await res.json().catch(() => []) : [];
  return Math.max(0, Math.trunc(Number(row?.bonus_scans) || 0));
}

/**
 * Finding clips comes with Creator and up, in SCANS_BY_LEVEL streams a month, plus any bonus_scans. Before paying, Free finds
 * them in FREE_SCANS streams, only at a known inbox (inboxes.mjs) and for one account per inbox and per connection a week,
 * and a free trial in TRIAL_SCANS more. A stream already counted can be scanned
 * again. An unreadable row finds none, so an outage never grants scans. Returns how the stream is counted
 * once it's done: `unpaid` scans also hear less.
 */
async function mayScan(env, user, broadcast, req) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=access_level,trial_until&id=eq.${user.id}`, user.token).catch(() => null);
  const [row] = res?.ok ? await res.json().catch(() => []) : [];
  const level = Number(row?.access_level);
  if (!(level >= 1)) throw new Refused(402, "Finding clips comes with Creator and up.", { code: "clips_plan" });
  const inTrial = Date.parse(row.trial_until ?? "") > Date.now();
  if (level >= 2 && !inTrial) {
    const allowance = SCANS_BY_LEVEL[Math.min(4, Math.trunc(level))] + (await bonusScans(env, user));
    const streams = await countedStreams(env, user, `/rest/v1/clip_scans?select=stream&user_id=eq.${user.id}&month=eq.${thisMonth()}`);
    if (!streams.includes(broadcast) && streams.length >= allowance) {
      const resets = nextMonth();
      throw new Refused(402, `You've found clips in this month's ${allowance} streams. They come back on ${resets.slice(0, 10)}.`, { code: "clips_month_spent", allowance, resets });
    }
    return { count: "count_clip_scan", unpaid: false };
  }
  const streams = await countedStreams(env, user, `/rest/v1/trial_clip_scans?select=stream&user_id=eq.${user.id}`);
  const counter = { count: "count_trial_scan", unpaid: true };
  if (streams.includes(broadcast)) return counter;
  if (inTrial && streams.length >= FREE_SCANS + TRIAL_SCANS) {
    throw new Refused(402, `You've found clips in the ${TRIAL_SCANS} streams your free trial includes. Start your plan now to keep going.`, {
      code: "clips_trial_spent",
      allowance: TRIAL_SCANS,
      until: row.trial_until,
    });
  }
  if (!inTrial && streams.length >= FREE_SCANS) {
    throw new Refused(402, "You've used your free stream scan. Start a free trial to find clips in more streams.", { code: "clips_free_spent", allowance: TRIAL_SCANS });
  }
  if (!inTrial && !user.inbox) {
    throw new Refused(402, "Free stream scans need an address at a big provider like Gmail, Outlook, iCloud or Yahoo, or a Google Workspace sign-in. Start a free trial to find clips.", { code: "clips_free_email", allowance: TRIAL_SCANS });
  }
  if (!inTrial && !(await claimFree(env, user, `inbox:${createHash("sha256").update(user.inbox).digest("base64url")}`))) {
    throw new Refused(402, "You've used your free stream scan. Start a free trial to find clips in more streams.", { code: "clips_free_spent", allowance: TRIAL_SCANS });
  }
  const network = inTrial ? null : networkOf(req);
  if (network && !(await claimFree(env, user, network))) {
    throw new Refused(402, "Another account on this connection has had the free stream scan this week. Start a free trial to find clips.", { code: "clips_free_network", allowance: TRIAL_SCANS });
  }
  return counter;
}

/** Claims `address` (a connection, or an inbox's hash) for this account's free scan: false if another account had it this week. */
async function claimFree(env, user, address) {
  const res = await supabaseCall(env, "/rest/v1/rpc/claim_free_scan_network", user.token, { method: "POST", body: JSON.stringify({ key: env.scanKey, address }) }).catch(() => null);
  if (!res?.ok) throw new Refused(503, "Finding clips isn't available right now. Try again in a moment.");
  return (await res.json().catch(() => null)) === true;
}

const PRIVATE = new BlockList();
for (const [net, bits] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8], ["100.64.0.0", 10]]) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]]) PRIVATE.addSubnet(net, bits, "ipv6");

/**
 * The connection a request came from: the last X-Forwarded-For hop, the one Caddy appended, with IPv6 by its /64.
 * Null for a private address, which is a proxy in front of this service rather than a person.
 */
function networkOf(req) {
  const forwarded = String(req?.headers?.["x-forwarded-for"] ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  let ip = (forwarded.at(-1) ?? req?.socket?.remoteAddress ?? "").split("%")[0];
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) ip = ip.slice(7);
  const version = isIP(ip);
  if (!version || PRIVATE.check(ip, version === 6 ? "ipv6" : "ipv4")) return null;
  if (version === 4) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  return `${groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/**
 * Counted with clips' own key, so a sign-in that ran out during the scan can't leave it free. A database that
 * turns the count down (a wrong SCAN_KEY, say) keeps the scan back; one that's briefly away, or not yet given the
 * function (clips deployed first), doesn't cost the person it.
 */
async function countScan(env, user, counter, broadcast) {
  for (let tries = 1; ; tries++) {
    const res = await supabaseCall(env, `/rest/v1/rpc/${counter.count}`, env.supabaseAnonKey, { method: "POST", body: JSON.stringify({ key: env.scanKey, person: user.id, broadcast }) }).catch(() => null);
    if (res?.ok) return;
    if (res && res.status < 500 && res.status !== 404) {
      console.error(`clips: ${user.id}'s scan of ${broadcast} was refused counting (${res.status})`);
      throw new Refused(503, "Your scan couldn't be saved to your plan. Refresh the page and try again.");
    }
    if (tries >= 3 || res?.status === 404) {
      console.error(`clips: ${user.id}'s scan of ${broadcast} wasn't counted (${res?.status ?? "no answer"})`);
      return;
    }
  }
}

/** Headers for the services this one asks on the person's behalf: their sign-in and where they are. */
function onBehalf(req, user, type) {
  return {
    Authorization: `Bearer ${user.token}`,
    "Content-Type": type,
    ...(req.headers["x-forwarded-for"] ? { "X-Forwarded-For": String(req.headers["x-forwarded-for"]) } : {}),
  };
}

/** A finished scan's clips: the publisher emails them (clip_ready_emails), as the person's setting allows. */
async function noteFinished(env, user, { video, moments = [] }, pageOpen) {
  if (!moments.length) return;
  const body = {
    broadcast: video.id,
    stream_title: video.title ?? "",
    stream_channel: video.channel ?? "",
    clip_count: moments.length,
    best_titles: moments.slice(0, 3).flatMap((moment) => (typeof moment.title === "string" && moment.title.trim() ? [moment.title.trim()] : [])),
    page_open: pageOpen,
  };
  const res = await supabaseCall(env, "/rest/v1/rpc/note_clips_ready", user.token, { method: "POST", body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) console.error(`clips: ${user.id}'s clips of ${video.id} couldn't be noted for an email`);
}

async function errorOf(res) {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : `It answered ${res.status}.`;
}


/** Words the person fixed in captions before, for the transcription to listen for; the transcribe service checks them again. */
export function captionWordsOf(value) {
  return (Array.isArray(value) ? value : [])
    .flatMap((word) => (typeof word === "string" && word.trim() && word.length <= 50 ? [word.trim()] : []))
    .slice(0, 100);
}

/**
 * [start, end) of the broadcast through /api/transcribe, as the person: `{ words, quiet, loud }` timed from
 * `start`, `{ spent }` once their caption allowance has run out, or null when it couldn't be read. `quiet`
 * are the speakers well under the loudest voice, `loud` each second's loudness.
 */
async function hear(audio, start, end, { req, user, env, fetchImpl, signal, sound, captionWords = [], spoken = null, pause = wait, dir }) {
  try {
    const wav = await sound.speechWav(audio, start, end, { fetchImpl, ffmpeg: env.ffmpeg, signal });
    if (!wav) return { words: [], quiet: [] };
    // Scans have their own listening time, apart from captions.
    const res = await askTranscribe(wav, { "X-Caption-Use": "scan" }, { req, user, env, fetchImpl, signal, captionWords, spoken, pause });
    if (res.status === 402) return { spent: await errorOf(res) };
    if (res.ok) {
      const receipt = res.headers.get("x-words-receipt");
      const kept = receipt && dir ? join(dir, `heard-${start}-${end}.wav`) : null;
      if (kept) await writeFile(kept, wav);
      return { ...voicesOf(await res.json(), wav, start), loud: wavLoudness(wav), ...(kept ? { again: { file: kept, receipt } } : {}) };
    }
    console.warn(`clips: transcribing a stretch failed: ${await errorOf(res)}`);
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("clips: a stretch couldn't be read:", error?.message ?? error);
  }
  return null;
}

/** A stretch heard with Whisper, heard again by ElevenLabs on its receipt for the captions people see; null keeps Whisper's words. */
async function hearAgain({ file, receipt }, start, { req, user, env, fetchImpl, signal, captionWords = [], spoken = null, pause = wait }) {
  try {
    const wav = await readFile(file);
    const res = await askTranscribe(wav, { "X-Caption-Use": "scan-words", "X-Words-Receipt": receipt }, { req, user, env, fetchImpl, signal, captionWords, spoken, pause });
    if (res.ok) return voicesOf(await res.json(), wav, start);
    if (res.status !== 409) console.warn(`clips: hearing a stretch again failed: ${await errorOf(res)}`);
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("clips: a stretch couldn't be heard again:", error?.message ?? error);
  }
  return null;
}

/** `spoken` is the stream's own language, which the transcribe service checks before passing it on. */
async function askTranscribe(wav, use, { req, user, env, fetchImpl, signal, captionWords, spoken, pause }) {
  const headers = {
    ...onBehalf(req, user, "audio/wav"),
    ...use,
    ...(env.scanKey ? { "X-Scan-Key": env.scanKey } : {}),
    ...(captionWords.length ? { "X-Caption-Words": encodeURIComponent(JSON.stringify(captionWords)) } : {}),
    ...(spoken && /^[a-z]{2,3}([-_][a-z0-9]{2,8})?$/i.test(spoken) ? { "X-Caption-Language": spoken } : {}),
  };
  for (let tries = 1; ; tries++) {
    const res = await fetchImpl(env.transcribeUrl, { method: "POST", headers, body: wav, signal: stopsWith(signal, 300_000) });
    if (res.status !== 503 || tries >= BUSY_TRIES) return res;
    await pause(BUSY_WAIT_MS * 2 ** (tries - 1));
    if (signal?.aborted) throw signal.reason;
  }
}

/** `{ words, quiet }` from a transcript of a stretch starting at `start`. */
function voicesOf(segments, wav, start) {
  const words = (segments ?? []).flatMap((segment) => segment?.words ?? []);
  // Speaker ids are per request: the stretch's start makes them the broadcast's.
  const voice = (speaker) => `${Math.round(start)}.${String(speaker).replace(/^speaker_/, "").slice(0, 12)}`;
  return { words: words.map((word) => (word?.speaker ? { ...word, speaker: voice(word.speaker) } : word)), quiet: quietSpeakers(words, wav).map(voice) };
}

/** The first stretches that fit in `most` seconds. */
function withinSeconds(stretches, most) {
  let total = 0;
  return stretches.filter((stretch) => (total += stretch.end - stretch.start) <= most);
}

/** The window's words on the broadcast's timeline. */
const onTimeline = (words, from) => words.map((word) => ({ text: word.text, start: +(from + word.start).toFixed(3), end: +(from + word.end).toFixed(3), ...voiceOf(word) }));
/** Words of the broadcast's timeline inside the window, timed from its start. */
const inWindow = (timeline, window) =>
  timeline.filter((word) => word.start >= window.start && word.end <= window.end + 1).map((word) => ({ text: word.text, start: +(word.start - window.start).toFixed(3), end: +(word.end - window.start).toFixed(3), ...voiceOf(word) }));

/**
 * The scan itself. `say` sends one progress line. Returns the broadcast and its moments, best first:
 * each with its stretch of the broadcast, a score, a title, a caption and the words said in it.
 */
export async function scan(link, options) {
  const dir = await mkdtemp(join(options.env.tmpDir || tmpdir(), "scan-"));
  // Work the scan started on the side stops with it, however it ends.
  const over = new AbortController();
  try {
    return await scanIn(link, { ...options, dir, over: over.signal });
  } finally {
    over.abort();
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The broadcast's chat, viewers' clips and loudness, kept a while so a find or a scan of the same broadcast
 * doesn't read them again. Its whole sound is only read when chat is slow: a busy chat finds about as much
 * without it, and it is most of a scan's download and CPU. Then only the stretches heard get their loudness,
 * against the usual level from a few samples (`loudBase`).
 */
async function signalsOf(source, id, audio, seconds, { env, fetchImpl, signal, sound, progress = () => {} }) {
  const kept = keptSignals(id);
  if (kept?.seconds === seconds) return { signals: kept, read: "kept" };
  progress("chat", 0);
  const [clips, messages, loudBase] = await Promise.all([
    source.clips().catch(() => []),
    source.chat(seconds, signal, (share) => progress("chat", share)).catch(() => []),
    sound.usualLoudness(audio, seconds, { fetchImpl, ffmpeg: env.ffmpeg, signal }).catch(() => null),
  ]);
  let signals;
  if (slowChat(messages, seconds)) {
    await wholeSoundLine.take(signal);
    progress("loudness", 0);
    try {
      signals = { seconds, messages, clips, loud: await sound.measureLoudness(audio, { fetchImpl, ffmpeg: env.ffmpeg, signal, seconds, onShare: (share) => progress("loudness", share) }) };
    } finally {
      wholeSoundLine.give();
    }
  } else signals = { seconds, messages, clips, loud: new Array(seconds).fill(null), loudBase };
  // Chat cut short by a stop isn't kept for the next scan of this broadcast.
  signal?.throwIfAborted();
  keepSignals(id, signals);
  return { signals, read: signals.loudBase === undefined ? "whole sound" : "chat" };
}

/**
 * Says which part of listening a scan is on and how much of it is done, so the page can tell how long is left:
 * the sound's download (YouTube), chat, or the whole sound's loudness. At most about once a second per part.
 */
function listeningProgress(say) {
  let last = { part: "", share: 0, at: 0 };
  return (part, share) => {
    const now = Date.now();
    if (part === last.part && share < 1 && (now - last.at < 1000 || share - last.share < 0.01)) return;
    last = { part, share, at: now };
    say({ type: "step", step: "listening", part, share: Math.round(Math.min(1, Math.max(0, share)) * 1000) / 1000 });
  };
}

async function scanIn(link, { req, user, env, say, language, find = "both", range = null, again = false, clipWords = [], chatCommands, captionWords, trial = false, fetchImpl = fetch, signal, dir, over, sound = { measureLoudness, speechWav, usualLoudness }, open = openSource, pause = wait, sheetOf = contactSheet, multiKills = findMultiKills }) {
  const began = Date.now();
  const source = await open(link, { fetchImpl, env, dir, signal });
  const video = source.video;
  if (video.seconds < MIN_SECONDS) throw new Refused(422, "That broadcast is too short to clip.");
  if (video.seconds > MAX_SECONDS) throw new Refused(422, "That broadcast is longer than 14 hours. Pick a shorter one.");
  const valorant = isValorant(video);
  if (find === "highlights" && !valorant) throw new Refused(422, "Highlights are only found in Valorant streams for now.");
  // The part of the broadcast to look in, at least a minute of it.
  const from = Math.max(0, Math.min(range?.from ?? 0, video.seconds - MIN_SECONDS));
  const until = Math.max(from + MIN_SECONDS, Math.min(video.seconds, range?.to ?? video.seconds));
  say({ type: "video", video });

  // Valorant's killfeed is read for multi-kills while the scan listens.
  const killing = valorant && find !== "viral" ? readKills(video, { from, until, multiKills, dir, env, fetchImpl, signal: AbortSignal.any([signal, over].filter(Boolean)) }) : null;
  if (find === "highlights") {
    const runs = await killing.wait((share) => say({ type: "step", step: "kills", share }));
    signal?.throwIfAborted();
    if (!runs.length && !again) throw new Refused(422, "No multi-kills were found in that broadcast's killfeed.");
    const moments = [];
    withKills(moments, runs.map((run) => killWindowOf(run, video.seconds)), { seconds: video.seconds });
    for (const moment of moments) moment.heard = false;
    moments.sort((a, b) => b.score - a.score);
    if (moments.length && !video.storyboard && source.thumbs) {
      const frames = await source.thumbs(await source.audio(), moments.map((moment) => (moment.start + moment.end) / 2));
      frames.forEach((frame, index) => frame && (moments[index].thumb = frame));
    }
    console.log(`clips: found the highlights of ${((until - from) / 3600).toFixed(1)} h of ${link.source ?? "twitch"} in ${((Date.now() - began) / 1000).toFixed(1)} s`);
    return { video, moments, heard: { words: [], spans: [] } };
  }

  say({ type: "step", step: "listening" });
  const progress = listeningProgress(say);
  const audio = await source.audio((share) => progress("sound", share));
  const seconds = Math.min(video.seconds, Math.floor(audio.seconds ?? video.seconds));
  const { signals, read } = await signalsOf(source, video.id, audio, seconds, { env, fetchImpl, signal, sound, progress });
  const { messages, loud, clips } = signals;
  // A thin chat's "!clip" still asks for a clip; nothing else it says counts.
  const thin = thinChat(messages, seconds);
  const chat = thin ? [] : messages;
  const readAt = Date.now();

  const muted = new Uint8Array(seconds);
  for (const piece of audio.pieces ?? []) if (piece.muted) muted.fill(1, Math.floor(piece.start), Math.min(seconds, Math.ceil(piece.start + piece.duration)));
  const mostlyMuted = (window) => muted.subarray(window.start, window.end).reduce((a, b) => a + b, 0) > (window.end - window.start) / 2;
  const outside = [{ start: 0, end: from }, { start: until, end: seconds }].filter((span) => span.end > span.start);
  const skipped = (window) => mostlyMuted(window) || outside.some((span) => span.start < window.end && window.start < span.end);
  const typed = findTyped(messages, chatCommandsOf(chatCommands)).filter((hit) => hit.start >= from && hit.start < until);
  // Loudness not measured reads as none rather than as muted throughout, which the ranker never learned.
  const ranked = rankedWindows({ seconds, messages: chat, loud: signals.loudBase === undefined ? loud : [] });
  const hot = pickWindows(ranked, { seconds, count: WINDOWS, clips, muted: skipped });
  if (!hot.length && !typed.length) throw new Refused(422, "Nothing stood out in that broadcast.");
  // What chat asked for with "!clip" is heard first. Listening for clip words hears the whole stream anyway.
  const asked = clipWords.length ? [] : markedWindows(typed, seconds);
  const overlapsAsked = (window) => asked.some((other) => other.start < window.end && window.start < other.end);
  const found = hot.filter((window) => !overlapsAsked(window)).slice(0, Math.max(0, WINDOWS - asked.length));

  // Hottest first, so a nearly spent allowance still covers the best stretches. Listening for clip words
  // hears the rest of the stream after them, from the start.
  const rest = clipWords.length ? restOfStream(seconds, [...found, ...outside], { muted: mostlyMuted }) : [];
  const jobs = trial ? withinSeconds([...asked, ...found, ...rest], TRIAL_LISTEN_SECONDS) : [...asked, ...found, ...rest];
  const heard = new Array(jobs.length).fill(null);
  const receipts = new Array(jobs.length).fill(null);
  const finished = new Array(jobs.length).fill(false);
  const quiet = new Set();
  let spent = null;
  let done = 0;
  let next = 0;
  // Hearing the whole stream mixes minute-long stretches with ten-minute pieces, so its progress is in seconds heard.
  const lengths = jobs.map((job) => job.end - job.start);
  const of = Math.round(lengths.reduce((sum, length) => sum + length, 0));
  let heardFor = 0;
  const whole = () => (rest.length > 0 ? { whole: true, heard: Math.round(heardFor), of } : {});
  say({ type: "step", step: "transcribing", done, total: jobs.length, ...whole() });
  const worker = async () => {
    while (next < jobs.length && !spent && !signal?.aborted) {
      const index = next++;
      const window = jobs[index];
      const got = await hear(audio, window.start, window.end, { req, user, env, fetchImpl, signal, sound, captionWords, spoken: video.language, pause, dir });
      if (got?.spent) spent ??= got.spent;
      else if (got && !spent) {
        heard[index] = got.words;
        receipts[index] = got.again ?? null;
        for (const speaker of got.quiet) quiet.add(speaker);
        finished[index] = true;
      }
      (got?.loud ?? []).forEach((value, i) => {
        const s = window.start + i;
        if (s < seconds && loud[s] === null && !muted[s]) loud[s] = value;
      });
      heardFor += lengths[index];
      say({ type: "step", step: "transcribing", done: ++done, total: jobs.length, ...whole() });
    }
  };
  await Promise.all(Array.from({ length: TRANSCRIBE_AT_ONCE }, worker));
  signal?.throwIfAborted();

  // Multi-kills aren't listened for: one inside a stretch heard anyway gets its words, the rest are captioned when made.
  const runs = killing ? await killing.wait((share) => say({ type: "step", step: "kills", share })) : [];
  signal?.throwIfAborted();
  const killWindows = runs.map((run) => killWindowOf(run, seconds));
  const heardAt = Date.now();

  const timelineOf = () =>
    jobs
      .flatMap((job, index) => {
        const keep = job.keep ?? job;
        return onTimeline(heard[index] ?? [], job.start).filter((word) => word.start >= keep.start && word.start < keep.end);
      })
      .sort((a, b) => a.start - b.start);
  let timeline = timelineOf();
  const spans = joinSpans(jobs.flatMap((job, index) => (finished[index] ? [[(job.keep ?? job).start, (job.keep ?? job).end]] : [])), seconds);
  let marked = asked.map((window, index) => ({ window, words: heard[index], said: window.said })).filter((entry) => entry.words?.length);
  let listened;
  if (clipWords.length) {
    const hits = findSaid(timeline, clipWords);
    const asks = [...hits, ...typed].sort((a, b) => a.start - b.start);
    marked = markedWindows(asks, seconds).map((window) => ({ window, words: inWindow(timeline, window), said: window.said }));
    const missed = rest.find((piece) => !finished[jobs.indexOf(piece)]);
    listened = { words: clipWords, found: hits.length, until: missed ? Math.floor(missed.keep.start) : seconds };
  }
  const overlapsMarked = (window) => marked.some((entry) => entry.window.start < window.end && window.start < entry.window.end);
  const killed = killWindows
    .filter((window) => !overlapsMarked(window) && !unheard({ start: window.kills[0] - KILL_ROOM, end: window.kills.at(-1) + KILL_ROOM }, spans).length)
    .map((window) => ({ window, words: inWindow(timeline, window), kills: window.kills }))
    .filter((entry) => entry.words.length);
  const overlapsKills = (window) => killWindows.some((other) => other.start < window.end && window.start < other.end);
  const killsInside = (window) => killWindows.flatMap((other) => other.kills).filter((at) => at >= window.start && at <= window.end);
  // The model doesn't read Valorant's voice lines, so a loud stretch where only they talk isn't asked about.
  const spoken = (words) => (valorant ? withoutVoiceLines(words) : words);
  const sent = [
    ...marked.map((entry) => ({ ...entry, kills: killsInside(entry.window) })),
    ...killed,
    ...found
      .map((window, index) => ({ window, words: heard[asked.length + index] }))
      .filter((entry) => entry.words?.length && spoken(entry.words).length && !overlapsMarked(entry.window) && !overlapsKills(entry.window))
      .slice(0, Math.max(0, MOST_SENT - Math.min(marked.length, MOST_MARKED) - killed.length)),
  ];
  if (!sent.length && !runs.length) throw new Refused(spent ? 402 : 422, spent ?? "No speech was heard in the parts of the stream that stood out.");

  say({ type: "step", step: "picking" });
  // What happened on screen, for the model to see; a window whose frames can't be made goes without.
  const sheets = new Array(sent.length).fill(null);
  let nextSheet = 0;
  const sheetWorker = async () => {
    while (nextSheet < sent.length && !signal?.aborted) {
      const index = nextSheet++;
      const { window } = sent[index];
      sheets[index] = await sheetOf(video.id, window.start, window.end, { dir, env, fetchImpl, signal, remux: (chunks, out) => remux(chunks, out, env.ffmpeg, signal) }).catch(() => null);
    }
  };
  await Promise.all(Array.from({ length: TRANSCRIBE_AT_ONCE }, sheetWorker));
  signal?.throwIfAborted();
  const base = usual(signals);
  const body = {
    stream: { title: video.title, channel: video.channel, game: video.game },
    count: MOMENTS,
    language,
    mostViews: clips.length >= FEW_CLIPS ? Math.max(0, ...clips.map((clip) => clip.views ?? 0)) : 0,
    ...(thin ? { thinChat: true } : {}),
    windows: sent.map(({ window, words, said, kills }, index) => {
      const summary = chatSummary(chat, window.start, window.end);
      return {
        length: window.end - window.start,
        // A window asked for or holding kills goes with its voice lines when they're all it has.
        words: spoken(words).length ? spoken(words) : words,
        chat: summary.lines,
        chatTotal: summary.total,
        ...reactions(window, { messages: chat, loud, clips }, base),
        heat: thin ? [] : heatAlong(ranked, window),
        ...(said ? { said } : {}),
        ...(kills?.length ? { kills: kills.map((at) => +(at - window.start).toFixed(2)) } : {}),
        ...(sheets[index] ? { frames: sheets[index] } : {}),
      };
    }),
  };
  const askAgent = async (windows, count) => {
    const res = await fetchImpl(env.agentUrl, { method: "POST", headers: onBehalf(req, user, "application/json"), body: JSON.stringify({ ...body, count, windows }), signal: stopsWith(signal, 300_000) });
    if (!res.ok) throw new Refused(res.status === 429 ? 429 : 502, await errorOf(res));
    return (await res.json())?.moments ?? [];
  };
  const picked = sent.length ? await secondLook(await askAgent(body.windows, MOMENTS), sent, body.windows, { messages: chat, clips }, (windows) => askAgent(windows, windows.length)) : [];

  const moments = picked.flatMap((moment) => {
    const entry = sent[moment.window];
    if (!entry) return [];
    const words = onTimeline(entry.words, entry.window.start);
    const reacted = withReaction({ start: entry.window.start + moment.start, end: entry.window.start + moment.end }, entry.window, chat, clips);
    const { start, end } = wholeSentences(reacted, words, { from: entry.window.start, until: entry.window.end });
    // The whole stretch that was heard comes along, so the clip can be made longer or shorter and keep its captions.
    return [{
      start: +start.toFixed(2),
      end: +end.toFixed(2),
      score: moment.score,
      parts: moment.parts,
      marks: moment.marks,
      title: moment.title,
      caption: moment.caption,
      reason: moment.reason,
      ...asksOf(entry.said),
      window: { start: entry.window.start, end: entry.window.end },
      ...withQuiet(words, quiet),
    }];
  });
  withKills(moments, killWindows, { seconds, timeline, quiet });

  // The stretches the clips are cut from are heard again by ElevenLabs, whose words read better as captions.
  const better = jobs.flatMap((job, index) => (receipts[index] && moments.some((moment) => moment.window && job.start < moment.window.end && moment.window.start < job.end) ? [index] : []));
  let nextAgain = 0;
  const againWorker = async () => {
    while (nextAgain < better.length && !signal?.aborted) {
      const index = better[nextAgain++];
      const got = await hearAgain(receipts[index], jobs[index].start, { req, user, env, fetchImpl, signal, captionWords, spoken: video.language, pause });
      if (!got) continue;
      heard[index] = got.words;
      for (const speaker of got.quiet) quiet.add(speaker);
    }
  };
  await Promise.all(Array.from({ length: TRANSCRIBE_AT_ONCE }, againWorker));
  signal?.throwIfAborted();
  if (better.length) {
    timeline = timelineOf();
    for (const moment of moments) {
      if (!moment.window || !better.some((index) => jobs[index].start < moment.window.end && moment.window.start < jobs[index].end)) continue;
      delete moment.quiet;
      Object.assign(moment, withQuiet(timeline.filter((word) => word.start >= moment.window.start && word.end <= moment.window.end + 1), quiet));
    }
  }
  for (const moment of moments) if (moment.kills && unheard(moment, spans).length) moment.heard = false;
  // A second look can change a pick's score.
  moments.sort((a, b) => b.score - a.score);
  // Streams without a storyboard get a frame of each moment instead.
  if (!video.storyboard && source.thumbs && moments.length) {
    const frames = await source.thumbs(audio, moments.map((moment) => (moment.start + moment.end) / 2));
    frames.forEach((frame, index) => frame && (moments[index].thumb = frame));
  }
  const chatAsked = marked.filter((entry) => entry.said.some((ask) => ask.by === "chat")).length;
  const took = (from, to = Date.now()) => `${((to - from) / 1000).toFixed(1)} s`;
  console.log(
    `clips: scanned ${(seconds / 3600).toFixed(1)} h of ${link.source ?? "twitch"} in ${took(began)}: chat and sound ${took(began, readAt)} (${read}), ${jobs.length} stretches heard in ${took(readAt, heardAt)}, picked in ${took(heardAt)}`,
  );
  return { video, moments, heard: { words: tuples(timeline), spans, ...quietOf(timeline, quiet) }, ...(listened ? { listened } : {}), ...(chatAsked ? { chatAsked } : {}), ...(spent ? { note: spent } : {}) };
}

/** What a multi-kill scores on its own; the same as killScore in services/agent/moments.mjs, which never scores one found with the rest lower. */
export const killScore = (count) => Math.min(100, Math.max(0, 50 + 10 * (count - 3)));

/** The stretch heard and shown to the model around a multi-kill. */
function killWindowOf({ kills }, seconds) {
  const start = Math.max(0, Math.floor(kills[0] - KILLS_LEAD));
  return { start, end: Math.min(seconds, Math.max(start + KILLS_WINDOW, Math.ceil(kills.at(-1) + KILLS_TAIL))), kills };
}

/**
 * Starts reading the broadcast's killfeed for multi-kills. `wait` resolves to them, telling `onShare` how much
 * is done while it waits. A read that fails finds none: the rest of the scan doesn't need it.
 */
function readKills(video, { from, until, multiKills, dir, env, fetchImpl, signal }) {
  const began = Date.now();
  let share = 0;
  let settled = false;
  let tell = null;
  let told = { share: -1, at: 0 };
  const hear = (value) => {
    share = value;
    const now = Date.now();
    if (!tell || settled || (value < 1 && (now - told.at < 1000 || value - told.share < 0.01))) return;
    told = { share: value, at: now };
    tell(Math.round(Math.min(1, value) * 1000) / 1000);
  };
  const running = multiKills(video.id, until, { from, dir, env, fetchImpl, signal, remux: (chunks, out) => remux(chunks, out, env.ffmpeg, signal), onShare: hear })
    .then((runs) => {
      console.log(`clips: read the killfeed of ${((until - from) / 3600).toFixed(1)} h in ${((Date.now() - began) / 1000).toFixed(1)} s: ${runs.length} multi-kills`);
      return runs;
    })
    .catch((error) => {
      if (!signal.aborted) console.error("clips: the killfeed couldn't be read:", error?.message ?? error);
      return [];
    })
    .finally(() => (settled = true));
  return {
    wait(onShare) {
      tell = onShare;
      hear(share);
      return running;
    },
  };
}

/**
 * Every multi-kill becomes a clip holding all its kills, `kills` saying how many and `killTimes` when: the pick over it is stretched
 * to them, or, with no pick there, a clip of its own is cut around them, named as the game calls it.
 */
export function withKills(moments, killWindows, { seconds, timeline = [], quiet = new Set() }) {
  const wordsIn = (start, end) => withQuiet(timeline.filter((word) => word.start >= start && word.end <= end + 1), quiet);
  for (const window of killWindows) {
    const count = window.kills.length;
    const first = window.kills[0];
    const last = window.kills.at(-1);
    const killTimes = window.kills.map((at) => +at.toFixed(2));
    const start = Math.max(0, +(first - KILL_ROOM).toFixed(2));
    const end = Math.min(seconds, +(last + KILL_ROOM).toFixed(2));
    const moment = moments.find((each) => !each.kills && each.start < last && first < each.end);
    if (moment) {
      moment.start = Math.min(moment.start, start);
      moment.end = Math.max(end, Math.min(Math.max(moment.end, end), moment.start + MAX_CLIP_SECONDS));
      const around = { start: Math.min(moment.window?.start ?? moment.start, moment.start), end: Math.max(moment.window?.end ?? moment.end, moment.end) };
      Object.assign(moment, { window: around, ...wordsIn(around.start, around.end), kills: count, killTimes });
      continue;
    }
    const name = count >= 5 ? "ACE" : `${count}K`;
    moments.push({
      start,
      // A fast multi-kill still gets the reaction after it.
      end: Math.min(seconds, Math.max(end, start + 15)),
      score: killScore(count),
      title: name,
      caption: name,
      reason: "",
      window: { start: window.start, end: window.end },
      ...wordsIn(window.start, window.end),
      kills: count,
      killTimes,
    });
  }
}

/**
 * Picks cut well apart from chat's loudest reaction in their window, asked about again with the reaction
 * pointed out: chat finds the moment more often than the model does, and joining the two makes a muddled
 * clip. A new pick replaces the old only when it holds the reaction; if asking fails, the picks stay.
 */
export async function secondLook(picked, sent, windows, { messages, clips = [] }, ask) {
  const again = picked.flatMap((moment, index) => {
    const window = sent[moment.window]?.window;
    if (!window) return [];
    const clip = { start: window.start + moment.start, end: window.start + moment.end };
    const reaction = reactionIn(window, messages);
    return reaction && apart(clip, reaction) && !viewersCut(clip, clips) ? [{ index, window, reaction }] : [];
  });
  if (!again.length) return picked;
  let answers;
  try {
    answers = await ask(again.map(({ index, window, reaction }) => ({ ...windows[picked[index].window], focus: { start: reaction.start - window.start, end: reaction.end - window.start } })));
  } catch (error) {
    console.error("clips: a second look failed:", error.message);
    return picked;
  }
  const out = [...picked];
  for (const answer of answers) {
    const asked = again[answer.window];
    if (!asked || apart({ start: asked.window.start + answer.start, end: asked.window.start + answer.end }, asked.reaction)) continue;
    out[asked.index] = { ...answer, window: picked[asked.index].window };
  }
  return out;
}

/** Who asked for a moment: the clip word the streamer said, and the command chat typed and how often. */
function asksOf(said = []) {
  const spoken = said.find((ask) => ask.by !== "chat");
  const chat = said.filter((ask) => ask.by === "chat");
  const typed = chat.reduce((sum, ask) => sum + ask.count, 0);
  return { ...(spoken ? { said: spoken.phrase } : {}), ...(typed ? { typed, command: chat[0].command } : {}) };
}

/** Words as [text, start, end, speaker?, unsure?], about a third the size on the wire. */
const tuples = (words) =>
  words.map((word) => {
    const tuple = [word.text, word.start, word.end];
    if (word.speaker || word.unsure) tuple.push(word.speaker ?? "");
    if (word.unsure) tuple.push(1);
    return tuple;
  });

/** The quiet speakers among `words`, for the browser to leave out of captions at first. */
function quietOf(words, quiet) {
  const said = [...new Set(words.flatMap((word) => (word.speaker && quiet.has(word.speaker) ? [word.speaker] : [])))];
  return said.length ? { quiet: said } : {};
}

const withQuiet = (words, quiet) => ({ words, ...quietOf(words, quiet) });

/** Waits for a free spot among the scans, telling the person how many are ahead. */
async function waitTurn(signal, say) {
  const since = Date.now();
  let waited = false;
  await scanLine.take(signal, (ahead) => {
    waited = true;
    say({ type: "step", step: "waiting", ahead });
  });
  if (waited) console.log(`clips: waited ${((Date.now() - since) / 1000).toFixed(1)} s for a free spot`);
}

function ndjson(res) {
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Accel-Buffering": "no" });
  return (line) => {
    if (!res.writableEnded) res.write(`${JSON.stringify(line)}\n`);
  };
}

/**
 * Starts a scan of the broadcast linked, or joins the person's scan of it already under way, as ndjson
 * progress lines. A scan carries on when the page closes: GET says what the person's scan is, so a page
 * opened later can join it or collect what it found, and DELETE stops it.
 */
export async function handleScan(req, res, env, fetchImpl = fetch, { sound, pause } = {}) {
  if (req.method === "GET") return currentScan(req, res, env);
  if (req.method === "DELETE") return stopScan(req, res, env);
  if (req.method !== "POST") throw new Refused(405, "Use POST.");
  const user = await userFor(req, env);
  const body = await readJson(req);
  const link = parseLink(body?.link);
  if (!link) throw new Refused(400, "Paste the link to a past broadcast on Twitch, Kick or YouTube, or a channel's link for its latest one.");

  const clipWords = clipWordsOf(body.clipWords);
  const chatCommands = chatCommandsOf(body.chatCommands);
  const find = FINDS.includes(body.find) ? body.find : "both";
  const range = body.range == null ? null : rangeOf(body.range);
  if (body.range != null && !range) throw new Refused(400, "Pick at least a minute of the stream to look in.");
  const key = `${user.id}:${link.source}:${link.vod ?? link.channel}:${clipWords.join("|")}:${chatCommands.join(" ")}:${find}:${range ? `${range.from}-${range.to}` : ""}`;
  const job = jobs.get(user.id);
  if (job?.key === key && (!job.done || body.again !== true)) {
    follow(job, user, res);
    return;
  }
  const kept = results.get(key);
  if (kept && kept.until > Date.now() && body.again !== true) {
    const say = ndjson(res);
    say({ type: "video", video: kept.result.video });
    say({ type: "done", ...kept.result });
    res.end();
    return;
  }

  if (scanning.has(user.id)) throw new Refused(409, "You're already finding clips in a stream. Wait for it to finish.");
  // Held while the plan is checked: scans are only counted once they finish, so two checked at once would both pass.
  const checking = {};
  scanning.set(user.id, checking);
  let counter;
  try {
    counter = await mayScan(env, user, broadcastOf(link), req);
    limit(`scan:${user.id}`, 12, 3600, "That's a lot of streams for one hour. Try again later.");
  } catch (error) {
    if (scanning.get(user.id) === checking) scanning.delete(user.id);
    throw error;
  }
  const started = startScan(user, key, { link: String(body.link).slice(0, 500), clipWords, chatCommands, find, ...(range ? { range } : {}) }, (say, signal) =>
    scan(link, { req, user, env, say, language: body.language, find, range, again: body.again === true, clipWords, chatCommands, captionWords: captionWordsOf(body.captionWords), trial: counter.unpaid, fetchImpl, signal, ...(sound ? { sound } : {}), ...(pause ? { pause } : {}) }).then(async (result) => {
      await countScan(env, user, counter, result.video.id);
      return result;
    }),
    { finished: (result, pageOpen) => noteFinished(env, user, result, pageOpen) },
  );
  follow(started, user, res);
}

/** What a scan finds: viral moments, the streamer's multi-kills (highlights), or both. */
const FINDS = ["both", "viral", "highlights"];

/** The part of a broadcast to look in, `{ from, to }` in whole seconds, or null when it isn't one. */
export function rangeOf(value) {
  const from = Math.floor(Number(value?.from));
  const to = Math.ceil(Number(value?.to));
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to - from < MIN_SECONDS) return null;
  return { from, to: Math.min(to, MAX_SECONDS) };
}

/** Each person's scan, running, or finished and not yet seen by a page. */
const jobs = new Map();

/** Clips nobody came back for leave memory once they expire, not only when their person next asks. */
export function sweepScans(at = Date.now()) {
  for (const [id, job] of jobs) if (job.done && job.until <= at) jobs.delete(id);
  for (const [key, kept] of results) if (kept.until <= at) results.delete(key);
}
setInterval(sweepScans, 3600_000).unref();

/** `finished(result, pageOpen)` runs when the scan finishes, saying whether a page saw it. */
function startScan(user, key, request, run, { finished } = {}) {
  const job = { key, request, video: null, step: null, end: null, done: false, seen: false, until: 0, listeners: new Set(), abort: new AbortController() };
  const say = (line) => {
    if (line.type === "video") job.video = line.video;
    else if (line.type === "step") job.step = line;
    else job.end = line;
    for (const send of job.listeners) send(line);
  };
  jobs.set(user.id, job);
  scanning.set(user.id, job);
  void (async () => {
    let turn = false;
    try {
      await waitTurn(job.abort.signal, say);
      turn = true;
      const result = await run(say, job.abort.signal);
      job.abort.signal.throwIfAborted();
      if (results.size > 200) results.clear();
      results.set(key, { result, until: Date.now() + RESULT_HOURS * 3600_000 });
      say({ type: "done", ...result });
      void finished?.(result, job.seen);
    } catch (error) {
      if (!job.abort.signal.aborted) {
        const known = error instanceof Refused || error instanceof StreamError;
        if (!known) console.error("clips:", error);
        say({ type: "error", status: known ? error.status : 500, error: known ? error.message : "Something went wrong finding clips. Try again." });
      }
    } finally {
      if (turn) scanLine.give();
      if (scanning.get(user.id) === job) scanning.delete(user.id);
      job.done = true;
      job.until = Date.now() + UNSEEN_HOURS * 3600_000;
      if ((job.seen || job.abort.signal.aborted) && jobs.get(user.id) === job) jobs.delete(user.id);
    }
  })();
  return job;
}

/** Sends the scan's progress so far, then each line as it comes, until it ends or the page leaves. */
function follow(job, user, res) {
  const say = ndjson(res);
  if (job.video) say({ type: "video", video: job.video });
  const finish = (line) => {
    say(line);
    job.seen = true;
    if (job.done && jobs.get(user.id) === job) jobs.delete(user.id);
    res.end();
  };
  if (job.end) {
    finish(job.end);
    return;
  }
  if (job.step) say(job.step);
  const send = (line) => (line.type === "video" || line.type === "step" ? say(line) : finish(line));
  job.listeners.add(send);
  res.on("close", () => job.listeners.delete(send));
}

/** The person's scan, for a page to join or collect: what was asked, and whether it's finished. */
async function currentScan(req, res, env) {
  const user = await userFor(req, env);
  const job = jobs.get(user.id);
  if (job?.done && job.until <= Date.now()) jobs.delete(user.id);
  const now = jobs.get(user.id);
  json(res, 200, { scan: now ? { ...now.request, done: now.done, ...(now.video ? { video: now.video } : {}) } : null });
}

async function stopScan(req, res, env) {
  const user = await userFor(req, env);
  const job = jobs.get(user.id);
  if (job && !job.done) {
    job.abort.abort(new Error("Stopped."));
    if (scanning.get(user.id) === job) scanning.delete(user.id);
    for (const send of job.listeners) send({ type: "error", status: 409, error: "Finding clips was stopped." });
  }
  if (job) jobs.delete(user.id);
  json(res, 200, { stopped: Boolean(job) });
}

/**
 * A channel's name and picture, its latest past broadcasts and its viewers' clips of the last month:
 * `?source=twitch&name=lirik`, or the channel's link as `name`.
 */
export async function handleChannel(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const query = new URL(req.url, "http://clips").searchParams;
  const channel = parseChannel(query.get("source"), query.get("name"));
  if (!channel) throw new Refused(400, "Enter a channel's name, or paste its link.");
  const key = `${channel.source}:${channel.login.toLowerCase()}`;
  const kept = channels.get(key);
  if (kept && kept.until > Date.now()) {
    json(res, 200, kept.listing);
    return;
  }
  limit(`channel:${user.id}`, 120, 3600, "That's a lot of channels for one hour. Try again later.");
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  try {
    const listing = await readChannel(channel, { fetchImpl, env, signal: abort.signal });
    if (channels.size > 2000) channels.clear();
    channels.set(key, { listing, until: Date.now() + CHANNEL_MINUTES * 60_000 });
    json(res, 200, listing);
  } finally {
    res.off("close", stop);
  }
}

/** The broadcast a link names, before finding clips in it: `?link=`. */
export async function handleStream(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const link = parseLink(new URL(req.url, "http://clips").searchParams.get("link") ?? "");
  if (!link) throw new Refused(400, "Paste the link to a past broadcast on Twitch, Kick or YouTube, or a channel's link for its latest one.");
  const key = `${link.source}:${link.vod ?? link.channel}`;
  const kept = lookedUp.get(key);
  if (kept && kept.until > Date.now()) {
    json(res, 200, { video: kept.video });
    return;
  }
  limit(`stream:${user.id}`, 240, 3600, "That's a lot of streams for one hour. Try again later.");
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  try {
    const video = await lookUp(link, { fetchImpl, env, signal: abort.signal });
    if (lookedUp.size > 2000) lookedUp.clear();
    lookedUp.set(key, { video, until: Date.now() + CHANNEL_MINUTES * 60_000 });
    json(res, 200, { video });
  } finally {
    res.off("close", stop);
  }
}

/** Music links read at once; more wait their turn. */
const musicLine = new Line(3, 20);

/** `?link=` a YouTube or SoundCloud link: its sound as an M4A, its title in `X-Music-Title`. */
export async function handleMusic(req, res, env, { read = musicFromLink } = {}) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const link = parseMusicLink(new URL(req.url, "http://clips").searchParams.get("link") ?? "");
  if (!link) throw new Refused(400, "Paste a link to a song or video on YouTube or SoundCloud.");
  limit(`music:${user.id}`, 30, 3600, "That's a lot of music for one hour. Try again later.");
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  const dir = await mkdtemp(join(env.tmpDir || tmpdir(), "music-"));
  try {
    await musicLine.take(abort.signal);
    let found;
    try {
      found = await read(link, dir, env, abort.signal);
    } finally {
      musicLine.give();
    }
    const { size } = await stat(found.path);
    res.writeHead(200, {
      "Content-Type": "audio/mp4",
      "Content-Length": size,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Music-Title": encodeURIComponent(found.title),
      "Access-Control-Expose-Headers": "X-Music-Title",
    });
    await new Promise((resolve, reject) => createReadStream(found.path).on("error", reject).on("end", resolve).pipe(res));
  } finally {
    res.off("close", stop);
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Viewers' clips of a broadcast: `?vod=` and the id Stream Clipper keeps it by. */
export async function handleViewers(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const vod = new URL(req.url, "http://clips").searchParams.get("vod") ?? "";
  if (!sourceOfId(vod)?.vod) throw new Refused(400, "That isn't a broadcast.");
  const kept = viewerClips.get(vod);
  if (kept && kept.until > Date.now()) {
    json(res, 200, { clips: kept.clips });
    return;
  }
  limit(`viewers:${user.id}`, 240, 3600, "That's a lot of streams for one hour. Try again later.");
  const clips = await readStreamClips(vod, { fetchImpl, env });
  if (viewerClips.size > 2000) viewerClips.clear();
  viewerClips.set(vod, { clips, until: Date.now() + CHANNEL_MINUTES * 60_000 });
  json(res, 200, { clips });
}

/** How far past a clip's own ends the page may read chat, so a clip trimmed a little wider still has its messages. */
const CHAT_MARGIN = 30;

/** `?vod=&start=&end=`: every chat message of that stretch of the broadcast, with who wrote it, as `{ messages }`. */
export async function handleChat(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const query = new URL(req.url, "http://clips").searchParams;
  const vod = query.get("vod") ?? "";
  const start = Number(query.get("start"));
  const end = Number(query.get("end"));
  if (!sourceOfId(vod)?.vod || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Refused(400, "That stretch of the broadcast can't be read.");
  if (end - start > MAX_CLIP_SECONDS + 2 * CHAT_MARGIN) throw new Refused(400, "A clip can be at most two minutes.");
  const key = `${vod}:${Math.floor(start)}:${Math.ceil(end)}`;
  const kept = stretchChats.get(key);
  if (kept && kept.until > Date.now()) {
    json(res, 200, { messages: kept.messages });
    return;
  }
  limit(`chat:${user.id}`, 240, 3600, "That's a lot of chat for one hour. Try again later.");
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  try {
    const messages = await stretchChat(vod, Math.floor(start), Math.ceil(end), { fetchImpl, env, signal: abort.signal });
    if (stretchChats.size > 500) stretchChats.clear();
    stretchChats.set(key, { messages, until: Date.now() + CHANNEL_MINUTES * 60_000 });
    json(res, 200, { messages });
  } finally {
    res.off("close", stop);
  }
}

const kickEmotes = new Map();

/** A picture's type from its first bytes: Kick sends its emotes as any old file. */
export function pictureType(bytes) {
  const at = (offset, text) => bytes.subarray(offset, offset + text.length).toString("latin1") === text;
  if (at(0, "\x89PNG")) return "image/png";
  if (at(0, "GIF8")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  return null;
}

/**
 * `?kick=` an emote's number: its picture, from plan.video's own address so the page can draw it into a clip.
 * Asked by an <img>, so without a sign-in; it only ever reads Kick's emote files.
 */
export async function handleEmote(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const id = new URL(req.url, "http://clips").searchParams.get("kick") ?? "";
  if (!/^\d{1,12}$/.test(id)) throw new Refused(400, "That isn't a Kick emote.");
  let kept = kickEmotes.get(id);
  if (!kept) {
    addresses.count(networkOf(req) ?? "private", 3000, 3600, "That's a lot of emotes for one hour. Try again later.");
    const response = await fetchImpl(`https://files.kick.com/emotes/${id}/fullsize`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const bytes = response?.ok ? Buffer.from(await response.arrayBuffer()) : null;
    const type = bytes && bytes.length <= 1_000_000 ? pictureType(bytes) : null;
    if (!type) throw new Refused(404, "That emote couldn't be found on Kick.");
    if (kickEmotes.size > 3000) kickEmotes.clear();
    kickEmotes.set(id, (kept = { type, bytes }));
  }
  res.writeHead(200, { "Content-Type": kept.type, "Content-Length": kept.bytes.length, "Cache-Control": "public, max-age=604800", "X-Content-Type-Options": "nosniff" });
  res.end(kept.bytes);
}

const tenorGifs = new Map();

/** The GIF file of a Tenor post, by the number its page's link ends in. Tenor's pages can't be read from a browser; its files can. */
export async function tenorGif(id, fetchImpl = fetch) {
  if (!/^\d{1,24}$/.test(id)) throw new Refused(400, "That isn't a Tenor GIF.");
  const kept = tenorGifs.get(id);
  if (kept) return kept;
  const response = await fetchImpl(`https://tenor.com/view/${id}.gif`, { redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null);
  const location = response && response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
  let url = null;
  try {
    url = location ? new URL(location) : null;
  } catch {}
  if (!url || url.protocol !== "https:" || !/^(media\d*|c)\.tenor\.com$/.test(url.hostname)) throw new Refused(404, "That GIF couldn't be found on Tenor.");
  if (tenorGifs.size > 5000) tenorGifs.clear();
  tenorGifs.set(id, url.href);
  return url.href;
}

/** `?tenor=` a Tenor post's number: `{ url }` of its GIF file. */
export async function handleGif(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  limit(`gif:${user.id}`, 300, 3600, "That's a lot of GIFs for one hour. Try again later.");
  json(res, 200, { url: await tenorGif(new URL(req.url, "http://clips").searchParams.get("tenor") ?? "", fetchImpl) });
}

const played = new Played();

/**
 * [start, end) of a broadcast as an MP4 cut on the pieces around it, at up to 1080 lines (360 or 720 with `lines`); `X-Clip-Offset` is where `start` falls in it.
 * With `play=1` the cut is kept a while, and `X-Clip-Play` names it for /api/clips/play, so a player can start on it before it's all sent.
 * With `ready=1` it's cut and kept ahead of a click, and only `{ play, offset }` is sent.
 */
export async function handleVideo(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const query = new URL(req.url, "http://clips").searchParams;
  // A small picture to watch the stream by while picking a moment: a minute at a time, many more of them.
  const preview = ["360", "720"].includes(query.get("lines") ?? "") ? Number(query.get("lines")) : 0;
  const ahead = !preview && query.get("ready") === "1";
  if (preview) limit(`preview:${user.id}`, 1200, 3600, "That's a lot of watching for one hour. Try again later.");
  else limit(`video:${user.id}`, 120, 3600, "That's a lot of clips for one hour. Try again later.");
  const vod = query.get("vod") ?? "";
  const start = Number(query.get("start"));
  const end = Number(query.get("end"));
  if (!sourceOfId(vod) || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Refused(400, "That stretch of the broadcast can't be read.");
  if (end - start > MAX_CLIP_SECONDS) throw new Refused(400, "A clip can be at most two minutes.");

  const dir = await mkdtemp(join(env.tmpDir || tmpdir(), "clip-"));
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  let kept = false;
  try {
    const file = join(dir, "clip.mp4");
    const offset = await writeStretch(vod, start, end, preview || 1080, file, {
      fetchImpl,
      env,
      signal: abort.signal,
      remux: (chunks, out) => remux(chunks, out, env.ffmpeg, abort.signal),
    });
    const { size } = await stat(file);
    const play = (ahead || query.get("play") === "1") && !abort.signal.aborted ? played.keep(dir, file, size, { ahead: ahead ? user.id : null }) : null;
    kept = !!play;
    if (ahead) {
      json(res, 200, { play, offset: Number(offset.toFixed(3)) });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": size,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Clip-Offset": offset.toFixed(3),
      ...(play ? { "X-Clip-Play": play } : {}),
      "Access-Control-Expose-Headers": "X-Clip-Offset, X-Clip-Play",
    });
    await new Promise((resolve, reject) => createReadStream(file).on("error", reject).on("end", resolve).pipe(res));
  } finally {
    res.off("close", stop);
    if (!kept) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * `?id=` a cut kept by /api/clips/video, by byte range. Asked by a <video>, so without a sign-in: the id is
 * known only to the page that asked for the cut, and lasts minutes.
 */
export async function handlePlay(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") throw new Refused(405, "Use GET.");
  const entry = played.get(new URL(req.url, "http://clips").searchParams.get("id") ?? "");
  if (!entry) throw new Refused(404, "That clip is no longer kept. Open it again.");
  await sendPlayed(req, res, entry);
}

/** Joins the pieces into an ordinary MP4 starting at 0, without re-encoding. */
function remux(chunks, file, ffmpeg = "ffmpeg", signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", "pipe:0", "-c", "copy", "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "-f", "mp4", file], { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    let failed = null;
    const kill = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", kill, { once: true });
    child.on("error", (error) => (failed = error.code === "ENOENT" ? new Error("ffmpeg isn't installed on the server.") : error));
    child.stderr.on("data", (data) => (stderr = (stderr + data).slice(-2000)));
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      signal?.removeEventListener("abort", kill);
      if (failed) reject(failed);
      else if (signal?.aborted) reject(signal.reason);
      else if (code !== 0) reject(new Error(`ffmpeg couldn't join the clip: ${stderr.trim().split("\n").at(-1) ?? code}`));
      else resolve();
    });
    (async () => {
      try {
        for await (const chunk of chunks) if (!child.stdin.write(chunk)) await new Promise((done) => child.stdin.once("drain", done));
      } catch (error) {
        failed ??= error;
        kill();
      } finally {
        child.stdin.end();
      }
    })();
  });
}

export function json(res, status, body) {
  if (res.writableEnded) return;
  if (res.headersSent) {
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(payload);
}
