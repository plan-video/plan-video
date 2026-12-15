// Reads public YouTube videos and past livestreams with yt-dlp, which keeps up with YouTube's changes;
// update it on the server now and then. A server YouTube asks to sign in can be given a cookies file.
// Chat replay is read the way youtube.com's own chat frame reads it, in samples, as yt-dlp only reads it whole.

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { pieceBytes } from "./audio.mjs";
import { StreamError, parsePieces, piecesBetween } from "./hls.mjs";
import { readChatBy, readChatStretch } from "./twitch.mjs";

const ID = /^[A-Za-z0-9_-]{11}$/;
const INFO_MINUTES = 30;
const infos = new Map();

/** `{ vod }` for a video, `{ channel }` (a path such as "@name") for a channel's latest stream, or null. */
export function parseYouTubeLink(input) {
  const text = String(input ?? "").trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return ID.test(parts[0] ?? "") ? { vod: parts[0] } : null;
  if (host !== "youtube.com") return null;
  const watched = url.searchParams.get("v");
  if (parts[0] === "watch" && ID.test(watched ?? "")) return { vod: watched };
  if (["live", "embed", "shorts", "v"].includes(parts[0]) && ID.test(parts[1] ?? "")) return { vod: parts[1] };
  if (parts[0]?.startsWith("@") && parts[0].length > 1) return { channel: parts[0] };
  if ((parts[0] === "channel" || parts[0] === "c" || parts[0] === "user") && parts[1]) return { channel: `${parts[0]}/${parts[1]}` };
  return null;
}

export function run(command, args, { timeout = 120_000, signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    // Its own process group: the standalone yt-dlp is a launcher plus a worker, and only a polite stop
    // to both lets the launcher delete the copy of itself it unpacked.
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true });
    let out = "";
    let err = "";
    const signalAll = (name) => {
      try {
        process.kill(-child.pid, name);
      } catch {}
    };
    const kill = () => {
      signalAll("SIGTERM");
      setTimeout(() => signalAll("SIGKILL"), 5000).unref();
    };
    const timer = setTimeout(kill, timeout);
    signal?.addEventListener("abort", kill, { once: true });
    let partial = "";
    child.stdout.on("data", (data) => {
      out += data;
      if (!onLine) return;
      const lines = (partial + data).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) onLine(line);
    });
    child.stderr.on("data", (data) => (err = (err + data).slice(-4000)));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error.code === "ENOENT" ? new StreamError(503, `${command} isn't installed on the server.`) : error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      if (signal?.aborted) reject(signal.reason ?? new Error("Stopped."));
      else if (code === 0) resolve(out);
      else reject(refusal(err));
    });
  });
}

/** yt-dlp's complaint in words a person can act on. */
export function refusal(stderr) {
  const text = String(stderr);
  if (/confirm your age|age-restricted/i.test(text)) return new StreamError(403, "That video is age-restricted, so it can't be read without a YouTube sign-in.");
  if (/members-only|join this channel|members only/i.test(text)) return new StreamError(403, "That video is for channel members only.");
  if (/private video/i.test(text)) return new StreamError(404, "That video is private.");
  if (/not a bot|sign in to confirm/i.test(text)) return new StreamError(503, "YouTube is blocking our server right now, so YouTube links can't be read. Twitch and Kick links still work.");
  if (/will begin|is live|live event/i.test(text)) return new StreamError(422, "That stream is still live. Try again once it has ended.");
  if (/unavailable|does not exist|not found|404/i.test(text)) return new StreamError(404, "That video isn't on YouTube any more.");
  return new StreamError(502, "YouTube couldn't be read. Try again in a moment.");
}

const PROGRESS = "planvideo-progress";

/** How much of the download is done, from a line of yt-dlp's progress as `youtubeAudio` asks for it; null for any other line. */
export function downloadShare(line) {
  if (!line.startsWith(`${PROGRESS} `)) return null;
  const [done, total, guess] = line.slice(PROGRESS.length + 1).split(" ").map(Number);
  const of = total > 0 ? total : guess > 0 ? guess : 0;
  return of && done >= 0 ? Math.min(1, done / of) : null;
}

// The service has no home folder for yt-dlp's cache. YouTube needs a JavaScript runtime, and yt-dlp only looks for deno itself.
export const ytArgs = (env) => ["--no-update", "--no-warnings", "--no-cache-dir", "--js-runtimes", `node:${process.execPath}`, ...(env.ytdlpCookies ? ["--cookies", env.ytdlpCookies] : [])];

