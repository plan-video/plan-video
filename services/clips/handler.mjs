// Finds the moments of a past Twitch, Kick or YouTube broadcast worth a short clip, and hands over just
// those stretches.
// The speech goes through /api/transcribe and the picking through /api/agent/moments, each under the
// person's own sign-in, so the caption allowance and the agent's spending caps count as they always do.

import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { measureLoudness, speechWav, usualLoudness, wavLoudness } from "./audio.mjs";
import { contactSheet } from "./frames.mjs";
import { joinSpans, keepSignals, keptSignals, MOST_QUERY, minuteLines, readHeard, unheard, voiceOf, wordsIn } from "./find.mjs";
import { chatCommandsOf, clipWordsOf, findSaid, findTyped, markedWindows, MOST_MARKED, restOfStream } from "./said.mjs";
import { StreamError } from "./hls.mjs";
import { apart, chatSummary, pickWindows, reactionIn, reactions, usual, viewersCut, wholeSentences, withReaction } from "./signals.mjs";
import { quietSpeakers } from "./voices.mjs";
import { heatAlong, rankedWindows } from "./window-model.mjs";
import { openSource, parseChannel, parseLink, readChannel, readStreamClips, sourceOfId, writeStretch } from "./sources.mjs";

const MIN_SECONDS = 60;
const MAX_SECONDS = 14 * 3600;
const WINDOWS = 36;
const TRANSCRIBE_AT_ONCE = 6;
const MOMENTS = 30;
/** What the agent takes at once. */
const MOST_SENT = 40;
const MAX_CLIP_SECONDS = 120;
/** Scans and finds running at once; more wait their turn. Each holds its broadcast's chat in memory. */
const SERVER_SCANS = 4;
const MOST_WAITING = 30;
/** Reading a whole broadcast's sound keeps a core busy for about a minute an 8-hour stream. */
const WHOLE_SOUND_AT_ONCE = 1;
/** Chat under one message a minute and fewer viewer clips than this say too little on their own. */
const FEW_CLIPS = 3;
/** Transcribe's line was full: asked again after this, then twice as long. */
const BUSY_WAIT_MS = 2000;
const BUSY_TRIES = 5;
const RESULT_HOURS = 6;
const CHANNEL_MINUTES = 5;

export class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sessions = new Map();
const windows = new Map();
/** Each person's one scan or find at a time, by its owner, so a stopped one's late finish frees no one else's. */
const scanning = new Map();
const results = new Map();
const channels = new Map();
const viewerClips = new Map();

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

