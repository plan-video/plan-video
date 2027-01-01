/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio: a Twitch channel's broadcasts, whole or in parts, sent to a YouTube channel. Channels and parts
// live in Supabase (vod_channels, vod_parts); the clips service reads Twitch, cuts each queued part into R2 and
// turns it into a scheduled post (supabase/migrations/20261217120000_vod_studio.sql).

import { showClipsOut, type ClipsOut } from "@/lib/clips-allowance";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { askYouTube } from "@/lib/publishing";
import { t } from "@/lib/i18n";
import { planStreams, sharedStreamsUsed } from "@/lib/clip-scans";
import { TRIAL_VOD_STREAMS, planOfLevel } from "@/lib/plans";
import type { Storyboard } from "@/lib/stream-clips";
import { supabase } from "@/lib/supabase";
import type { ChatLook } from "@/lib/vod-chat-draw";
import type { PsdSaved, PsdTemplate } from "@/lib/psd-template";
import { withFace, type StreamFace } from "@/lib/vod-faces";
import type { ThumbDesign, ThumbPicture } from "@/lib/vod-thumbnail";

import { FIND_GAMES, LONGEST_PART, type LongUploads } from "@/lib/vod-rules";

export { clockOf, fillTemplate, LONGEST_PART, secondsOf, youtubeTitle, type TitleFacts } from "@/lib/vod-rules";

export type VodSplit = "whole" | "category" | "hours" | "manual";
export type VodPrivacy = "public" | "unlisted" | "private";

/** What Auto-publish sends, and when. Anything unset sends every stream as soon as it's cut. */
export type AutoRules = {
  /** Whether categories not in `except` go up. Unset is true. */
  others?: boolean;
  /** The categories, by Twitch's names, that go the other way from `others`. */
  except?: string[];
  /** Streams shorter than this many minutes stay put. */
  shortest?: number;
  /** Hours after the stream ends. */
  after?: number;
  /** Or the next time it's this, as "18:00" in `timeZone`. */
  at?: string;
  timeZone?: string;
};

/** A channel's own choices, kept in vod_channels.settings. */
export type VodSettings = {
  /** The YouTube account's connection id. */
  account?: string;
  split?: VodSplit;
  hours?: number;
  title?: string;
  description?: string;
  privacy?: VodPrivacy;
  /** Where channels from before `builtin` kept their built-in design (see builtinOf). */
  thumbnail?: ThumbDesign | PsdSaved | null;
  /** Templates made from the person's Photoshop files, kept once here and picked by id. */
  templates?: PsdTemplate[];
  /** The built-in design as it was last set up, kept while a template is used. */
  builtin?: ThumbDesign;
  /** Designs the person made beside the built-in one, oldest first, each with its own `id` and `name`. */
  made?: ThumbDesign[];
  /** Each template's design as it was last set up, by the template's id. */
  designs?: Record<string, PsdSaved>;
  /** Photos of the streamer and of people for the left side, uploaded for the thumbnail. */
  pictures?: ThumbPicture[];
  /** The streamer cut out of each stream's best moment (lib/stream-face.ts), the latest looked at last; null when it had none good enough. */
  faces?: StreamFace[];
  /** Whether a stream's first video starts once the streamer starts talking ("cut", the default) or at 0:00. */
  waiting?: "cut" | "keep";
  /** How chat looks on videos with chat on them (lib/vod-chat-draw.ts reads it, filling in what's missing). */
  chat?: Partial<ChatLook>;
  /** Auto-publish's thumbnail, drawn by services/clips: a design's id (see designsOf), or null for YouTube's own. Unset until picked. */
  autoThumbnail?: string | null;
  auto?: AutoRules;
};

/** vod_channels.settings may take 65,536 bytes as Postgres prints it; a little is left for what other tabs add. */
const SETTINGS_BYTES = 64_000;
const utf8 = new TextEncoder();

/** How long `value` is as Postgres prints jsonb: like JSON, with a space after each ":" and ",". */
export function jsonbBytes(value: unknown): number {
  if (Array.isArray(value)) return 2 + value.reduce<number>((sum, one, index) => sum + jsonbBytes(one) + (index ? 2 : 0), 0);
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, one]) => one !== undefined);
    return 2 + entries.reduce((sum, [key, one], index) => sum + utf8.encode(JSON.stringify(key)).length + 2 + jsonbBytes(one) + (index ? 2 : 0), 0);
  }
  return utf8.encode(JSON.stringify(value ?? null)).length;
}

/** Whether `settings` can be saved to a channel. */
export const fitsSettings = (settings: VodSettings) => jsonbBytes(settings) <= SETTINGS_BYTES;

export type VodChannel = {
  id: string;
  user_id: string;
  workspace_id: string;
  twitch_login: string;
  twitch_name: string;
  twitch_picture: string | null;
  automatic: boolean;
  /** Auto-publish: each stream that ends from now on goes to YouTube by itself, as this. Null while it's off. */
  publish: VodPrivacy | null;
  settings: VodSettings;
  seen_vod: string | null;
  created_at: string;
};

