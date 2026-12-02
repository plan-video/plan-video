/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Parts cut out of a clip, on the broadcast's timeline, and the clip's own clock with them gone.

import { mergeRanges, type TimeRange } from "@/lib/caption-edit";
import { fillerRanges, pauseRanges, wordRanges } from "@/lib/transcript-cuts";

import type { TranscriptWord } from "@plan.video/assets";

export type Cut = [from: number, to: number];

/** What the cuts need of a clip. `cuts` are broadcast seconds; ones outside a trim come back if it grows again. */
export type CutClip = { start: number; end: number; cuts?: Cut[]; words?: TranscriptWord[] };

/** Shorter than this, a cut or a piece left between two is a flicker, not an edit. */
const LEAST = 0.1;
/** A clip is never cut shorter than this. */
export const LEAST_KEPT = 1;

const round = (value: number) => Math.round(value * 1000) / 1000;

/** The cuts inside the clip, joined where they touch, and none leaving a sliver between them. */
export function clipCuts(clip: CutClip): Cut[] {
  const inside = (clip.cuts ?? []).map(([from, to]): TimeRange => [Math.max(clip.start, from), Math.min(clip.end, to)]);
  const cuts: Cut[] = [];
  for (const [from, to] of mergeRanges(inside)) {
    const last = cuts[cuts.length - 1];
    if (last && from - last[1] < LEAST) last[1] = to;
    else cuts.push([from, to]);
  }
  return cuts.filter(([from, to]) => to - from >= LEAST);
}

/** The broadcast stretches that play, in order. */
export function keptPieces(clip: CutClip): Cut[] {
  const pieces: Cut[] = [];
  let from = clip.start;
  for (const [a, b] of clipCuts(clip)) {
    if (a - from >= LEAST) pieces.push([from, a]);
    from = b;
  }
  if (clip.end - from >= LEAST) pieces.push([from, clip.end]);
  return pieces;
}

/** Seconds the clip runs with its cuts gone. */
export const clipLength = (clip: CutClip): number => round(keptPieces(clip).reduce((sum, [a, b]) => sum + b - a, 0));

/** Seconds cut out of the clip. */
export const cutSeconds = (clip: CutClip): number => round(clipCuts(clip).reduce((sum, [a, b]) => sum + b - a, 0));

/** Seconds into the clip at broadcast second `at`; inside a cut, where the cut is. */
export function toClipTime(clip: CutClip, at: number): number {
  let removed = 0;
  for (const [from, to] of clipCuts(clip)) {
    if (at >= to) removed += to - from;
    else if (at > from) removed += at - from;
  }
  return round(Math.min(clip.end, Math.max(clip.start, at)) - clip.start - removed);
}

/** The broadcast second playing `time` seconds into the clip. At a cut, the moment after it. */
export function toBroadcast(clip: CutClip, time: number): number {
  let left = Math.max(0, time);
  const pieces = keptPieces(clip);
  for (const [a, b] of pieces) {
    if (left < b - a) return round(a + left);
    left -= b - a;
  }
  return pieces.length ? pieces[pieces.length - 1]![1] : clip.end;
}

/** The cut that broadcast second `at` falls in, if any. */
export const cutAt = (clip: CutClip, at: number): Cut | null => clipCuts(clip).find(([from, to]) => at >= from && at < to) ?? null;

/** Whether a word is cut out: most of it lies in a cut, as cutting a caption's video decides. */
export const wordCut = (clip: CutClip, word: TranscriptWord) => cutAt(clip, (word.start + word.end) / 2) !== null;

/**
 * The clip's cuts with `ranges` added, or null when that would leave less than `LEAST_KEPT`.
 * Cuts outside the trim are kept as they were.
 */
export function withCuts(clip: CutClip, ranges: ReadonlyArray<TimeRange>): Cut[] | null {
  const next = mergeRanges([...(clip.cuts ?? []), ...ranges]).map(([a, b]): Cut => [round(a), round(b)]);
  return clipLength({ ...clip, cuts: next }) < LEAST_KEPT ? null : next;
}

