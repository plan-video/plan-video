/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { gifFrameAt, gifFrames, gifRate, gifTiming } from "./clip-moving";

describe("GIF timing", () => {
  it("plays each frame for its own delay, quick or missing ones at a tenth of a second, then from the top", () => {
    const timing = gifTiming([0.5, 0.01, null, 0.2]);
    expect(timing.starts).toEqual([0, 0.5, 0.6, 0.7]);
    expect(timing.seconds).toBeCloseTo(0.9);
    expect([0, 0.49, 0.5, 0.65, 0.7, 0.89, 0.9, 1.45].map((age) => gifFrameAt(timing, age))).toEqual([0, 0, 1, 2, 3, 3, 0, 1]);
  });

  it("writes the frames at a rate that keeps its quickest one, looping for as long as it's shown", () => {
    const timing = gifTiming([0.04, 0.08]);
    expect(gifRate(timing)).toBe(25);
    expect(gifFrames(timing, 0.36, 25)).toEqual([0, 1, 1, 0, 1, 1, 0, 1, 1]);
    expect(gifRate(gifTiming([0.01, 0.01]))).toBe(10);
    expect(gifRate(gifTiming([0.02, 0.02]))).toBe(30);
    // Never fewer than the two frames a sequence needs.
    expect(gifFrames(gifTiming([1, 1]), 0.5, 1)).toHaveLength(2);
  });
});
