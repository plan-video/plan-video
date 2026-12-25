/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What Analytics suggests doing, from the numbers alone. Most useful first.

import { median, type SlotStats } from "@/lib/posting-times";
import { DAY_MS, type AnalyticsPlatformId, type AnalyticsPost } from "@/lib/social-analytics";

type Slot = SlotStats & { day: number; hour: number };

export type NextStep =
  | { kind: "again"; post: AnalyticsPost; ratio: number }
  | { kind: "time"; slot: Slot }
  | { kind: "search"; words: string; views: number; total: number }
  | { kind: "older"; post: AnalyticsPost; views: number; total: number }
  | { kind: "plan" }
  | { kind: "quiet"; platform: AnalyticsPlatformId; days: number }
  | { kind: "more"; left: number };

const MOST_STEPS = 3;
/** With fewer other posts there's no "usual" yet. */
const ENOUGH_PEERS = 4;
/** Under this, a handful of views would read as a hit. */
const ENOUGH_USUAL = 10;
/** A post this new is still collecting its views, so a low number isn't a verdict. */
const SETTLED_DAYS = 3;
const REPOST_AFTER_DAYS = 7;
const QUIET_DAYS = 7;
const STANDS_OUT = 2;
const FEW_VIEWS = 5;
/** Of all the views in the range. */
const SEARCH_SHARE = 0.1;

/** A post's views against the middle post of the same account: 2 is twice as many. */
export function usualRatio(post: AnalyticsPost, history: readonly AnalyticsPost[], now = Date.now()): number | undefined {
  const peers = history.filter((other) => other.source === post.source && other.id !== post.id);
  if (peers.length < ENOUGH_PEERS || !post.views) return undefined;
  const usual = median(peers.map((other) => other.views));
  if (usual < ENOUGH_USUAL) return undefined;
  const ratio = post.views / usual;
  return ratio < 1 && now - post.postedAt < SETTLED_DAYS * DAY_MS ? undefined : ratio;
}

export function nextSteps(input: {
  /** In the chosen range. */
  posts: readonly AnalyticsPost[];
  /** The last six months'. */
  history: readonly AnalyticsPost[];
  /** Posted before the range, with the views they drew in it. */
  older: readonly { post: AnalyticsPost; views: number }[];
  /** The words that brought the most views from search. */
  search?: { words: string; views: number };
  views: number;
  /** Best first. Empty while there's too little to tell. */
  slots: readonly Slot[];
  queued(slot: Slot): boolean;
  /** Networks of the posts scheduled for the coming week, one entry a post. */
  planned: readonly (readonly string[])[];
  enoughPosts: number;
  now?: number;
}): NextStep[] {
  const now = input.now ?? Date.now();
  const steps: NextStep[] = [];

  const best = input.posts
    .filter((post) => now - post.postedAt >= REPOST_AFTER_DAYS * DAY_MS)
    .map((post) => ({ post, ratio: usualRatio(post, input.history, now) ?? 0 }))
    .sort((a, b) => b.ratio - a.ratio)[0];
  if (best && best.ratio >= STANDS_OUT) steps.push({ kind: "again", ...best });

  const slot = input.slots[0];
  // One post at an hour proves little.
  if (slot && slot.posts > 1 && !input.queued(slot)) steps.push({ kind: "time", slot });

  const { search } = input;
  if (search && search.views >= FEW_VIEWS && search.views >= input.views * SEARCH_SHARE) steps.push({ kind: "search", ...search, total: input.views });

  const top = [...input.older].sort((a, b) => b.views - a.views)[0];
  if (top && top.views >= FEW_VIEWS && input.older.reduce((sum, row) => sum + row.views, 0) >= input.views / 2) {
    steps.push({ kind: "older", post: top.post, views: top.views, total: input.views });
  }

  if (!input.planned.length) steps.push({ kind: "plan" });

  const latest = new Map<AnalyticsPlatformId, { at: number; views: number }>();
  for (const post of input.history) {
    const before = latest.get(post.platform);
    latest.set(post.platform, { at: Math.max(before?.at ?? 0, post.postedAt), views: (before?.views ?? 0) + post.views });
  }
  const newest = Math.max(0, ...[...latest.values()].map((row) => row.at));
  const quiet = [...latest]
    .filter(([platform, row]) => row.at < newest && now - row.at >= QUIET_DAYS * DAY_MS && !input.planned.some((platforms) => platforms.includes(platform)))
    .sort(([, a], [, b]) => b.views - a.views)[0];
  if (quiet) steps.push({ kind: "quiet", platform: quiet[0], days: Math.floor((now - quiet[1].at) / DAY_MS) });

  if (input.history.length < input.enoughPosts) steps.push({ kind: "more", left: input.enoughPosts - input.history.length });

  return steps.slice(0, MOST_STEPS);
}
