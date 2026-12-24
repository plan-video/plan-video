/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Where things are on a stream's timeline: how far in it's zoomed, what's in view, and how tall its sound is drawn.

/** Bars of sound a second, each two bytes: its peak and its usual level, 0 at -60 dBFS and 255 at full scale. */
export const BARS_A_SECOND = 4;

/** How much of the stream the close-up can show, in seconds. */
export const SPANS = [60, 120, 300, 600, 1200, 1800, 3600] as const;
export const DEFAULT_SPAN = 600;

/** `from` and `span` of what's in view, inside the stream. */
export type View = { from: number; span: number };

export const viewAt = (from: number, span: number, seconds: number): View => {
  const size = Math.min(span, seconds);
  return { from: Math.min(Math.max(0, from), seconds - size), span: size };
};

/** A clip in the middle, as large as shows all of it with room at its ends to drag: a minute, unless it's longer. */
export function viewOf(clip: { start: number; end: number }, seconds: number, spans: readonly number[] = SPANS): View {
  const span = spans.find((span) => span >= (clip.end - clip.start) * 1.1) ?? spans[spans.length - 1]!;
  return viewAt((clip.start + clip.end - span) / 2, span, seconds);
}

/**
 * The way from one view to another as on a map: out as far as the distance asks for, across, and in again (van Wijk
 * and Nuij's smooth zooming, as in d3-interpolate). `at` takes 0 to 1, and `ms` is how long it should take.
 */
export function flight(a: View, b: View, seconds: number): { ms: number; at(share: number): View } {
  const RHO = Math.SQRT2;
  const from = a.from + a.span / 2;
  const across = b.from + b.span / 2 - from;
  const far = Math.abs(across);
  let length: number;
  let path: (s: number) => { middle: number; span: number };
  if (far < 0.01) {
    length = Math.log(b.span / a.span) / RHO;
    path = (s) => ({ middle: from, span: a.span * Math.exp(RHO * s) });
  } else {
    const grown = b.span ** 2 - a.span ** 2;
    const r0 = Math.asinh(-(grown + 4 * far ** 2) / (4 * a.span * far));
    const r1 = Math.asinh(-(grown - 4 * far ** 2) / (4 * b.span * far));
    length = (r1 - r0) / RHO;
    path = (s) => ({
      middle: from + ((a.span / (2 * far)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0))) * across,
      span: (a.span * Math.cosh(r0)) / Math.cosh(RHO * s + r0),
    });
  }
  return {
    ms: Math.min(650, 300 + 50 * Math.abs(length)),
    at(share) {
      if (share >= 1) return b;
      const { middle, span } = path(share * length);
      return viewAt(middle - Math.min(span, seconds) / 2, span, seconds);
    },
  };
}

/** The next step in (`-1`) or out (`1`), keeping `at` where it is on screen. */
export function zoomed(view: View, step: -1 | 1, at: number, seconds: number, steps: readonly number[] = SPANS): View {
  const spans = [...steps.filter((span) => span < seconds), seconds];
  const now = spans.findIndex((span) => span >= view.span);
  const span = spans[Math.min(spans.length - 1, Math.max(0, (now < 0 ? spans.length - 1 : now) + step))]!;
  const share = Math.min(1, Math.max(0, (at - view.from) / view.span));
  return viewAt(at - share * span, span, seconds);
}

/** The view once the playhead is at `at`: turned like a page as it runs off the end, and around it when it jumps away. */
export function following(view: View, at: number, seconds: number): View {
  const end = view.from + view.span;
  if (at >= view.from && at <= end) return view;
  const ranOff = at > end && at < end + view.span * 0.1;
  return viewAt(ranOff ? at - view.span * 0.05 : at - view.span / 2, view.span, seconds);
}

/** Seconds between the ruler's names, so they never crowd: `room` is the pixels one needs. */
export function rulerStep(span: number, width: number, room = 84): number {
  const least = (span * room) / Math.max(1, width);
  return [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].find((step) => step >= least) ?? 14400;
}

/**
 * How tall each byte of the sound is drawn, 0 to 1: by loudness as heard rather than in decibels, against the
 * loudest the stream gets (its 99.5th percentile, so one shout doesn't flatten the rest).
 */
export function barHeights(bytes: Uint8Array): Float32Array {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < bytes.length; i += 2) {
    counts[bytes[i]!]!++;
    total += 1;
  }
  let loudest = 255;
  for (let past = 0; loudest > 1; loudest -= 1) {
    past += counts[loudest]!;
    if (past > total * 0.005) break;
  }
  const loudness = (byte: number) => 10 ** ((byte / 255 - 1) * 1.8);
  const full = loudness(loudest);
  return Float32Array.from({ length: 256 }, (_, byte) => (byte ? Math.min(1, loudness(byte) / full) : 0));
}

/** The peak and level of [from, to) seconds as heights: the loudest there close up, the usual over a long stretch. */
export function heightsIn(bytes: Uint8Array, heights: Float32Array, from: number, to: number): [peak: number, level: number] {
  const first = Math.max(0, Math.floor(from * BARS_A_SECOND));
  const last = Math.min(bytes.length / 2, Math.max(first + 1, Math.ceil(to * BARS_A_SECOND)));
  if (last <= first) return [0, 0];
  let topPeak = 0;
  let topLevel = 0;
  let sumPeak = 0;
  let sumLevel = 0;
  for (let i = first; i < last; i++) {
    const peak = heights[bytes[i * 2]!]!;
    const level = heights[bytes[i * 2 + 1]!]!;
    if (peak > topPeak) topPeak = peak;
    if (level > topLevel) topLevel = level;
    sumPeak += peak;
    sumLevel += level;
  }
  const count = last - first;
  if (count <= 8) return [topPeak, topLevel];
  return [(topPeak + sumPeak / count) / 2, sumLevel / count];
}

/** [start, end] with one edge dragged to `at`: the other stays, and it's never too short, too long or past the stream. */
export function movedEdge(clip: { start: number; end: number }, edge: "start" | "end", at: number, total: number, limits: { least: number; most: number }): { start: number; end: number } {
  if (edge === "start") return { start: Math.max(0, clip.end - limits.most, Math.min(at, clip.end - limits.least)), end: clip.end };
  return { start: clip.start, end: Math.min(total, clip.start + limits.most, Math.max(at, clip.start + limits.least)) };
}

/** The stretch being marked by hand; one end alone while the other isn't picked yet. */
export type Marked = { start?: number; end?: number };

/** The clip the Clip button makes: what's marked, up to the playhead when only its start is, or else the last `length` seconds. */
export function markedStretch(marked: Marked, position: number, length: number, total: number, limits: { least: number; most: number }): { at: number; seconds: number } {
  let from: number;
  let to: number;
  if (marked.start !== undefined) {
    from = marked.start;
    to = marked.end ?? (position >= from + limits.least ? position : from + length);
  } else {
    to = Math.max(marked.end ?? position, Math.min(length, total));
    from = to - length;
  }
  from = Math.max(0, Math.min(from, total - limits.least));
  return { at: from, seconds: Math.min(total - from, Math.max(limits.least, Math.min(to - from, limits.most))) };
}
