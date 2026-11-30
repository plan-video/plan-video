/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { createFeed, MAX_FEED_ENTRIES, SHINE_BANDS, SHINE_DELAY, SHINE_SECONDS, SHINE_SLANT, shineAt } from "./killfeed-feed";

describe("createFeed", () => {
  it("keeps every kill found in a video, though only so many are added by hand", () => {
    const feed = createFeed({ id: 0 });
    const found = Array.from({ length: MAX_FEED_ENTRIES + 4 }, (_, id) => ({ id }));

    feed.replace(found);
    feed.add();

    expect(feed.entries().map(({ id }) => id)).toEqual(found.map(({ id }) => id));
  });
});

describe("shineAt", () => {
  it("crosses a kill once, left to right, from wholly off one side to wholly off the other", () => {
    const [width, height] = [512, 64];
    expect(shineAt(SHINE_DELAY - 0.01, width, height)).toBeNull();
    expect(shineAt(SHINE_DELAY + SHINE_SECONDS, width, height)).toBeNull();
    const times = [0.01, 0.25, 0.5, 0.75, 0.99].map((part) => SHINE_DELAY + part * SHINE_SECONDS);
    const middles = times.map((time) => shineAt(time, width, height)!);
    expect(middles).toEqual([...middles].sort((a, b) => a - b));
    // All of the light, at its leaning ends, is off the kill on the way in and out.
    const reach = (Math.max(...SHINE_BANDS.map((band) => Math.abs(band.at) + 3 * band.width)) + SHINE_SLANT / 2) * height;
    expect(middles[0]! + reach).toBeLessThan(0.05 * width);
    expect(middles[4]! - reach).toBeGreaterThan(0.95 * width);
  });
});
