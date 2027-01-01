/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What VOD Studio shows of a channel's streams and of the videos in one, apart from how it's drawn.

import { LONGEST_PART } from "@/lib/vod-rules";
import type { StreamFacts, TwitchBroadcast, VodPart, VodStream } from "@/lib/vod-studio";

/** YouTube aside, a video shorter than this can't be saved. */
export const LEAST_PART = 60;

/** How much of a stream the timeline's close-up can show, in seconds: its videos run for hours. */
export const VOD_SPANS = [120, 300, 600, 1200, 1800, 3600, 7200, 14400, 28800, 43200] as const;

/** A stream as VOD Studio lists it: one of Twitch's, or one gone from there with something still kept here. */
export type StreamRow = { vod: string; facts: StreamFacts; live: boolean; listed: TwitchBroadcast | null };

export function streamRows(listed: readonly TwitchBroadcast[], parts: readonly VodPart[], heard: readonly VodStream[]): StreamRow[] {
  const rows = new Map<string, StreamRow>(listed.map((stream) => [stream.id, { vod: stream.id, facts: { ...stream }, live: stream.live, listed: stream }]));
  for (const kept of [...parts.filter((part) => part.state !== "dismissed"), ...heard]) {
    if (!rows.has(kept.vod)) rows.set(kept.vod, { vod: kept.vod, facts: kept.stream, live: false, listed: null });
  }
  // Twitch numbers its broadcasts in order, which holds for the ones it gave no date.
  return [...rows.values()].sort((a, b) => Number(BigInt(b.vod) - BigInt(a.vod)));
}

/** A stream's videos: ready to send (`ready`), cut or waiting for it or Auto-publish (`going`), with a post (`sent`), and not wanted (`dismissed`). */
export function countParts(vod: string, parts: readonly (Pick<VodPart, "vod" | "state"> & { auto?: boolean })[]): { ready: number; going: number; sent: number; dismissed: number } {
  const count = { ready: 0, going: 0, sent: 0, dismissed: 0 };
  for (const part of parts) {
    if (part.vod !== vod) continue;
    if ((part.state === "suggested" && !part.auto) || part.state === "failed") count.ready += 1;
    else if (part.state === "waiting" || part.state === "cutting" || part.state === "suggested") count.going += 1;
    else if (part.state === "done") count.sent += 1;
    else if (part.state === "dismissed") count.dismissed += 1;
  }
  return count;
}

/** The categories of a streamer's streams, the most streamed first, and after them any other named in Auto-publish's `except`. */
export function categoriesOf(streams: readonly Pick<TwitchBroadcast, "games">[], except: readonly string[] = []): { name: string; art: string | null }[] {
  const found = new Map<string, { name: string; art: string | null; count: number }>();
  for (const { games = [] } of streams) {
    for (const { name, art } of games) {
      const kept = found.get(name) ?? { name, art, count: 0 };
      found.set(name, { ...kept, art: kept.art ?? art, count: kept.count + 1 });
    }
  }
  const streamed = [...found.values()].sort((a, b) => b.count - a.count).map(({ name, art }) => ({ name, art }));
  return [...streamed, ...except.filter((name) => !found.has(name)).map((name) => ({ name, art: null }))];
}

/** What Auto-publish says under its settings: what stops it, what went wrong last, what's on its way, or what went last. */
export type AutoPublishNote =
  | { kind: "manual" | "account" | "next" }
  | { kind: "failed"; part: VodPart }
  | { kind: "waiting"; count: number }
  | { kind: "sent"; part: VodPart };

const sentAt = (part: VodPart) => Date.parse(part.queued_at ?? part.created_at) || 0;

export function autoPublishNote(channel: { id: string; settings: { split?: string } }, parts: readonly VodPart[], hasAccount: boolean): AutoPublishNote {
  if (channel.settings.split === "manual") return { kind: "manual" };
  if (!hasAccount) return { kind: "account" };
  const theirs = parts.filter((part) => part.channel_id === channel.id);
  const latest = (list: VodPart[], at: (part: VodPart) => number) => list.sort((a, b) => at(b) - at(a))[0];
  // A suggested part with an error is one Auto-publish couldn't send (see publish_vod_parts).
  const failed = latest(theirs.filter((part) => part.state === "suggested" && !part.auto && part.error), (part) => Date.parse(part.created_at) || 0);
  const sent = latest(theirs.filter((part) => part.auto && (part.state === "waiting" || part.state === "cutting" || part.state === "done")), sentAt);
  if (failed && (!sent || (Date.parse(failed.created_at) || 0) > sentAt(sent))) return { kind: "failed", part: failed };
  const waiting = theirs.filter((part) => part.auto && part.state === "suggested").length;
  if (waiting) return { kind: "waiting", count: waiting };
  return sent ? { kind: "sent", part: sent } : { kind: "next" };
}

/** The video a split at `at` is of: the open one when it's there, or else the shortest there. */
export function videoAt<V extends { id: string; start: number; end: number }>(videos: readonly V[], open: string | undefined, at: number): V | undefined {
  const there = videos.filter((video) => at >= video.start && at <= video.end);
  return there.find((video) => video.id === open) ?? there.sort((a, b) => a.end - a.start - (b.end - b.start))[0];
}

/** Whether both halves are long enough to be videos. */
export const splitsAt = (range: { start: number; end: number }, at: number) => at - range.start >= LEAST_PART && range.end - at >= LEAST_PART;

/** A video with one end put at `at`: put past the other end, that one comes along and the video keeps its length. */
export function placedEdge(range: { start: number; end: number }, edge: "start" | "end", at: number, total: number): { start: number; end: number } {
  const length = Math.max(LEAST_PART, range.end - range.start);
  const last = Math.floor(total);
  if (edge === "start") {
    const start = Math.max(0, Math.min(Math.round(at), last - LEAST_PART));
    const end = start > range.end - LEAST_PART ? start + length : range.end;
    return { start, end: Math.min(last, end, start + LONGEST_PART) };
  }
  const end = Math.min(last, Math.max(Math.round(at), LEAST_PART));
  const start = end < range.start + LEAST_PART ? end - length : range.start;
  return { start: Math.max(0, start, end - LONGEST_PART), end };
}

/**
 * Moments as labels under the timeline, each from where it starts, on the first line with room for it. `room` is the
 * seconds a label is wide; those with no line left are only marks over the whole stream.
 */
export function labelLines<M extends { start: number }>(moments: readonly M[], room: number, lines: number): (M & { line: number })[] {
  const ends: number[] = Array.from({ length: lines }, () => -Infinity);
  return [...moments]
    .sort((a, b) => a.start - b.start)
    .flatMap((moment) => {
      const line = ends.findIndex((end) => moment.start >= end);
      if (line < 0) return [];
      ends[line] = moment.start + room;
      return [{ ...moment, line }];
    });
}
