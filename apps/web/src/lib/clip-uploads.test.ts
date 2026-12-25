/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { addedClip, trimmed } from "./clip-studio";
import { UPLOADS_ID, clipOfUpload, emptyProject, filledProject, needsVideo } from "./clip-uploads";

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

describe("filledProject", () => {
  const text = { id: "t", text: "wait", at: 3, seconds: 2, x: 0.5, y: 0.5, width: 0.8, size: 80, look: "comic", motion: "pop" } as NonNullable<ReturnType<typeof emptyProject>["texts"]>[number];

  it("puts a found clip under what was set up, moved to where the clip sits in its stream", () => {
    const video: StreamVideo = { id: "7", title: "Stream", seconds: 9000, channel: "a", login: "a", game: "" };
    const found = { ...addedClip(4000, 20, video, "He clutched it"), video, splits: [4005], layout: "blurred" };
    found.captions = { ...found.captions, style: "comic", off: ["speaker 2"] };
    found.hook = { ...found.hook, on: true, text: "He clutched it" };
    const project = { ...emptyProject(), texts: [text], music: { file: "m", name: "Song", seconds: 60, from: 0, volume: 0.3, fadeIn: 0, fadeOut: 1 }, layout: "fullscreen", edited: true as const };
    project.hook = { ...project.hook, look: "neon" };

    const filled = filledProject(project, found);
    expect(filled).toMatchObject({ id: project.id, title: "He clutched it", start: 4000, end: 4020, video, splits: [4005], layout: "fullscreen", music: { name: "Song" } });
    expect(filled.texts).toEqual([{ ...text, at: 4003 }]);
    // Only what was changed in the project goes over the clip's own.
    expect(filled.captions).toMatchObject({ style: "comic", off: ["speaker 2"] });
    expect(filled.hook).toMatchObject({ on: true, text: "He clutched it", look: "neon" });
    expect(needsVideo(video, filled)).toBe(false);
  });

  it("takes an upload whole, keeps a name already given, and leaves a portrait video filling the frame", () => {
    const project = { ...emptyProject(), title: "Montage", layout: "blurred" };
    expect(needsVideo({ id: UPLOADS_ID }, project)).toBe(true);
    const filled = filledProject({ ...project, layout: "stacked" }, clipOfUpload("f5", info(42, 1080, 1920), "IMG 1"));
    expect(filled).toMatchObject({ id: project.id, title: "Montage", file: "f5", start: 0, end: 42, range: { start: 0, end: 42 }, layout: "fullscreen", looked: true });
    expect(needsVideo({ id: UPLOADS_ID }, filled)).toBe(false);
  });
});
