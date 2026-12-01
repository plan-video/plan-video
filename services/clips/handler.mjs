// Finds the moments of a past Twitch, Kick or YouTube broadcast worth a short clip, and hands over just
// those stretches.
// The speech goes through /api/transcribe and the picking through /api/agent/moments, each under the
// person's own sign-in, so the caption allowance and the agent's spending caps count as they always do.

import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { measureLoudness, speechWav } from "./audio.mjs";
import { contactSheet } from "./frames.mjs";
import { joinSpans, keepSignals, keptSignals, MOST_QUERY, minuteLines, readHeard, unheard, wordsIn } from "./find.mjs";
import { chatCommandsOf, clipWordsOf, findSaid, findTyped, markedWindows, MOST_MARKED, restOfStream } from "./said.mjs";
import { StreamError } from "./hls.mjs";
import { chatSummary, pickWindows, reactions, usual, withReaction } from "./signals.mjs";
import { rankedWindows } from "./window-model.mjs";
import { openSource, parseChannel, parseLink, readChannel, sourceOfId, writeStretch } from "./sources.mjs";

const MIN_SECONDS = 60;
const MAX_SECONDS = 14 * 3600;
const WINDOWS = 36;
const TRANSCRIBE_AT_ONCE = 3;
const MOMENTS = 30;
/** What the agent takes at once. */
const MOST_SENT = 40;
const MAX_CLIP_SECONDS = 120;
/** Each scan downloads a broadcast's sound and runs ffmpeg over it. */
const SERVER_SCANS = 2;
const RESULT_HOURS = 6;
const CHANNEL_MINUTES = 5;
/** Streams Free finds clips in, ever; FREE_CLIP_SCANS in apps/web/src/lib/plans.ts must match. */
const FREE_SCANS = 1;
/** Streams a free trial finds clips in on top of Free's; TRIAL_CLIP_SCANS in apps/web/src/lib/plans.ts must match. */
const TRIAL_SCANS = 5;
/** What a scan before paying hears at most, so they fit SCAN_MINUTES in services/transcribe. */
const TRIAL_LISTEN_SECONDS = 36 * 60;

export class Refused extends Error {
  /** `details` ride along in the answer, so the dashboard can say it in the person's language. */
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.body = { ...details, error: message };
  }
}

const sessions = new Map();
const windows = new Map();
const scanning = new Set();
const results = new Map();
const channels = new Map();
let scans = 0;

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

/** A broadcast link's id as the browser keeps it (see sourceOfId); null for a channel's latest broadcast. */
function broadcastOf(link) {
  if (!link.vod) return null;
  return link.source === "twitch" ? link.vod : `${link.source === "kick" ? "kick" : "yt"}:${link.vod}`;
}

/**
 * Finding clips comes with Creator and up. Before paying, Free finds them in FREE_SCANS streams and a
 * free trial in TRIAL_SCANS more; a stream already counted can be scanned again. An unreadable row
 * finds none, so an outage never grants scans. True when the stream is to be counted once it's done.
 */
async function mayScan(env, user, broadcast) {
  const res = await supabaseCall(env, `/rest/v1/user_data?select=access_level,trial_until&id=eq.${user.id}`, user.token).catch(() => null);
  const [row] = res?.ok ? await res.json().catch(() => []) : [];
  const level = Number(row?.access_level);
  if (!(level >= 1)) throw new Refused(402, "Finding clips comes with Creator and up.", { code: "clips_plan" });
  const inTrial = Date.parse(row.trial_until ?? "") > Date.now();
  if (level >= 2 && !inTrial) return false;
  const counted = await supabaseCall(env, `/rest/v1/trial_clip_scans?select=stream&user_id=eq.${user.id}`, user.token).catch(() => null);
  if (!counted?.ok) throw new Refused(503, "Finding clips isn't available right now. Try again in a moment.");
  const streams = ((await counted.json().catch(() => null)) ?? []).map((scanned) => scanned.stream);
  if (streams.includes(broadcast)) return true;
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
  return true;
}

