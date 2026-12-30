/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { TranscriptWord } from "@plan.video/assets";

import { clipsOutTitle, showClipsOut, type ClipsOut } from "@/lib/clips-allowance";
import { learnedCaptionWords } from "@/lib/caption-words";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { language, t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

/** A platform's seek-bar frames: sheets of `cols` × `rows` frames, one every `interval` seconds. */
export type Storyboard = { images: string[]; width: number; height: number; cols: number; rows: number; interval: number; count: number };

export type StreamSource = "twitch" | "kick" | "youtube";

/** A past broadcast. `id` is Twitch's number, or "kick:" or "yt:" and the platform's own id. */
export type StreamVideo = {
  id: string;
  source?: StreamSource;
  title: string;
  seconds: number;
  channel: string;
  login: string;
  game: string;
  /** What the platform says is spoken, such as "en", for the captions to listen for. */
  language?: string | null;
  createdAt?: string | null;
  /** Still live when it was looked up, so `seconds` is only as far as it had got. */
  recording?: boolean;
  storyboard?: Storyboard | null;
  /** A large still of the broadcast, where the platform has one. */
  poster?: string | null;
};

/** The model's read of a clip, each 0 to 10. */
export type ViralityMarks = { hook: number; payoff: number; standalone: number; buzz: number };

/** What Virality adds up from, as [points, out of]; `viewers` only on streams with a few viewer clips, `kills` only on a multi-kill. */
export type ViralityParts = Partial<Record<"kills" | "hook" | "payoff" | "standalone" | "chat" | "viewers", [number, number]>>;

/** A stretch of the broadcast worth a clip. Times are the broadcast's; `words` are all heard in `window`. */
export type StreamMoment = {
  start: number;
  end: number;
  score: number;
  parts?: ViralityParts;
  marks?: ViralityMarks;
  title: string;
  caption: string;
  reason: string;
  window?: { start: number; end: number };
  words: TranscriptWord[];
  /** Speakers among `words` well under the loudest voice: the game or teammates, kept out of captions at first. */
  quiet?: string[];
  /** The clip word the streamer said to ask for this moment. */
  said?: string;
  /** How many times chat typed a chat command for it, and which. */
  typed?: number;
  command?: string;
  /** A frame of the moment, for platforms with no storyboard. */
  thumb?: string;
  /** The streamer's kills in a row in it, read off Valorant's killfeed. */
  kills?: number;
  /** When each of those kills came in, in broadcast seconds. */
  killTimes?: number[];
  /** Found without listening, so its words weren't written down. */
  heard?: false;
  /** A weaker pick, listed under the best ones as More moments. */
  more?: true;
};

/**
 * Listening's `part` and the `share` of it done; hearing a whole stream counts the seconds `heard` `of` all there are.
 * `kills`: Valorant's killfeed still being read for multi-kills once everything else is heard.
 */
/** A stream's picture `width` wide: Twitch's are made at any size, named like `thumb0-1280x720.jpg`, and others come in one. */
export function streamPicture(url: string | null | undefined, width: number): string | null {
  if (!url) return null;
  if (!/^https:\/\/static-cdn\.jtvnw\.net\//.test(url)) return url;
  return url.replace(/-\d+x\d+\.jpg$/, `-${width}x${Math.round((width * 9) / 16)}.jpg`);
}

/** A title without the emoji and chat commands streamers pack into it, which shout in a wall of them. */
export const quietTitle = (title: string) =>
  title
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u{FE0F}|\u{200D}/gu, " ")
    .replace(/(^|\s)![\p{L}\p{N}_]+/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s|·•-]+|[\s|·•-]+$/g, "") || title;

/** The part of a title that says what the stream was: "TH @name | RANK 1 GRIND | duo with…" is "RANK 1 GRIND". */
export function shortTitle(title: string, channel?: string | null): string {
  const parts = quietTitle(title).split(/\s*[|｜]\s*/).filter(Boolean);
  const name = channel?.toLowerCase();
  const onlyNames = (part: string) => !!name && part.toLowerCase().includes(name) && part.toLowerCase().replace(name, "").replace(/[^\p{L}\p{N}]/gu, "").length < 4;
  const telling = parts.filter((part) => !onlyNames(part));
  const [first = "", ...rest] = telling.length ? telling : parts;
  // "DAY 12" alone says too little, so it keeps what follows.
  return rest.reduce((shown, part) => (shown.length < 10 ? `${shown} | ${part}` : shown), first);
}

