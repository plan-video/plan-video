/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Moving pictures on a clip: a GIF plays over and over while it's up, a video plays once with its sound.
// The project shows a GIF as numbered frames, so it keeps its see-through parts.

/** The most frames a second a GIF's frames are written at for the project. */
export const MOST_GIF_RATE = 30;

/** A GIF's frames: when each starts within one pass, and how long a pass is, in seconds. */
export type GifTiming = { starts: number[]; seconds: number };

/** Browsers play a frame asking for under 20 ms (or none) at a tenth of a second, as GIF makers expect. */
export const frameDelay = (seconds: number | null | undefined): number => (!seconds || seconds < 0.02 ? 0.1 : seconds);

export function gifTiming(delays: (number | null | undefined)[]): GifTiming {
  const starts: number[] = [];
  let at = 0;
  for (const delay of delays) {
    starts.push(at);
    at += frameDelay(delay);
  }
  return { starts, seconds: at };
}

/** The frame shown `age` seconds after the GIF came up, playing over again from the start after each pass. */
export function gifFrameAt(timing: GifTiming, age: number): number {
  const { starts, seconds } = timing;
  if (!starts.length || !(seconds > 0)) return 0;
  const at = ((age % seconds) + seconds) % seconds;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= at + 1e-9) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** A rate that lands on the GIF's quickest frame, so none is skipped, up to `MOST_GIF_RATE`. */
export function gifRate(timing: GifTiming): number {
  const shortest = Math.min(...timing.starts.map((start, i) => (timing.starts[i + 1] ?? timing.seconds) - start));
  return Math.max(1, Math.min(MOST_GIF_RATE, Math.round(1 / shortest)));
}

/** Which GIF frame each written frame shows, `seconds` long at `rate`; a sequence needs at least two. */
export function gifFrames(timing: GifTiming, seconds: number, rate: number): number[] {
  const count = Math.max(2, Math.ceil(seconds * rate - 1e-6));
  return Array.from({ length: count }, (_, i) => gifFrameAt(timing, i / rate));
}