async function countTrialScan(env, user, broadcast) {
  const res = await supabaseCall(env, "/rest/v1/rpc/count_trial_scan", user.token, { method: "POST", body: JSON.stringify({ broadcast }) }).catch(() => null);
  if (!res?.ok) console.error(`clips: ${user.id}'s trial scan of ${broadcast} wasn't counted`);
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


/**
 * [start, end) of the broadcast through /api/transcribe, as the person: `{ words }` timed from `start`,
 * `{ spent }` once their caption allowance has run out, or null when it couldn't be read.
 */
async function hear(audio, start, end, { req, user, env, fetchImpl, signal, sound }) {
  try {
    const wav = await sound.speechWav(audio, start, end, { fetchImpl, ffmpeg: env.ffmpeg, signal });
    if (!wav) return { words: [] };
    // A trial's scans have their own listening time, apart from its captions.
    const headers = { ...onBehalf(req, user, "audio/wav"), "X-Caption-Use": "scan" };
    const res = await fetchImpl(env.transcribeUrl, { method: "POST", headers, body: wav, signal: AbortSignal.timeout(300_000) });
    if (res.status === 402) return { spent: await errorOf(res) };
    if (res.ok) return { words: ((await res.json()) ?? []).flatMap((segment) => segment?.words ?? []) };
    console.warn(`clips: transcribing a stretch failed: ${await errorOf(res)}`);
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("clips: a stretch couldn't be read:", error?.message ?? error);
  }
  return null;
}

/** The first stretches that fit in `most` seconds. */
function withinSeconds(stretches, most) {
  let total = 0;
  return stretches.filter((stretch) => (total += stretch.end - stretch.start) <= most);
}

/** The window's words on the broadcast's timeline. */
const onTimeline = (words, from) => words.map((word) => ({ text: word.text, start: +(from + word.start).toFixed(3), end: +(from + word.end).toFixed(3) }));
/** Words of the broadcast's timeline inside the window, timed from its start. */
const inWindow = (timeline, window) =>
  timeline.filter((word) => word.start >= window.start && word.end <= window.end + 1).map((word) => ({ text: word.text, start: +(word.start - window.start).toFixed(3), end: +(word.end - window.start).toFixed(3) }));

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

async function scanIn(link, { req, user, env, say, language, clipWords = [], chatCommands, trial = false, fetchImpl = fetch, signal, dir, sound = { measureLoudness, speechWav }, open = openSource, sheetOf = contactSheet }) {
  const source = await open(link, { fetchImpl, env, dir, signal });
  const video = source.video;
  if (video.seconds < MIN_SECONDS) throw new Refused(422, "That broadcast is too short to clip.");
  if (video.seconds > MAX_SECONDS) throw new Refused(422, "That broadcast is longer than 14 hours. Pick a shorter one.");
  say({ type: "video", video });

  say({ type: "step", step: "listening" });
  const audio = await source.audio();
  const seconds = Math.min(video.seconds, Math.floor(audio.seconds ?? video.seconds));
  const [clips, messages, loud] = await Promise.all([
    source.clips().catch(() => []),
    source.chat(seconds).catch(() => []),
    sound.measureLoudness(audio, { fetchImpl, ffmpeg: env.ffmpeg, signal }),
  ]);

  const muted = new Uint8Array(seconds);
  for (const piece of audio.pieces ?? []) if (piece.muted) muted.fill(1, Math.floor(piece.start), Math.min(seconds, Math.ceil(piece.start + piece.duration)));
  const mostlyMuted = (window) => muted.subarray(window.start, window.end).reduce((a, b) => a + b, 0) > (window.end - window.start) / 2;
  keepSignals(video.id, { seconds, messages, loud, clips });
  const typed = findTyped(messages, chatCommandsOf(chatCommands));
  const hot = pickWindows(rankedWindows({ seconds, messages, loud }), { seconds, count: WINDOWS, clips, muted: mostlyMuted });
  if (!hot.length && !typed.length) throw new Refused(422, "Nothing stood out in that broadcast.");
  // What chat asked for with "!clip" is heard first. Listening for clip words hears the whole stream anyway.
  const asked = clipWords.length ? [] : markedWindows(typed, seconds);
  const overlapsAsked = (window) => asked.some((other) => other.start < window.end && window.start < other.end);
  const found = hot.filter((window) => !overlapsAsked(window)).slice(0, Math.max(0, WINDOWS - asked.length));

  // Hottest first, so a nearly spent allowance still covers the best stretches. Listening for clip words
  // hears the rest of the stream after them, from the start.
  const rest = clipWords.length ? restOfStream(seconds, found, { muted: mostlyMuted }) : [];
  const jobs = trial ? withinSeconds([...asked, ...found, ...rest], TRIAL_LISTEN_SECONDS) : [...asked, ...found, ...rest];
  const heard = new Array(jobs.length).fill(null);
  const finished = new Array(jobs.length).fill(false);
  let spent = null;
  let done = 0;
  let next = 0;
  const whole = rest.length > 0 ? { whole: true } : {};
  say({ type: "step", step: "transcribing", done, total: jobs.length, ...whole });
  const worker = async () => {
    while (next < jobs.length && !spent && !signal?.aborted) {
      const index = next++;
      const window = jobs[index];
      const got = await hear(audio, window.start, window.end, { req, user, env, fetchImpl, signal, sound });
      if (got?.spent) spent ??= got.spent;
      else if (got && !spent) {
        heard[index] = got.words;
        finished[index] = true;
      }
      say({ type: "step", step: "transcribing", done: ++done, total: jobs.length, ...whole });
    }
  };
  await Promise.all(Array.from({ length: TRANSCRIBE_AT_ONCE }, worker));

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
  const base = usual({ seconds, messages, loud });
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
        ...(said ? { said } : {}),
        ...(sheets[index] ? { frames: sheets[index] } : {}),
      };
    }),
  };
  const res = await fetchImpl(env.agentUrl, { method: "POST", headers: onBehalf(req, user, "application/json"), body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Refused(res.status === 429 ? 429 : 502, await errorOf(res));
  const picked = (await res.json())?.moments ?? [];

  const moments = picked.flatMap((moment) => {
    const entry = sent[moment.window];
    if (!entry) return [];
    const { start, end } = withReaction({ start: entry.window.start + moment.start, end: entry.window.start + moment.end }, entry.window, messages, clips);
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
      words: onTimeline(entry.words, entry.window.start),
    }];
  });
  // Streams without a storyboard get a frame of each moment instead.
  if (!video.storyboard && source.thumbs && moments.length) {
    const frames = await source.thumbs(audio, moments.map((moment) => (moment.start + moment.end) / 2));
    frames.forEach((frame, index) => frame && (moments[index].thumb = frame));
  }
  const chatAsked = marked.filter((entry) => entry.said.some((ask) => ask.by === "chat")).length;
  return { video, moments, heard: { words: tuples(timeline), spans }, ...(listened ? { listened } : {}), ...(chatAsked ? { chatAsked } : {}), ...(spent ? { note: spent } : {}) };
}