/** YouTube's 1280-wide picture, which older videos lack: YouTube then sends a 120-wide grey one in its place. */
const YOUTUBE_PICTURE = /^(https:\/\/i\.ytimg\.com\/vi\/[\w-]+\/)mqdefault\.jpg$/;
export const sharpPicture = (url: string, width: number): string => streamPicture(url, width)!.replace(YOUTUBE_PICTURE, "$1maxresdefault.jpg");
export const youtubeStandIn = (url: string): string | null => (/^https:\/\/i\.ytimg\.com\/vi\/[\w-]+\/maxresdefault\.jpg$/.test(url) ? url.replace("maxresdefault", "hqdefault") : null);

export type ScanStep =
  | { step: "waiting"; ahead: number }
  | { step: "listening"; part?: "sound" | "chat" | "loudness"; share?: number }
  | { step: "transcribing"; done: number; total: number; whole?: boolean; heard?: number; of?: number }
  | { step: "kills"; share?: number }
  | { step: "picking" };

/** How listening for clip words went: how often one was said, and up to which second the stream was heard. */
export type Listened = { words: string[]; found: number; until: number };

/** A word as [text, start, end, speaker, unsure]; the last two only when known. */
export type HeardWord = [text: string, start: number, end: number, speaker?: string, unsure?: 1];

/** What has been transcribed of a broadcast: its words and the stretches heard, on its timeline, and which speakers are quiet. */
export type Heard = { words: HeardWord[]; spans: [number, number][]; quiet?: string[] };

/** How many messages chat sent in each `every` seconds of a broadcast, from its start. */
export type ChatPace = { every: number; counts: number[] };

/** `chatAsked`: how many moments chat asked for with a chat command. */
/** `id` is the scan's place in the person's queue, cleared once its clips are saved. */
export type ScanResult = { id?: string; video: StreamVideo; moments: StreamMoment[]; listened?: Listened; chatAsked?: number; heard?: Heard; chatPace?: ChatPace; note?: string };

/** A clip the scan is sure of, shown while the rest are looked for; its title can still change. A clips service from before they could be edited sends no words. */
export type EarlyClip = Omit<StreamMoment, "words"> & { words?: StreamMoment["words"] };
/** Better words for the early clip at `start`, once its stretch has been heard again. */
export type EarlyWords = Pick<StreamMoment, "start" | "words" | "quiet">;

type Line =
  | { type: "scan"; id: string }
  | { type: "video"; video: StreamVideo }
  | ({ type: "step" } & ScanStep)
  | { type: "clip"; clip: EarlyClip }
  | ({ type: "words" } & EarlyWords)
  | ({ type: "done" } & ScanResult)
  | { type: "error"; id?: string; status: number; error: string };

export class ClipsRefused extends Error {
  constructor(
    message: string,
    readonly out: ClipsOut | null = null,
    /** The server's answer, when it gave one. */
    readonly status?: number,
    /** The failed scan's place in the person's queue. */
    readonly id?: string,
  ) {
    super(message);
  }
}

export async function token(): Promise<string> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) {
    if (inGuestMode()) askForAccount({ reason: "clips" });
    throw new ClipsRefused(t("Sign in to find clips."));
  }
  return session.access_token;
}

export async function refusal(response: Response): Promise<ClipsRefused> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  const out = response.status === 402 ? showClipsOut(body) : null;
  if (out) return new ClipsRefused(clipsOutTitle(out), out, response.status);
  return new ClipsRefused(body?.error || t("Finding clips failed ({status})", { status: response.status }), null, response.status);
}

