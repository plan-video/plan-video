/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

import type { ScanStep } from "./stream-clips";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });

const { USUAL_PACE, learnPace, loadPace, secondsLeft, stepShare } = await import("./scan-pace");

const pace = { open: 3, listening: 11, stretch: 1, picking: 13 };
const left = (step: ScanStep | null, ranFor: number, { whole = false, seconds = 7200 } = {}) => secondsLeft(pace, { step, ranFor, whole, seconds });

describe("time left in a scan", () => {
  it("adds up the parts still to come, less what the current one has run", () => {
    expect(left(null, 0)).toBe(3 + 11 + 36 + 13);
    expect(left({ step: "listening", part: "chat", share: 0 }, 1)).toBe(10 + 36 + 13);
    expect(left({ step: "picking" }, 10)).toBe(3);
  });

  it("goes by how much of chat is read, once there's enough to go by", () => {
    // A slow chat: a quarter read in 8 s leaves about 24 s of it.
    expect(left({ step: "listening", part: "chat", share: 0.25 }, 8)).toBe(24 + 36 + 13);
    expect(left({ step: "listening", part: "chat", share: 0.02 }, 1)).toBe(10 + 36 + 13);
  });

  it("times a long stream's sound by its progress, and makes no guess before there is any", () => {
    expect(left({ step: "listening", part: "loudness", share: 0 }, 1)).toBeNull();
    // A tenth of a 10-hour stream's sound in 30 s: about 270 s more.
    expect(left({ step: "listening", part: "loudness", share: 0.1 }, 30)).toBe(270 + 36 + 13);
    // Chat is still to come after YouTube's download.
    expect(left({ step: "listening", part: "sound", share: 0.5 }, 20)).toBe(20 + 11 + 36 + 13);
  });

  it("goes by this stream's own pace once the first stretches are back", () => {
    // Slower than usual: 12 of 36 took 24 s, so the other 24 take about 48.
    expect(left({ step: "transcribing", done: 12, total: 36 }, 24)).toBe(48 + 13);
    // Before the first round is back, one early stretch says little about the rest.
    expect(left({ step: "transcribing", done: 1, total: 36 }, 6)).toBe(30 + 13);
  });

  it("counts a whole stream by its length, then by the seconds heard, as its stretches aren't the same length", () => {
    expect(left({ step: "listening", part: "chat", share: 0 }, 0, { whole: true, seconds: 3600 })).toBe(11 + 60 + 13);
    // 6 of 12 stretches back, but only the short ones: 600 of 3600 seconds in 20 s leaves about 100 s.
    expect(left({ step: "transcribing", done: 6, total: 12, whole: true, heard: 600, of: 3600 }, 20, { whole: true, seconds: 3600 })).toBeCloseTo(100 + 13);
  });

  it("makes no guess while waiting for a spot", () => {
    expect(left({ step: "waiting", ahead: 2 }, 5)).toBeNull();
  });
});

describe("how far the step under way has got", () => {
  it("goes by the server's progress where it reports it, and never calls a step done on time alone", () => {
    expect(stepShare(pace, { step: { step: "transcribing", done: 6, total: 12, heard: 900, of: 3600 }, ranFor: 20 })).toBe(0.25);
    expect(stepShare(pace, { step: { step: "listening", part: "loudness", share: 0.4 }, ranFor: 300 })).toBe(0.4);
    expect(stepShare(pace, { step: { step: "picking" }, ranFor: 6.5 })).toBe(0.5);
    expect(stepShare(pace, { step: { step: "picking" }, ranFor: 60 })).toBe(0.9);
  });
});

describe("learning the pace", () => {
  it("moves halfway to what a scan took, and keeps the usual pace for anything left out or unreadable", () => {
    stored.clear();
    expect(loadPace()).toEqual(USUAL_PACE);
    learnPace({ open: USUAL_PACE.open + 4, stretch: USUAL_PACE.stretch, picking: -1 });
    expect(loadPace()).toEqual({ ...USUAL_PACE, open: USUAL_PACE.open + 2 });
    stored.set("plan-video:scan-pace", "{not json");
    expect(loadPace()).toEqual(USUAL_PACE);
  });
});
