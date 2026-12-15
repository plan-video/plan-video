// Music for a clip from a YouTube or SoundCloud link, read with yt-dlp and handed over as one M4A file.
// Only those two sites are read: yt-dlp would otherwise fetch any address it was given.

import { join } from "node:path";

import { StreamError } from "./hls.mjs";
import { parseYouTubeLink, run, ytArgs } from "./youtube.mjs";

/** Longer than this is a mix or a whole video, not music for a short clip. */
export const MOST_MUSIC_SECONDS = 15 * 60;
const MOST_MUSIC_BYTES = "80M";
const SLUG = /^[A-Za-z0-9_-]{1,100}$/;

/** `{ site, url }` with the address yt-dlp is given, rebuilt from the parts that matter, or null. */
export function parseMusicLink(input) {
  const text = String(input ?? "").trim();
  if (!text || text.length > 2000) return null;
  const youtube = parseYouTubeLink(text);
  if (youtube?.vod) return { site: "youtube", url: `https://www.youtube.com/watch?v=${youtube.vod}` };
  if (youtube) return null;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "soundcloud.com" && parts.length === 2 && parts.every((part) => SLUG.test(part)) && !["sets", "discover", "search", "you"].includes(parts[0]) && !["sets", "likes", "tracks", "albums", "reposts"].includes(parts[1])) {
    return { site: "soundcloud", url: `https://soundcloud.com/${parts[0]}/${parts[1]}` };
  }
  return null;
}

/** yt-dlp's arguments for the link's sound as an M4A in `dir`, printing its title, then its path. */
export function musicArgs(link, dir, env) {
  return [
    ...ytArgs(env),
    "-q",
    "--no-playlist",
    "--match-filter",
    `!is_live & duration <=? ${MOST_MUSIC_SECONDS}`,
    "--max-filesize",
    MOST_MUSIC_BYTES,
    "-f",
    "140/bestaudio[ext=m4a]/bestaudio",
    "-x",
    "--audio-format",
    "m4a",
    ...(env.ffmpeg && env.ffmpeg !== "ffmpeg" ? ["--ffmpeg-location", env.ffmpeg] : []),
    "-o",
    join(dir, "music.%(ext)s"),
    "--print",
    "after_move:%(title)s",
    "--print",
    "after_move:filepath",
    "--no-simulate",
    link.url,
  ];
}

/** `{ title, path }` of the link's sound, downloaded into `dir`. */
export async function musicFromLink(link, dir, env, signal) {
  let out;
  try {
    out = await run(env.ytdlp || "yt-dlp", musicArgs(link, dir, env), { timeout: 180_000, signal });
  } catch (error) {
    if (signal?.aborted || error?.status === 503) throw error;
    if (error?.status === 422) throw new StreamError(422, "Livestreams can't be added as music. Paste a song or a video instead.");
    if (link.site === "youtube") throw error;
    throw error?.status === 404 ? new StreamError(404, "That track isn't on SoundCloud, or it's private.") : new StreamError(502, "SoundCloud couldn't be read. Try again in a moment.");
  }
  const [title = "", path = ""] = out.trim().split("\n").slice(-2);
  // Filtered out, yt-dlp ends happily having written nothing.
  if (!path) throw new StreamError(413, `That's longer than ${MOST_MUSIC_SECONDS / 60} minutes. Pick a song, not a whole video.`);
  return { title: title.trim().slice(0, 200), path: path.trim() };
}