const MOST_STILLS = 200;
const stills = new Map<string, Promise<string>>();
/** The broadcast's picture at `seconds`, sharp, as an object URL. */
export function streamStill(vod: string, seconds: number): Promise<string> {
  const at = seconds.toFixed(1);
  const key = `${vod}:${at}`;
  let still = stills.get(key);
  if (!still) {
    still = (async () => {
      if (inGuestMode()) throw new ClipsRefused(t("Sign in to find clips."));
      const response = await fetch(`/api/clips/frame?${new URLSearchParams({ vod, at })}`, { headers: { Authorization: `Bearer ${await token()}` } });
      if (!response.ok) throw await refusal(response);
      return URL.createObjectURL(await response.blob());
    })();
    still.catch(() => stills.delete(key));
    stills.set(key, still);
    const oldest = stills.keys().next().value!;
    if (stills.size > MOST_STILLS) {
      void stills.get(oldest)!.then(URL.revokeObjectURL, () => {});
      stills.delete(oldest);
    }
  }
  return still;
}

/** Stops the person's running scan on the server, which moves on to the next in their queue; leaving the page doesn't. With `id`, only while that scan is still the one running. */
export async function stopScanning(id?: string): Promise<void> {
  const which = id ? `?${new URLSearchParams({ id, stop: "1" })}` : "";
  await fetch(`/api/clips/scan${which}`, { method: "DELETE", headers: { Authorization: `Bearer ${await token()}` } });
}

/** What the person picked, as Find clips showed it, for a queued scan to show until it names the stream. */
export type ScanShown = { title: string; poster?: string | null; channel?: string; game?: string; seconds?: number };
/** The caption and title styles picked for a scan's clips, as scan settings name them; the page puts them on the clips it saves. */
export type ScanStyles = { captions: string; title: string };
/** A scan in the person's queue on the server. */
export type QueuedScan = { id: string; link: string; find: ScanFind; range?: ScanRange; styles?: ScanStyles; shown?: ScanShown };
/** A scan that finished while no page followed it: what it found, or why it failed, until a page saves it. */
export type FinishedScan = QueuedScan & { clipWords: string[]; chatCommands: string[]; again?: boolean; result?: ScanResult; error?: { status: number; error: string; code?: string } };
/** The person's scans: the one running, those waiting their turn, and those finished but not yet saved. */
export type ScanQueue = { scan: (QueuedScan & { clipWords: string[]; chatCommands: string[]; writing?: ScanWriting; video?: StreamVideo }) | null; queue: QueuedScan[]; found: FinishedScan[] };

/** The person's scans on the server, or null when they can't be read. */
export async function readScans(): Promise<ScanQueue | null> {
  const response = await fetch("/api/clips/scan", { headers: { Authorization: `Bearer ${await token()}` } }).catch(() => null);
  if (!response?.ok) return null;
  const body = (await response.json().catch(() => null)) as Partial<ScanQueue> | null;
  return body ? { scan: body.scan ?? null, queue: body.queue ?? [], found: body.found ?? [] } : null;
}

/** Takes a waiting scan out of the queue, or clears a finished one once its clips are saved. */
export async function removeScan(id: string): Promise<void> {
  const response = await fetch(`/api/clips/scan?${new URLSearchParams({ id })}`, { method: "DELETE", headers: { Authorization: `Bearer ${await token()}` } });
  if (!response.ok) throw await refusal(response);
}

/** What a scan finds: viral moments, the streamer's multi-kills (highlights), or both. */
export type ScanFind = "both" | "viral" | "highlights";
/** The part of a broadcast a scan looks in, in seconds. */
export type ScanRange = { from: number; to: number };

/**
 * How the person wants the titles and captions written, in their words; `language` is a language's code, left out for the stream's own.
 * `own`: the stream is on the person's own channel, so titles are written as them rather than about them.
 */
export type ScanWriting = { streamer?: string; about?: string; style?: string; language?: string; own?: boolean };

/** Whether multi-kills can be found in a broadcast: Valorant, by its category, or its title where there's none. */
export const findsHighlights = (video: { game?: string; title?: string }) => /valorant/i.test(video.game || "") || (!video.game && /valorant/i.test(video.title || ""));

