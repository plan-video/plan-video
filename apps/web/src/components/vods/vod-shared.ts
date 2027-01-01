/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createContext, useContext } from "solid-js";

import { appRoute } from "@/hooks/use-project-route";
import { intlLocale, t } from "@/lib/i18n";
import { broadcastDetail, frameOf, pictureOf, type BroadcastDetail, type VodChannel, type VodMoment, type VodPart, type VodPrivacy, type VodSettings, type VodStream, type TitleFacts } from "@/lib/vod-studio";

import type { Storyboard } from "@/lib/stream-clips";
import { faceFor, type StreamFace } from "@/lib/vod-faces";
import { photosOf, type ThumbInput, type ThumbSources } from "@/lib/vod-thumbnail";
import type { StreamRow } from "@/lib/vod-workspace";

export type VodTab = "streams" | "thumbnails";

export type VodContext = {
  userId(): string | undefined;
  workspace(): string;
  channels(): VodChannel[];
  channel(): VodChannel | null;
  /** Whose streams or thumbnails a page shows, when not everyone's. */
  picked(): VodChannel | null;
  parts(): VodPart[];
  /** Streams heard, or being heard, for their moments. */
  streams(): VodStream[];
  moments(): VodMoment[];
  refresh(): Promise<void>;
  /** `channel`: whose, when not the current one's. */
  saveSettings(patch: Partial<VodSettings>, channel?: string): Promise<void>;
  /** Faces just saved with a channel, for the page to draw with. */
  showFaces(faces: StreamFace[], channel: string): void;
  /** Has every new stream of theirs split, transcribed and searched for moments (`automatic`), or stops that. */
  autoScan(channel: VodChannel, on: boolean): Promise<void>;
  /** Has every stream of theirs that ends from now on sent to YouTube by itself, as `publish`, or stops that (null). */
  autoPublish(channel: VodChannel, publish: VodPrivacy | null): Promise<void>;
  remove(channel: VodChannel): Promise<void>;
  allowance(): number;
  /** What's left of it. */
  left(): number;
  /** On Free: the allowance is one stream ever, not a month's. */
  ever(): boolean;
  /**
   * `cut`: a part's id, a moment (see momentOfCut) or "new", picked in its stream once that's open; `design`: a thumbnail
   * design's id (see designsOf), open in its editor. Both go whenever anything else changes. `at: "found"` opens a stream's moments.
   */
  go(params: { tab?: VodTab; stream?: string | null; channel?: string | null; cut?: string | null; design?: string | null; at?: "found" | null }): void;
};

export const VodCtx = createContext<VodContext>();

export function useVods(): VodContext {
  const found = useContext(VodCtx);
  if (!found) throw new Error("VOD Studio's pieces need its page around them.");
  return found;
}

export const DEFAULT_SETTINGS: Required<Pick<VodSettings, "split" | "hours" | "title" | "description" | "privacy">> = {
  split: "whole",
  hours: 3,
  title: "{title} | {part}",
  description: "",
  privacy: "public",
};

export const channelName = (channel: Pick<VodChannel, "twitch_name" | "twitch_login">) => channel.twitch_name || channel.twitch_login;

export const settingsOf = (channel: VodChannel | null) => ({ ...DEFAULT_SETTINGS, ...(channel?.settings ?? {}) });

/** "8 days ago", as Twitch says it under a past broadcast. */
export function agoOf(iso: string | null | undefined, now = Date.now()): string {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "";
  const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -60) return format.format(Math.min(-1, minutes), "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return format.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (days > -30) return format.format(days, "day");
  const months = Math.round(days / 30.44);
  return months > -12 ? format.format(months, "month") : format.format(Math.round(days / 365.25), "year");
}

/** "today", "yesterday", "3 days ago", then "18 Dec": for a date that may only be right to the day, as YouTube's lists are. */
export function daysAgo(iso: string | null | undefined, now = Date.now()): string {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "";
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days > -7) return new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" }).format(Math.min(0, days), "day");
  return new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" }).format(at);
}

/** "Today", "Yesterday", "Monday", then "18 Dec": the shortest that says which stream it was. */
export function dayName(iso: string | null | undefined, now = Date.now()): string {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "";
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days >= -1) return new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" }).format(Math.min(0, days), "day");
  if (days > -7) return new Intl.DateTimeFormat(intlLocale(), { weekday: "long" }).format(at);
  return new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" }).format(at);
}

export function dayOf(iso: string | null | undefined): string {
  const at = Date.parse(iso ?? "");
  return Number.isFinite(at) ? new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", year: "numeric" }).format(at) : "";
}

/** Parts of the same broadcast that are still meant to go out, in order. */
export const siblingsOf = (part: VodPart, parts: readonly VodPart[]) => parts.filter((other) => other.vod === part.vod && other.channel_id === part.channel_id && other.state !== "dismissed").sort((a, b) => a.start_s - b.start_s);

/** What {title}, {game}, {date}, {part} and {channel} become for one part. */
export function factsOf(part: Pick<VodPart, "id" | "vod" | "channel_id" | "label" | "stream" | "start_s">, channel: VodChannel | null, parts: readonly VodPart[]): TitleFacts {
  const siblings = parts.filter((other) => other.vod === part.vod && other.channel_id === part.channel_id && other.state !== "dismissed").sort((a, b) => a.start_s - b.start_s);
  const index = siblings.findIndex((other) => other.id === part.id);
  return {
    title: part.stream.title?.trim() || t("Stream"),
    game: part.label || part.stream.game || "",
    date: dayOf(part.stream.createdAt),
    part: siblings.length > 1 ? t("Part {n}", { n: (index < 0 ? siblings.length : index) + 1 }) : "",
    channel: channel?.twitch_name || channel?.twitch_login || "",
  };
}

