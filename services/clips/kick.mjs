// Reads public Kick broadcasts through the APIs kick.com's own site uses; no keys needed.
// Kick's video is Amazon IVS, the same HLS as Twitch's, so the pieces are read the same way.

import { spawn } from "node:child_process";

import { StreamError } from "./hls.mjs";

const SITE = "https://kick.com";
/** Past broadcasts moved here in December 2026, asked by the channel's number and given new ids. */
const VIDEOS = "https://web.kick.com/api/v1/channels";
const TIMEOUT_MS = 15_000;
// kick.com answers browsers; a bare client is often turned away by its firewall.
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-zA-Z0-9_-]{2,30}$/;
const NOT_CHANNELS = new Set(["video", "videos", "categories", "category", "browse", "following", "search", "dashboard", "clips", "terms", "privacy"]);
/** When chat is busy, one page a this-many-seconds stretch stands for it, longer streams spreading wider. */
const CHAT_STEP = 20;
/** Kick slows down a client that asks much more than this for one broadcast. */
const CHAT_PAGES = 150;
const CHAT_AT_ONCE = 4;
const BUSY_TRIES = 4;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `{ channel, vod }` for a past broadcast, `{ channel }` for a channel's latest, or null. */
export function parseKickLink(input) {
  let url;
  try {
    const text = String(input ?? "").trim();
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!/^(www\.)?kick\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 3 && parts[1] === "videos" && SLUG.test(parts[0]) && UUID.test(parts[2])) return { channel: parts[0].toLowerCase(), vod: parts[2].toLowerCase() };
  if (parts.length === 1 && SLUG.test(parts[0]) && !NOT_CHANNELS.has(parts[0].toLowerCase())) return { channel: parts[0].toLowerCase() };
  if (parts.length === 2 && parts[1] === "videos" && SLUG.test(parts[0])) return { channel: parts[0].toLowerCase() };
  return null;
}

/**
 * kick.com's firewall turns away Node's own HTTP client by how it connects, but lets curl through, so
 * its API is asked with curl. Answers like fetch, as far as this file uses it.
 */
export function curlFetch(url, { headers = {}, signal } = {}) {
  return new Promise((resolve, reject) => {
    const args = ["-s", "--compressed", "--max-time", String(TIMEOUT_MS / 1000), "-w", "\n%{http_code}"];
    for (const [name, value] of Object.entries(headers)) args.push("-H", `${name}: ${value}`);
    const child = spawn("curl", [...args, url], { stdio: ["ignore", "pipe", "ignore"] });
    const kill = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", kill, { once: true });
    let out = "";
    child.stdout.on("data", (data) => (out += data));
    child.on("error", (error) => reject(error.code === "ENOENT" ? new StreamError(503, "curl isn't installed on the server.") : error));
    child.on("close", () => {
      signal?.removeEventListener("abort", kill);
      const cut = out.lastIndexOf("\n");
      const status = Number(out.slice(cut + 1)) || 0;
      const body = out.slice(0, Math.max(0, cut));
      resolve({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });
    });
  });
}

/** Kick's JSON at `path` on kick.com, or a full address; null when it isn't there. A "slow down" is waited out a few times. */
async function kickJson(path, fetchImpl, pause = wait) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(path.startsWith("https://") ? path : `${SITE}${path}`, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new StreamError(502, "Kick couldn't be reached. Try again in a moment.");
    }
    if (res.status === 429 && attempt < BUSY_TRIES) {
      await pause(1000 * 2 ** attempt);
      continue;
    }
    if (res.status === 404) return null;
    if (res.status === 429) throw new StreamError(503, "Kick is busy. Try again in a few minutes.");
    if (!res.ok) throw new StreamError(502, `Kick answered ${res.status}. Try again in a moment.`);
    return res.json().catch(() => null);
  }
}

/** Kick writes an emote as `[emote:123:name]`; the name is what people mean by it. */
export const chatText = (content) => String(content ?? "").replace(/\[emote:\d+:([^\]]+)\]/g, "$1").slice(0, 200);

/** Each emote's name in a message, with where its picture is read: through plan.video, as Kick's can't be drawn on a page. */
export const kickEmotes = (content) => Object.fromEntries([...String(content ?? "").matchAll(/\[emote:(\d+):([^\]]+)\]/g)].map(([, id, name]) => [name, `/api/clips/emote?kick=${id}`]));