// Up since 2009 and seen everywhere: when it can't be read, no YouTube link can.
const CHECK_VIDEO = "dQw4w9WgXcQ";
const CHECK_EVERY_MS = 30 * 60_000;
const RECHECK_MS = 5 * 60_000;

/** Health after one check, and when to check next. One failure can be a hiccup; two in a row are a problem. */
export function afterCheck(health, error, now) {
  if (!error) return { health: { ok: true, checkedAt: now }, next: CHECK_EVERY_MS };
  const failures = (health.failures ?? 0) + 1;
  if (failures < 2) return { health: { ...health, failures, checkedAt: now }, next: RECHECK_MS };
  return { health: { ok: false, problem: error.message, since: health.ok === false ? health.since : now, failures, checkedAt: now }, next: RECHECK_MS };
}

/** Asks YouTube now and then whether it still answers this server, for the watchdog to read at /api/clips/health. */
export function watchYouTube(env) {
  let health = { ok: null };
  const check = async () => {
    let error = null;
    try {
      await run(env.ytdlp || "yt-dlp", [...ytArgs(env), "--simulate", "--no-playlist", `https://www.youtube.com/watch?v=${CHECK_VIDEO}`], { timeout: 60_000 });
    } catch (caught) {
      error = caught;
    }
    const was = health.ok;
    const after = afterCheck(health, error, new Date().toISOString());
    health = after.health;
    if (health.ok === false && was !== false) console.warn(`clips: YouTube can't be read: ${health.problem}`);
    if (health.ok && was === false) console.log("clips: YouTube can be read again");
    setTimeout(check, after.next).unref();
  };
  setTimeout(check, 60_000).unref();
  return () => health;
}

async function info(id, env, signal) {
  const kept = infos.get(id);
  if (kept && kept.until > Date.now()) return kept.info;
  const text = await run(env.ytdlp || "yt-dlp", [...ytArgs(env), "-J", "--no-playlist", `https://www.youtube.com/watch?v=${id}`], { timeout: 60_000, signal });
  const parsed = JSON.parse(text);
  // Three quarters of a long video's details, and never read: kept, it ran the cache to hundreds of MB.
  delete parsed.automatic_captions;
  if (infos.size > 200) infos.clear();
  infos.set(id, { info: parsed, until: Date.now() + INFO_MINUTES * 60_000 });
  return parsed;
}

/** YouTube's seek-bar sheets as the browser shows them: the sharpest set that has them. */
export function youtubeStoryboard(formats) {
  const sheets = (Array.isArray(formats) ? formats : [])
    .filter((format) => /^sb\d$/.test(format?.format_id ?? "") && Array.isArray(format.fragments) && format.fragments.length)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const set = sheets.find((format) => (format.width ?? 0) <= 160) ?? sheets[0];
  if (!set) return null;
  const cols = Number(set.columns);
  const rows = Number(set.rows);
  const first = Number(set.fragments[0]?.duration);
  if (!(cols > 0 && rows > 0 && first > 0)) return null;
  const interval = first / (cols * rows);
  const images = set.fragments.map((fragment) => String(fragment.url ?? "")).filter(Boolean);
  return { images, width: Number(set.width) || 160, height: Number(set.height) || 90, cols, rows, interval, count: images.length * cols * rows };
}

/** "Most replayed" peaks as if viewers had clipped them, the busiest first. */
export function heatmapClips(heatmap) {
  return (Array.isArray(heatmap) ? heatmap : [])
    .filter((point) => Number.isFinite(point?.start_time) && Number.isFinite(point?.end_time) && point.value > 0.35)
    .sort((a, b) => b.value - a.value)
    .slice(0, 15)
    .map((point) => ({ start: point.start_time, duration: Math.max(5, point.end_time - point.start_time), views: Math.round(point.value * 10_000), title: "" }));
}

async function latest(channel, env, signal) {
  const text = await run(env.ytdlp || "yt-dlp", [...ytArgs(env), "--flat-playlist", "-I", "1:15", "--print", "%(id)s %(live_status)s", `https://www.youtube.com/${channel}/streams`], { timeout: 60_000, signal }).catch(() => "");
  const rows = text.split("\n").map((line) => line.trim().split(" ")).filter(([id]) => ID.test(id ?? ""));
  const done = rows.find(([, status]) => status === "was_live" || status === "not_live");
  if (!done) throw new StreamError(404, "That channel has no past livestreams on YouTube.");
  return done[0];
}

const CHANNEL_LIST = 36;

/**
 * A channel's latest past livestreams, from its Streams tab. YouTube has no viewer clips to list. `channel`
 * is a path such as "@name".
 */