/** Who asked for a moment: the clip word the streamer said, and the command chat typed and how often. */
function asksOf(said = []) {
  const spoken = said.find((ask) => ask.by !== "chat");
  const chat = said.filter((ask) => ask.by === "chat");
  const typed = chat.reduce((sum, ask) => sum + ask.count, 0);
  return { ...(spoken ? { said: spoken.phrase } : {}), ...(typed ? { typed, command: chat[0].command } : {}) };
}

/** Words as [text, start, end], about a third the size on the wire. */
const tuples = (words) => words.map((word) => [word.text, word.start, word.end]);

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

async function findIn(vod, { req, user, env, say, query, language, heard, fetchImpl = fetch, signal, dir, sound = { measureLoudness, speechWav }, open = openSource }) {
  const source = await open(sourceOfId(vod), { fetchImpl, env, dir, signal });
  const video = source.video;
  say({ type: "step", step: "looking" });
  const audio = await source.audio();
  const seconds = Math.min(video.seconds, Math.floor(audio.seconds ?? video.seconds));
  let signals = keptSignals(video.id);
  if (!signals || signals.seconds !== seconds) {
    say({ type: "step", step: "listening" });
    const [clips, messages, loud] = await Promise.all([
      source.clips().catch(() => []),
      source.chat(seconds).catch(() => []),
      sound.measureLoudness(audio, { fetchImpl, ffmpeg: env.ffmpeg, signal }),
    ]);
    signals = { seconds, messages, loud, clips };
    keepSignals(video.id, signals);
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
  const nothing = () => ({ moments: [], heard: { words: tuples(fresh), spans: freshSpans } });
  if (!stretches.length) return nothing();

  // Only what hasn't been heard yet costs caption time.
  const gaps = stretches.flatMap((stretch) => unheard(stretch, known.spans));
  let spent = null;
  let done = 0;
  if (gaps.length) say({ type: "step", step: "transcribing", done, total: gaps.length });
  for (const gap of gaps) {
    const got = await hear(audio, gap.start, gap.end, { req, user, env, fetchImpl, signal, sound });
    if (got?.spent) {
      spent = got.spent;
      break;
    }
    if (got) {
      fresh.push(...onTimeline(got.words, gap.start));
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
      words: onTimeline(entry.words, entry.window.start),
    }];
  });
  if (!video.storyboard && source.thumbs && moments.length) {
    const frames = await source.thumbs(audio, moments.map((moment) => (moment.start + moment.end) / 2));
    frames.forEach((frame, index) => frame && (moments[index].thumb = frame));
  }
  return { moments, heard: { words: tuples(fresh), spans: freshSpans }, ...(spent ? { note: spent } : {}) };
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
  const unpaid = await mayScan(env, user, vod);
  limit(`find:${user.id}`, 30, 3600, "That's a lot of moments for one hour. Try again later.");
  if (scans >= SERVER_SCANS) throw new Refused(503, "Lots of people are finding clips right now. Try again in a minute.");

  scans += 1;
  scanning.add(user.id);
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  const say = ndjson(res);
  try {
    const result = await find(vod, { req, user, env, say, query, language: body.language, heard: body.heard, fetchImpl, signal: abort.signal });
    if (unpaid) await countTrialScan(env, user, vod);
    say({ type: "done", ...result });
  } catch (error) {
    if (!abort.signal.aborted) {
      const known = error instanceof Refused || error instanceof StreamError;
      if (!known) console.error("clips:", error);
      say({ type: "error", status: known ? error.status : 500, error: known ? error.message : "Something went wrong looking for that moment. Try again." });
    }
  } finally {
    res.off("close", stop);
    scans -= 1;
    scanning.delete(user.id);
    res.end();
  }
}

