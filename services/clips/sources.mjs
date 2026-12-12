// One way in for each platform a stream can come from: its broadcast, sound, chat and viewers' picks,
// and stretches of its picture.

import { spawn } from "node:child_process";

import { StreamError, pickVideo, piecesBetween, readPieces } from "./hls.mjs";
import { curlFetch, findKickClips, findKickVideo, kickChannel, kickClipUrl, kickHeaders, kickChatStretch, kickStreamClips, parseKickLink, readKickChat } from "./kick.mjs";
import { findPlaylists, findVideo, findViewerClips, parseTwitchLink, readChat, readStoryboard, twitchChannel, twitchChatStretch, twitchClipUrl, twitchStreamClips } from "./twitch.mjs";
import { findYouTubeVideo, heatmapClips, parseYouTubeLink, youtubeAudio, youtubeChannel, youtubeChat, youtubeChatStretch, youtubeStretch } from "./youtube.mjs";
import { pieceBytes } from "./audio.mjs";
import { parseMaster } from "./hls.mjs";

/** The platform and what the link names there, or null. */
export function parseLink(input) {
  const kick = parseKickLink(input);
  if (kick) return { source: "kick", ...kick };
  const youtube = parseYouTubeLink(input);
  if (youtube) return { source: "youtube", ...youtube };
  const twitch = parseTwitchLink(input);
  if (twitch) return { source: "twitch", ...twitch };
  return null;
}

const KICK_ID = /^kick:([a-z0-9_-]{2,30})-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const YOUTUBE_ID = /^yt:([A-Za-z0-9_-]{11})$/;
const TWITCH_CLIP_ID = /^twclip:([A-Za-z0-9_-]{4,100})$/;
const KICK_CLIP_ID = /^kickclip:(clip_[0-9A-Z]{26})$/;

/**
 * A broadcast's id as the browser keeps it: Twitch's number, "kick:" and the channel and video, or "yt:" and the video.
 * A viewer's clip is "twclip:" or "kickclip:" and the clip's own id, and opens like a short broadcast.
 */
export function sourceOfId(id) {
  if (/^\d{6,12}$/.test(id)) return { source: "twitch", vod: id };
  const kick = KICK_ID.exec(id);
  if (kick) return { source: "kick", channel: kick[1], vod: kick[2] };
  const youtube = YOUTUBE_ID.exec(id);
  if (youtube) return { source: "youtube", vod: youtube[1] };
  const twitchClip = TWITCH_CLIP_ID.exec(id);
  if (twitchClip) return { source: "twitch", clip: twitchClip[1] };
  const kickClip = KICK_CLIP_ID.exec(id);
  if (kickClip) return { source: "kick", clip: kickClip[1] };
  return null;
}

const CHANNEL_NAMES = { twitch: /^[a-zA-Z0-9_]{2,25}$/, kick: /^[a-zA-Z0-9_-]{2,30}$/, youtube: /^[a-zA-Z0-9_.-]{3,30}$/ };

/** A channel from its link, or from its name on `source`; null when it can't be one. */
export function parseChannel(source, input) {
  const text = String(input ?? "").trim();
  const linked = parseLink(text);
  if (linked) return linked.channel && !linked.vod ? { source: linked.source, login: linked.channel } : null;
  const name = text.replace(/^@/, "");
  if (!Object.hasOwn(CHANNEL_NAMES, source) || !CHANNEL_NAMES[source].test(name)) return null;
  return { source, login: source === "youtube" ? `@${name}` : name.toLowerCase() };
}

/** The channel's name and picture, its latest past broadcasts, and its viewers' clips of the last month. */
export function readChannel(channel, { fetchImpl = fetch, env = {}, signal } = {}) {
  if (channel.source === "kick") return kickChannel(channel.login, env.kickFetch ?? curlFetch);
  if (channel.source === "youtube") return youtubeChannel(channel.login, env, signal);
  return twitchChannel(channel.login, fetchImpl);
}

/** Viewers' clips of a broadcast, most viewed first; YouTube keeps none anyone else can read. */
export async function readStreamClips(id, { fetchImpl = fetch, env = {} } = {}) {
  const found = sourceOfId(id);
  if (!found?.vod) throw new StreamError(400, "That isn't a broadcast.");
  if (found.source === "twitch") return twitchStreamClips(found.vod, fetchImpl);
  if (found.source === "kick") {
    const ask = env.kickFetch ?? curlFetch;
    return kickStreamClips(await findKickVideo(found, ask), ask);
  }
  return [];
}

/** What the browser is told about a broadcast. */
const shown = ({ id, source, title, seconds, channel, login, game, language, createdAt, recording, poster }) => ({ id, source, title, seconds, channel, login, game, language: language ?? null, createdAt, recording, poster: poster ?? null });

async function readText(url, fetchImpl, headers) {
  let res;
  try {
    res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new StreamError(502, "The stream couldn't be reached. Try again in a moment.");
  }
  if (!res.ok) throw new StreamError(502, `The stream's host answered ${res.status}.`);
  return res.text();
}