function limit(name, max, seconds, message) {
  const now = Date.now();
  const entry = windows.get(name);
  if (!entry || entry.reset <= now) {
    if (windows.size > 10_000) windows.clear();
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
  const known = { id: user.id, token };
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

/** Headers for the services this one asks on the person's behalf: their sign-in and where they are. */
function onBehalf(req, user, type) {
  return {
    Authorization: `Bearer ${user.token}`,
    "Content-Type": type,
    ...(req.headers["x-forwarded-for"] ? { "X-Forwarded-For": String(req.headers["x-forwarded-for"]) } : {}),
  };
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
async function hear(audio, start, end, { req, user, env, fetchImpl, signal, sound, captionWords = [], pause = wait }) {
  try {
    const wav = await sound.speechWav(audio, start, end, { fetchImpl, ffmpeg: env.ffmpeg, signal });
    if (!wav) return { words: [], quiet: [] };
    const headers = { ...onBehalf(req, user, "audio/wav"), ...(captionWords.length ? { "X-Caption-Words": encodeURIComponent(JSON.stringify(captionWords)) } : {}) };
    let res;
    for (let tries = 1; ; tries++) {
      res = await fetchImpl(env.transcribeUrl, { method: "POST", headers, body: wav, signal: AbortSignal.timeout(300_000) });
      if (res.status !== 503 || tries >= BUSY_TRIES) break;
      await pause(BUSY_WAIT_MS * 2 ** (tries - 1));
      if (signal?.aborted) throw signal.reason;
    }
    if (res.status === 402) return { spent: await errorOf(res) };
    if (res.ok) {
      const words = ((await res.json()) ?? []).flatMap((segment) => segment?.words ?? []);
      // Speaker ids are per request: the stretch's start makes them the broadcast's.
      const voice = (speaker) => `${Math.round(start)}.${String(speaker).replace(/^speaker_/, "").slice(0, 12)}`;
      return {
        words: words.map((word) => (word?.speaker ? { ...word, speaker: voice(word.speaker) } : word)),
        quiet: quietSpeakers(words, wav).map(voice),
        loud: wavLoudness(wav),
      };
    }
    console.warn(`clips: transcribing a stretch failed: ${await errorOf(res)}`);
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("clips: a stretch couldn't be read:", error?.message ?? error);
  }
  return null;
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
  try {
    return await scanIn(link, { ...options, dir });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The broadcast's chat, viewers' clips and loudness, kept a while so a find or a scan of the same broadcast
 * doesn't read them again. Its whole sound is only read when chat and viewers' clips say too little: elsewhere
 * the benchmark found the same moments without it, and it is most of a scan's download and CPU. Then only the
 * stretches heard get their loudness, against the usual level from a few samples (`loudBase`).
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
  // A sampled message stands for the stretch of chat that wasn't read.
  const said = messages.reduce((sum, message) => sum + (message.weight ?? 1), 0);
  let signals;
  if (said < seconds / 60 && clips.length < FEW_CLIPS) {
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

async function scanIn(link, { req, user, env, say, language, clipWords = [], chatCommands, captionWords, fetchImpl = fetch, signal, dir, sound = { measureLoudness, speechWav, usualLoudness }, open = openSource, pause = wait, sheetOf = contactSheet }) {
  const began = Date.now();
  const source = await open(link, { fetchImpl, env, dir, signal });
  const video = source.video;
  if (video.seconds < MIN_SECONDS) throw new Refused(422, "That broadcast is too short to clip.");
  if (video.seconds > MAX_SECONDS) throw new Refused(422, "That broadcast is longer than 14 hours. Pick a shorter one.");
  say({ type: "video", video });

  say({ type: "step", step: "listening" });
  const progress = listeningProgress(say);
  const audio = await source.audio((share) => progress("sound", share));
  const seconds = Math.min(video.seconds, Math.floor(audio.seconds ?? video.seconds));
  const { signals, read } = await signalsOf(source, video.id, audio, seconds, { env, fetchImpl, signal, sound, progress });
  const { messages, loud, clips } = signals;
  const readAt = Date.now();

  const muted = new Uint8Array(seconds);
  for (const piece of audio.pieces ?? []) if (piece.muted) muted.fill(1, Math.floor(piece.start), Math.min(seconds, Math.ceil(piece.start + piece.duration)));
  const mostlyMuted = (window) => muted.subarray(window.start, window.end).reduce((a, b) => a + b, 0) > (window.end - window.start) / 2;
  const typed = findTyped(messages, chatCommandsOf(chatCommands));
  // Loudness not measured reads as none rather than as muted throughout, which the ranker never learned.
  const ranked = rankedWindows({ seconds, messages, loud: signals.loudBase === undefined ? loud : [] });
  const hot = pickWindows(ranked, { seconds, count: WINDOWS, clips, muted: mostlyMuted });
  if (!hot.length && !typed.length) throw new Refused(422, "Nothing stood out in that broadcast.");
  // What chat asked for with "!clip" is heard first. Listening for clip words hears the whole stream anyway.
  const asked = clipWords.length ? [] : markedWindows(typed, seconds);
  const overlapsAsked = (window) => asked.some((other) => other.start < window.end && window.start < other.end);
  const found = hot.filter((window) => !overlapsAsked(window)).slice(0, Math.max(0, WINDOWS - asked.length));

  // Hottest first, so a nearly spent allowance still covers the best stretches. Listening for clip words
  // hears the rest of the stream after them, from the start.
  const rest = clipWords.length ? restOfStream(seconds, found, { muted: mostlyMuted }) : [];
  const jobs = [...asked, ...found, ...rest];
  const heard = new Array(jobs.length).fill(null);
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
      const got = await hear(audio, window.start, window.end, { req, user, env, fetchImpl, signal, sound, captionWords, pause });
      if (got?.spent) spent ??= got.spent;
      else if (got && !spent) {
        heard[index] = got.words;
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
  const heardAt = Date.now();

  const timeline = jobs
    .flatMap((job, index) => {
      const keep = job.keep ?? job;
      return onTimeline(heard[index] ?? [], job.start).filter((word) => word.start >= keep.start && word.start < keep.end);
    })
    .sort((a, b) => a.start - b.start);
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
  const sent = [
    ...marked,
    ...found
      .map((window, index) => ({ window, words: heard[asked.length + index] }))
      .filter((entry) => entry.words?.length && !overlapsMarked(entry.window))
      .slice(0, MOST_SENT - Math.min(marked.length, MOST_MARKED)),
  ];
  if (!sent.length) throw new Refused(spent ? 402 : 422, spent ?? "No speech was heard in the parts of the stream that stood out.");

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
  const base = usual(signals);
  const body = {
    stream: { title: video.title, channel: video.channel, game: video.game },
    count: MOMENTS,
    language,
    windows: sent.map(({ window, words, said }, index) => {
      const summary = chatSummary(messages, window.start, window.end);
      return {
        length: window.end - window.start,
        words,
        chat: summary.lines,
        chatTotal: summary.total,
        ...reactions(window, { messages, loud, clips }, base),
        heat: heatAlong(ranked, window),
        ...(said ? { said } : {}),
        ...(sheets[index] ? { frames: sheets[index] } : {}),
      };
    }),
  };
  const askAgent = async (windows, count) => {
    const res = await fetchImpl(env.agentUrl, { method: "POST", headers: onBehalf(req, user, "application/json"), body: JSON.stringify({ ...body, count, windows }), signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Refused(res.status === 429 ? 429 : 502, await errorOf(res));
    return (await res.json())?.moments ?? [];
  };
  const picked = await secondLook(await askAgent(body.windows, MOMENTS), sent, body.windows, { messages, clips }, (windows) => askAgent(windows, windows.length));

  const moments = picked.flatMap((moment) => {
    const entry = sent[moment.window];
    if (!entry) return [];
    const words = onTimeline(entry.words, entry.window.start);
    const reacted = withReaction({ start: entry.window.start + moment.start, end: entry.window.start + moment.end }, entry.window, messages, clips);
    const { start, end } = wholeSentences(reacted, words, { from: entry.window.start, until: entry.window.end });
    // The whole stretch that was heard comes along, so the clip can be made longer or shorter and keep its captions.
    return [{
      start: +start.toFixed(2),
      end: +end.toFixed(2),
      score: moment.score,
      marks: moment.marks,
      title: moment.title,
      caption: moment.caption,
      reason: moment.reason,
      ...asksOf(entry.said),
      window: { start: entry.window.start, end: entry.window.end },
      ...withQuiet(words, quiet),
    }];
  });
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

/**
 * Find moments: the moment the person described, looked for in the whole broadcast. `heard` is what the
 * browser already has of its transcript. Returns the matching clips, best match first, and what was newly
 * heard, for the browser to keep with the stream.
 */
export async function find(vod, options) {
  const dir = await mkdtemp(join(options.env.tmpDir || tmpdir(), "find-"));
  try {
    return await findIn(vod, { ...options, dir });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function findIn(vod, { req, user, env, say, query, language, heard, captionWords, fetchImpl = fetch, signal, dir, sound = { measureLoudness, speechWav, usualLoudness }, open = openSource, pause = wait }) {
  const source = await open(sourceOfId(vod), { fetchImpl, env, dir, signal });
  const video = source.video;
  say({ type: "step", step: "looking" });
  const audio = await source.audio();
  const seconds = Math.min(video.seconds, Math.floor(audio.seconds ?? video.seconds));
  let signals = keptSignals(video.id);
  if (!signals || signals.seconds !== seconds) {
    say({ type: "step", step: "listening" });
    ({ signals } = await signalsOf(source, video.id, audio, seconds, { env, fetchImpl, signal, sound }));
    say({ type: "step", step: "looking" });
  }

  const known = readHeard(heard, seconds);
  const stream = { title: video.title, channel: video.channel, game: video.game };
  const ask = async (body) => {
    const res = await fetchImpl(env.findUrl, { method: "POST", headers: onBehalf(req, user, "application/json"), body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Refused(res.status === 429 ? 429 : 502, await errorOf(res));
    return res.json();
  };
  const stretches = (await ask({ step: "locate", query, seconds, stream, lines: minuteLines(signals, known) }))?.stretches ?? [];
  const fresh = [];
  const freshSpans = [];
  const quiet = new Set();
  const freshHeard = () => ({ words: tuples(fresh), spans: freshSpans, ...quietOf(fresh, quiet) });
  const nothing = () => ({ moments: [], heard: freshHeard() });
  if (!stretches.length) return nothing();

  // Only what hasn't been heard yet costs caption time.
  const gaps = stretches.flatMap((stretch) => unheard(stretch, known.spans));
  let spent = null;
  let done = 0;
  if (gaps.length) say({ type: "step", step: "transcribing", done, total: gaps.length });
  for (const gap of gaps) {
    const got = await hear(audio, gap.start, gap.end, { req, user, env, fetchImpl, signal, sound, captionWords, pause });
    if (got?.spent) {
      spent = got.spent;
      break;
    }
    if (got) {
      fresh.push(...onTimeline(got.words, gap.start));
      for (const speaker of got.quiet) quiet.add(speaker);
      freshSpans.push([gap.start, gap.end]);
    }
    say({ type: "step", step: "transcribing", done: ++done, total: gaps.length });
  }

  const all = [...known.words, ...fresh];
  const sent = stretches.map((window) => ({ window, words: wordsIn(all, window) })).filter((entry) => entry.words.length);
  if (!sent.length) {
    if (spent) throw new Refused(402, spent);
    return nothing();
  }

  say({ type: "step", step: "picking" });
  const base = usual(signals);
  const picked =
    (
      await ask({
        step: "pick",
        query,
        language,
        stream,
        windows: sent.map(({ window, words }) => {
          const summary = chatSummary(signals.messages, window.start, window.end);
          return { length: window.end - window.start, words, chat: summary.lines, chatTotal: summary.total, ...reactions(window, signals, base) };
        }),
      })
    )?.moments ?? [];
  const moments = picked.flatMap((moment) => {
    const entry = sent[moment.window];
    if (!entry) return [];
    return [{
      start: +(entry.window.start + moment.start).toFixed(2),
      end: +(entry.window.start + moment.end).toFixed(2),
      score: moment.score,
      marks: moment.marks,
      title: moment.title,
      caption: moment.caption,
      reason: moment.reason,
      window: { start: entry.window.start, end: entry.window.end },
      ...withQuiet(onTimeline(entry.words, entry.window.start), quiet),
    }];
  });
  if (!video.storyboard && source.thumbs && moments.length) {
    const frames = await source.thumbs(audio, moments.map((moment) => (moment.start + moment.end) / 2));
    frames.forEach((frame, index) => frame && (moments[index].thumb = frame));
  }
  return { moments, heard: freshHeard(), ...(spent ? { note: spent } : {}) };
}

export async function handleFind(req, res, env, fetchImpl = fetch) {
  if (req.method !== "POST") throw new Refused(405, "Use POST.");
  const user = await userFor(req, env);
  const body = await readJson(req, 4 * 1024 * 1024);
  const vod = typeof body?.vod === "string" ? body.vod : "";
  const of = sourceOfId(vod);
  if (!of?.vod) throw new Refused(400, "Moments can only be found in a past broadcast.");
  const query = typeof body.query === "string" ? body.query.replace(/\s+/g, " ").trim().slice(0, MOST_QUERY) : "";
  if (!query) throw new Refused(400, "Describe the moment you're looking for.");

  if (scanning.has(user.id)) throw new Refused(409, "You're already finding clips in a stream. Wait for it to finish.");
  limit(`find:${user.id}`, 30, 3600, "That's a lot of moments for one hour. Try again later.");

  const abort = new AbortController();
  scanning.set(user.id, abort);
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  const say = ndjson(res);
  let turn = false;
  try {
    await waitTurn(abort.signal, say);
    turn = true;
    const result = await find(vod, { req, user, env, say, query, language: body.language, heard: body.heard, captionWords: captionWordsOf(body.captionWords), fetchImpl, signal: abort.signal });
    say({ type: "done", ...result });
  } catch (error) {
    if (!abort.signal.aborted) {
      const known = error instanceof Refused || error instanceof StreamError;
      if (!known) console.error("clips:", error);
      say({ type: "error", status: known ? error.status : 500, error: known ? error.message : "Something went wrong looking for that moment. Try again." });
    }
  } finally {
    res.off("close", stop);
    if (turn) scanLine.give();
    if (scanning.get(user.id) === abort) scanning.delete(user.id);
    res.end();
  }
}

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
  const key = `${user.id}:${link.source}:${link.vod ?? link.channel}:${clipWords.join("|")}:${chatCommands.join(" ")}`;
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
  limit(`scan:${user.id}`, 12, 3600, "That's a lot of streams for one hour. Try again later.");
  const started = startScan(user, key, { link: String(body.link).slice(0, 500), clipWords, chatCommands }, (say, signal) =>
    scan(link, { req, user, env, say, language: body.language, clipWords, chatCommands, captionWords: captionWordsOf(body.captionWords), fetchImpl, signal, ...(sound ? { sound } : {}), ...(pause ? { pause } : {}) }),
  );
  follow(started, user, res);
}

/** Each person's scan, running, or finished and not yet seen by a page. */
const jobs = new Map();

function startScan(user, key, request, run) {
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
      job.until = Date.now() + RESULT_HOURS * 3600_000;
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

/**
 * [start, end) of a broadcast as an MP4 cut on the pieces around it, at up to 1080 lines (360 with `lines=360`); `X-Clip-Offset` is where `start` falls in it.
 */
export async function handleVideo(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  const query = new URL(req.url, "http://clips").searchParams;
  // A small picture to watch the stream by while picking a moment: a minute at a time, many more of them.
  const preview = query.get("lines") === "360";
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
  try {
    const file = join(dir, "clip.mp4");
    const offset = await writeStretch(vod, start, end, preview ? 360 : 1080, file, {
      fetchImpl,
      env,
      signal: abort.signal,
      remux: (chunks, out) => remux(chunks, out, env.ffmpeg, abort.signal),
    });
    const { size } = await stat(file);
    res.writeHead(200, {
      "Content-Type": "video/mp4",
      "Content-Length": size,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Clip-Offset": offset.toFixed(3),
      "Access-Control-Expose-Headers": "X-Clip-Offset",
    });
    await new Promise((resolve, reject) => createReadStream(file).on("error", reject).on("end", resolve).pipe(res));
  } finally {
    res.off("close", stop);
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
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
