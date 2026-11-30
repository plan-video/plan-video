/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Free plan's posts a month, counted as services/publisher/plans.mjs counts them when it sends: each
// account a post goes to once, by when it was due, in any 30 days. The publisher has the last word.

import { createSignal } from "solid-js";
import type { StoredEvent } from "@/components/calendar/types";
import { isDateKey, matchesRecurrence, shiftDay } from "@/components/calendar/utils";
import { dayKeyAt, momentOf } from "@/lib/time-zone";

export const MONTH_MS = 30 * 24 * 60 * 60_000;
/** How far ahead a repeating post's runs are counted. */
const AHEAD_DAYS = 400;

/** As post_deliveries has them. */
type SendRow = { state: string; publish_id: string | null; due_at: string };

/** A failed send doesn't count, and a queued one only once the network has started its upload. */
export const counts = (row: SendRow) => row.state !== "failed" && (row.state !== "queued" || !!row.publish_id);

const [sent, setSent] = createSignal<readonly number[]>([]);

/** When each of the owner's counted sends was due, kept by components/publish/deliveries.ts. */
export { sent as sentPosts };

export function keepSentPosts(rows: Iterable<SendRow>) {
  const times: number[] = [];
  for (const row of rows) if (counts(row)) times.push(Date.parse(row.due_at));
  setSent(times.filter(Number.isFinite));
}

type Timed = Pick<StoredEvent, "day" | "start" | "allDay" | "recurrence" | "recurrenceEnd" | "recurrenceExceptions" | "timeZone" | "status" | "paused">;

/** When a scheduled post goes out, from `after` on. */
export function runTimes(post: Timed, zone: string, after: number): number[] {
  if (post.status !== "scheduled" || post.paused || !isDateKey(post.day)) return [];
  const time = post.allDay ? "00:00" : post.start;
  const here = post.timeZone || zone;
  if (!post.recurrence) {
    const at = momentOf(post.day, time, here)?.getTime();
    return at !== undefined && at >= after ? [at] : [];
  }
  const end = isDateKey(post.recurrenceEnd) ? post.recurrenceEnd : null;
  const skipped = new Set(post.recurrenceExceptions ?? []);
  const yesterday = dayKeyAt(after - 24 * 60 * 60_000, here);
  const times: number[] = [];
  let day = post.day > yesterday ? post.day : yesterday;
  for (let step = 0; step < AHEAD_DAYS && !(end && day > end); step++, day = shiftDay(day, 1)) {
    if (skipped.has(day) || !matchesRecurrence(post.recurrence, day, post.day)) continue;
    const at = momentOf(day, time, here)?.getTime();
    if (at !== undefined && at >= after) times.push(at);
  }
  return times;
}

/** Whether some 30 days with an added send in them would hold more than `most`. Ones already over are the publisher's to settle. */
export function overMonth(counted: readonly number[], added: readonly number[], most: number): boolean {
  if (!added.length) return false;
  const all = [...counted, ...added].sort((a, b) => a - b);
  let from = 0;
  for (let to = 0; to < all.length; to++) {
    const end = all[to]!;
    while (all[from]! < end - MONTH_MS) from++;
    if (to - from + 1 > most && added.some((at) => at >= end - MONTH_MS && at <= end)) return true;
  }
  return false;
}

/** Whether every send in `next` was already in `before`, so it can be changed without counting again. */
export function within(next: readonly number[], before: readonly number[]): boolean {
  const left = [...before];
  for (const at of next) {
    const index = left.indexOf(at);
    if (index < 0) return false;
    left.splice(index, 1);
  }
  return true;
}

/** Sends the month has left now: what's gone out in the last 30 days and what's due in the next 30 both count. */
export function roomNow(counted: readonly number[], at: number, most: number): number {
  return Math.max(0, most - counted.filter((time) => time > at - MONTH_MS && time < at + MONTH_MS).length);
}