export async function youtubeChannel(channel, env, signal) {
  let text;
  try {
    text = await run(env.ytdlp || "yt-dlp", [...ytArgs(env), "--flat-playlist", "-I", `1:${CHANNEL_LIST + 3}`, "-J", `https://www.youtube.com/${channel}/streams`], { timeout: 60_000, signal });
  } catch (error) {
    if (signal?.aborted || error?.status === 503) throw error;
    throw new StreamError(404, "There's no YouTube channel with that name, or it has never streamed.");
  }
  const data = JSON.parse(text);
  const streams = (Array.isArray(data?.entries) ? data.entries : []).flatMap((entry) => {
    if (!ID.test(entry?.id ?? "") || (entry.live_status && entry.live_status !== "was_live" && entry.live_status !== "not_live")) return [];
    const stamp = Number(entry.release_timestamp ?? entry.timestamp);
    return [{
      id: `yt:${entry.id}`,
      source: "youtube",
      title: String(entry.title ?? ""),
      seconds: Math.round(Number(entry.duration) || 0),
      createdAt: Number.isFinite(stamp) && stamp > 0 ? new Date(stamp * 1000).toISOString() : null,
      game: "",
      thumb: `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg`,
    }];
  });
  const avatar = (Array.isArray(data?.thumbnails) ? data.thumbnails : []).find((thumb) => thumb?.id === "avatar_uncropped")?.url;
  return {
    channel: {
      source: "youtube",
      login: channel,
      name: String(data?.channel ?? data?.uploader ?? channel).replace(/ - Live$/, ""),
      picture: typeof avatar === "string" && avatar.startsWith("https://") ? avatar.replace(/=s\d+$/, "=s88") : null,
    },
    streams: streams.slice(0, CHANNEL_LIST),
    clips: [],
  };
}

export async function findYouTubeVideo(link, env, signal) {
  const id = link.vod ?? (await latest(link.channel, env, signal));
  const data = await info(id, env, signal);
  if (data.is_live || data.live_status === "is_live" || data.live_status === "is_upcoming") throw new StreamError(422, "That stream is still live. Try again once it has ended.");
  const stamp = Number(data.release_timestamp ?? data.timestamp);
  return {
    id: `yt:${id}`,
    source: "youtube",
    title: String(data.title ?? ""),
    seconds: Math.round(Number(data.duration) || 0),
    channel: String(data.channel ?? data.uploader ?? ""),
    login: String(data.uploader_id ?? data.channel_id ?? ""),
    game: String(data.categories?.[0] ?? ""),
    language: typeof data.language === "string" ? data.language : null,
    createdAt: Number.isFinite(stamp) ? new Date(stamp * 1000).toISOString() : null,
    recording: false,
    poster: typeof data.thumbnail === "string" && data.thumbnail.startsWith("https://") ? data.thumbnail : null,
    storyboard: youtubeStoryboard(data.formats),
    heatmap: data.heatmap ?? null,
    hasChat: !!data.subtitles?.live_chat,
    videoId: id,
  };
}

/** The whole soundtrack, small, into `dir`; returns its path. */
export async function youtubeAudio(id, dir, env, signal, onShare) {
  const out = await run(
    env.ytdlp || "yt-dlp",
    [
      ...ytArgs(env),
      "-q",
      ...(onShare ? ["--progress", "--newline", "--progress-template", `download:${PROGRESS} %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s`] : []),
      "-f",
      "139/140/bestaudio[ext=m4a]/bestaudio",
      "-N",
      "8",
      "-o",
      join(dir, "audio.%(ext)s"),
      "--print",
      "after_move:filepath",
      "--no-simulate",
      `https://www.youtube.com/watch?v=${id}`,
    ],
    {
      timeout: 900_000,
      signal,
      onLine: (line) => {
        const share = downloadShare(line);
        if (share !== null) onShare?.(share);
      },
    },
  );
  const path = out
    .trim()
    .split("\n")
    .filter((line) => !line.startsWith(PROGRESS))
    .pop();
  if (!path) throw new StreamError(502, "YouTube didn't send the video's sound.");
  return path;
}

const PAGE_HEADERS = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "accept-language": "en" };
const CHAT_TIMEOUT_MS = 15_000;
const PAGE_AHEAD = 20;

/** YouTube's chat badges as the Twitch ones that mean the same; a member's own picture reads as subscriber. */
const YOUTUBE_BADGES = { OWNER: "broadcaster", MODERATOR: "moderator", VERIFIED: "verified" };

