// Reads public Twitch broadcasts the way twitch.tv's own player does, so no Twitch app or keys are needed.
// None of this is an official API: Twitch can change it, and the errors say so in plain words.

const GQL = "https://gql.twitch.tv/gql";
// twitch.tv's own web client id, the one its player sends without a login.
const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const COMMENTS_QUERY = "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a";
const TIMEOUT_MS = 15_000;
const EMPTY_RETRIES = 3;
const EMPTY_SKIP = 30;
/** Twitch answers chat replay with empty pages when one address asks too much at once, so every scan shares these. */
const CHAT_AT_ONCE = 4;
/** About how many chat pages a scan reads, so a busy chat takes seconds rather than minutes. */
const CHAT_PAGES = 300;
const MIN_CHAT_STEP = 10;

import { StreamError as TwitchError, parseMaster } from "./hls.mjs";

const LOGIN = /^[a-zA-Z0-9_]{2,25}$/;
const NOT_CHANNELS = new Set(["videos", "directory", "settings", "downloads", "jobs", "p", "search", "subscriptions", "inventory", "wallet", "drops", "turbo", "prime"]);

/** `{ vod }` for a past broadcast, `{ channel }` for a channel's latest one, or null. */
export function parseTwitchLink(input) {
  const text = String(input ?? "").trim();
  if (/^\d{6,12}$/.test(text)) return { vod: text };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!/^(www\.|m\.)?twitch\.tv$/i.test(url.hostname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "videos" && /^\d{6,12}$/.test(parts[1] ?? "")) return { vod: parts[1] };
  if (parts.length >= 3 && (parts[1] === "v" || parts[1] === "video") && /^\d{6,12}$/.test(parts[2])) return { vod: parts[2] };
  if (parts.length === 1 && LOGIN.test(parts[0]) && !NOT_CHANNELS.has(parts[0].toLowerCase())) return { channel: parts[0].toLowerCase() };
  if (parts.length === 2 && parts[1] === "videos" && LOGIN.test(parts[0])) return { channel: parts[0].toLowerCase() };
  return null;
}