export type StreamFacts = { title?: string; createdAt?: string | null; expiresAt?: string | null; seconds?: number; game?: string; thumb?: string | null };
export type PartState = "suggested" | "dismissed" | "waiting" | "cutting" | "done" | "failed";
export type QueuedPost = {
  title: string;
  description: string;
  privacy: VodPrivacy;
  madeForKids?: boolean;
  tags?: string[];
  account: string;
  thumbnail?: boolean;
  at?: { day: string; start: string; timeZone: string } | null;
};

export type VodPart = {
  id: string;
  channel_id: string;
  vod: string;
  stream: StreamFacts;
  start_s: number;
  end_s: number;
  label: string;
  state: PartState;
  /** The stream's chat drawn on the video (services/clips encodes it again for that). */
  chat: boolean;
  /** Made by Auto-publish: while it's still suggested, it goes by itself once its stream is heard. */
  auto: boolean;
  post: QueuedPost | null;
  post_id: string | null;
  bytes: number | null;
  progress: number | null;
  error: string | null;
  created_at: string;
  queued_at: string | null;
  finished_at: string | null;
  cleared_at: string | null;
};

export type HearingState = "waiting" | "hearing" | "finding" | "ready" | "failed";
/** A whole stream heard for its moments (vod_streams). */
export type VodStream = {
  id: string;
  channel_id: string;
  vod: string;
  stream: StreamFacts;
  seconds: number;
  state: HearingState;
  heard_s: number;
  /** Where talking starts, past the waiting screen. */
  starts_s: number | null;
  error: string | null;
  /** When it was last looked through for its games; null if it never was. */
  games_at: string | null;
  created_at: string;
};
/**
 * A stretch of a stream worth a video: found by Claude, or asked for (`asked`). A game is one match played in it,
 * found from its picture, with its `result` when the victory or defeat was seen.
 */
export type VodMoment = {
  id: string;
  stream_id: string;
  start_s: number;
  end_s: number;
  title: string;
  reason: string;
  asked: string | null;
  kind: "moment" | "game";
  result: "won" | "lost" | null;
  dismissed: boolean;
  created_at: string;
};

/** `games`: every category the broadcast went through, in order, each once. */
export type TwitchBroadcast = { id: string; title: string; seconds: number; createdAt: string | null; expiresAt: string | null; game: string; games?: { name: string; art: string | null }[]; thumb: string | null; live: boolean; views?: number | null };
export type TwitchChannelInfo = { login: string; name: string; picture: string | null; partner: boolean };
export type Chapter = { start: number; end: number; game: string; art: string | null };
export type BroadcastDetail = { stream: TwitchBroadcast & { login?: string; channel?: string; previews: string | null; storyboard?: Storyboard | null }; chapters: Chapter[] };

export const MOST_CHANNELS = 10;

export class VodError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code?: string,
    /** With "vod_month_spent": the streams the month allows. */
    readonly allowance?: number,
  ) {
    super(message);
  }
}

async function token(): Promise<string> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) {
    if (inGuestMode()) askForAccount({ reason: "vods" });
    throw new VodError(t("Sign in to use VOD Studio."), 401);
  }
  return session.access_token;
}