/**
 * The clip's cuts with the one shown as `cut` moved to `next`, or null when that would leave less than `LEAST_KEPT`.
 * Dragged down to a sliver, it's gone.
 */
export function resizedCuts(clip: CutClip, cut: Cut, next: Cut): Cut[] | null {
  const [a, b] = cut;
  const rest = (clip.cuts ?? []).flatMap(([from, to]): Cut[] =>
    to <= a || from >= b ? [[from, to]] : [...(from < a ? [[from, a] as Cut] : []), ...(to > b ? [[b, to] as Cut] : [])],
  );
  const from = Math.max(clip.start, Math.min(...next));
  const to = Math.min(clip.end, Math.max(...next));
  const cuts = mergeRanges(to - from >= LEAST ? [...rest, [from, to]] : rest).map(([x, y]): Cut => [round(x), round(y)]);
  return clipLength({ ...clip, cuts }) < LEAST_KEPT ? null : cuts;
}

/** Splits closer than this to an edge or each other mark nothing. */
const SPLIT_GAP = 0.05;

/** The splits that still mark something: inside a kept piece, clear of its edges, in order. */
export function liveSplits(clip: CutClip, splits: ReadonlyArray<number>): number[] {
  const pieces = keptPieces(clip);
  const live = [...new Set(splits)]
    .filter((at) => pieces.some(([a, b]) => at - a >= SPLIT_GAP && b - at >= SPLIT_GAP))
    .sort((x, y) => x - y);
  return live.filter((at, i) => i === 0 || at - live[i - 1]! >= SPLIT_GAP);
}

/** The stretch around broadcast second `at` between the nearest split, cut or clip edge either side; null inside a cut. */
export function pieceAt(clip: CutClip, splits: ReadonlyArray<number>, at: number): Cut | null {
  if (at < clip.start || at > clip.end || cutAt(clip, at)) return null;
  const edges = [clip.start, clip.end, ...liveSplits(clip, splits), ...clipCuts(clip).flat()];
  const from = Math.max(...edges.filter((edge) => edge <= at));
  const to = Math.min(...edges.filter((edge) => edge > at));
  return Number.isFinite(from) && Number.isFinite(to) ? [from, to] : null;
}

/** Every edit on the clip's own clock, start and end included, in order: where ↑ and ↓ jump to. */
export function editPoints(clip: CutClip, splits: ReadonlyArray<number>): number[] {
  const points = [0, clipLength(clip), ...liveSplits(clip, splits).map((at) => toClipTime(clip, at)), ...clipCuts(clip).map(([from]) => toClipTime(clip, from))];
  return [...new Set(points)].sort((a, b) => a - b);
}

/** The clip's cuts without the one at broadcast second `at`. */
export const withoutCut = (clip: CutClip, at: number): Cut[] => (clip.cuts ?? []).filter(([from, to]) => !(at >= from && at < to));

/** Every word heard inside the clip, voices switched off too: they're still speech. */
const spoken = (clip: CutClip) => [{ text: "", words: (clip.words ?? []).filter((word) => word.end > clip.start && word.start < clip.end) }];

/** The quiet between words, from the clip's start; the quiet after the last word is its ending, so it stays. */
export const pauseCuts = (clip: CutClip): TimeRange[] => pauseRanges(spoken(clip), clip.start);

export const fillerCuts = (clip: CutClip): TimeRange[] => fillerRanges(spoken(clip));

/** Words `first` to `last` of `clip.words`, cut with a breath kept either side. */
export const wordsCut = (clip: CutClip, first: number, last: number): TimeRange[] =>
  wordRanges([{ text: "", words: clip.words ?? [] }], new Set(Array.from({ length: last - first + 1 }, (_, i) => first + i)));

/** How many of `ranges` would cut something new. */
export function newCuts(clip: CutClip, ranges: ReadonlyArray<TimeRange>): number {
  const before = clipCuts(clip);
  return ranges.filter(([from, to]) => to - from >= LEAST && !before.some(([a, b]) => a <= from + 0.01 && b >= to - 0.01)).length;
}
