/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { TranscriptWord } from "@plan.video/assets";

import { learnedCaptionWords } from "@/lib/caption-words";
import { withVoices } from "@/lib/clip-studio";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { language, t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

/** A platform's seek-bar frames: sheets of `cols` × `rows` frames, one every `interval` seconds. */
export type Storyboard = { images: string[]; width: number; height: number; cols: number; rows: number; interval: number; count: number };

export type StreamSource = "twitch" | "kick" | "youtube";

/** About what one stream's scan transcribes, whatever its length: the stretches that stood out. */
export const STREAM_CAPTION_SECONDS = 35 * 60;

/** A past broadcast. `id` is Twitch's number, or "kick:" or "yt:" and the platform's own id. */
export type StreamVideo = {
  id: string;
  source?: StreamSource;
  title: string;
  seconds: number;
  channel: string;
  login: string;
  game: string;
  createdAt?: string | null;
  storyboard?: Storyboard | null;
  /** A large still of the broadcast, where the platform has one. */
  poster?: string | null;
};

/** What Virality is weighed from, each 0 to 10. */
export type ViralityMarks = { hook: number; payoff: number; standalone: number; buzz: number };

/** A stretch of the broadcast worth a clip. Times are the broadcast's; `words` are all heard in `window`. */
export type StreamMoment = {
  start: number;
  end: number;
  score: number;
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
};

/** Listening's `part` and the `share` of it done; hearing a whole stream counts the seconds `heard` `of` all there are. */
export type ScanStep =
  | { step: "waiting"; ahead: number }
  | { step: "listening"; part?: "sound" | "chat" | "loudness"; share?: number }
  | { step: "transcribing"; done: number; total: number; whole?: boolean; heard?: number; of?: number }
  | { step: "picking" };

/** How listening for clip words went: how often one was said, and up to which second the stream was heard. */
export type Listened = { words: string[]; found: number; until: number };

/** A word as [text, start, end, speaker, unsure]; the last two only when known. */
export type HeardWord = [text: string, start: number, end: number, speaker?: string, unsure?: 1];

/** What has been transcribed of a broadcast: its words and the stretches heard, on its timeline, and which speakers are quiet. */
export type Heard = { words: HeardWord[]; spans: [number, number][]; quiet?: string[] };

/** `chatAsked`: how many moments chat asked for with a chat command. */
export type ScanResult = { video: StreamVideo; moments: StreamMoment[]; listened?: Listened; chatAsked?: number; heard?: Heard; note?: string };

type Line =
  | { type: "video"; video: StreamVideo }
  | ({ type: "step" } & ScanStep)
  | ({ type: "done" } & ScanResult)
  | { type: "error"; status: number; error: string };

export class ClipsRefused extends Error {}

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
  return new ClipsRefused(body?.error || t("Finding clips failed ({status})", { status: response.status }));
}

/** Stops the person's scan on the server; leaving the page doesn't. */
export async function stopScanning(): Promise<void> {
  await fetch("/api/clips/scan", { method: "DELETE", headers: { Authorization: `Bearer ${await token()}` } });
}

/** Reads the broadcast on the server and calls `onVideo` and `onStep` as it goes. */
export async function scanStream(
  link: string,
  {
    onVideo,
    onStep,
    signal,
    again = false,
    clipWords = [],
    chatCommands = [],
  }: { onVideo?: (video: StreamVideo) => void; onStep?: (step: ScanStep) => void; signal?: AbortSignal; again?: boolean; clipWords?: string[]; chatCommands?: string[] } = {},
): Promise<ScanResult> {
  let response: Response;
  try {
    response = await fetch("/api/clips/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: JSON.stringify({ link, language: language(), ...captionWords(), ...(again ? { again: true } : {}), ...(clipWords.length ? { clipWords } : {}), ...(chatCommands.length ? { chatCommands } : {}) }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok || !response.body) throw await refusal(response);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += value;
    let newline: number;
    while ((newline = buffered.indexOf("\n")) !== -1) {
      const text = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      if (!text.trim()) continue;
      const line = JSON.parse(text) as Line;
      if (line.type === "video") onVideo?.(line.video);
      else if (line.type === "step") onStep?.(line);
      else if (line.type === "error") throw new ClipsRefused(line.error);
      else if (line.type === "done") return { video: line.video, moments: line.moments, listened: line.listened, chatAsked: line.chatAsked, heard: line.heard, note: line.note };
    }
  }
  throw new ClipsRefused(t("The connection closed before the clips were found. Try again."));
}

export type FindStep = { step: "waiting"; ahead: number } | { step: "looking" } | { step: "listening" } | { step: "transcribing"; done: number; total: number } | { step: "picking" };

/** The clips that match, best match first, and what was newly heard on the way. */
export type FindResult = { moments: StreamMoment[]; heard: Heard; note?: string };

type FindLine = ({ type: "step" } & FindStep) | ({ type: "done" } & FindResult) | { type: "error"; status: number; error: string };

/**
 * Looks for the moment `query` describes in the whole broadcast. `heard` is what's been transcribed so far,
 * so only the parts the moment might be in that haven't been heard yet cost caption time.
 */
export async function findMoment(
  video: StreamVideo,
  query: string,
  heard: Heard,
  { onStep, signal }: { onStep?: (step: FindStep) => void; signal?: AbortSignal } = {},
): Promise<FindResult> {
  let response: Response;
  try {
    response = await fetch("/api/clips/find", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      // Who said what stays here: the server only needs the words and when.
      body: JSON.stringify({ vod: video.id, query, language: language(), ...captionWords(), heard: { words: heard.words.map(([text, start, end]) => [text, start, end]), spans: heard.spans } }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok || !response.body) throw await refusal(response);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += value;
    let newline: number;
    while ((newline = buffered.indexOf("\n")) !== -1) {
      const text = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      if (!text.trim()) continue;
      const line = JSON.parse(text) as FindLine;
      if (line.type === "step") onStep?.(line);
      else if (line.type === "error") throw new ClipsRefused(line.error);
      else if (line.type === "done") return { moments: line.moments.map((moment) => withVoices(moment, heard)), heard: line.heard, note: line.note };
    }
  }
  throw new ClipsRefused(t("The connection closed before the moment was found. Try again."));
}

/** Words fixed by hand before, for the transcription to listen for. */
function captionWords(): { captionWords?: string[] } {
  const words = learnedCaptionWords();
  return words.length ? { captionWords: words } : {};
}

/**
 * [start, end) of the broadcast as an MP4, and where in it `start` falls: the file is cut on the platform's pieces.
 * A `preview` is 360 lines tall, to watch the stream by.
 */
export async function fetchStretch(
  video: StreamVideo,
  start: number,
  end: number,
  { signal, preview = false }: { signal?: AbortSignal; preview?: boolean } = {},
): Promise<{ file: File; offset: number }> {
  const query = new URLSearchParams({ vod: video.id, start: String(start), end: String(end), ...(preview ? { lines: "360" } : {}) });
  let response: Response;
  try {
    response = await fetch(`/api/clips/video?${query}`, { headers: { Authorization: `Bearer ${await token()}` }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok) throw await refusal(response);
  const offset = Number(response.headers.get("X-Clip-Offset")) || 0;
  const name = `${video.login || "twitch"}-${Math.round(start)}.mp4`;
  return { file: new File([await response.blob()], name, { type: "video/mp4" }), offset };
}

/** A channel's past broadcast, as listed: not read yet. */
export type ChannelStream = { id: string; source: StreamSource; title: string; seconds: number; createdAt: string | null; game: string; thumb: string | null };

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
