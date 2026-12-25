/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How people found videos and how long they stayed. Only YouTube says.

import { msg } from "@/lib/i18n";
import { noise, type AnalyticsPost } from "@/lib/social-analytics";

export type FoundBy = "search" | "shorts" | "home" | "suggested" | "channel" | "sites" | "playlists" | "notifications" | "ads" | "other";

export const FOUND_LABELS: Record<FoundBy, string> = {
  search: msg("YouTube search"),
  shorts: msg("Shorts feed"),
  home: msg("Home and subscriptions"),
  suggested: msg("Suggested videos"),
  channel: msg("Channel page"),
  sites: msg("Other websites"),
  playlists: msg("Playlists"),
  notifications: msg("Notifications"),
  ads: msg("Ads"),
  other: msg("Other"),
};

/** By YouTube's insightTrafficSourceType. */
const FOUND_BY: Record<string, FoundBy> = {
  YT_SEARCH: "search",
  SHORTS: "shorts",
  SUBSCRIBER: "home",
  RELATED_VIDEO: "suggested",
  END_SCREEN: "suggested",
  ANNOTATION: "suggested",
  SHORTS_CONTENT_LINKS: "suggested",
  YT_CHANNEL: "channel",
  EXT_URL: "sites",
  NO_LINK_EMBEDDED: "sites",
  PLAYLIST: "playlists",
  NOTIFICATION: "notifications",
  ADVERTISING: "ads",
};

export type Found = { sources: readonly { type: string; views: number }[]; searches: readonly { words: string; views: number }[] };
/** `left` is the share still watching once `at` of the video has played, over 1 where parts are watched again. */
export type WatchPoint = { at: number; left: number };
export type Audience = Found & { curve: readonly WatchPoint[]; seconds: number; watched: number | null };

function summed<T extends string>(rows: readonly (readonly [T, number])[]) {
  const sums = new Map<T, number>();
  for (const [key, views] of rows) sums.set(key, (sums.get(key) ?? 0) + views);
  return [...sums].sort(([, a], [, b]) => b - a);
}

/** Most views first, and "Other" always last. */
export function foundBy(found: readonly Found[]): { id: FoundBy; views: number }[] {
  return summed(found.flatMap((item) => item.sources.map((row) => [FOUND_BY[row.type] ?? "other", row.views] as const)))
    .map(([id, views]) => ({ id, views }))
    .sort((a, b) => Number(a.id === "other") - Number(b.id === "other"));
}

export function searchedFor(found: readonly Found[]): { words: string; views: number }[] {
  return summed(found.flatMap((item) => item.searches.map((row) => [row.words.toLowerCase(), row.views] as const))).map(([words, views]) => ({ words, views }));
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The search that brought the most views, unless it's the channel's own name: that says nothing about what to make. */
export function topSearch(searches: readonly { words: string; views: number }[], handles: readonly string[]) {
  const own = new Set(handles.map(letters));
  return searches.find((row) => !own.has(letters(row.words)));
}

/** YouTube cuts any video into 100 steps, so three seconds can't be read off a long one. */
const SHORT_SECONDS = 300;
const SHORTEST_SECONDS = 8;
const BIG_DROP = 0.05;

export type StayMark = { at: number; left: number };

/** The moments worth naming: how many got past the opening, and where the next big drop begins. */
export function stayMarks(audience: Pick<Audience, "curve" | "seconds">): { hook?: StayMark & { seconds: number }; drop?: StayMark } {
  const { curve, seconds } = audience;
  if (curve.length < 20 || seconds < SHORTEST_SECONDS) return {};
  const opening = seconds <= SHORT_SECONDS ? 3 : 30;
  const past = curve.findIndex((point) => point.at * seconds >= opening);
  const hook = curve[past];
  if (!hook) return {};

  const step = Math.max(2, Math.round(curve.length * 0.04));
  const from = past + Math.round(curve.length * 0.1);
  // Everyone leaves at the end.
  const to = Math.floor(curve.length * 0.95) - step;
  const lost = (index: number) => curve[index]!.left - curve[index + step]!.left;
  let steepest = from;
  for (let index = from; index <= to; index++) if (lost(index) > lost(steepest)) steepest = index;
  // Sudden, too: a video that loses people fast all along has no one moment to fix.
  const drops = steepest <= to && lost(steepest) >= BIG_DROP && lost(steepest) >= 2 * lost(steepest - step);
  return { hook: { ...hook, seconds: opening }, ...(drops ? { drop: curve[steepest] } : {}) };
}

/** `0:07`, `12:40`, `1:02:05`. */
export function clockOf(seconds: number) {
  const whole = Math.round(seconds);
  const two = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(whole / 60);
  return minutes < 60 ? `${minutes}:${two(whole % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(whole % 60)}`;
}

/** For guest mode. */
export function sampleAudience(post: AnalyticsPost): Audience {
  const random = (what: string) => noise(post.id, what);
  const seconds = 18 + Math.round(random("seconds") * 40);
  const kept = 0.72 + random("hook") * 0.16;
  const dropAt = 0.45 + random("drop") * 0.3;
  const curve = Array.from({ length: 100 }, (_, index) => {
    const at = (index + 1) / 100;
    const opening = Math.min(1, (at * seconds) / 3);
    const fallen = 1 / (1 + Math.exp(-(at - dropAt - 0.02) * 90));
    return { at, left: 1 - (1 - kept) * opening ** 1.4 - at * 0.14 - fallen * 0.13 - Math.max(0, at - 0.95) * 1.6 };
  });
  return { ...sampleFound(post.views, [post]), curve, seconds, watched: curve.reduce((sum, point) => sum + point.left, 0) / curve.length };
}

const SAMPLE_SHARES: readonly (readonly [string, number])[] = [["SHORTS", 0.44], ["YT_SEARCH", 0.28], ["RELATED_VIDEO", 0.13], ["SUBSCRIBER", 0.09], ["YT_CHANNEL", 0.06]];

export function sampleFound(views: number, posts: readonly AnalyticsPost[]): Found {
  const titles = [...new Set([...[...posts].sort((a, b) => b.views - a.views).map((post) => post.title), ...posts.slice(0, 1).map((post) => post.handle ?? "")].filter(Boolean).map((words) => words.toLowerCase()))].slice(0, 5);
  return {
    sources: SAMPLE_SHARES.map(([type, part]) => ({ type, views: Math.round(views * part) })),
    searches: titles.map((words, index) => ({ words, views: Math.round(views * 0.1 * 0.62 ** index) })),
  };
}