function ndjson(res) {
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Accel-Buffering": "no" });
  return (line) => {
    if (!res.writableEnded) res.write(`${JSON.stringify(line)}\n`);
  };
}

export async function handleScan(req, res, env, fetchImpl = fetch, sound) {
  if (req.method !== "POST") throw new Refused(405, "Use POST.");
  const user = await userFor(req, env);
  const body = await readJson(req);
  const link = parseLink(body?.link);
  if (!link) throw new Refused(400, "Paste the link to a past broadcast on Twitch, Kick or YouTube, or a channel's link for its latest one.");

  const clipWords = clipWordsOf(body.clipWords);
  const chatCommands = chatCommandsOf(body.chatCommands);
  const key = `${user.id}:${link.source}:${link.vod ?? link.channel}:${clipWords.join("|")}:${chatCommands.join(" ")}`;
  const kept = results.get(key);
  if (kept && kept.until > Date.now() && body.again !== true) {
    const say = ndjson(res);
    say({ type: "video", video: kept.result.video });
    say({ type: "done", ...kept.result });
    res.end();
    return;
  }

  if (scanning.has(user.id)) throw new Refused(409, "You're already finding clips in a stream. Wait for it to finish.");
  const unpaid = await mayScan(env, user, broadcastOf(link));
  limit(`scan:${user.id}`, 12, 3600, "That's a lot of streams for one hour. Try again later.");
  if (scans >= SERVER_SCANS) throw new Refused(503, "Lots of people are finding clips right now. Try again in a minute.");

  scans += 1;
  scanning.add(user.id);
  const abort = new AbortController();
  const stop = () => abort.abort(new Error("The page was closed."));
  res.on("close", stop);
  const say = ndjson(res);
  try {
    const result = await scan(link, { req, user, env, say, language: body.language, clipWords, chatCommands, trial: unpaid, fetchImpl, signal: abort.signal, sound });
    if (unpaid) await countTrialScan(env, user, result.video.id);
    if (results.size > 200) results.clear();
    results.set(key, { result, until: Date.now() + RESULT_HOURS * 3600_000 });
    say({ type: "done", ...result });
  } catch (error) {
    if (!abort.signal.aborted) {
      const known = error instanceof Refused || error instanceof StreamError;
      if (!known) console.error("clips:", error);
      say({ type: "error", status: known ? error.status : 500, error: known ? error.message : "Something went wrong finding clips. Try again." });
    }
  } finally {
    res.off("close", stop);
    scans -= 1;
    scanning.delete(user.id);
    res.end();
  }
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

/**
 * [start, end) of a broadcast as an MP4 cut on the pieces around it, at up to 1080 lines; `X-Clip-Offset` is where `start` falls in it.
 */
export async function handleVideo(req, res, env, fetchImpl = fetch) {
  if (req.method !== "GET") throw new Refused(405, "Use GET.");
  const user = await userFor(req, env);
  limit(`video:${user.id}`, 120, 3600, "That's a lot of clips for one hour. Try again later.");
  const query = new URL(req.url, "http://clips").searchParams;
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
    const offset = await writeStretch(vod, start, end, 1080, file, {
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