/** The broadcast a link names, before finding clips in it. */
export async function lookUpStream(link: string, { signal }: { signal?: AbortSignal } = {}): Promise<StreamVideo> {
  let response: Response;
  try {
    response = await fetch(`/api/clips/stream?${new URLSearchParams({ link })}`, { headers: { Authorization: `Bearer ${await token()}` }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok) throw await refusal(response);
  return ((await response.json()) as { video: StreamVideo }).video;
}

/** Reads the broadcast on the server and calls `onVideo`, `onStep` and `onClip` as it goes, after `onAccepted` once the server takes it. */
export async function scanStream(
  link: string,
  {
    onAccepted,
    onScan,
    onVideo,
    onStep,
    onClip,
    onWords,
    signal,
    again = false,
    clipWords = [],
    chatCommands = [],
    find = "both",
    range,
    shown,
    onQueued,
    writing,
    styles,
  }: {
    onAccepted?: () => void;
    /** The running scan's id, for stopping that one and no other. */
    onScan?: (id: string) => void;
    onVideo?: (video: StreamVideo) => void;
    onStep?: (step: ScanStep) => void;
    onClip?: (clip: EarlyClip) => void;
    onWords?: (words: EarlyWords) => void;
    signal?: AbortSignal;
    again?: boolean;
    clipWords?: string[];
    chatCommands?: string[];
    find?: ScanFind;
    range?: ScanRange;
    shown?: ScanShown;
    writing?: ScanWriting;
    styles?: ScanStyles;
    /** The scan waits behind the person's others; scanStream then resolves to null. */
    onQueued?: (queued: { id: string; ahead: number }) => void;
  } = {},
): Promise<ScanResult | null> {
  let response: Response;
  try {
    response = await fetch("/api/clips/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: JSON.stringify({
        link,
        language: language(),
        ...captionWords(),
        ...(again ? { again: true } : {}),
        ...(clipWords.length ? { clipWords } : {}),
        ...(chatCommands.length ? { chatCommands } : {}),
        ...(find !== "both" ? { find } : {}),
        ...(range ? { range } : {}),
        ...(shown ? { shown } : {}),
        ...(writing && Object.values(writing).some(Boolean) ? { writing } : {}),
        ...(styles && (styles.captions || styles.title) ? { styles } : {}),
      }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok || !response.body) throw await refusal(response);
  if (response.status === 202) {
    const queued = (await response.json().catch(() => null)) as { id?: string; ahead?: number } | null;
    if (!queued?.id) throw new ClipsRefused(t("Finding clips failed. Try again."));
    onQueued?.({ id: queued.id, ahead: queued.ahead ?? 0 });
    return null;
  }
  onAccepted?.();

  let result: ScanResult | undefined;
  await readLines<Line>(response.body, (line) => {
    if (line.type === "scan") onScan?.(line.id);
    else if (line.type === "video") onVideo?.(line.video);
    else if (line.type === "step") onStep?.(line);
    else if (line.type === "clip") onClip?.(line.clip);
    else if (line.type === "words") onWords?.({ start: line.start, words: line.words, quiet: line.quiet });
    else if (line.type === "error") throw new ClipsRefused(line.error, null, line.status, line.id);
    else if (line.type === "done") result = { id: line.id, video: line.video, moments: line.moments, listened: line.listened, chatAsked: line.chatAsked, heard: line.heard, chatPace: line.chatPace, note: line.note };
  });
  if (result) return result;
  throw new ClipsRefused(t("The connection closed before the clips were found. Try again."));
}

/** Hands each line of an ndjson answer to `onLine` as it comes; one that throws ends the reading. */
export async function readLines<T>(body: ReadableStream<Uint8Array<ArrayBuffer>>, onLine: (line: T) => void): Promise<void> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const lines = (buffered + value).split("\n");
      buffered = lines.pop()!;
      for (const line of lines) if (line.trim()) onLine(JSON.parse(line) as T);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** Words fixed by hand before, for the transcription to listen for. */
function captionWords(): { captionWords?: string[] } {
  const words = learnedCaptionWords();
  return words.length ? { captionWords: words } : {};
}

/** The server cuts the whole stretch before sending a byte; once it sends, a pause this long means the connection died. */
const STRETCH_CUT_MS = 2 * 60_000;
const STRETCH_QUIET_MS = 30_000;
/** The server keeps a cut 10 minutes after it was last read: a bit less, so one that's gone isn't counted on. */
const READY_FOR_MS = 8 * 60_000;

type Ready = { url: string; offset: number; at: number };
/** Stretches the server has cut ahead of a click, by broadcast and range. */
const readied = new Map<string, Promise<Ready | null>>();
const readyKey = (video: StreamVideo, start: number, end: number) => `${video.id}:${start}:${end}`;
const playUrl = (id: string) => new URL(`/api/clips/play?${new URLSearchParams({ id })}`, location.origin).href;

/**
 * Has the server cut [start, end) and keep it, so opening it plays at once and its download skips the cut.
 * Costs the device nothing but the asking. Asked again only once the server may have let it go.
 */
export async function readyStretch(video: StreamVideo, start: number, end: number): Promise<void> {
  const key = readyKey(video, start, end);
  const known = await readied.get(key)?.catch(() => null);
  if (known && Date.now() - known.at < READY_FOR_MS) return;
  const asking = (async () => {
    const query = new URLSearchParams({ vod: video.id, start: String(start), end: String(end), ready: "1" });
    let response: Response;
    try {
      response = await fetch(`/api/clips/video?${query}`, { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(STRETCH_CUT_MS) });
    } catch {
      return null;
    }
    if (!response.ok) throw await refusal(response);
    // A clips service from before `ready` sends the whole video instead.
    if (!response.headers.get("Content-Type")?.includes("json")) {
      void response.body?.cancel();
      return null;
    }
    const { play, offset } = (await response.json()) as { play: string | null; offset: number };
    return play ? { url: playUrl(play), offset, at: Date.now() } : null;
  })();
  readied.set(key, asking);
  const forget = () => readied.get(key) === asking && readied.delete(key);
  let ready: Ready | null;
  try {
    ready = await asking;
  } catch (error) {
    forget();
    throw error;
  }
  if (!ready) forget();
}

/** The cut made ahead for this stretch, waiting for one still being made; null when there's none to count on. */
async function readyCut(key: string, signal?: AbortSignal): Promise<Ready | null> {
  const asking = readied.get(key);
  if (!asking) return null;
  const left = new Promise<null>((resolve) => signal?.addEventListener("abort", () => resolve(null), { once: true }));
  const ready = await Promise.race([asking.catch(() => null), left]);
  if (!ready || Date.now() - ready.at >= READY_FOR_MS) return null;
  return ready;
}

/**
 * [start, end) of the broadcast as an MP4, and where in it `start` falls: the file is cut on the platform's pieces.
 * A `preview` is to watch the stream by, at most 720 lines tall or as many as it says. `onPlay` gets an address a player can read the
 * cut from by range as soon as it's cut, minutes before a big one has all arrived. A stretch made ready ahead
 * comes from that cut.
 */
export async function fetchStretch(
  video: StreamVideo,
  start: number,
  end: number,
  {
    signal,
    preview = false,
    onProgress,
    onPlay,
  }: { signal?: AbortSignal; preview?: boolean | number; onProgress?(received: number, total: number): void; onPlay?(url: string, offset: number): void } = {},
): Promise<{ file: File; offset: number }> {
  // A connection that stops sending never ends by itself: without this the clip would load until a reload.
  const stalled = new AbortController();
  let timer = setTimeout(() => stalled.abort(), STRETCH_CUT_MS);
  const quiet = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stalled.abort(), STRETCH_QUIET_MS);
  };
  const unreachable = (error: unknown) => {
    if (signal?.aborted) return error;
    return new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  };
  const either = signal ? AbortSignal.any([signal, stalled.signal]) : stalled.signal;
  try {
    let response: Response | null = null;
    let offset = 0;
    const key = readyKey(video, start, end);
    const ready = preview ? null : await readyCut(key, signal);
    signal?.throwIfAborted();
    if (ready) {
      // The player reads the same cut by range: a cached copy of the whole file would hold its reads up.
      response = await fetch(ready.url, { cache: "no-store", signal: either }).catch(() => null);
      signal?.throwIfAborted();
      if (response?.ok) {
        ready.at = Date.now();
        offset = ready.offset;
        onPlay?.(ready.url, offset);
      } else {
        readied.delete(key);
        response = null;
      }
    }
    if (!response) {
      const query = new URLSearchParams({ vod: video.id, start: String(start), end: String(end), ...(preview ? { lines: String(preview === true ? 720 : preview) } : {}), ...(onPlay ? { play: "1" } : {}) });
      try {
        response = await fetch(`/api/clips/video?${query}`, { headers: { Authorization: `Bearer ${await token()}` }, signal: either });
      } catch (error) {
        throw unreachable(error);
      }
      if (!response.ok) throw await refusal(response);
      offset = Number(response.headers.get("X-Clip-Offset")) || 0;
      const play = response.headers.get("X-Clip-Play");
      if (play && onPlay) {
        // Kept like one made ahead: coming back to this clip plays at once too.
        readied.set(key, Promise.resolve({ url: playUrl(play), offset, at: Date.now() }));
        onPlay(playUrl(play), offset);
      }
    }
    const total = Number(response.headers.get("Content-Length")) || 0;
    let received = 0;
    const parts: Uint8Array<ArrayBuffer>[] = [];
    try {
      const reader = response.body!.getReader();
      for (;;) {
        quiet();
        const { value, done } = await reader.read();
        if (done) break;
        parts.push(value);
        received += value.length;
        onProgress?.(received, total);
      }
    } catch (error) {
      throw unreachable(error);
    }
    // The game stays in its name for captions made of it later in the editor.
    const name = `${[video.login || "twitch", video.game].join(" ").trim().replace(/[^\p{L}\p{N}_]+/gu, "-")}-${Math.round(start)}.mp4`;
    return { file: new File(parts, name, { type: "video/mp4" }), offset };
  } finally {
    clearTimeout(timer);
  }
}

