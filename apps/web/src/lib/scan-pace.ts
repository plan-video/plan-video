/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { ScanStep } from "./stream-clips";

/** Seconds each part of a scan takes: `listening` when chat is enough to go by, `stretch` per minute-long stretch heard. */
export type Pace = { open: number; listening: number; stretch: number; picking: number };

/** Measured on the clips server, 2026-12-01: a 3.7 h and a 9.9 h Twitch stream, 53 s and 61 s in all. */
export const USUAL_PACE: Pace = { open: 3, listening: 11, stretch: 0.92, picking: 13 };

/** The server's stretches per scan, how many it hears at once, and a stretch's seconds (WINDOWS, TRANSCRIBE_AT_ONCE, WINDOW in services/clips). */
const STRETCHES = 36;
const AT_ONCE = 6;
const WINDOW = 60;
const KEY = "plan-video:scan-pace";

export function loadPace(): Pace {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Pace> | null;
    const pace = { ...USUAL_PACE };
    for (const part of Object.keys(pace) as (keyof Pace)[]) {
      const value = saved?.[part];
      if (typeof value === "number" && value > 0 && value < 600) pace[part] = value;
    }
    return pace;
  } catch {
    return { ...USUAL_PACE };
  }
}

/** Halfway from what was expected to what this scan took, so one slow scan doesn't throw the next guess. */
export function learnPace(took: Partial<Pace>) {
  const before = loadPace();
  const next = { ...before };
  for (const part of Object.keys(next) as (keyof Pace)[]) {
    const value = took[part];
    if (value !== undefined && value > 0 && value < 600) next[part] = (before[part] + value) / 2;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Without storage every scan is guessed from the usual pace.
  }
}

/** How far the step under way has got, 0 to 1: by what the server reports where it reports it, else by its time against the usual. */
export function stepShare(pace: Pace, { step, ranFor }: Pick<ScanAt, "step" | "ranFor">): number {
  // A guess from time alone stops short of full, so a slow step never looks done.
  const timed = (expected: number) => Math.min(0.9, ranFor / expected);
  switch (step?.step) {
    case undefined:
      return timed(pace.open);
    case "waiting":
      return 0;
    case "listening":
      return step.part && step.share !== undefined ? Math.min(1, step.share) : timed(pace.listening);
    case "transcribing":
      return Math.min(1, step.of ? (step.heard ?? 0) / step.of : step.total ? step.done / step.total : 0);
    case "kills":
      return Math.min(1, step.share ?? 0);
    case "picking":
      return timed(pace.picking);
  }
}

/** Where a scan is: `ranFor` is how long its step (or listening's part) has run; `seconds` is the stream's length. */
export type ScanAt = { step: ScanStep | null; ranFor: number; whole: boolean; seconds: number };

/** About how many seconds a scan has left, or null when there's nothing fair to go by yet. */
export function secondsLeft(pace: Pace, { step, ranFor, whole, seconds }: ScanAt): number | null {
  const rest = (expected: number) => Math.max(expected - ranFor, Math.min(3, expected));
  // From how much of a part is done in the time it's taken, once there's enough of it to go by.
  const extrapolated = (share: number) => (share >= 0.05 && ranFor >= 2 ? Math.max(1, (ranFor * (1 - share)) / share) : null);
  const hearing = (whole ? seconds / WINDOW : STRETCHES) * pace.stretch;
  switch (step?.step) {
    case undefined:
      return rest(pace.open) + pace.listening + hearing + pace.picking;
    case "waiting":
      return null;
    case "listening": {
      if (!step.part) return rest(pace.listening) + hearing + pace.picking;
      // Chat takes about as long whatever the stream; the sound's download and loudness grow with it.
      const part = extrapolated(step.share ?? 0) ?? (step.part === "chat" ? rest(pace.listening) : null);
      if (part === null) return null;
      return part + (step.part === "sound" ? pace.listening : 0) + hearing + pace.picking;
    }
    case "transcribing": {
      const share = step.of ? (step.heard ?? 0) / step.of : step.total ? step.done / step.total : 1;
      // Until the first round is back, a stretch's time is the usual one; after it, this stream's own.
      const back = step.done >= Math.min(AT_ONCE, step.total);
      const left = back ? (share >= 1 ? 0 : (ranFor * (1 - share)) / share) : rest((step.of ? step.of / WINDOW : step.total) * pace.stretch);
      return left + pace.picking;
    }
    // The killfeed is read from the start, so how long this step has run says nothing of what's left.
    case "kills":
      return null;
    case "picking":
      return rest(pace.picking);
  }
}