/** A frame of each moment, small, for streams with no storyboard: a data URL or nothing. */
async function frameAt(audio, seconds, { fetchImpl, ffmpeg = "ffmpeg", signal }) {
  const piece = audio.pieces?.find((entry) => entry.start <= seconds && entry.start + entry.duration > seconds);
  if (!piece) return null;
  const chunks = [];
  await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(Math.max(0, seconds - piece.start)), "-i", "pipe:0", "-frames:v", "1", "-vf", "scale=256:-2", "-q:v", "6", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], { stdio: ["pipe", "pipe", "ignore"] });
    child.stdout.on("data", (data) => chunks.push(data));
    child.on("error", reject);
    child.on("close", resolve);
    child.stdin.on("error", () => {});
    (async () => {
      for await (const chunk of pieceBytes(audio.init, [piece], { fetchImpl, signal, headers: audio.headers })) child.stdin.write(chunk);
      child.stdin.end();
    })().catch(() => child.kill("SIGKILL"));
  });
  const jpeg = Buffer.concat(chunks);
  return jpeg.length ? `data:image/jpeg;base64,${jpeg.toString("base64")}` : null;
}

/**
 * Opens a broadcast for a scan. `dir` is somewhere to keep downloads while it runs. The result's
 * `video` is safe to send; the rest reads the stream.
 */
export async function openSource(link, { fetchImpl = fetch, env = {}, dir, signal }) {
  if (link.source === "kick") {
    const ask = env.kickFetch ?? curlFetch;
    const video = await findKickVideo(link, ask);
    const lists = parseMaster(await readText(video.master, fetchImpl, kickHeaders), video.master);
    // Kick has no sound-only rendition; its smallest picture is the next lightest thing.
    const smallest = lists.filter((entry) => entry.height > 0).sort((a, b) => a.height - b.height)[0];
    if (!smallest) throw new StreamError(502, "Kick didn't offer that broadcast's sound.");
    return {
      video: { ...shown(video), storyboard: null },
      audio: async () => ({ ...(await readPieces(smallest.url, fetchImpl, kickHeaders)), headers: kickHeaders }),
      chat: (seconds, stop, onShare) => readKickChat(video, { fetchImpl: ask, signal: stop, onShare }),
      clips: () => findKickClips(video, ask),
      thumbs: (audio, times) => Promise.all(times.map((time) => frameAt(audio, time, { fetchImpl, ffmpeg: env.ffmpeg, signal }).catch(() => null))),
    };
  }
  if (link.source === "youtube") {
    const video = await findYouTubeVideo(link, env, signal);
    return {
      video: { ...shown(video), storyboard: video.storyboard },
      audio: async (onShare) => ({ file: await youtubeAudio(video.videoId, dir, env, signal, onShare) }),
      chat: (seconds, stop, onShare) => (video.hasChat ? youtubeChat(video.videoId, seconds, { fetchImpl, signal: stop, onShare }) : Promise.resolve([])),
      clips: async () => heatmapClips(video.heatmap),
    };
  }
  const video = await findVideo(link, fetchImpl);
  const { previews, ...rest } = video;
  const lists = await findPlaylists(video.id, fetchImpl);
  const audioList = lists.find((entry) => entry.name === "audio_only");
  if (!audioList) throw new StreamError(502, "Twitch didn't offer that broadcast's sound.");
  const storyboard = await readStoryboard(previews, fetchImpl);
  return {
    video: { ...shown({ ...rest, source: "twitch" }), storyboard },
    audio: () => readPieces(audioList.url, fetchImpl),
    chat: (seconds, stop, onShare) => readChat(video.id, seconds, { fetchImpl, signal: stop, onShare }),
    clips: () => findViewerClips(video.id, fetchImpl),
  };
}

/** Badges by the names the chat look draws them under; each platform's own names for the same badge lead to one. */
const BADGE_NAMES = { premium: "prime", partner: "verified", "artist-badge": "artist" };
const DRAWN_BADGES = new Set(["broadcaster", "moderator", "vip", "founder", "subscriber", "verified", "prime", "turbo", "artist", "staff", "admin"]);

/** Where an emote's picture may be read from: Twitch's and YouTube's servers, or Kick's through plan.video. */
const EMOTE_URL = /^(https:\/\/static-cdn\.jtvnw\.net\/emoticons\/v2\/[\w-]+\/static\/dark\/3\.0|https:\/\/yt3\.ggpht\.com\/[\w=./-]+|\/api\/clips\/emote\?kick=\d{1,12})$/;

/** A message as the browser gets it: a name, a #RRGGBB colour or "", only badges the chat look can draw, and its emotes' pictures by word. */
export function chatEntry({ t, text, name = "", color = "", badges = [], emotes = {} }) {
  const said = String(text).trim();
  const drawn = [...new Set(badges.map((badge) => BADGE_NAMES[badge] ?? badge).filter((badge) => DRAWN_BADGES.has(badge)))];
  const words = new Set(said.split(/\s+/));
  const pictures = Object.entries(emotes).filter(([word, url]) => words.has(word) && word.length <= 50 && EMOTE_URL.test(String(url))).slice(0, 30);
  return { t, text: said, name: String(name).trim().slice(0, 25), color: /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : "", badges: drawn, ...(pictures.length ? { emotes: Object.fromEntries(pictures) } : {}) };
}