async function gql(body, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(GQL, {
      method: "POST",
      headers: { "Client-ID": WEB_CLIENT_ID, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new TwitchError(502, "Twitch couldn't be reached. Try again in a moment.");
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload) throw new TwitchError(502, `Twitch answered ${res.status}. Try again in a moment.`);
  return payload;
}

const VIDEO_FIELDS = "id title language lengthSeconds status broadcastType createdAt seekPreviewsURL previewThumbnailURL(width: 1280, height: 720) owner { login displayName } game { name }";

function toVideo(video) {
  if (!video?.id) return null;
  return {
    id: String(video.id),
    title: String(video.title ?? ""),
    seconds: Number(video.lengthSeconds) || 0,
    channel: video.owner?.displayName || video.owner?.login || "",
    login: video.owner?.login || "",
    game: video.game?.name || "",
    language: typeof video.language === "string" ? video.language : null,
    createdAt: video.createdAt || null,
    recording: video.status === "RECORDING",
    previews: typeof video.seekPreviewsURL === "string" ? video.seekPreviewsURL : null,
    poster: typeof video.previewThumbnailURL === "string" && !video.previewThumbnailURL.includes("404_processing") ? video.previewThumbnailURL : null,
  };
}

/**
 * Twitch's seek-bar storyboard: sheets of small frames, one every `interval` seconds. The sharper set is
 * picked; null when the broadcast has none.
 */
export function parseStoryboard(list, infoUrl) {
  const sets = Array.isArray(list) ? list : [];
  const set = sets.find((entry) => entry?.quality === "high") ?? sets[0];
  if (!set || !Array.isArray(set.images) || !set.images.length) return null;
  const numbers = ["width", "height", "cols", "rows", "interval", "count"].map((key) => Number(set[key]));
  if (numbers.some((value) => !(value > 0))) return null;
  const [width, height, cols, rows, interval, count] = numbers;
  const base = infoUrl.slice(0, infoUrl.lastIndexOf("/") + 1);
  return { images: set.images.map((name) => new URL(String(name), base).href), width, height, cols, rows, interval, count };
}

export async function readStoryboard(infoUrl, fetchImpl = fetch) {
  if (!infoUrl) return null;
  try {
    const res = await fetchImpl(infoUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? parseStoryboard(await res.json(), infoUrl) : null;
  } catch {
    return null;
  }
}

export async function findVideo(link, fetchImpl = fetch) {
  if (link.vod) {
    const payload = await gql({ query: `{ video(id: ${JSON.stringify(link.vod)}) { ${VIDEO_FIELDS} } }` }, fetchImpl);
    const video = toVideo(payload.data?.video);
    if (!video) throw new TwitchError(404, "That broadcast isn't on Twitch any more, or it's private.");
    return video;
  }
  const payload = await gql(
    { query: `{ user(login: ${JSON.stringify(link.channel)}) { videos(first: 1, type: ARCHIVE, sort: TIME) { edges { node { ${VIDEO_FIELDS} } } } } }` },
    fetchImpl,
  );
  const user = payload.data?.user;
  if (!user) throw new TwitchError(404, "There's no Twitch channel with that name.");
  const video = toVideo(user.videos?.edges?.[0]?.node);
  if (!video) throw new TwitchError(404, "That channel has no past broadcasts. Twitch only keeps them if the streamer turns that on.");
  return video;
}

const CLIP_SLUG = /^[A-Za-z0-9_-]{4,100}$/;
/** How many of a channel's broadcasts and clips are listed. */
export const CHANNEL_LIST = 36;

/** Twitch's clip thumbnails come 1920 wide; this size is a card's. */
const smallThumb = (url) => (typeof url === "string" && url ? url.replace(/-\d+x\d+\.jpg$/, "-480x272.jpg") : null);

/**
 * A channel's latest past broadcasts, and its most-viewed clips of the last month, each as Stream Clipper
 * opens it: a clip's id is `twclip:` and its slug.
 */
export async function twitchChannel(login, fetchImpl = fetch) {
  const query = `{ user(login: ${JSON.stringify(login)}) { login displayName profileImageURL(width: 70) stream { previewImageURL(width: 320, height: 180) }
    videos(first: ${CHANNEL_LIST + 1}, type: ARCHIVE, sort: TIME) { edges { node { id title lengthSeconds createdAt status previewThumbnailURL(width: 320, height: 180) game { name } } } }
    clips(first: ${CHANNEL_LIST}, criteria: { period: LAST_MONTH, sort: VIEWS_DESC }) { edges { node { slug title viewCount durationSeconds createdAt thumbnailURL game { name } } } } } }`;
  // Under load Twitch answers with the clips or broadcasts left out (null, with an error beside them).
  let user;
  for (let tries = 0; tries < 2; tries += 1) {
    user = (await gql({ query }, fetchImpl)).data?.user;
    if (!user?.login) throw new TwitchError(404, "There's no Twitch channel with that name.");
    if (user.videos && user.clips) break;
  }
  if (!user.videos || !user.clips) throw new TwitchError(502, "Twitch didn't send this channel's streams and clips. Try again in a moment.");
  const name = user.displayName || user.login;
  // Twitch has no picture of a broadcast until it ends, so a live one shows the stream's own.
  const livePicture = typeof user.stream?.previewImageURL === "string" ? user.stream.previewImageURL : null;
  const streams = (user.videos?.edges ?? []).flatMap(({ node }) => {
    if (!node?.id) return [];
    const live = node.status === "RECORDING" && !!user.stream;
    return [{
      id: String(node.id),
      source: "twitch",
      title: String(node.title ?? ""),
      seconds: Number(node.lengthSeconds) || 0,
      createdAt: node.createdAt || null,
      game: node.game?.name || "",
      thumb: typeof node.previewThumbnailURL === "string" && !node.previewThumbnailURL.includes("404_processing") ? node.previewThumbnailURL : live ? livePicture : null,
      ...(live ? { live: true } : {}),
    }];
  });
  const clips = (user.clips?.edges ?? []).flatMap(({ node }) => {
    if (!CLIP_SLUG.test(node?.slug ?? "") || !(Number(node.durationSeconds) > 0)) return [];
    return [{
      id: `twclip:${node.slug}`,
      source: "twitch",
      title: String(node.title ?? ""),
      seconds: Number(node.durationSeconds),
      views: Number(node.viewCount) || 0,
      createdAt: node.createdAt || null,
      game: node.game?.name || "",
      thumb: smallThumb(node.thumbnailURL),
      channel: name,
      login: user.login,
    }];
  });
  return {
    channel: { source: "twitch", login: user.login, name, picture: typeof user.profileImageURL === "string" ? user.profileImageURL : null },
    streams: streams.slice(0, CHANNEL_LIST),
    clips,
  };
}

/** A viewer's clip as an MP4 address: the sharpest up to `lines` tall, or the smallest above it. */
export async function twitchClipUrl(slug, lines, fetchImpl = fetch) {
  const payload = await gql(
    {
      query: `{ clip(slug: ${JSON.stringify(slug)}) { videoQualities { quality sourceURL } playbackAccessToken(params: { platform: "web", playerBackend: "mediaplayer", playerType: "site" }) { value signature } } }`,
    },
    fetchImpl,
  );
  const clip = payload.data?.clip;
  const token = clip?.playbackAccessToken;
  const qualities = (clip?.videoQualities ?? [])
    .map((entry) => ({ lines: Number(entry?.quality) || 0, url: String(entry?.sourceURL ?? "") }))
    .filter((entry) => entry.lines > 0 && entry.url.startsWith("https://"));
  if (!token?.value || !qualities.length) throw new TwitchError(404, "That clip isn't on Twitch any more.");
  const fits = qualities.filter((entry) => entry.lines <= lines).sort((a, b) => b.lines - a.lines);
  const chosen = fits[0] ?? qualities.sort((a, b) => a.lines - b.lines)[0];
  return `${chosen.url}?${new URLSearchParams({ sig: token.signature, token: token.value })}`;
}

const STREAM_CLIP_FIELDS = "slug title viewCount durationSeconds videoOffsetSeconds createdAt thumbnailURL curator { displayName }";
const STREAM_CLIP_PERIODS = ["LAST_DAY", "LAST_WEEK", "LAST_MONTH", "ALL_TIME"];

/**
 * Viewers' clips of this broadcast as people see them, most viewed first. Twitch lists a broadcast's
 * clips in time order and stops at 100, so the channel's most viewed of each period fill in the rest.
 * `videoOffsetSeconds` is where a clip ends.
 */
export async function twitchStreamClips(vod, fetchImpl = fetch) {
  const id = /^\d{1,15}$/.test(String(vod)) ? String(vod) : null;
  if (!id) throw new TwitchError(400, "That isn't a Twitch broadcast.");
  const ask = (query) => gql({ query }, fetchImpl).catch(() => null);
  const [own, ...periods] = await Promise.all([
    gql({ query: `{ video(id: ${JSON.stringify(id)}) { clips(first: 100) { edges { node { ${STREAM_CLIP_FIELDS} } } } } }` }, fetchImpl),
    ...STREAM_CLIP_PERIODS.map((period) =>
      ask(`{ video(id: ${JSON.stringify(id)}) { owner { clips(first: 100, criteria: { period: ${period}, sort: VIEWS_DESC }) { edges { node { ${STREAM_CLIP_FIELDS} video { id } } } } } } }`),
    ),
  ]);
  const nodes = [
    ...(own.data?.video?.clips?.edges ?? []).map(({ node }) => node),
    ...periods.flatMap((answer) => (answer?.data?.video?.owner?.clips?.edges ?? []).map(({ node }) => node).filter((node) => String(node?.video?.id) === id)),
  ];
  const clips = new Map();
  for (const node of nodes) {
    const duration = Number(node?.durationSeconds);
    const end = Number(node?.videoOffsetSeconds);
    if (!CLIP_SLUG.test(node?.slug ?? "") || !(duration > 0) || !Number.isFinite(end) || clips.has(node.slug)) continue;
    clips.set(node.slug, {
      id: `twclip:${node.slug}`,
      title: String(node.title ?? "").slice(0, 120),
      start: Math.max(0, end - duration),
      duration,
      views: Number(node.viewCount) || 0,
      by: String(node.curator?.displayName ?? ""),
      createdAt: node.createdAt || null,
      thumb: smallThumb(node.thumbnailURL),
    });
  }
  return [...clips.values()].sort((a, b) => b.views - a.views || a.start - b.start);
}

/** The broadcast's playlists by name ("audio_only", "1080p60"…), with each's height. */
export async function findPlaylists(vod, fetchImpl = fetch) {
  // A number, not the string: the id can come from Twitch's answer, and ends up in a URL.
  const id = /^\d{1,15}$/.test(String(vod)) ? Number(vod) : NaN;
  if (!Number.isSafeInteger(id)) throw new TwitchError(400, "That isn't a Twitch broadcast.");
  const payload = await gql(
    {
      query: `{ videoPlaybackAccessToken(id: ${JSON.stringify(String(id))}, params: { platform: "web", playerBackend: "mediaplayer", playerType: "site" }) { value signature } }`,
    },
    fetchImpl,
  );
  const token = payload.data?.videoPlaybackAccessToken;
  if (!token?.value) throw new TwitchError(404, "That broadcast can't be played.");
  try {
    if (JSON.parse(token.value)?.authorization?.forbidden) throw new TwitchError(403, "That broadcast is for subscribers only.");
  } catch (error) {
    if (error instanceof TwitchError) throw error;
  }
  const query = new URLSearchParams({ nauth: token.value, nauthsig: token.signature, allow_source: "true", allow_audio_only: "true", player: "twitchweb" });
  let res;
  try {
    res = await fetchImpl(`https://usher.ttvnw.net/vod/${id}.m3u8?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new TwitchError(502, "Twitch couldn't be reached. Try again in a moment.");
  }
  if (res.status === 403) throw new TwitchError(403, "That broadcast is for subscribers only.");
  if (!res.ok) throw new TwitchError(502, `Twitch answered ${res.status} for the broadcast.`);
  return parseMaster(await res.text());
}

/** Viewers' clips of this broadcast: their stretch of it, title and views. */
export async function findViewerClips(vod, fetchImpl = fetch) {
  return (await twitchStreamClips(vod, fetchImpl)).map(({ start, duration, views, title }) => ({ start, duration, views, title }));
}

let chatOpen = 0;
const chatWaiting = [];

async function inChatTurn(work) {
  if (chatOpen < CHAT_AT_ONCE) chatOpen += 1;
  else await new Promise((resolve) => chatWaiting.push(resolve));
  try {
    return await work();
  } finally {
    const next = chatWaiting.shift();
    if (next) next();
    else chatOpen -= 1;
  }
}

/** An emote's picture on Twitch's own server, which lets any page draw it. */
export const twitchEmote = (id) => `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/static/dark/3.0`;

async function commentsAt(vod, offset, fetchImpl) {
  const payload = await inChatTurn(() => gql(
    [{ operationName: "VideoCommentsByOffsetOrCursor", variables: { videoID: vod, contentOffsetSeconds: offset }, extensions: { persistedQuery: { version: 1, sha256Hash: COMMENTS_QUERY } } }],
    fetchImpl,
  ));
  const comments = payload?.[0]?.data?.video?.comments;
  return (comments?.edges ?? []).map(({ node }) => ({
    id: node?.id,
    t: Number(node?.contentOffsetSeconds) || 0,
    text: (node?.message?.fragments ?? []).map((part) => part?.text ?? "").join("").slice(0, 200),
    emotes: Object.fromEntries((node?.message?.fragments ?? []).flatMap((part) => (part?.emote?.emoteID ? [[String(part.text ?? "").trim(), twitchEmote(part.emote.emoteID)]] : []))),
    name: String(node?.commenter?.displayName || node?.commenter?.login || ""),
    color: String(node?.message?.userColor ?? ""),
    badges: (node?.message?.userBadges ?? []).map((badge) => badge?.setID).filter(Boolean),
  }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A scan holds a whole broadcast's chat, so it keeps only what it weighs. */
const brief = (message) => ({ t: message.t, text: message.text });

/**
 * Chat replay for [from, to), where `pageAt(second)` answers the page of `{ id, t, text }` around that second.
 * Twitch locks paging by cursor, so each request asks again from the last message's second; a second with
 * more messages than one page holds keeps only that page's. A busy Twitch answers some requests with an
 * empty page, so an empty one is asked again before moving on. When a page covers less than `step` seconds
 * the rest of that step is skipped, and its messages weigh for the whole step so busy stretches still read as busy.
 */
async function chatBetween(pageAt, from, to, step, pause, signal, reached = () => {}, keep = brief) {
  const seen = new Set();
  const messages = [];
  let at = from;
  while (at < to && !signal?.aborted) {
    reached(at - from);
    let page = await pageAt(at);
    for (let retry = 0; !page.length && retry < EMPTY_RETRIES; retry++) {
      await pause(500 * 2 ** retry);
      page = await pageAt(at);
    }
    if (!page.length) {
      at += Math.max(EMPTY_SKIP, step);
      continue;
    }
    const fresh = [];
    let last = at;
    for (const message of page) {
      if (message.t >= to) break;
      // A page starts a little before the second asked for, which was read or skipped already.
      if (message.t < at) continue;
      last = Math.max(last, message.t);
      if (!message.id || seen.has(message.id)) continue;
      seen.add(message.id);
      fresh.push(keep(message));
    }
    if (page.at(-1).t >= to || !fresh.length || last - at >= step) {
      messages.push(...fresh);
      if (page.at(-1).t >= to) break;
      at = fresh.length && last > at ? last : at + 1;
      continue;
    }
    // How fast chat runs comes from the whole page; its last second may be cut short, so it's left out.
    const first = page[0].t;
    const rate = last > first ? page.filter((message) => message.t < last).length / (last - first) : page.length;
    const next = Math.min(to, Math.max(last + 1, at + step));
    const weight = (rate * (next - at)) / fresh.length;
    for (const message of fresh) messages.push(weight > 1.05 ? { ...message, weight } : message);
    at = next;
  }
  reached(to - from);
  return messages;
}

/** Every message of [from, to) with who wrote it, read whole rather than in samples, for showing on a clip. */
export function readChatStretch(pageAt, from, to, { pause = wait, signal } = {}) {
  return chatBetween(pageAt, from, to, 0, pause, signal, () => {}, ({ id, ...message }) => message);
}

/** A Twitch broadcast's messages in [from, to); see `readChatStretch`. */
export const twitchChatStretch = (vod, from, to, { fetchImpl = fetch, ...options } = {}) => readChatStretch((at) => commentsAt(vod, at, fetchImpl), from, to, options);

/** The whole broadcast's chat; see `readChatBy`. */
export function readChat(vod, seconds, { fetchImpl = fetch, ...options } = {}) {
  return readChatBy((at) => commentsAt(vod, at, fetchImpl), seconds, options);
}

/**
 * The whole broadcast's chat from `pageAt` (see `chatBetween`), read in `parts` stretches at once in at most
 * about `pages` requests: a quiet chat is read whole, a busy one in samples.
 */
export async function readChatBy(pageAt, seconds, { parts = 4, pages = CHAT_PAGES, pause = wait, signal, onShare } = {}) {
  const step = Math.max(MIN_CHAT_STEP, Math.ceil(seconds / pages));
  const size = Math.ceil(seconds / parts);
  const stretches = Array.from({ length: parts }, (_, i) => [i * size, Math.min(seconds, (i + 1) * size)]).filter(([a, b]) => b > a);
  const read = stretches.map(() => 0);
  const reached = (i) => (covered) => {
    read[i] = covered;
    onShare?.(read.reduce((sum, part) => sum + part, 0) / seconds);
  };
  const results = await Promise.all(stretches.map(([a, b], i) => chatBetween(pageAt, a, b, step, pause, signal, reached(i))));
  return results.flat().sort((a, b) => a.t - b.t);
}
