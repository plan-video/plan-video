/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, test } from "vitest";
import { MONTH_MS, overMonth, runTimes } from "./monthly-posts";

const NOW = Date.parse("2026-12-01T09:00:00Z");
const DAY = 24 * 60 * 60_000;
const post = (extra: object) => ({ day: "2026-12-01", start: "10:00", allDay: false, recurrence: null, recurrenceExceptions: [], status: "scheduled", paused: false, ...extra }) as Parameters<typeof runTimes>[0];

describe("runTimes", () => {
  test("a repeating post counts every run still to come, skipping exceptions and stopping at its end", () => {
    const weekly = runTimes(post({ recurrence: "every:1:week", recurrenceEnd: "2026-12-29", recurrenceExceptions: ["2026-12-15"] }), "UTC", NOW);
    expect(weekly.map((at) => new Date(at).toISOString().slice(0, 10))).toEqual(["2026-12-01", "2026-12-08", "2026-12-22", "2026-12-29"]);
  });

  test("one that has gone, a draft and a paused series count nothing", () => {
    expect(runTimes(post({ start: "08:00" }), "UTC", NOW)).toEqual([]);
    expect(runTimes(post({ status: "draft" }), "UTC", NOW)).toEqual([]);
    expect(runTimes(post({ recurrence: "every:1:day", paused: true }), "UTC", NOW)).toEqual([]);
  });

  test("a post keeps its own zone over the account's", () => {
    expect(runTimes(post({ timeZone: "America/New_York" }), "Europe/Amsterdam", NOW)).toEqual([Date.parse("2026-12-01T15:00:00Z")]);
  });
});

describe("overMonth", () => {
  const sent = Array.from({ length: 9 }, (_, index) => NOW - 20 * DAY + index * 60_000);

  test("the 10th in 30 days fits and the 11th doesn't, until the oldest is 30 days gone", () => {
    expect(overMonth(sent, [NOW + DAY], 10)).toBe(false);
    expect(overMonth(sent, [NOW + DAY, NOW + 2 * DAY], 10)).toBe(true);
    expect(overMonth(sent, [NOW + DAY, sent[8]! + MONTH_MS + 60_000], 10)).toBe(false);
  });

  test("a later post that would push one already scheduled over counts too", () => {
    expect(overMonth([...sent, NOW + 8 * DAY], [NOW + 5 * DAY], 10)).toBe(true);
  });

  test("a window already over without the new post is left to the publisher", () => {
    expect(overMonth(Array.from({ length: 12 }, (_, index) => NOW - 40 * DAY + index), [NOW + DAY], 10)).toBe(false);
  });
});