async function clips(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api/clips/vods/${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await token()}` } }).catch(() => null);
  if (!response) throw new VodError(t("VOD Studio couldn't be reached. Check your connection and try again."));
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new VodError(body?.error || t("VOD Studio isn't available right now ({status}).", { status: response.status }), response.status);
  }
  return response;
}

function db() {
  if (!supabase) throw new VodError(t("VOD Studio isn't available in this copy of plan.video."));
  return supabase;
}

function failed(error: { message?: string; hint?: string; details?: string } | null): never {
  if (error?.hint === "vod_free_spent") {
    throw new VodError(t("You've sent your free stream. Paid plans send more each month."), 402, "vod_month_spent", Number(error.details) || 0);
  }
  if (error?.hint === "vod_month_spent") {
    const allowance = Number(error.details) || 0;
    throw new VodError(t("You've used this month's {count} streams. More come with a bigger plan, or next month.", { count: allowance }), 402, "vod_month_spent", allowance);
  }
  if (error?.hint === "vod_stream_hours") {
    const left = Number(error.details) || 0;
    throw new VodError(
      left >= 60
        ? t("A stream can send up to 24 hours of video, and this one has {left} left. Make the part shorter.", { left: lengthOf(left) })
        : t("This stream has sent its 24 hours of video, the most one stream can send."),
    );
  }
  if (error?.hint === "vod_heard_lately") {
    throw new VodError(t("This stream was listened to a few minutes ago. The rest can be heard in {count, plural, one {# minute} other {# minutes}}.", { count: Math.max(1, Math.ceil(Number(error.details) / 60) || 1) }));
  }
  if (error?.hint === "vod_part_long") throw new VodError(t("YouTube takes videos up to 12 hours long. Make it shorter, or two parts."));
  throw new VodError(error?.message || t("VOD Studio couldn't save that. Try again."));
}

export async function twitchChannelInfo(login: string): Promise<{ channel: TwitchChannelInfo; streams: TwitchBroadcast[] }> {
  return (await clips(`channel?${new URLSearchParams({ login })}`)).json();
}

const details = new Map<string, Promise<BroadcastDetail>>();
/** Kept for the session, unless it's still live and growing: the breadcrumb, the stream page and its thumbnails all read it. */
export function broadcastDetail(vod: string): Promise<BroadcastDetail> {
  let found = details.get(vod);
  if (!found) {
    found = clips(`stream?${new URLSearchParams({ vod })}`).then((response) => response.json() as Promise<BroadcastDetail>);
    found.then(
      (detail) => detail.stream.live && details.delete(vod),
      () => details.delete(vod),
    );
    details.set(vod, found);
  }
  return found;
}

/** Whether this browser plays a stream's HLS playlist itself: Chrome and Safari do, Firefox doesn't. */
export const playsStreams = () => typeof document !== "undefined" && document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "";

/** The broadcast's 1080p playlist on Twitch (or the nearest below), for a <video> to play straight from there. One still live plays through services/clips, as far as it's got. */
export const playlistOf = (vod: string): Promise<string> => playlistAt(vod, 1080);

/** The broadcast's playlist up to `lines` tall, or the nearest Twitch has. */
export async function playlistAt(vod: string, lines: number): Promise<string> {
  return ((await (await clips(`play?${new URLSearchParams({ vod, lines: String(lines) })}`)).json()) as { url: string }).url;
}

/** The broadcast's picture `at` seconds in; `full`: at 1080p, for cutting something out of it. */
export const frameBlob = (vod: string, at: number, full = false): Promise<Blob> =>
  clips(`frame?${new URLSearchParams({ vod, at: String(Math.round(at)), ...(full ? { full: "1" } : {}) })}`).then((response) => response.blob());

const frames = new Map<string, Promise<string>>();
const fetched = new Map<string, string | null>();
/** A frame of the broadcast at `at` seconds, as an object URL for a canvas. */
export function frameOf(vod: string, at: number): Promise<string> {
  const key = `${vod}:${Math.round(at)}`;
  let found = frames.get(key);
  if (!found) {
    found = frameBlob(vod, at).then((blob) => {
      const url = URL.createObjectURL(blob);
      fetched.set(key, url);
      return url;
    });
    found.catch(() => {
      frames.delete(key);
      fetched.set(key, null);
    });
    if (frames.size > 200) {
      frames.clear();
      fetched.clear();
    }
    frames.set(key, found);
  }
  return found;
}

/** A frame `frameOf` already fetched (null if it failed), so a card built again shows it at once instead of loading it. */
export const frameIfFetched = (vod: string, at: number): string | null | undefined => fetched.get(`${vod}:${Math.round(at)}`);

const pictures = new Map<string, Promise<string>>();
/** A template picture as an object URL. */
export function pictureOf(id: string): Promise<string> {
  let found = pictures.get(id);
  if (!found) {
    found = clips(`picture?${new URLSearchParams({ id })}`).then(async (response) => URL.createObjectURL(await response.blob()));
    found.catch(() => pictures.delete(id));
    pictures.set(id, found);
  }
  return found;
}

export async function uploadPicture(file: Blob): Promise<string> {
  const { id } = (await (await clips("picture", { method: "PUT", body: file })).json()) as { id: string };
  pictures.set(id, Promise.resolve(URL.createObjectURL(file)));
  return id;
}

export async function removePicture(id: string): Promise<void> {
  await clips(`picture?${new URLSearchParams({ id })}`, { method: "DELETE" });
}

/** Keeps the face found in stream `vod` (null: none) with the channel, whose settings may have changed since they were loaded, and gives all it keeps. */
export async function saveFace(channel: string, vod: string, id: string | null): Promise<StreamFace[]> {
  const { data, error } = await db().from("vod_channels").select("settings").eq("id", channel).single();
  if (error) failed(error);
  const settings = (data as Pick<VodChannel, "settings">).settings;
  const { faces, dropped } = withFace(settings.faces, { vod, id });
  // A channel with no room for it shows it until the page closes.
  if (!fitsSettings({ ...settings, faces })) return faces;
  await saveChannel(channel, { settings: { ...settings, faces } });
  for (const old of dropped) void removePicture(old).catch(() => {});
  return faces;
}

export async function uploadThumbnail(part: string, jpeg: Blob): Promise<void> {
  await clips(`thumbnail?${new URLSearchParams({ part })}`, { method: "PUT", body: jpeg });
}

/** Opens the cut part's MP4 as a download. */
export async function downloadPart(part: string): Promise<void> {
  const { url } = (await (await clips(`download?${new URLSearchParams({ part })}`)).json()) as { url: string };
  window.location.assign(url);
}

export async function loadChannels(workspace: string): Promise<VodChannel[]> {
  const { data, error } = await db().from("vod_channels").select("*").eq("workspace_id", workspace).order("created_at");
  if (error) failed(error);
  return (data ?? []) as VodChannel[];
}

export async function addChannel(userId: string, workspace: string, login: string, settings: VodSettings): Promise<VodChannel> {
  const { channel } = await twitchChannelInfo(login.trim().toLowerCase());
  const { data, error } = await db()
    .from("vod_channels")
    .insert({ user_id: userId, workspace_id: workspace, twitch_login: channel.login, twitch_name: channel.name, twitch_picture: channel.picture, settings })
    .select("*")
    .single();
  if (error?.code === "23505") throw new VodError(t("{name} is already in VOD Studio.", { name: channel.name }));
  if (error) failed(error);
  return data as VodChannel;
}

export async function saveChannel(id: string, patch: { automatic?: boolean; publish?: VodPrivacy | null; settings?: VodSettings }): Promise<void> {
  const { error } = await db().from("vod_channels").update(patch).eq("id", id);
  if (error) failed(error);
}

/** Has the server take the auto-scanned streamers' latest streams now: it also looks by itself, every ten minutes. */
export async function takeNewStreams(): Promise<void> {
  await clips("look", { method: "POST" }).catch(() => {});
}

export async function removeChannel(channel: VodChannel): Promise<void> {
  const { data, error } = await db().from("vod_channels").delete().eq("id", channel.id).select("id");
  if (error) failed(error);
  // Row security keeps a channel while one of its parts is being cut.
  if (!data?.length) throw new VodError(t("{name} is sending a part to YouTube. Try again once it's done.", { name: channel.twitch_name || channel.twitch_login }));
}

export async function loadParts(channels: readonly string[]): Promise<VodPart[]> {
  if (!channels.length) return [];
  const { data, error } = await db().from("vod_parts").select("*").in("channel_id", channels).order("created_at", { ascending: false }).limit(500);
  if (error) failed(error);
  return (data ?? []) as VodPart[];
}

export async function loadStreams(channels: readonly string[]): Promise<VodStream[]> {
  if (!channels.length) return [];
  const { data, error } = await db().from("vod_streams").select("id,channel_id,vod,stream,seconds,state,heard_s,starts_s,error,games_at,created_at").in("channel_id", channels).order("created_at", { ascending: false }).limit(200);
  if (error) failed(error);
  return (data ?? []) as VodStream[];
}

/** Where hearing these broadcasts stands, for the Assistant to say when one is heard. */
export async function hearingStates(vods: readonly string[]): Promise<{ vod: string; state: HearingState; title: string }[]> {
  if (!vods.length) return [];
  const { data, error } = await db().from("vod_streams").select("vod,state,stream").in("vod", vods);
  if (error) failed(error);
  return ((data ?? []) as Pick<VodStream, "vod" | "state" | "stream">[]).map((row) => ({ vod: row.vod, state: row.state, title: row.stream?.title?.trim() ?? "" }));
}

/** The video made from a moment: one with its stretch, or one cut longer or shorter under its name. */
export function partOfMoment<P extends Pick<VodPart, "start_s" | "end_s" | "label">>(moment: Pick<VodMoment, "start_s" | "end_s" | "title">, parts: readonly P[]): P | undefined {
  return (
    parts.find((part) => part.start_s === moment.start_s && part.end_s === moment.end_s) ??
    parts.find((part) => part.label === moment.title && part.start_s < moment.end_s && part.end_s > moment.start_s)
  );
}

/** A heard stream's moments not yet made into one of its videos, in stream order. */
export function momentsLeft<M extends Pick<VodMoment, "stream_id" | "start_s" | "end_s" | "title"> & { kind?: VodMoment["kind"] }>(
  stream: Pick<VodStream, "id" | "channel_id" | "vod">,
  moments: readonly M[],
  parts: readonly Pick<VodPart, "channel_id" | "vod" | "start_s" | "end_s" | "label">[],
): M[] {
  const made = parts.filter((part) => part.vod === stream.vod && part.channel_id === stream.channel_id);
  return moments
    .filter((moment) => moment.stream_id === stream.id && moment.kind !== "game" && !partOfMoment(moment, made))
    .sort((a, b) => a.start_s - b.start_s);
}

export async function loadMoments(streams: readonly string[]): Promise<VodMoment[]> {
  if (!streams.length) return [];
  const query = db().from("vod_moments").select("id,stream_id,start_s,end_s,title,reason,asked,kind,result,dismissed,created_at").in("stream_id", streams).eq("dismissed", false);
  const { data, error } = await (FIND_GAMES ? query : query.neq("kind", "game")).order("created_at").limit(1000);
  if (error) failed(error);
  return (data ?? []) as VodMoment[];
}

/** Queues a whole stream to be heard for its moments: counted against the month's streams, like publishing. */
export async function hearStream(channel: string, vod: string, stream: StreamFacts, seconds: number): Promise<void> {
  const { error } = await db().rpc("hear_vod_stream", { channel, vod, stream, seconds: Math.round(seconds) });
  if (error) failed(error);
  void clips("kick", { method: "POST" }).catch(() => {});
}

/** Stops a stream being heard. One that hadn't started gives its stream back to the month's allowance. */
export async function stopHearing(stream: string): Promise<void> {
  const { error } = await db().rpc("stop_vod_stream", { stream });
  if (error) failed(error);
}

/** Seconds the clips server takes to hear a second of stream, and to pick the moments once it's all heard. */
export const HEARING_PACE = 5 / 600;
export const FINDING_SECONDS = 90;
// Renamed when streams began to be heard six pieces at a time, so a pace saved before doesn't stick.
const PACE_KEY = "plan.vod-studio.pace-2";

/** The pace streams were last heard at on this device, or the usual one. */
export function loadHearingPace(): number {
  try {
    const saved = Number(localStorage.getItem(PACE_KEY));
    return saved > 0.001 && saved < 1 ? saved : HEARING_PACE;
  } catch {
    return HEARING_PACE;
  }
}

/** Halfway from the pace expected to the one seen, so one slow stream doesn't throw the next guess. */
export function learnHearingPace(seen: number) {
  if (!(seen > 0.001 && seen < 1)) return;
  try {
    localStorage.setItem(PACE_KEY, String((loadHearingPace() + seen) / 2));
  } catch {
    // Without storage every stream is guessed from the usual pace.
  }
}

type Heard = Pick<VodStream, "id" | "state" | "seconds" | "heard_s" | "created_at">;

/**
 * About how many seconds until a stream's moments show, at `pace` seconds per second of stream; null once it's
 * done. A person's streams are heard one at a time, so a waiting one also waits for the `others` queued before it.
 */
export function hearingLeft(stream: Heard, pace: number, others: readonly Heard[] = []): number | null {
  if (stream.state === "finding") return FINDING_SECONDS;
  if (stream.state !== "waiting" && stream.state !== "hearing") return null;
  const own = Math.max(0, stream.seconds - stream.heard_s) * pace + FINDING_SECONDS;
  if (stream.state !== "waiting") return own;
  const ahead = others.filter((other) => other.id !== stream.id && (other.state === "hearing" || other.state === "finding" || (other.state === "waiting" && other.created_at < stream.created_at)));
  return ahead.reduce((sum, other) => sum + (hearingLeft(other, pace) ?? 0), own);
}

/**
 * The pace a stream is being heard at, from the steps in `heard_s` as they're seen: null until two are. The
 * first count seen may be minutes old, so timing starts at the first step.
 */
export function watchHearing() {
  let seen: number | null = null;
  let first: { at: number; heard: number } | null = null;
  let pace: number | null = null;
  return (heard: number, at = Date.now()): number | null => {
    if (seen !== null && heard > seen) {
      if (!first) first = { at, heard };
      else pace = (at - first.at) / 1000 / (heard - first.heard);
    }
    seen = heard;
    return pace;
  };
}

/** Up to three stretches of a heard stream about `question`, kept as its moments. */
export async function askMoment(stream: string, question: string): Promise<VodMoment[]> {
  const response = await clips("ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stream, question }) });
  return ((await response.json()) as { moments: VodMoment[] }).moments;
}

/** A word of a heard stream, with when it's said. */
export type HeardWord = { text: string; start: number; end: number };
/** A place some words are said, with a few words either side. */
export type SaidAt = { start: number; end: number; before: string; said: string; after: string };

/** Where `find` is said in a heard stream, first to last; `more` when there were too many to list. */
export async function findWords(stream: string, find: string): Promise<{ matches: SaidAt[]; more: boolean }> {
  return (await clips(`words?${new URLSearchParams({ stream, find })}`)).json();
}

/** Every word said in [from, to) of a heard stream, up to ten minutes of it. */
export async function wordsIn(stream: string, from: number, to: number): Promise<HeardWord[]> {
  const response = await clips(`words?${new URLSearchParams({ stream, from: String(Math.max(0, from)), to: String(to) })}`);
  return ((await response.json()) as { words: HeardWord[] }).words;
}

/** Parts keep whole seconds, so one starting on a word starts at the second it's said in, and one ending on a word ends once it's said. */
export const startOn = (word: Pick<HeardWord, "start">) => Math.floor(word.start);
export const endOn = (word: Pick<HeardWord, "end">) => Math.ceil(word.end);

/**
 * What a part's start or end falls on: for a start, the first word said from it, after a few said just before;
 * for an end, the last word said by it, after the few before it and then a few just after. `edge` is null where
 * nobody talks.
 */
export function edgeWords(words: readonly HeardWord[], edge: "start" | "end", at: number, before = edge === "start" ? 3 : 6, after = edge === "start" ? 6 : 3) {
  const index = edge === "start" ? words.findIndex((word) => word.start >= at) : words.findLastIndex((word) => word.end <= at);
  const near = index >= 0 && (edge === "start" ? words[index]!.start - at : at - words[index]!.end) < 10;
  if (!near) return { before: [], edge: null, after: [] };
  return { before: words.slice(Math.max(0, index - before), index), edge: words[index]!, after: words.slice(index + 1, index + 1 + after) };
}

/** A start or end moved one word on (`step` 1) or back (-1), to a second it isn't on yet; null when no word is there. */
export function nudgeEdge(words: readonly HeardWord[], edge: "start" | "end", at: number, step: 1 | -1): number | null {
  const place = edge === "start" ? startOn : endOn;
  const found = step > 0 ? words.find((word) => place(word) > at) : words.findLast((word) => place(word) < at);
  return found ? place(found) : null;
}

/** Looks through a heard stream for the matches played in it, in place of any found before; about a minute. */
export async function findGames(stream: string): Promise<VodMoment[]> {
  const response = await clips("games", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stream }) });
  return ((await response.json()) as { games: VodMoment[] }).games;
}

/** Twitch categories with no matches to find in them. */
const NOT_GAMES = new Set(["", "Just Chatting", "IRL", "Music", "Art", "ASMR", "Talk Shows & Podcasts", "Special Events", "Sports", "Travel & Outdoors", "Food & Drink", "Science & Technology", "Software and Game Development", "Makers & Crafting", "Beauty & Body Art", "Fitness & Health", "Pools, Hot Tubs, and Beaches", "Politics", "DJs", "Animals, Aquariums, and Zoos", "Watch Party", "Chess"]);

/** Whether a stream went through a category with matches to find, from its chapters. */
export const playsGames = (chapters: readonly Pick<Chapter, "game">[]) => FIND_GAMES && chapters.some((chapter) => !NOT_GAMES.has(chapter.game.trim()));

export async function dismissMoment(id: string, dismissed = true): Promise<void> {
  const { error } = await db().from("vod_moments").update({ dismissed }).eq("id", id);
  if (error) failed(error);
}

/** A part to publish from New post, with its channel, the rest of its stream, and the parts already on their way. */
export async function loadPartToPublish(id: string): Promise<{ part: VodPart; channel: VodChannel; parts: VodPart[] }> {
  const { data: part, error } = await db().from("vod_parts").select("*").eq("id", id).maybeSingle();
  if (error) failed(error);
  if (!part) throw new VodError(t("That part is no longer in VOD Studio."), 404);
  const found = part as VodPart;
  const [channel, parts] = await Promise.all([
    db().from("vod_channels").select("*").eq("id", found.channel_id).single(),
    db().from("vod_parts").select("*").or(`vod.eq.${found.vod},state.in.(waiting,cutting)`).limit(500),
  ]);
  if (channel.error) failed(channel.error);
  if (parts.error) failed(parts.error);
  return { part: found, channel: channel.data as VodChannel, parts: (parts.data ?? []) as VodPart[] };
}

/** A new part (no `id`), or a part not yet sent moved. Returns its id. */
export async function savePart(channel: string, vod: string, stream: StreamFacts, part: { id?: string; start: number; end: number; label: string; chat?: boolean }): Promise<string> {
  const { data, error } = await db().rpc("save_vod_part", {
    channel,
    vod,
    stream,
    part: part.id ?? null,
    start_s: Math.round(part.start),
    end_s: Math.round(part.end),
    label: part.label,
  });
  if (error) failed(error);
  if (part.chat !== undefined) {
    const { error: chatError } = await db().from("vod_parts").update({ chat: part.chat }).eq("id", data as string);
    if (chatError) failed(chatError);
  }
  return data as string;
}

export async function dismissParts(ids: readonly string[], dismissed: boolean): Promise<void> {
  if (!ids.length) return;
  const { error } = await db().rpc("dismiss_vod_parts", { parts: ids, dismissed });
  if (error) failed(error);
}

export async function deletePart(id: string): Promise<void> {
  const { error } = await db().from("vod_parts").delete().eq("id", id);
  if (error) failed(error);
}

/** Sends a part: counted against the month's streams, then cut and scheduled by the server. */
export async function publishPart(part: string, post: QueuedPost): Promise<void> {
  const { error } = await db().rpc("queue_vod_part", { part, post });
  if (error) failed(error);
  // Only to start sooner: the server also looks every few seconds.
  void clips("kick", { method: "POST" }).catch(() => {});
}

/** Whether the YouTube account may post videos over 15 minutes, as YouTube says now. */
export async function youtubeLongUploads(account: string): Promise<LongUploads> {
  if (inGuestMode()) return "allowed";
  return (await askYouTube<{ longUploads?: LongUploads }>("youtube/long-uploads", { connectionId: account })).longUploads ?? "unknown";
}

const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

/**
 * The streams counted and how many the plan sends, as private.take_vod_stream counts them: this month's, or
 * on Free (`ever`) every stream ever, as Free sends one to try. `shared`: Clip Studio's count too.
 */
export async function monthOfStreams(userId: string): Promise<{ allowance: number; counted: string[]; ever: boolean; shared: boolean }> {
  const plan = await db().from("user_data").select("access_level,trial_until").eq("id", userId).maybeSingle();
  const level = plan.data?.access_level ?? 1;
  const trial = Date.parse(plan.data?.trial_until ?? "") > Date.now();
  const ever = level <= 1 && !trial;
  const own = level >= 2 && !trial ? await planStreams(userId, level) : undefined;
  if (own?.shared) {
    const counted = await sharedStreamsUsed(userId);
    if (!counted) throw new VodError(t("Couldn't load your streams. Try again in a moment."));
    return { allowance: own.streams + own.bonus, counted, ever, shared: true };
  }
  const query = db().from("vod_usage").select("vod").eq("user_id", userId);
  const usage = await (ever ? query : query.eq("month", thisMonth()));
  if (usage.error) failed(usage.error);
  return { allowance: allowanceOf(level, trial), counted: [...new Set((usage.data ?? []).map((row) => row.vod))], ever, shared: false };
}

/**
 * When `error` is the month's streams running out, opens the dialog that offers more and says so; the caller shows
 * any other error itself. Free and a trial are offered a plan, a paid plan the next one up.
 */
export function vodsOutShown(error: unknown): boolean {
  if (!(error instanceof VodError) || error.code !== "vod_month_spent") return false;
  showVodsOut(error.allowance ?? 0);
  return true;
}

/** The dialog that offers more streams than the `allowance` a month's spent. */
export function showVodsOut(allowance: number): void {
  void (async () => {
    const person = supabase ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
    const plan = person ? await db().from("user_data").select("access_level,trial_until").eq("id", person).maybeSingle() : null;
    showClipsOut(vodsOut(allowance, plan?.data?.access_level ?? 1, plan?.data?.trial_until));
  })().catch(() => showClipsOut(vodsOut(allowance, 2, null)));
}

/** Which offer a month's spent streams get: a trial starts its plan, Free tries Creator, a paid plan sees the next one up. */
export function vodsOut(allowance: number, level: number, trialUntil: string | null | undefined, now = new Date()): ClipsOut {
  if (Date.parse(trialUntil ?? "") > now.getTime()) return { code: "vods_trial_spent", allowance, until: trialUntil! };
  if (level <= 1) return { code: "vods_free_spent", allowance };
  return { code: "vods_month_spent", allowance, resets: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString() };
}

/** Streams a calendar month (UTC) on this plan. */
function allowanceOf(level: number, trial: boolean): number {
  const streams = planOfLevel(level).vodStreams;
  return trial ? Math.min(streams, TRIAL_VOD_STREAMS) : streams;
}

/** "3h 12m" or "45m". */
export function lengthOf(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  return h ? (minutes % 60 ? t("{h}h {m}m", { h, m: minutes % 60 }) : t("{h}h", { h })) : t("{m}m", { m: minutes });
}

/** Days until Twitch deletes the broadcast; null when Twitch didn't say. */
export function daysLeft(expiresAt: string | null | undefined, now = Date.now()): number | null {
  const at = Date.parse(expiresAt ?? "");
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 86_400_000)) : null;
}

const SHORTEST_CATEGORY = 5 * 60;
const SHORTEST_TAIL = 10 * 60;

export type VodRange = { start: number; end: number; label: string };

function evenly(start: number, end: number, label: string): VodRange[] {
  const count = Math.max(1, Math.ceil((end - start) / LONGEST_PART));
  const size = (end - start) / count;
  return Array.from({ length: count }, (_, index) => ({ start: Math.round(start + index * size), end: index === count - 1 ? end : Math.round(start + (index + 1) * size), label }));
}

/** A part made from the playhead, where the stream has nothing left over to go by. */
const FROM_PLAYHEAD = 3600;

/**
 * Where a part added by hand starts out: after the stream's parts so far (or its waiting screen), or in the first gap
 * between them, up to where the game changes. With no gap left, it's the hour from the playhead.
 */
export function nextPart(seconds: number, chapters: readonly Chapter[], taken: readonly { start: number; end: number }[], waitingEnds: number | null, playhead = 0): { start: number; end: number } {
  const length = Math.round(seconds);
  const first = Math.min(waitingEnds ?? 0, Math.max(0, length - 60));
  const gaps: { start: number; end: number }[] = [];
  let at = first;
  for (const part of [...taken].sort((a, b) => a.start - b.start)) {
    if (part.start - at >= 60) gaps.push({ start: at, end: part.start });
    at = Math.max(at, part.end);
  }
  const here = Math.max(0, Math.min(Math.round(playhead), length - 60));
  const { start, end } = length - at >= 60 || !taken.length ? { start: at, end: length } : (gaps[0] ?? { start: here, end: Math.min(length, here + FROM_PLAYHEAD) });
  const game = chapters.find((chapter) => chapter.start <= start && start < chapter.end)?.game;
  const change = chapters.find((chapter) => chapter.start >= start + 60 && chapter.game !== game)?.start ?? length;
  return { start, end: Math.min(end, change, start + LONGEST_PART) };
}

/** Videos of the lengths asked for, one after another from `from`; whatever is left of the stream is the last. */
export function splitByLengths(seconds: number, from: number, lengths: readonly number[]): VodRange[] {
  const length = Math.round(seconds);
  if (length < 1) return [];
  let start = Math.max(0, Math.min(Math.round(from), length - 60));
  const parts: VodRange[] = [];
  for (const each of lengths) {
    if (length - start < 60) break;
    const end = Math.min(length, start + Math.min(LONGEST_PART, Math.max(60, Math.round(each))));
    parts.push({ start, end, label: "" });
    start = end;
  }
  const last = parts.at(-1);
  if (start >= length) return parts;
  if (last && length - start < SHORTEST_TAIL && length - last.start <= LONGEST_PART) last.end = length;
  else parts.push(...evenly(start, length, ""));
  return parts;
}

type Stretch = Pick<Chapter, "start" | "end" | "game"> & Partial<Chapter>;

/** A stream's chapters with its short stops folded into what's beside them. */
function stretchesOf(length: number, chapters: readonly Stretch[]): Stretch[] {
  const kept: Stretch[] = [];
  for (const chapter of chapters) {
    const start = Math.max(0, Math.min(length, chapter.start));
    const end = Math.max(start, Math.min(length, chapter.end));
    if (end <= start) continue;
    const last = kept.at(-1);
    if (last && (last.game === chapter.game || end - start < SHORTEST_CATEGORY)) last.end = end;
    else if (last && last.end - last.start < SHORTEST_CATEGORY) Object.assign(last, { end, game: chapter.game });
    else kept.push({ start, end, game: chapter.game });
  }
  return kept;
}

/** As services/clips/vods.mjs splits an auto-scanned stream. */
export function splitStream(seconds: number, chapters: readonly Stretch[], split: VodSplit, hours: number): VodRange[] {
  const length = Math.round(seconds);
  if (length < 1) return [];
  if (split === "hours") {
    const step = Math.min(LONGEST_PART, Math.min(12, Math.max(1, Math.round(hours) || 2)) * 3600);
    const parts: VodRange[] = [];
    for (let start = 0; start < length; start += step) parts.push({ start, end: Math.min(length, start + step), label: "" });
    const tail = parts.at(-1)!;
    if (parts.length > 1 && tail.end - tail.start < SHORTEST_TAIL && tail.end - parts.at(-2)!.start <= LONGEST_PART) {
      parts.pop();
      parts.at(-1)!.end = length;
    }
    return parts;
  }
  if (split === "category" && chapters.length) return stretchesOf(length, chapters).flatMap((stretch) => evenly(stretch.start, stretch.end, stretch.game));
  return evenly(0, length, "");
}

/** Whether Auto-publish sends this category. */
export const goesUp = (rules: AutoRules | undefined, game: string) => (rules?.except ?? []).includes(game) !== (rules?.others ?? true);

/** The rules with one category sent or left out. */
export function withCategory(rules: AutoRules | undefined, game: string, on: boolean): AutoRules {
  const except = (rules?.except ?? []).filter((name) => name !== game);
  return { ...rules, except: on === (rules?.others ?? true) ? except : [...except, game] };
}

/** The rules with every category but those of `known` sent or left out; `known` stay as they are. */
export const withOthers = (rules: AutoRules | undefined, known: readonly string[], on: boolean): AutoRules => ({ ...rules, others: on, except: known.filter((game) => goesUp(rules, game) !== on) });

/** The category most of these stretches are in. */
function mainGame(stretches: readonly Stretch[]): string {
  const long = new Map<string, number>();
  for (const { start, end, game } of stretches) long.set(game, (long.get(game) ?? 0) + end - start);
  return [...long].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** The videos Auto-publish makes of a stream, and what it leaves `out`, as services/clips/vods.mjs does. */
export function publishParts(seconds: number, chapters: readonly Stretch[], settings: { split: VodSplit; hours: number; auto?: AutoRules }): (VodRange & { out?: boolean })[] {
  const { split, hours, auto } = settings;
  const whole = splitStream(seconds, chapters, split, hours);
  if (split === "manual") return whole;
  if (seconds < (auto?.shortest ?? 0) * 60) return whole.map((part) => ({ ...part, out: true }));
  const stretches = stretchesOf(Math.round(seconds), chapters);
  if (stretches.every(({ game }) => goesUp(auto, game))) return whole;
  const runs: { goes: boolean; stretches: Stretch[] }[] = [];
  for (const stretch of stretches) {
    const goes = goesUp(auto, stretch.game);
    const last = runs.at(-1);
    if (goes && last?.goes) last.stretches.push(stretch);
    else runs.push({ goes, stretches: [stretch] });
  }
  return runs.flatMap((run) => {
    const { start } = run.stretches[0];
    const { end } = run.stretches.at(-1)!;
    const game = mainGame(run.stretches);
    if (!run.goes) return evenly(start, end, game).map((part) => ({ ...part, out: true }));
    const inside = run.stretches.map((one) => ({ ...one, start: one.start - start, end: one.end - start }));
    return splitStream(end - start, inside, split, hours).map((part) => ({ start: part.start + start, end: part.end + start, label: part.label || game }));
  });
}