/** Every chat message of [from, to) of a broadcast by its browser id, with who wrote it; [] where it kept no chat. */
export async function stretchChat(id, from, to, { fetchImpl = fetch, env = {}, signal } = {}) {
  const at = sourceOfId(id);
  if (!at?.vod) return [];
  let messages;
  if (at.source === "kick") {
    const ask = env.kickFetch ?? curlFetch;
    messages = await kickChatStretch(await findKickVideo(at, ask), from, to, { fetchImpl: ask, signal });
  } else if (at.source === "youtube") messages = await youtubeChatStretch(at.vod, from, to, { fetchImpl, signal });
  else messages = await twitchChatStretch(at.vod, from, to, { fetchImpl, signal });
  return messages.map(chatEntry).filter((message) => message.text);
}

/** The broadcast a link names, as safe to send, without opening its stream. */
export async function lookUp(link, { fetchImpl = fetch, env = {}, signal } = {}) {
  if (link.source === "kick") return shown(await findKickVideo(link, env.kickFetch ?? curlFetch));
  if (link.source === "youtube") return shown(await findYouTubeVideo(link, env, signal));
  const { previews, ...rest } = await findVideo(link, fetchImpl);
  return shown({ ...rest, source: "twitch" });
}

/** A clip's MP4 or HLS address as an ordinary MP4 at `out`, without re-encoding. */
function copyToMp4(url, out, ffmpeg = "ffmpeg", signal) {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-protocol_whitelist", "https,tls,tcp,crypto", "-i", url, "-c", "copy", "-movflags", "+faststart", "-f", "mp4", out];
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const kill = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", kill, { once: true });
    child.stderr.on("data", (data) => (stderr = (stderr + data).slice(-2000)));
    child.on("error", (error) => reject(error.code === "ENOENT" ? new StreamError(503, "ffmpeg isn't installed on the server.") : error));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", kill);
      if (signal?.aborted) reject(signal.reason);
      else if (code !== 0) {
        // ffmpeg's words can hold the signed address, so they stay in the log.
        console.warn("clips: copying a clip failed:", stderr.trim().split("\n").at(-1) ?? code);
        reject(new StreamError(502, "The clip couldn't be read. Try again in a moment."));
      } else resolve();
    });
  });
}

/** The HLS pieces covering [start, end) at up to `lines` tall, for Twitch and Kick. */
async function hlsStretch(lists, start, end, lines, fetchImpl, headers, signal) {
  const picture = pickVideo(lists, lines);
  if (!picture) throw new StreamError(502, "The stream didn't offer its picture.");
  const { init, pieces } = await readPieces(picture.url, fetchImpl, headers);
  const wanted = piecesBetween(pieces, start, end);
  if (!wanted.length) throw new StreamError(416, "That stretch is past the end of the broadcast.");
  return { chunks: pieceBytes(init, wanted, { fetchImpl, headers, signal }), offset: start - wanted[0].start };
}

const playlists = new Map();

async function cachedLists(key, read) {
  const kept = playlists.get(key);
  if (kept && kept.until > Date.now()) return kept.lists;
  const lists = await read();
  if (playlists.size > 500) playlists.clear();
  playlists.set(key, { lists, until: Date.now() + 10 * 60_000 });
  return lists;
}

/**
 * Writes [start, end) of broadcast `id` to `out` as an MP4 starting at 0, and returns where `start`
 * falls in it. `remux` joins HLS pieces into the file without re-encoding.
 */
export async function writeStretch(id, start, end, lines, out, { fetchImpl = fetch, env = {}, remux, signal }) {
  const which = sourceOfId(id);
  if (!which) throw new StreamError(400, "That broadcast can't be read.");
  if (which.clip) {
    // A clip is short enough to send whole, so its own start is the file's.
    const url = which.source === "kick" ? await kickClipUrl(which.clip, env.kickFetch ?? curlFetch) : await twitchClipUrl(which.clip, lines, fetchImpl);
    await copyToMp4(url, out, env.ffmpeg, signal);
    return start;
  }
  if (which.source === "youtube") return youtubeStretch(which.vod, start, end, lines, out, env, signal);
  let lists;
  let headers;
  if (which.source === "kick") {
    headers = kickHeaders;
    lists = await cachedLists(id, async () => {
      const video = await findKickVideo(which, env.kickFetch ?? curlFetch);
      return parseMaster(await readText(video.master, fetchImpl, kickHeaders), video.master);
    });
  } else lists = await cachedLists(id, () => findPlaylists(which.vod, fetchImpl));
  const { chunks, offset } = await hlsStretch(lists, start, end, lines, fetchImpl, headers, signal);
  await remux(chunks, out);
  return offset;
}