const toTime = (value) => {
  const ms = Date.parse(String(value ?? "").replace(" ", "T").replace(/(T[\d:.]+)$/, "$1Z"));
  return Number.isFinite(ms) ? ms : null;
};

/** A broadcast's id as the browser keeps it: Kick's video ids are only found under their channel. */
export const kickVideoId = (login, uuid) => `kick:${login}-${uuid}`;

async function findChannel(slug, fetchImpl) {
  const channel = await kickJson(`/api/v2/channels/${encodeURIComponent(slug)}`, fetchImpl);
  if (!channel?.slug || channel.id == null) throw new StreamError(404, "There's no Kick channel with that name.");
  return channel;
}

const onKick = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /(^|\.)kick\.com$/.test(parsed.hostname);
  } catch {
    return false;
  }
};

/** The broadcast, with what the scan needs to read it. */
export async function findKickVideo(link, fetchImpl = curlFetch) {
  const channel = await findChannel(link.channel, fetchImpl);
  const videos = `${VIDEOS}/${encodeURIComponent(channel.id)}/videos`;
  let uuid = link.vod;
  if (!uuid) {
    const list = await kickJson(videos, fetchImpl);
    const latest = (Array.isArray(list?.data) ? list.data : []).find((entry) => UUID.test(entry?.id ?? "") && !entry.is_live);
    if (!latest) throw new StreamError(404, "That channel has no past broadcasts on Kick.");
    uuid = latest.id;
  }
  const video = (await kickJson(`${videos}/${encodeURIComponent(uuid)}`, fetchImpl))?.data;
  const master = String(video?.recording_url ?? "");
  if (!onKick(master)) throw new StreamError(404, "That broadcast isn't on Kick any more, or it's private.");
  const login = video.channel?.slug || channel.slug;
  const started = toTime(video.start_time);
  const seconds = Math.round(Number(video.duration) || 0);
  return {
    id: kickVideoId(login, String(video.id ?? uuid).toLowerCase()),
    source: "kick",
    title: String(video.title ?? ""),
    seconds,
    channel: video.channel?.username || channel.user?.username || login,
    login,
    game: video.category?.name || "",
    language: typeof video.language === "string" ? video.language : null,
    createdAt: started ? new Date(started).toISOString() : null,
    recording: !!video.is_live,
    poster: broadcastThumb(master, seconds),
    // For the scan, not the browser.
    master,
    channelId: channel.id,
    startedAt: started,
  };
}

/**
 * Chat by time from Kick's history, which comes about sixteen messages a page. Every page is read while
 * chat is quiet; when a page covers less than `CHAT_STEP` seconds the rest of that stretch is skipped,
 * and its messages weigh for the whole stretch so busy stretches still read as busy.
 */
export async function readKickChat(video, { fetchImpl = curlFetch, step = CHAT_STEP, atOnce = CHAT_AT_ONCE, pause = wait, signal, onShare } = {}) {
  if (video.channelId === null || video.startedAt === null || !video.seconds) return [];
  step = Math.max(step, Math.ceil(video.seconds / CHAT_PAGES));
  const stretches = [];
  const part = Math.ceil(video.seconds / atOnce);
  for (let from = 0; from < video.seconds; from += part) stretches.push([from, Math.min(video.seconds, from + part)]);
  const covered = stretches.map(() => 0);
  const reached = (i, seconds) => {
    covered[i] = seconds;
    onShare?.(covered.reduce((sum, part) => sum + part, 0) / video.seconds);
  };
  const read = async ([from, to], i) => {
    const out = [];
    let at = from;
    let quiet = 0;
    while (at < to && quiet < 3 && !signal?.aborted) {
      reached(i, at - from);
      const when = new Date(video.startedAt + at * 1000).toISOString();
      let page;
      try {
        page = await kickJson(`/api/v2/channels/${video.channelId}/messages?start_time=${encodeURIComponent(when)}`, fetchImpl, pause);
      } catch {
        quiet += 1;
        at += step;
        continue;
      }
      const answered = (page?.data?.messages ?? []).flatMap((message) => {
        const ms = toTime(message?.created_at);
        return ms === null ? [] : [{ t: (ms - video.startedAt) / 1000, text: chatText(message.content) }];
      });
      const messages = answered.filter((message) => message.t >= at && message.t < to);
      // A page that runs past the stretch read it to the end: what's left of it was all there was.
      if (answered.some((message) => message.t >= to)) {
        out.push(...messages);
        break;
      }
      if (!messages.length) {
        at += step;
        continue;
      }
      const last = messages[messages.length - 1].t;
      const covered = Math.max(1, last - at);
      const next = Math.max(last + 0.5, at + step);
      const weight = (next - at) / covered;
      for (const message of messages) out.push(weight > 1.05 ? { ...message, weight } : message);
      at = next;
    }
    reached(i, to - from);
    return out;
  };
  const results = await Promise.all(stretches.map(read));
  return results.flat().sort((a, b) => a.t - b.t);
}