/** The part of the channel's latest stream that was made first. */
export const latestOf = (channel: VodChannel | null, parts: readonly VodPart[]): VodPart | undefined =>
  parts.filter((part) => part.channel_id === channel?.id).sort((a, b) => Date.parse(b.stream.createdAt ?? b.created_at) - Date.parse(a.stream.createdAt ?? a.created_at))[0];

/** The latest stream stands in for {title}, {game} and the frames while a thumbnail is set up: `rows` is asked when nothing's been cut yet. */
export function sampleOf(channel: VodChannel | null, parts: readonly VodPart[], rows: readonly StreamRow[]): { input: ThumbInput; suggest: string; stream: { vod: string; start: number; end: number } | null } {
  const latest = latestOf(channel, parts);
  const settings = settingsOf(channel);
  const photos = photosOf(settings.pictures).map((one) => one.id);
  if (latest) return { input: { facts: factsOf(latest, channel, parts), sources: sourcesOf(latest.vod, latest.start_s, latest.end_s), photos, turn: 0, face: faceFor(settings.faces, latest.vod), picture: channel?.twitch_picture }, suggest: `${latest.stream.title ?? ""} ${latest.label}`, stream: { vod: latest.vod, start: latest.start_s, end: latest.end_s } };
  const row = rows.find((one) => one.listed && !one.live && one.facts.seconds);
  if (row) {
    const facts = { title: row.facts.title?.trim() || t("Stream"), game: row.facts.game || t("Just Chatting"), date: dayOf(row.facts.createdAt), part: t("Part 1"), channel: channel?.twitch_name || channel?.twitch_login || "" };
    return { input: { facts, sources: sourcesOf(row.vod, 0, row.facts.seconds ?? 0), photos, turn: 0, face: faceFor(settings.faces, row.vod), picture: channel?.twitch_picture }, suggest: row.facts.title ?? "", stream: { vod: row.vod, start: 0, end: row.facts.seconds ?? 0 } };
  }
  return { input: { facts: { title: t("Your stream's title"), game: t("Just Chatting"), date: "", part: t("Part 1"), channel: channel?.twitch_name ?? "" }, sources: sourcesOf(null, 0, 0), photos, turn: 0, face: faceFor(settings.faces, null), picture: channel?.twitch_picture }, suggest: "", stream: null };
}

/** A moment is picked by this `cut`, until it's saved as a part. */
export const momentCut = (moment: Pick<VodMoment, "id">) => `moment-${moment.id}`;
export const momentOfCut = (cut: string | undefined) => (cut?.startsWith("moment-") ? cut.slice("moment-".length) : null);

/** New post, set to send this part to YouTube. */
export const publishRoute = (part: Pick<VodPart, "id">) => `${appRoute("new-post")}&part=${encodeURIComponent(part.id)}`;

/** Frames come from the part's own stretch of the broadcast. */
const details = new Map<string, Promise<BroadcastDetail | null>>();
function detailOf(vod: string): Promise<BroadcastDetail | null> {
  let found = details.get(vod);
  if (!found) {
    found = broadcastDetail(vod).then(
      (detail) => {
        // Twitch makes a storyboard only once a stream is over.
        if (!detail.stream.storyboard) details.delete(vod);
        return detail;
      },
      () => (details.delete(vod), null),
    );
    details.set(vod, found);
  }
  return found;
}
const storyboardOf = async (vod: string): Promise<Storyboard | null> => (await detailOf(vod))?.stream.storyboard ?? null;
const categoryAt = async (vod: string, at: number): Promise<string> => {
  const detail = await detailOf(vod);
  return detail?.chapters.findLast((one) => one.start <= at)?.game || detail?.stream.game || "";
};

// One object per stretch, so a thumbnail drawn from it isn't drawn again each time the parts are loaded.
const sourcesMade = new Map<string, ThumbSources>();
export function sourcesOf(vod: string | null, start: number, end: number): ThumbSources {
  const key = `${vod}:${start}:${end}`;
  let found = sourcesMade.get(key);
  if (!found) {
    found = {
      span: vod && end > start ? { start, end } : null,
      storyboard: () => (vod ? storyboardOf(vod) : Promise.resolve(null)),
      frame: (at) => (vod ? frameOf(vod, start + Math.max(0, Math.min(1, at)) * Math.max(0, end - start)) : Promise.resolve(null)),
      picture: (id) => pictureOf(id),
      category: () => (vod ? categoryAt(vod, start) : Promise.resolve("")),
    };
    sourcesMade.set(key, found);
  }
  return found;
}

/** How a part is getting on, in a few words. */
export function stateOf(part: VodPart): string {
  switch (part.state) {
    case "waiting":
      return t("Waiting to be cut");
    case "cutting":
      return part.progress ? t("Cutting · {share}%", { share: Math.round(part.progress * 100) }) : t("Cutting");
    case "done":
      return part.cleared_at ? t("Sent") : t("Scheduled");
    case "failed":
      return part.error || t("Couldn't be cut");
    case "dismissed":
      return t("Dismissed");
    default:
      // A part Auto-publish couldn't send says why (in English, from the database).
      return part.auto ? t("Publishes once it's transcribed") : part.error || t("Ready to publish");
  }
}
