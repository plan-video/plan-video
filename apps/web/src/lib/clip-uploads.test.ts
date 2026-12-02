/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { addedClip, trimmed } from "./clip-studio";
import { clipOfUpload } from "./clip-uploads";

import type { StreamVideo } from "./stream-clips";

const info = (seconds: number, width: number, height: number) => ({ seconds, width, height, thumb: undefined });

describe("clipOfUpload", () => {
  it("keeps the whole video, longer than a stream clip can be, and trims stay inside it", () => {
    const clip = clipOfUpload("f1", info(300.004, 1920, 1080), "Ace");
    expect([clip.start, clip.end, clip.range]).toEqual([0, 300, { start: 0, end: 300 }]);
    expect(clip.file).toBe("f1");
    expect(trimmed(clip, 10, 290)).toEqual({ start: 10, end: 290 });
    expect(trimmed(clip, -5, 400)).toEqual({ start: 0, end: 300 });

    const video: StreamVideo = { id: "1", title: "", seconds: 3600, channel: "", login: "", game: "" };
    const stream = trimmed(addedClip(100, 120, video, "Stream"), 0, 3600);
    expect(stream.end - stream.start).toBe(120);
  });

  it("fills the frame with a portrait video and leaves a landscape one to the facecam finder", () => {
    const phone = clipOfUpload("f2", info(20, 1080, 1920), "Phone");
    expect(phone.layout).toBe("fullscreen");
    expect(phone.looked).toBe(true);
    expect(phone.crops.gameplay).toEqual({ x: 0, y: 0, width: 1, height: 1 });

    const square = clipOfUpload("f3", info(20, 1080, 1350), "4:5");
    expect(square.crops.gameplay!.height).toBe(1);
    expect(square.crops.gameplay!.width).toBeCloseTo(0.703, 3);
    expect(square.crops.gameplay!.x).toBeCloseTo((1 - 0.703125) / 2, 3);

    const game = clipOfUpload("f4", info(20, 1920, 1080), "Game");
    expect(game.layout).toBe("blurred");
    expect(game.looked).toBe(false);
  });
});