/** The chat messages in one of YouTube's replay actions, as `{ id, t, text, name, badges }`. */
export function chatMessages(item) {
  const action = item?.replayChatItemAction;
  const t = Number(action?.videoOffsetTimeMsec) / 1000;
  if (!Number.isFinite(t)) return [];
  return (action.actions ?? []).flatMap((entry) => {
    const renderer = entry?.addChatItemAction?.item?.liveChatTextMessageRenderer;
    const text = (renderer?.message?.runs ?? []).map((run) => run.text ?? run.emoji?.shortcuts?.[0] ?? "").join("").slice(0, 200);
    const badges = (renderer?.authorBadges ?? []).map((badge) => YOUTUBE_BADGES[badge?.liveChatAuthorBadgeRenderer?.icon?.iconType] ?? (badge?.liveChatAuthorBadgeRenderer?.customThumbnail ? "subscriber" : null)).filter(Boolean);
    const emotes = Object.fromEntries((renderer?.message?.runs ?? []).flatMap((run) => (run.emoji?.isCustomEmoji && run.emoji.shortcuts?.[0] && run.emoji.image?.thumbnails?.length ? [[run.emoji.shortcuts[0], run.emoji.image.thumbnails.at(-1).url]] : [])));
    return text ? [{ id: String(renderer.id ?? ""), t, text, emotes, name: String(renderer.authorName?.simpleText ?? "").replace(/^@/, ""), badges }] : [];
  });
}

const REPLAY_URL = "https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?prettyPrint=false";
const timeoutOr = (signal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]) : AbortSignal.timeout(CHAT_TIMEOUT_MS));
const replayRequest = (continuation, second, version, signal) => ({
  method: "POST",
  headers: { ...PAGE_HEADERS, "content-type": "application/json" },
  body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: version, hl: "en" } }, continuation, currentPlayerState: { playerOffsetMs: String(Math.round(second * 1000)) } }),
  signal: timeoutOr(signal),
});

/** The page after `continuation`, played from `second`: its messages and the next page's continuation. */
async function replayPage(continuation, second, start, fetchImpl, signal) {
  const res = await fetchImpl(REPLAY_URL, replayRequest(continuation, second, start.version, signal));
  if (!res.ok) return { messages: [], next: null };
  const chat = (await res.json())?.continuationContents?.liveChatContinuation;
  return {
    messages: (chat?.actions ?? []).flatMap(chatMessages).sort((a, b) => a.t - b.t),
    next: chat?.continuations?.find((entry) => entry.liveChatReplayContinuationData)?.liveChatReplayContinuationData?.continuation ?? null,
  };
}

async function pageText(url, fetchImpl, signal) {
  const res = await fetchImpl(url, { headers: PAGE_HEADERS, signal: timeoutOr(signal) });
  return res.ok ? res.text() : "";
}

const SEEK = /"playerSeekContinuationData":\{"continuation":"([^"]+)"/;

/** What reading the video's chat replay at any second needs, as its own player gets it, or null. */
async function chatStart(id, fetchImpl, signal) {
  const watch = await pageText(`https://www.youtube.com/watch?v=${id}&hl=en`, fetchImpl, signal);
  const version = watch.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1];
  const reload = watch.match(/"reloadContinuationData":\{"continuation":"([^"]+)"/)?.[1];
  if (!version || !reload) return null;
  const frame = await pageText(`https://www.youtube.com/live_chat_replay?continuation=${reload}&hl=en`, fetchImpl, signal);
  // The frame opens on "Top chat replay", which leaves messages out; its menu's "Live chat replay" has them all.
  const live = frame.match(/"title":"Live chat replay","selected":(?:true|false),"continuation":\{"reloadContinuationData":\{"continuation":"([^"]+)"/)?.[1];
  if (live) {
    const res = await fetchImpl(REPLAY_URL, replayRequest(live, 0, version, signal));
    const seek = res.ok ? JSON.stringify((await res.json())?.continuationContents?.liveChatContinuation?.continuations ?? []).match(SEEK)?.[1] : null;
    if (seek) return { version, seek };
  }
  const seek = frame.match(SEEK)?.[1];
  return seek ? { version, seek } : null;
}

/**
 * Chat replay, when the video was a livestream that kept it, read in samples like Twitch's. YouTube's page at a
 * second mostly holds what came before it, so the pages after are followed until it reads on like Twitch's.
 */
export async function youtubeChat(id, seconds, { fetchImpl = fetch, signal, onShare, pause } = {}) {
  const pageAt = await youtubePages(id, fetchImpl, signal);
  return pageAt ? readChatBy(pageAt, seconds, { signal, onShare, ...(pause ? { pause } : {}) }) : [];
}