/** Every message of [from, to) with who wrote it, read whole rather than in samples, for showing on a clip. */
export async function kickChatStretch(video, from, to, { fetchImpl = curlFetch, pause = wait, signal } = {}) {
  if (video.channelId === null || video.startedAt === null) return [];
  const seen = new Set();
  const out = [];
  let at = from;
  while (at < to && !signal?.aborted) {
    const when = new Date(video.startedAt + at * 1000).toISOString();
    const page = await kickJson(`/api/v2/channels/${video.channelId}/messages?start_time=${encodeURIComponent(when)}`, fetchImpl, pause).catch(() => null);
    const answered = (page?.data?.messages ?? []).flatMap((message) => {
      const ms = toTime(message?.created_at);
      if (ms === null) return [];
      const identity = message.sender?.identity;
      const badges = (identity?.badges ?? []).map((badge) => String(badge?.type ?? "")).filter(Boolean);
      return [{ id: String(message.id ?? ""), t: (ms - video.startedAt) / 1000, text: chatText(message.content), emotes: kickEmotes(message.content), name: String(message.sender?.username ?? ""), color: String(identity?.color ?? ""), badges }];
    });
    let last = at;
    for (const { id, ...message } of answered) {
      if (message.t < at || message.t >= to || (id && seen.has(id))) continue;
      if (id) seen.add(id);
      out.push(message);
      last = Math.max(last, message.t);
    }
    if (!page || answered.some((message) => message.t >= to)) break;
    at = last > at ? last : at + CHAT_STEP;
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Viewers' clips of this broadcast, most viewed first. Kick gives a clip's start in the broadcast only
 * sometimes, so a clip's end is taken from when it was made.
 */
export async function kickStreamClips(video, fetchImpl = curlFetch) {
  if (!video.login || video.startedAt === null) return [];
  const [page, old] = await Promise.all([
    kickJson(`/api/v2/channels/${encodeURIComponent(video.login)}/clips?sort=view&time=all`, fetchImpl).catch(() => null),
    kickJson(`/api/v2/channels/${encodeURIComponent(video.login)}/videos`, fetchImpl).catch(() => null),
  ]);
  // Clips still name their broadcast by the old list's number; past that list, by when they were made.
  const livestreamId = (Array.isArray(old) ? old : []).find((entry) => Math.abs((toTime(entry?.start_time) ?? -Infinity) - video.startedAt) < 60_000)?.id;
  const ended = video.startedAt + (video.seconds + 120) * 1000;
  const ofThis = (clip) => {
    if (livestreamId != null) return String(clip?.livestream_id) === String(livestreamId);
    const made = toTime(clip?.created_at);
    return made !== null && made >= video.startedAt && made <= ended;
  };
  return (page?.clips ?? []).flatMap((clip) => {
    if (!ofThis(clip)) return [];
    const duration = Number(clip.duration) || 0;
    if (!(duration > 0)) return [];
    let start = Number(clip.vod_starts_at) || 0;
    const made = toTime(clip.created_at);
    if (!start && video.startedAt !== null && made !== null) start = (made - video.startedAt) / 1000 - duration;
    if (!(start > 0) || start > video.seconds) return [];
    return [{
      id: CLIP_ID.test(clip.id ?? "") ? `kickclip:${clip.id}` : null,
      title: String(clip.title ?? "").slice(0, 120),
      start,
      duration,
      views: Number(clip.views ?? clip.view_count) || 0,
      by: String(clip.creator?.username ?? ""),
      createdAt: made ? new Date(made).toISOString() : null,
      thumb: kickThumb(clip.thumbnail_url),
    }];
  });
}

/** Viewers' clips of this broadcast, as the scan weighs them. */
export async function findKickClips(video, fetchImpl = curlFetch) {
  return (await kickStreamClips(video, fetchImpl)).map(({ start, duration, views, title }) => ({ start, duration, views, title }));
}

const CLIP_ID = /^clip_[0-9A-Z]{26}$/;
const CHANNEL_LIST = 36;

const kickThumb = (value) => {
  const url = typeof value === "string" ? value : typeof value?.src === "string" ? value.src : "";
  return url.startsWith("https://") ? url : null;
};

/**
 * A frame from a broadcast's recording: IVS keeps one a minute beside the HLS, public and stable. A few
 * minutes in skips most "starting soon" screens.
 */
const broadcastThumb = (source, seconds) => {
  const match = /^(https:\/\/stream\.kick\.com\/[\w/.-]+\/media)\/hls\/master\.m3u8$/.exec(String(source ?? ""));
  return match ? `${match[1]}/thumbnails/thumb${Math.max(1, Math.min(5, Math.floor(seconds / 60)))}.jpg` : null;
};

/**
 * A channel's latest past broadcasts, and its most-viewed clips of the last month, each as Stream Clipper
 * opens it: a clip's id is `kickclip:` and Kick's own.
 */
export async function kickChannel(slug, fetchImpl = curlFetch) {
  const channel = await findChannel(slug, fetchImpl);
  const [videos, page] = await Promise.all([
    kickJson(`${VIDEOS}/${encodeURIComponent(channel.id)}/videos`, fetchImpl).catch(() => null),
    kickJson(`/api/v2/channels/${encodeURIComponent(slug)}/clips?sort=view&time=month`, fetchImpl).catch(() => null),
  ]);
  const name = channel.user?.username || channel.slug;
  const streams = (Array.isArray(videos?.data) ? videos.data : []).flatMap((entry) => {
    const uuid = String(entry?.id ?? "").toLowerCase();
    if (!UUID.test(uuid) || entry.is_live) return [];
    const started = toTime(entry.start_time);
    const seconds = Math.round(Number(entry.duration) || 0);
    const thumb = kickThumb(entry.thumbnail);
    return [{
      id: kickVideoId(channel.slug, uuid),
      source: "kick",
      title: String(entry.title ?? ""),
      seconds,
      createdAt: started ? new Date(started).toISOString() : null,
      game: entry.category?.name || "",
      thumb: thumb && onKick(thumb) ? thumb : null,
    }];
  });
  const clips = (page?.clips ?? []).flatMap((clip) => {
    if (!CLIP_ID.test(clip?.id ?? "") || !(Number(clip.duration) > 0)) return [];
    const made = toTime(clip.created_at);
    return [{
      id: `kickclip:${clip.id}`,
      source: "kick",
      title: String(clip.title ?? ""),
      seconds: Number(clip.duration),
      views: Number(clip.views ?? clip.view_count) || 0,
      createdAt: made ? new Date(made).toISOString() : null,
      game: clip.category?.name || "",
      thumb: kickThumb(clip.thumbnail_url),
      channel: name,
      login: channel.slug,
    }];
  });
  return {
    channel: { source: "kick", login: channel.slug, name, picture: kickThumb(channel.user?.profile_pic) },
    streams: streams.slice(0, CHANNEL_LIST),
    clips: clips.slice(0, CHANNEL_LIST),
  };
}

/** A viewer's clip's HLS playlist: Kick keeps one picture of each clip. */
export async function kickClipUrl(id, fetchImpl = curlFetch) {
  const found = await kickJson(`/api/v2/clips/${encodeURIComponent(id)}`, fetchImpl);
  const url = String(found?.clip?.clip_url ?? found?.clip?.video_url ?? "");
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // Left empty: refused below.
  }
  if (!url.startsWith("https://") || !/(^|\.)kick\.com$/.test(host)) throw new StreamError(404, "That clip isn't on Kick any more.");
  return url;
}

export const kickHeaders = HEADERS;
