/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio: a Twitch channel's broadcasts, whole or in parts, sent to a YouTube channel. Channels and parts
// live in Supabase (vod_channels, vod_parts); the clips service reads Twitch, cuts each queued part into R2 and
// turns it into a scheduled post (supabase/migrations/20261217120000_vod_studio.sql).

import { askForAccount, inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { TRIAL_VOD_STREAMS, planOfLevel } from "@/lib/plans";
import type { Storyboard } from "@/lib/stream-clips";
import { supabase } from "@/lib/supabase";
import type { ThumbDesign, ThumbPicture } from "@/lib/vod-thumbnail";

export type VodSplit = "whole" | "category" | "hours" | "manual";
export type VodPrivacy = "public" | "unlisted" | "private";

/** A channel's own choices, kept in vod_channels.settings. */
export type VodSettings = {
  /** The YouTube account's connection id. */
  account?: string;
  split?: VodSplit;
  hours?: number;
  title?: string;
  description?: string;
  privacy?: VodPrivacy;
  /** The thumbnail every video starts from (see designOf); null lets YouTube pick. */
  thumbnail?: ThumbDesign | null;
  /** Photos of the streamer and of people for the left side, uploaded for the thumbnail. */
  pictures?: ThumbPicture[];
  /** Whether a stream's first video starts once the streamer starts talking ("cut", the default) or at 0:00. */
  waiting?: "cut" | "keep";
};

export type VodChannel = {
  id: string;
  user_id: string;
  workspace_id: string;
  twitch_login: string;
  twitch_name: string;
  twitch_picture: string | null;
  automatic: boolean;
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
  created_at: string;
};
/** A stretch of a stream worth a video: found by Claude, or asked for (`asked`). */
export type VodMoment = { id: string; stream_id: string; start_s: number; end_s: number; title: string; reason: string; asked: string | null; dismissed: boolean; created_at: string };

/** `games`: every category the broadcast went through, in order, each once. */
export type TwitchBroadcast = { id: string; title: string; seconds: number; createdAt: string | null; expiresAt: string | null; game: string; games?: { name: string; art: string | null }[]; thumb: string | null; live: boolean; views?: number | null };
export type TwitchChannelInfo = { login: string; name: string; picture: string | null; partner: boolean };
export type Chapter = { start: number; end: number; game: string; art: string | null };
export type BroadcastDetail = { stream: TwitchBroadcast & { login?: string; channel?: string; previews: string | null; storyboard?: Storyboard | null }; chapters: Chapter[] };

/** YouTube takes videos up to 12 hours long; services/clips/vods.mjs splits at the same. */
export const LONGEST_PART = 12 * 3600 - 60;
export const MOST_CHANNELS = 10;

export class VodError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code?: string,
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
  if (error?.hint === "vod_month_spent") throw new VodError(t("You've sent this month's {count} streams. More come with a bigger plan, or next month.", { count: Number(error.details) || 0 }), 402, "vod_month_spent");
  throw new VodError(error?.message || t("VOD Studio couldn't save that. Try again."));
}

export async function twitchChannelInfo(login: string): Promise<{ channel: TwitchChannelInfo; streams: TwitchBroadcast[] }> {
  return (await clips(`channel?${new URLSearchParams({ login })}`)).json();
}

export async function broadcastDetail(vod: string): Promise<BroadcastDetail> {
  return (await clips(`stream?${new URLSearchParams({ vod })}`)).json();
}

/** Whether this browser plays a stream's HLS playlist itself: Chrome and Safari do, Firefox doesn't. */
export const playsStreams = () => typeof document !== "undefined" && document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "";

/** The broadcast's 720p playlist on Twitch, for a <video> to play straight from there. */
export async function playlistOf(vod: string): Promise<string> {
  return ((await (await clips(`play?${new URLSearchParams({ vod })}`)).json()) as { url: string }).url;
}

const frames = new Map<string, Promise<string>>();
/** A frame of the broadcast at `at` seconds, as an object URL for a canvas. */
export function frameOf(vod: string, at: number): Promise<string> {
  const key = `${vod}:${Math.round(at)}`;
  let found = frames.get(key);
  if (!found) {
    found = clips(`frame?${new URLSearchParams({ vod, at: String(Math.round(at)) })}`).then(async (response) => URL.createObjectURL(await response.blob()));
    found.catch(() => frames.delete(key));
    if (frames.size > 200) frames.clear();
    frames.set(key, found);
  }
  return found;
}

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

export async function saveChannel(id: string, patch: { automatic?: boolean; settings?: VodSettings }): Promise<void> {
  const { error } = await db().from("vod_channels").update(patch).eq("id", id);
  if (error) failed(error);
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
  const { data, error } = await db().from("vod_streams").select("id,channel_id,vod,stream,seconds,state,heard_s,starts_s,error,created_at").in("channel_id", channels).order("created_at", { ascending: false }).limit(200);
  if (error) failed(error);
  return (data ?? []) as VodStream[];
}