/** The video's messages in [from, to) with who wrote them, read whole; [] when it kept no chat. */
export async function youtubeChatStretch(id, from, to, { fetchImpl = fetch, signal, pause } = {}) {
  const pageAt = await youtubePages(id, fetchImpl, signal);
  return pageAt ? readChatStretch(pageAt, from, to, { signal, ...(pause ? { pause } : {}) }) : [];
}

/** Reads the replay's page at a second, or null when the video kept no chat. */
async function youtubePages(id, fetchImpl, signal) {
  const start = await chatStart(id, fetchImpl, signal);
  if (!start) return null;
  return async (second) => {
    let { messages, next } = await replayPage(start.seek, second, start, fetchImpl, signal);
    for (let follow = 0; next && follow < 5 && messages.filter((message) => message.t >= second).length < PAGE_AHEAD; follow++) {
      const after = await replayPage(next, second, start, fetchImpl, signal);
      messages = [...messages, ...after.messages];
      next = after.next;
    }
    // Past the last message YouTube still answers with the ones before it: a mark past every stretch ends the read.
    if (!next && !messages.some((message) => message.t >= second)) messages.push({ id: "", t: Infinity, text: "" });
    return messages;
  };
}

/**
 * YouTube's HLS renditions: the sharpest H.264 picture up to `lines` tall and the best sound. They come in
 * six-second pieces whose lists line up, so a stretch is read piece by piece like Twitch's. Signed in, YouTube
 * offers no sound on its own and the pictures carry it instead; then `sound` is null.
 */
export function youtubeRenditions(formats, lines) {
  const list = (Array.isArray(formats) ? formats : []).filter((format) => format?.protocol === "m3u8_native" && format.url);
  const sound = list.filter((format) => format.vcodec === "none" || !format.vcodec).sort((a, b) => (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0))[0] ?? null;
  const picture = list
    .filter((format) => String(format.vcodec ?? "").startsWith("avc1") && (format.height ?? 0) <= lines && (sound || (format.acodec && format.acodec !== "none")))
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.fps ?? 0) - (a.fps ?? 0))[0];
  return picture ? { picture, sound } : null;
}

async function piecesOf(format, signal) {
  const res = await fetch(format.url, { headers: format.http_headers, signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]) }).catch(() => null);
  if (!res?.ok) throw new StreamError(502, "YouTube didn't send that video's picture.");
  return parsePieces(await res.text(), format.url).pieces;
}

async function writePieces(pieces, file, headers, signal) {
  const out = createWriteStream(file);
  try {
    for await (const chunk of pieceBytes(null, pieces, { signal, headers })) if (!out.write(chunk)) await new Promise((done) => out.once("drain", done));
  } finally {
    await new Promise((done) => out.end(done));
  }
}

/** [start, end) as an MP4 at `out`, without re-encoding; returns where `start` falls in it. */
export async function youtubeStretch(id, start, end, lines, out, env, signal) {
  const data = await info(id, env, signal);
  const chosen = youtubeRenditions(data.formats, lines);
  if (!chosen) throw new StreamError(502, "YouTube didn't offer that video's picture.");
  const [pictures, sounds] = await Promise.all([piecesOf(chosen.picture, signal), chosen.sound ? piecesOf(chosen.sound, signal) : []]);
  const wanted = piecesBetween(pictures, start, end);
  if (!wanted.length) throw new StreamError(416, "That stretch is past the end of the video.");
  const first = wanted[0].start;
  const heard = sounds.filter((piece) => piece.start >= first - 0.01 && piece.start < wanted[wanted.length - 1].start + wanted[wanted.length - 1].duration - 0.01);
  const picture = `${out}.picture.ts`;
  const sound = `${out}.sound.aac`;
  try {
    await Promise.all([writePieces(wanted, picture, chosen.picture.http_headers, signal), chosen.sound && writePieces(heard, sound, chosen.sound.http_headers, signal)]);
    const inputs = chosen.sound ? ["-i", picture, "-i", sound, "-map", "0:v:0", "-map", "1:a:0"] : ["-i", picture, "-map", "0:v:0", "-map", "0:a:0"];
    await run(env.ffmpeg || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...inputs, "-c", "copy", "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "-f", "mp4", out], { timeout: 120_000, signal });
    return start - first;
  } finally {
    await Promise.all([rm(picture, { force: true }), rm(sound, { force: true })]).catch(() => {});
  }
}