/** A channel's past broadcast, as listed: not read yet. `live`: still going out, so a scan reads it as far as it's got. */
export type ChannelStream = { id: string; source: StreamSource; title: string; seconds: number; createdAt: string | null; game: string; thumb: string | null; live?: boolean };

/** A viewer's clip of the channel: `id` is "twclip:" or "kickclip:" and the clip's own. */
export type ChannelClip = ChannelStream & { views: number; channel: string; login: string };

/** A viewer's clip of a broadcast, placed on it. `id` is null when the platform's clip can't be opened alone. */
export type ViewerClip = { id: string | null; title: string; start: number; duration: number; views: number; by: string; createdAt: string | null; thumb: string | null };

/** Viewers' clips of a past broadcast, most viewed first. YouTube has none to read. */
export async function fetchViewerClips(vod: string, { signal }: { signal?: AbortSignal } = {}): Promise<ViewerClip[]> {
  let response: Response;
  try {
    response = await fetch(`/api/clips/viewers?${new URLSearchParams({ vod })}`, { headers: { Authorization: `Bearer ${await token()}` }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok) throw await refusal(response);
  return ((await response.json()) as { clips: ViewerClip[] }).clips;
}

export type ChannelListing = {
  channel: { source: StreamSource; login: string; name: string; picture: string | null };
  streams: ChannelStream[];
  clips: ChannelClip[];
};

/** A channel's latest past broadcasts and its most-viewed clips of the last month; `name` can be its link. */
export async function fetchChannel(source: StreamSource, name: string, { signal }: { signal?: AbortSignal } = {}): Promise<ChannelListing> {
  const query = new URLSearchParams({ source, name });
  let response: Response;
  try {
    response = await fetch(`/api/clips/channel?${query}`, { headers: { Authorization: `Bearer ${await token()}` }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok) throw await refusal(response);
  return (await response.json()) as ChannelListing;
}
