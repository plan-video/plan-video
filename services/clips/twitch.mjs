// Reads public Twitch broadcasts the way twitch.tv's own player does, so no Twitch app or keys are needed.
// None of this is an official API: Twitch can change it, and the errors say so in plain words.

const GQL = "https://gql.twitch.tv/gql";
// twitch.tv's own web client id, the one its player sends without a login.
const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const COMMENTS_QUERY = "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a";
const TIMEOUT_MS = 15_000;
const EMPTY_RETRIES = 3;
const EMPTY_SKIP = 30;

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
  if (parts.length >= 3 && parts[1] === "v" && /^\d{6,12}$/.test(parts[2])) return { vod: parts[2] };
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

const VIDEO_FIELDS = "id title lengthSeconds status broadcastType createdAt seekPreviewsURL owner { login displayName } game { name }";

function toVideo(video) {
  if (!video?.id) return null;
  return {
    id: String(video.id),
    title: String(video.title ?? ""),
    seconds: Number(video.lengthSeconds) || 0,
    channel: video.owner?.displayName || video.owner?.login || "",
    login: video.owner?.login || "",
    game: video.game?.name || "",
    createdAt: video.createdAt || null,
    recording: video.status === "RECORDING",
    previews: typeof video.seekPreviewsURL === "string" ? video.seekPreviewsURL : null,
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
  const payload = await gql(
    {
      query: `{ user(login: ${JSON.stringify(login)}) { login displayName profileImageURL(width: 70)
        videos(first: ${CHANNEL_LIST + 1}, type: ARCHIVE, sort: TIME) { edges { node { id title lengthSeconds createdAt status previewThumbnailURL(width: 320, height: 180) game { name } } } }
        clips(first: ${CHANNEL_LIST}, criteria: { period: LAST_MONTH, sort: VIEWS_DESC }) { edges { node { slug title viewCount durationSeconds createdAt thumbnailURL game { name } } } } } }`,
    },
    fetchImpl,
  );
  const user = payload.data?.user;
  if (!user?.login) throw new TwitchError(404, "There's no Twitch channel with that name.");
  const name = user.displayName || user.login;
  const streams = (user.videos?.edges ?? []).flatMap(({ node }) => {
    if (!node?.id || node.status === "RECORDING") return [];
    return [{
      id: String(node.id),
      source: "twitch",
      title: String(node.title ?? ""),
      seconds: Number(node.lengthSeconds) || 0,
      createdAt: node.createdAt || null,
      game: node.game?.name || "",
      thumb: typeof node.previewThumbnailURL === "string" && !node.previewThumbnailURL.includes("404_processing") ? node.previewThumbnailURL : null,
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

const CLIP_FIELDS = "slug title viewCount durationSeconds videoOffsetSeconds";
const CLIP_PERIODS = ["LAST_DAY", "LAST_WEEK", "LAST_MONTH", "ALL_TIME"];

/**
 * Viewers' clips of this broadcast: their stretch of it, title and views. Twitch lists a broadcast's clips
 * in time order and stops at 100, so a busy stream's end early; the channel's most viewed clips of each
 * period fill in the rest. A period Twitch fails to answer is left out.
 */
export async function findViewerClips(vod, fetchImpl = fetch) {
  const id = JSON.stringify(vod);
  const ask = (query) => gql({ query }, fetchImpl).catch(() => null);
  const [own, ...periods] = await Promise.all([
    ask(`{ video(id: ${id}) { clips(first: 100) { edges { node { ${CLIP_FIELDS} } } } } }`),
    ...CLIP_PERIODS.map((period) => ask(`{ video(id: ${id}) { owner { clips(first: 100, criteria: { period: ${period}, sort: VIEWS_DESC }) { edges { node { ${CLIP_FIELDS} video { id } } } } } } }`)),
  ]);
  const nodes = [
    ...(own?.data?.video?.clips?.edges ?? []),
    ...periods.flatMap((payload) => (payload?.data?.video?.owner?.clips?.edges ?? []).filter(({ node }) => String(node?.video?.id) === String(vod))),
  ].map(({ node }) => node);
  const seen = new Set();
  return nodes.flatMap((node) => {
    const ends = Number(node?.videoOffsetSeconds);
    const duration = Number(node?.durationSeconds);
    if (!Number.isFinite(ends) || !(duration > 0)) return [];
    const start = Math.max(0, ends - duration);
    if (node.slug) {
      if (seen.has(node.slug)) return [];
      seen.add(node.slug);
    }
    return [{ start, duration, views: Number(node.viewCount) || 0, title: String(node.title ?? "").slice(0, 120) }];
  });
}

async function commentsAt(vod, offset, fetchImpl) {
  const payload = await gql(
    [{ operationName: "VideoCommentsByOffsetOrCursor", variables: { videoID: vod, contentOffsetSeconds: offset }, extensions: { persistedQuery: { version: 1, sha256Hash: COMMENTS_QUERY } } }],
    fetchImpl,
  );
  const comments = payload?.[0]?.data?.video?.comments;
  return (comments?.edges ?? []).map(({ node }) => ({
    id: node?.id,
    t: Number(node?.contentOffsetSeconds) || 0,
    text: (node?.message?.fragments ?? []).map((part) => part?.text ?? "").join("").slice(0, 200),
  }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Chat replay for [from, to). Twitch locks paging by cursor, so each request asks again from the last
 * message's second; a second with more messages than one page holds keeps only that page's. A busy
 * Twitch answers some requests with an empty page, so an empty one is asked again before moving on.
 */
async function chatBetween(vod, from, to, fetchImpl, pause) {
  const seen = new Set();
  const messages = [];
  let at = from;
  while (at < to) {
    let page = await commentsAt(vod, at, fetchImpl);
    for (let retry = 0; !page.length && retry < EMPTY_RETRIES; retry++) {
      await pause(500 * 2 ** retry);
      page = await commentsAt(vod, at, fetchImpl);
    }
    if (!page.length) {
      at += EMPTY_SKIP;
      continue;
    }
    let last = at;
    let fresh = 0;
    for (const message of page) {
      if (message.t >= to) break;
      // Twitch's page starts a little before the second asked for, which the stretch before this one read.
      if (message.t < from) continue;
      last = Math.max(last, message.t);
      if (!message.id || seen.has(message.id)) continue;
      seen.add(message.id);
      fresh += 1;
      messages.push({ t: message.t, text: message.text });
    }
    if (page.at(-1).t >= to) break;
    at = fresh && last > at ? last : at + 1;
  }
  return messages;
}

/** The whole broadcast's chat, read in `parts` stretches at once. */
export async function readChat(vod, seconds, { parts = 4, fetchImpl = fetch, pause = wait } = {}) {
  const size = Math.ceil(seconds / parts);
  const stretches = Array.from({ length: parts }, (_, i) => [i * size, Math.min(seconds, (i + 1) * size)]).filter(([a, b]) => b > a);
  const results = await Promise.all(stretches.map(([a, b]) => chatBetween(vod, a, b, fetchImpl, pause)));
  return results.flat().sort((a, b) => a.t - b.t);
}