export async function loadMoments(streams: readonly string[]): Promise<VodMoment[]> {
  if (!streams.length) return [];
  const { data, error } = await db().from("vod_moments").select("id,stream_id,start_s,end_s,title,reason,asked,dismissed,created_at").in("stream_id", streams).eq("dismissed", false).order("created_at").limit(1000);
  if (error) failed(error);
  return (data ?? []) as VodMoment[];
}

/** Queues a whole stream to be heard for its moments: counted against the month's streams, like publishing. */
export async function hearStream(channel: string, vod: string, stream: StreamFacts, seconds: number): Promise<void> {
  const { error } = await db().rpc("hear_vod_stream", { channel, vod, stream, seconds: Math.round(seconds) });
  if (error) failed(error);
  void clips("kick", { method: "POST" }).catch(() => {});
}

/** Up to three stretches of a heard stream about `question`, kept as its moments. */
export async function askMoment(stream: string, question: string): Promise<VodMoment[]> {
  const response = await clips("ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stream, question }) });
  return ((await response.json()) as { moments: VodMoment[] }).moments;
}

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
export async function savePart(channel: string, vod: string, stream: StreamFacts, part: { id?: string; start: number; end: number; label: string }): Promise<string> {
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

const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

export async function streamsUsed(userId: string): Promise<number> {
  const { count, error } = await db().from("vod_usage").select("vod", { count: "exact", head: true }).eq("user_id", userId).eq("month", thisMonth());
  if (error) failed(error);
  return count ?? 0;
}

/** Streams a calendar month (UTC) on this plan. */
export function allowanceOf(level: number, trial: boolean): number {
  const streams = planOfLevel(level).vodStreams;
  return trial ? Math.min(streams, TRIAL_VOD_STREAMS) : streams;
}

/** "1:02:03" or "12:03". */
export function clockOf(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** "1:02:03", "62:03" or "3723" as seconds; null when it isn't a time. */
export function secondsOf(text: string): number | null {
  const parts = text.trim().split(":");
  if (!parts.length || parts.length > 3 || parts.some((part) => !/^\d{1,4}$/.test(part))) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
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

export type TitleFacts = { title: string; game: string; date: string; part: string; channel: string };

/** The channel's title or description with {title}, {game}, {date}, {part} and {channel} filled in. */
export function fillTemplate(template: string, facts: TitleFacts): string {
  return template
    .replace(/\{(title|game|date|part|channel)\}/g, (_whole, name: keyof TitleFacts) => facts[name] ?? "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*[-–—|·]\s*$/u, "")
    .replace(/^\s*[-–—|·]\s*/u, "")
    .trim();
}

/** YouTube refuses titles over 100 characters and with < or >. */
export function youtubeTitle(text: string): string {
  return text.replace(/[<>]/g, "").trim().slice(0, 100);
}

const SHORTEST_CATEGORY = 5 * 60;
const SHORTEST_TAIL = 10 * 60;

export type VodRange = { start: number; end: number; label: string };

function evenly(start: number, end: number, label: string): VodRange[] {
  const count = Math.max(1, Math.ceil((end - start) / LONGEST_PART));
  const size = (end - start) / count;
  return Array.from({ length: count }, (_, index) => ({ start: Math.round(start + index * size), end: index === count - 1 ? end : Math.round(start + (index + 1) * size), label }));
}

/** Where a part added by hand starts out: from where the stream's parts so far end (or its waiting screen) to where the game changes. */
export function nextPart(seconds: number, chapters: readonly Chapter[], partEnds: readonly number[], waitingEnds: number | null): { start: number; end: number } {
  const length = Math.round(seconds);
  const first = Math.min(waitingEnds ?? 0, Math.max(0, length - 60));
  const after = Math.max(first, ...partEnds);
  const start = after <= length - 60 ? after : first;
  const game = chapters.find((chapter) => chapter.start <= start && start < chapter.end)?.game;
  const change = chapters.find((chapter) => chapter.start >= start + 60 && chapter.game !== game)?.start ?? length;
  return { start, end: Math.min(length, change, start + LONGEST_PART) };
}

/** As services/clips/vods.mjs splits a stream for automatic replays. */
export function splitStream(seconds: number, chapters: readonly Chapter[], split: VodSplit, hours: number): VodRange[] {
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
  if (split === "category" && chapters.length) {
    const kept: { start: number; end: number; game: string }[] = [];
    for (const chapter of chapters) {
      const start = Math.max(0, Math.min(length, chapter.start));
      const end = Math.max(start, Math.min(length, chapter.end));
      if (end <= start) continue;
      const last = kept.at(-1);
      if (last && (last.game === chapter.game || end - start < SHORTEST_CATEGORY)) last.end = end;
      else if (last && last.end - last.start < SHORTEST_CATEGORY) Object.assign(last, { end, game: chapter.game });
      else kept.push({ start, end, game: chapter.game });
    }
    return kept.flatMap((chapter) => evenly(chapter.start, chapter.end, chapter.game));
  }
  return evenly(0, length, "");
}
