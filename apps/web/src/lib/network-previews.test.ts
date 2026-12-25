/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { NETWORK_PREVIEWS, PHONE, phoneApp, phoneScreen } from "./network-previews";

const VIDEOS = [
  { shape: "upright", x: 40, y: -20, width: 1080, height: 1920 },
  { shape: "square", x: 0, y: 0, width: 1080, height: 1080 },
  { shape: "wide", x: 0, y: 0, width: 1920, height: 1080 },
];
const CASES = NETWORK_PREVIEWS.flatMap((preview) => VIDEOS.map((video) => ({ id: preview.id, shape: video.shape, preview, video })));

describe("phoneScreen", () => {
  it.each(CASES)("keeps $id above the tabs around a $shape video", ({ preview, video }) => {
    const app = phoneApp(video, preview);
    const screen = phoneScreen(video, preview);
    expect(app.x).toBeGreaterThanOrEqual(screen.x - 1e-6);
    expect(app.x + app.width).toBeLessThanOrEqual(screen.x + screen.width + 1e-6);
    expect(app.y).toBeGreaterThanOrEqual(screen.y - 1e-6);
    expect(app.y + app.height).toBeLessThanOrEqual(screen.y + screen.height - (PHONE.tabs * screen.width) / 100 + 1e-6);
  });

  it.each(CASES)("trims at most the edges of a $shape video in $id", ({ preview, video }) => {
    const app = phoneApp(video, preview);
    const shown = Math.min(app.width / video.width, app.height / video.height, 1);
    if (video.shape === "upright") expect(shown).toBeGreaterThan(0.85);
    else expect(shown).toBeCloseTo(1);
  });
});
