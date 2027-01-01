/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { getTextLook } from "@plan.video/runtime";

import { HOOK_IMAGE_DELAY, HOOK_SIZE, HOOK_SOUND_SECONDS, HOOK_Y, KILL_HEIGHT, KILL_RISE_SECONDS, buildPost, captionHalf, captionImageBox, captionsAt, captionsClearOfKills, captionsPlace, dropKeys, hookMiddle, hookSecondsBeside, killfeedBoxes, killYAt, postLayout, tagRoom, type PostHook, type PostImage } from "./post-builder";
import { tagWindow } from "./clip-tag";
import { visualPose, visualTracks, type PostVisual } from "./clip-visual-effects";
import { GAME_LAYOUTS, LAYOUT_HEIGHT, LAYOUT_WIDTH, STREAM_LAYOUTS, WHOLE_VIDEO, coverRect, feedArea, gameOf, layoutLines, slotView, type Box, type Slot } from "./stream-layouts";

const source = { width: 1920, height: 1080 };

/** The part of the gameplay crop the main gameplay slot shows, in source pixels. */
function shownGameplay(facecam: { x: number; y: number; width: number; height: number }, picture?: { x: number; y: number; width: number; height: number }) {
  const { slots, crops } = postLayout("split", source, { facecam }, picture);
  const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur)!;
  return coverRect(crops.gameplay!, slot.box.width / slot.box.height);
}

describe("postLayout", () => {
  it("puts a floating cam where it was dragged, inside the frame, and leaves a band cam where it is", () => {
    const cam = (layout: string, spots?: Parameters<typeof postLayout>[4]) => postLayout(layout, source, {}, undefined, spots).slots.find((slot) => slot.crop === "facecam" && !slot.blur)!.box;
    const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    expect(middle(cam("circle-facecam", { facecam: { x: 0.5, y: 0.75 } }))).toEqual({ x: LAYOUT_WIDTH / 2, y: LAYOUT_HEIGHT * 0.75 });
    const cornered = cam("circle-facecam", { facecam: { x: 1, y: 0 } });
    expect([cornered.x + cornered.width, cornered.y]).toEqual([LAYOUT_WIDTH, 0]);
    expect(cam("split", { facecam: { x: 0.5, y: 0.75 } })).toEqual(cam("split"));
  });

  it("keeps the gameplay centred and top to bottom beside a facecam clear of the middle", () => {
    for (const facecam of [
      { x: 0, y: 0.08, width: 0.26, height: 0.26 },
      { x: 0.8, y: 0, width: 0.2, height: 0.2 },
    ]) {
      const shown = shownGameplay(facecam);
      expect(shown.x + shown.width / 2).toBeCloseTo(source.width / 2, 0);
      expect(shown.y).toBe(0);
      expect(shown.height).toBe(source.height);
    }
  });

  it("keeps the crosshair in the middle when a facecam only clips the gameplay's edge", () => {
    for (const [layout, facecam] of [
      ["split", { x: 0.78, y: 0, width: 0.22, height: 0.3 }],
      ["deadlock-stacked", { x: 0, y: 0.55, width: 0.16, height: 0.3 }],
      ["valorant-boxed", { x: 0.8, y: 0.55, width: 0.2, height: 0.3 }],
    ] as const) {
      const { slots, crops } = postLayout(layout, source, { facecam });
      const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur)!;
      const shown = coverRect(crops.gameplay!, slot.box.width / slot.box.height);
      expect(shown.x + shown.width / 2).toBeCloseTo(source.width / 2, 6);
      expect(shown.height).toBeCloseTo(source.height, 6);
    }
  });

  it("moves the gameplay clear of a facecam that reaches into the middle, as little as it can", () => {
    for (const facecam of [
      { x: 0, y: 0.3, width: 0.4, height: 0.45 },
      { x: 0.6, y: 0.35, width: 0.4, height: 0.3 },
      { x: 0.25, y: 0, width: 0.5, height: 0.3 },
      { x: 0.3, y: 0.62, width: 0.4, height: 0.38 },
    ]) {
      const shown = shownGameplay(facecam);
      const cam = { x: facecam.x * source.width, y: facecam.y * source.height, width: facecam.width * source.width, height: facecam.height * source.height };
      const apart =
        shown.x >= cam.x + cam.width || shown.x + shown.width <= cam.x || shown.y >= cam.y + cam.height || shown.y + shown.height <= cam.y;
      expect(apart).toBe(true);
      expect(shown.x).toBeGreaterThanOrEqual(0);
      expect(shown.x + shown.width).toBeLessThanOrEqual(source.width + 1e-6);
      expect(shown.y + shown.height).toBeLessThanOrEqual(source.height + 1e-6);
    }
    // Just past the camera's edge and the room kept for a frame round it, not as far as the room beside it allows.
    const shown = shownGameplay({ x: 0, y: 0.3, width: 0.4, height: 0.45 });
    expect(shown.x).toBeCloseTo(0.4 * source.width + 0.06 * 0.45 * source.height, 0);
  });

  it("clears a facecam in a corner by zooming in a little, staying near the middle", () => {
    const facecam = { x: 0.72, y: 0.14, width: 0.27, height: 0.27 };
    const { slots, crops } = postLayout("deadlock-stacked", source, { facecam });
    const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur)!;
    const shown = coverRect(crops.gameplay!, slot.box.width / slot.box.height);
    expect(shown.x + shown.width).toBeLessThanOrEqual(facecam.x * source.width);
    expect(Math.abs(shown.x + shown.width / 2 - source.width / 2)).toBeLessThan(0.05 * source.width);
  });

  it("gives a tall camera's band less height before the gameplay zooms in or shows the camera twice", () => {
    // A camera a quarter of the stream wide and nearly as tall, over a shooter's minimap.
    const facecam = { x: 30 / 1920, y: 94 / 1080, width: 436 / 1920, height: 354 / 1080 };
    const natural = (LAYOUT_WIDTH * 354) / 436;
    for (const layout of ["split", "valorant-stacked"]) {
      const { slots, crops } = postLayout(layout, source, { facecam });
      const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur)!;
      const shown = coverRect(crops.gameplay!, slot.box.width / slot.box.height);
      expect(shown.x + shown.width / 2).toBeCloseTo(source.width / 2, 6);
      expect(shown.y).toBeCloseTo(0, 6);
      expect(shown.height).toBeCloseTo(source.height, 6);
      // Clear of the camera, and of a frame drawn round it.
      expect(shown.x).toBeGreaterThanOrEqual(466 + 14);
      const band = slots.find((entry) => entry.crop === "facecam")!.box.height;
      expect(band).toBeLessThan(natural);
      expect(band).toBeGreaterThanOrEqual(natural * 0.75 - 1);
      // The crop itself stays the whole camera: only the band shows less of it.
      expect(crops.facecam).toEqual({ x: 30, y: 94, width: 436, height: 354 });
    }
  });

  it("cuts a camera too tall for its slot more at the foot than over the head, in the post too", () => {
    const facecam = { x: 30 / 1920, y: 94 / 1080, width: 436 / 1920, height: 354 / 1080 };
    const { slots, crops } = postLayout("valorant-stacked", source, { facecam });
    const slot = slots.find((entry) => entry.crop === "facecam")!;
    const view = slotView(slot, crops.facecam!);
    const cut = 354 - view.height;
    expect(cut).toBeGreaterThan(50);
    expect(view.y - 94).toBeCloseTo(cut / 3, 6);
    const scene = buildPost({ name: "Clip", clips: [{ src: "clip.mp4", ...source, duration: 4 }], layoutId: "valorant-stacked", captions: null, crops: { facecam } });
    const all = (node: typeof scene): (typeof scene)[] => [node, ...node.children.flatMap(all)];
    const video = all(scene).find((node) => node.tag === "video" && node.props.name === "Facecam")!;
    expect(video.props.y).toBe(Math.round(slot.box.y - (view.y * slot.box.width) / view.width));
    // One wider than its slot still loses its sides evenly.
    const wide = slotView({ crop: "facecam", box: { x: 0, y: 0, width: 400, height: 400 } }, { x: 100, y: 50, width: 640, height: 360 });
    expect(wide).toEqual({ x: 240, y: 50, width: 360, height: 360 });
  });

  it("never trims a camera past 16:9 for the gameplay", () => {
    const facecam = { x: 0, y: 0.1, width: 0.3, height: 0.3 };
    const { slots } = postLayout("split", source, { facecam });
    expect(slots.find((entry) => entry.crop === "facecam")!.box.height).toBe(Math.round((LAYOUT_WIDTH * 0.3 * 1080) / (0.3 * 1920)));
    // A 4:3 one gives up no more than a quarter of its height.
    const classic = postLayout("split", source, { facecam: { x: 0, y: 0.1, width: 0.3, height: 0.4 } });
    expect(classic.slots.find((entry) => entry.crop === "facecam")!.box.height).toBeGreaterThanOrEqual(LAYOUT_WIDTH * 0.75 * 0.75 - 1);
  });

  it("leaves the facecam in the gameplay of a layout that doesn't show it", () => {
    const { slots, crops } = postLayout("deadlock-game", source, { facecam: { x: 0.25, y: 0, width: 0.5, height: 0.3 } });
    const slot = slots.find((entry) => entry.crop === "gameplay" && !entry.blur)!;
    const shown = coverRect(crops.gameplay!, slot.box.width / slot.box.height);
    expect(shown.x + shown.width / 2).toBeCloseTo(source.width / 2, 6);
  });

  it("keeps the gameplay inside the stream's black bars", () => {
    const picture = { x: 0, y: 0.06, width: 1, height: 0.88 };
    for (const facecam of [
      { x: 0, y: 0.08, width: 0.26, height: 0.26 },
      { x: 0, y: 0.43, width: 0.21, height: 0.3 },
    ]) {
      const shown = shownGameplay(facecam, picture);
      expect(shown.y).toBeCloseTo(picture.y * source.height, 6);
      expect(shown.y + shown.height).toBeCloseTo((picture.y + picture.height) * source.height, 6);
      expect(shown.x + shown.width / 2).toBeCloseTo(source.width / 2, 6);
    }
    const { slots, crops } = postLayout("blurred", source, {}, picture);
    const band = slots.find((slot) => !slot.blur)!.box;
    const shown = coverRect(crops.gameplay!, band.width / band.height);
    expect(shown.y).toBeGreaterThanOrEqual(picture.y * source.height - 1e-6);
    expect(shown.y + shown.height).toBeLessThanOrEqual((picture.y + picture.height) * source.height + 1e-6);
  });

  it("zooms in no more than the picture stays sharp at", () => {
    for (const facecam of [
      { x: 0, y: 0.3, width: 0.4, height: 0.45 },
      { x: 0.25, y: 0, width: 0.5, height: 0.3 },
      { x: 0.72, y: 0.14, width: 0.27, height: 0.27 },
    ]) {
      const { crops } = postLayout("split", source, { facecam });
      expect(crops.gameplay!.height).toBeGreaterThanOrEqual(source.height / 1.6 - 1e-6);
    }
  });
});

describe("captionsPlace", () => {
  it("keeps the captions on a short facecam's seam until a hook would sit on them", () => {
    const { slots } = postLayout("split", source, { facecam: { x: 0, y: 0, width: 0.3, height: 0.2 } });
    const seam = slots.find((slot) => slot.crop === "gameplay")!.box.y;
    expect(captionsPlace(slots) * LAYOUT_HEIGHT).toBe(seam);
    const hook = { text: "Is this guy cheating?", seconds: 3, size: HOOK_SIZE, y: HOOK_Y, look: "cinema" as const };
    const middle = captionsPlace(slots, hook) * LAYOUT_HEIGHT;
    const hookFoot = HOOK_Y * LAYOUT_HEIGHT + 1.05 * HOOK_SIZE * 1.1;
    expect(middle - hookFoot).toBeGreaterThanOrEqual(100);
    const { slots: tall } = postLayout("split", source, { facecam: { x: 0, y: 0, width: 0.3, height: 0.5 } });
    expect(captionsPlace(tall, hook)).toBe(captionsPlace(tall));
  });
});

describe("hook and captions placement", () => {
  const facecam = { x: 0, y: 0, width: 0.25, height: 0.25 };
  const overlaps = (top: number, bottom: number, box: Box) => top < box.y + box.height && bottom > box.y;
  const clearOf = (slots: Slot[], float = false) => [
    ...slots.filter((slot) => !slot.blur && ["facecam", "facecam2", "ui", "hud"].includes(slot.crop) && (!float || slot.float || slot.crop === "hud")).map((slot) => slot.box),
    ...[feedArea(slots)].filter((box) => box !== null),
  ];

  for (const layout of [...STREAM_LAYOUTS, ...GAME_LAYOUTS]) {
    it(`keeps the hook off faces and the game's UI, and the captions off both, on ${layout.id}`, () => {
      const { slots } = postLayout(layout.id, source, { facecam });
      for (const [look, motion] of [["white-box", "pop"], ["hook", "pop"], ["italic", "drop"]] as const) {
        const hook = { text: "Is this guy cheating?", seconds: 3, size: HOOK_SIZE, look, motion };
        const middle = hookMiddle(slots, hook);
        const shape = getTextLook(look)!;
        const half = (shape.leading ? shape.leading * 1.2 : 1.05) * HOOK_SIZE * shape.size;
        // People filling the frame leave nowhere else for it.
        const filled = !slots.some((slot) => slot.crop === "gameplay");
        for (const box of filled ? [] : clearOf(slots)) expect(overlaps(middle - half, middle + half, box), `${look} hook over ${JSON.stringify(box)}`).toBe(false);
        const captions = captionsPlace(slots, hook) * LAYOUT_HEIGHT;
        expect(overlaps(captions - 60, captions + 60, { x: 0, y: middle - half - 40, width: 1080, height: 2 * half + 80 }), `captions on the ${look} hook`).toBe(false);
        for (const box of clearOf(slots, true)) expect(overlaps(captions - 60, captions + 60, box), `captions over ${JSON.stringify(box)}`).toBe(false);
      }
    });
  }

  it("drops the hook into the middle of a frame with room there", () => {
    const { slots } = postLayout("blurred", source, {});
    expect(hookMiddle(slots, { text: "Hi", seconds: 3, motion: "drop" })).toBe(LAYOUT_HEIGHT / 2);
    expect(hookMiddle(slots, { text: "Hi", seconds: 3, motion: "pop" })).toBe(HOOK_Y * LAYOUT_HEIGHT);
  });

  it("keeps a hook put by hand where it was put", () => {
    const { slots } = postLayout("small-facecam", source, { facecam });
    expect(hookMiddle(slots, { text: "Hi", seconds: 3, y: 0.5 })).toBe(LAYOUT_HEIGHT / 2);
  });

  it("puts the captions between two people, and low on one", () => {
    expect(captionsPlace(postLayout("podcast", source, {}).slots)).toBe(0.5);
    expect(captionsPlace(postLayout("facecam-only", source, { facecam }).slots)).toBeCloseTo(0.72, 2);
  });

  it("shows the whole game where a layout promises it, with the stream's facecam still in it", () => {
    for (const id of ["whole-game", "reaction"]) {
      const { width, height } = postLayout(id, source, { facecam }).crops.gameplay!;
      expect((width * height) / (source.width * source.height), id).toBeGreaterThan(0.99);
    }
  });

  it("puts the captions on the seam when the facecam sits under the game", () => {
    const { slots } = postLayout("basecam", source, { facecam });
    const cam = slots.find((slot) => slot.crop === "facecam")!.box;
    expect(captionsPlace(slots) * LAYOUT_HEIGHT).toBe(cam.y);
  });
});

describe("the drop hook", () => {
  const spec = (hook: PostHook, hookSounds?: { in: string; out: string }) =>
    buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: null, hook, hookSounds });
  const hook: PostHook = { text: "BABA still dominates", seconds: 3.2, look: "italic", motion: "drop", sounds: true };
  const sounds = { in: "sounds/hook-in.wav", out: "sounds/hook-out.wav" };

  it("falls in from above, lands, then whips off to the right, blurred at both ends", () => {
    const text = spec(hook).children.find((child) => child.tag === "text")!;
    const tracks = Object.fromEntries(text.children.filter((child) => child.tag === "keyframeTrack").map((track) => [track.props.property, track.children.map((key) => key.props)]));
    expect(tracks.offsetY![0]).toMatchObject({ time: 0, value: -520 });
    expect(tracks.offsetY!.at(-1)).toMatchObject({ value: 0 });
    expect(tracks.offsetX!.at(-1)).toMatchObject({ time: 3.2, value: 1100 });
    expect(tracks.blur![0]!.value).toBeGreaterThan(0);
    expect(tracks.blur!.at(-1)).toMatchObject({ time: 3.2 });
    expect(tracks.blur!.at(-1)!.value).toBeGreaterThan(0);
    // Lands before it leaves, and holds sharp between.
    expect(tracks.offsetY!.at(-1)!.time).toBeLessThanOrEqual(tracks.offsetX![0]!.time as number);
    expect(text.children.some((child) => child.tag === "animation")).toBe(false);
  });

  it("swishes as it starts and whooshes out ending as it leaves, only with sounds on and their files there", () => {
    const audio = spec(hook, sounds).children.filter((child) => child.tag === "audio");
    expect(audio.map((node) => [node.props.src, node.props.start, node.props.end])).toEqual([
      ["sounds/hook-in.wav", 0, HOOK_SOUND_SECONDS.in],
      ["sounds/hook-out.wav", 3.2 - HOOK_SOUND_SECONDS.out, 3.2],
    ]);
    expect(audio.map((node) => node.props.volume)).toEqual([-6, -6]);
    const quiet = spec({ ...hook, volume: 0.25 }, sounds).children.filter((child) => child.tag === "audio");
    expect(quiet.map((node) => node.props.volume)).toEqual([-12, -12]);
    expect(spec({ ...hook, volume: 0 }, sounds).children.some((child) => child.tag === "audio")).toBe(false);
    expect(spec({ ...hook, sounds: false }, sounds).children.some((child) => child.tag === "audio")).toBe(false);
    expect(spec(hook).children.some((child) => child.tag === "audio")).toBe(false);
    expect(spec({ ...hook, motion: "pop" }, sounds).children.some((child) => child.tag === "audio")).toBe(false);
  });

  it("carries the hook's picture along with its words, clear of them, popping a beat after", () => {
    const picture = { src: "pictures/baba.png", width: 400, height: 400, on: "hook" as const };
    const scene = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: null, hook, images: [picture] });
    const rect = scene.children.find((child) => child.props.name === "Hook picture")!;
    const text = scene.children.find((child) => child.tag === "text")!;
    expect(scene.children.indexOf(rect)).toBeLessThan(scene.children.indexOf(text));
    expect(rect.children[0]).toMatchObject({ tag: "imagePaint", props: { src: "pictures/baba.png" } });
    const tracks = (node: typeof rect) => node.children.filter((child) => child.tag === "keyframeTrack").map((track) => JSON.stringify(track));
    expect(tracks(rect)).toEqual(tracks(text));
    expect(rect.children.find((child) => child.tag === "animation")!.props).toMatchObject({ type: "pop", delay: HOOK_IMAGE_DELAY });
    const top = (text.props.y as number) + (text.props.height as number) / 2 - 1.2 * 0.78 * 88 * 0.85;
    expect((rect.props.y as number) + (rect.props.height as number)).toBeLessThanOrEqual(top);
  });

  it("lines several hook pictures up in a row inside the frame, apart and clear of the words", () => {
    const pictures = [
      { src: "pictures/jett.png", width: 400, height: 400, on: "hook" as const },
      { src: "pictures/banner.png", width: 900, height: 300, on: "hook" as const },
      { src: "pictures/skull.png", width: 160, height: 160, on: "hook" as const },
    ];
    const scene = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: null, hook, images: pictures });
    const rects = scene.children.filter((child) => child.props.name === "Hook picture");
    expect(rects.map((rect) => rect.children[0]!.props.src)).toEqual(pictures.map((picture) => picture.src));
    const boxes = rects.map((rect) => rect.props as { x: number; y: number; width: number; height: number });
    expect(boxes[0]!.x).toBeGreaterThanOrEqual(0);
    expect(boxes[2]!.x + boxes[2]!.width).toBeLessThanOrEqual(LAYOUT_WIDTH);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x + boxes[i - 1]!.width);
    expect(boxes[0]!.x).toBeCloseTo(LAYOUT_WIDTH - (boxes[2]!.x + boxes[2]!.width), -1);
    const text = scene.children.find((child) => child.tag === "text")!;
    const top = (text.props.y as number) + (text.props.height as number) / 2 - 1.2 * 0.78 * 88 * 0.85;
    for (const box of boxes) expect(box.y + box.height).toBeLessThanOrEqual(top);
  });

  it("shows caption pictures at their own size for their stretch, above the words or where they were put, moving as asked", () => {
    const picture = { src: "pictures/gg.png", width: 420, height: 210, on: "captions" as const, start: 5, end: 6.6, x: null, y: null, in: "pop" as const, out: "fade" as const, loop: "none" as const };
    const scene = (images: PostImage[]) =>
      buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: { preset: "pop", y: 0.7 }, images }).children.find((child) => child.props.name === "Picture")!;
    const rect = scene([picture]);
    expect(rect.props).toMatchObject({ start: 5, end: 6.6, width: 420, height: 210, x: 330 });
    expect((rect.props.y as number) + 210).toBeLessThan(0.7 * LAYOUT_HEIGHT - 60);
    expect(rect.children.map((child) => child.props.type ?? child.tag)).toEqual(["imagePaint", "pop", "fade"]);
    const put = scene([{ ...picture, x: 0.25, y: 0.2, in: "none", out: "slideLeft", loop: "wiggle" }]);
    // Its middle sits where it was put.
    expect(put.props).toMatchObject({ x: 270 - 210, y: Math.round(0.2 * LAYOUT_HEIGHT - 105) });
    expect(put.children.slice(1).map((child) => [child.props.type, child.props.phase ?? "in"])).toEqual([
      ["slideLeft", "out"],
      ["wiggle", "loop"],
    ]);
  });

  it("puts text anywhere as a text layer of its own, timed, placed, aligned and moving as asked", () => {
    const text = { text: "wait for it", start: 4, end: 7, size: 64, look: "white-box" as const, motion: "pop" as const, x: 0.25, y: 0.4, width: 0.5, align: "left" as const };
    const texts = (list: (typeof text | { [key: string]: unknown })[]) =>
      buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 6 }], layoutId: "blurred", captions: null, texts: list as (typeof text)[] }).children.filter((child) => child.props.name === "Text");
    const [made] = texts([text]);
    // Its middle where it was put, its lines as wide as asked, cut off where the post ends.
    expect(made!.props).toMatchObject({ start: 4, end: 6, x: 270 - 270, width: 540, textAlign: "left" });
    expect((made!.props.y as number) + (made!.props.height as number) / 2).toBeCloseTo(0.4 * LAYOUT_HEIGHT, 0);
    expect(made!.text).toBe("wait for it");
    expect(made!.children.filter((child) => child.tag === "animation").map((child) => [child.props.type, child.props.phase ?? "in"])).toEqual([
      ["pop", "in"],
      ["fade", "out"],
    ]);
    expect(texts([{ ...text, motion: "none" }])[0]!.children.some((child) => child.tag === "animation")).toBe(false);
    // A picture fills the letters, cropped to them all; the colour stays beneath it.
    expect(made!.children.some((child) => child.tag === "imagePaint")).toBe(false);
    const [filled] = texts([{ ...text, picture: "pictures/flag.png" }]);
    expect(filled!.children.find((child) => child.tag === "imagePaint")?.props).toEqual({ src: "pictures/flag.png", objectFit: "cover" });
    expect(filled!.props.color).toBe(made!.props.color);
    // Another face at the nearest weight it has (Anton has only 400), and a glow in place of the look's shadows.
    const [restyled] = texts([{ ...text, font: "Anton", glow: { color: "#38BDF8", size: 100 } }]);
    expect(restyled!.props).toMatchObject({ fontFamily: "Anton", fontWeight: 400 });
    const em = restyled!.props.fontSize as number;
    expect(restyled!.children.filter((child) => child.tag === "shadow").map((child) => [child.props.color, child.props.blur])).toEqual([
      ["#38BDF8", Math.round(1.4 * em)],
      ["#38BDF8", Math.round(0.4 * em)],
    ]);
    // One that starts after the post ends, or says nothing, isn't there.
    expect(texts([{ ...text, start: 6.5, end: 8 }, { ...text, text: "  " }])).toHaveLength(0);
  });

  it("plays a GIF as its frames and a video from its start, in the picture's place and moving as asked", () => {
    const picture = { src: "pictures/gif-1", width: 420, height: 210, on: "captions" as const, start: 5, end: 8, x: 0.5, y: 0.4, in: "pop" as const, out: "fade" as const, loop: "none" as const };
    const layers = (images: PostImage[]) => buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: null, images }).children.filter((child) => child.tag === "video" && child.props.start === 5);
    const [gif, video, quiet] = layers([
      { ...picture, moving: { frameRate: 25 } },
      { ...picture, src: "pictures/meme.mp4", moving: {} },
      { ...picture, src: "pictures/meme.mp4", moving: { muted: true } },
    ]);
    expect(gif!.props).toMatchObject({ src: "pictures/gif-1", frameRate: 25, start: 5, end: 8, width: 420, height: 210, x: 330, y: Math.round(0.4 * LAYOUT_HEIGHT - 105), objectFit: "contain" });
    expect(gif!.children.map((child) => child.props.type)).toEqual(["pop", "fade"]);
    expect(video!.props).toMatchObject({ src: "pictures/meme.mp4", start: 5, end: 8 });
    expect(video!.props).not.toHaveProperty("frameRate");
    expect(video!.props).not.toHaveProperty("muted");
    expect(video!.props).not.toHaveProperty("sourceIn");
    expect(quiet!.props.muted).toBe(true);
  });

  it("has every caption layer shake where they're to, and none where not", () => {
    const loops = (shake?: boolean) =>
      buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: { preset: "pop", shake }, movedCaptions: [{ y: 0.3, src: "captions/b.json", starts: [5.2] }] })
        .children.filter((child) => child.tag === "captions")
        .map((child) => child.children.map(({ props }) => `${props.type}:${props.phase}`));
    expect(loops(true)).toEqual([["jitter:loop"], ["jitter:loop"]]);
    expect(loops()).toEqual([[], []]);
  });

  it("gives captions moved on their own a layer of their own where they were put, their pictures going with them", () => {
    const picture = { src: "pictures/gg.png", width: 420, height: 210, on: "captions" as const, start: 5, end: 6.6, x: null, y: null, in: "pop" as const, out: "fade" as const, loop: "none" as const };
    const scene = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: { preset: "pop", y: 0.7 }, captionsSrc: "captions/a.json", movedCaptions: [{ y: 0.3, src: "captions/b.json", starts: [5.2] }], images: [picture] });
    const captions = scene.children.filter((child) => child.tag === "captions");
    expect(captions.map((child) => [child.props.src, child.props.offsetY, child.props.preset])).toEqual([
      ["captions/a.json", Math.round(0.7 * LAYOUT_HEIGHT - LAYOUT_HEIGHT / 2), "pop"],
      ["captions/b.json", Math.round(0.3 * LAYOUT_HEIGHT - LAYOUT_HEIGHT / 2), "pop"],
    ]);
    const rect = scene.children.find((child) => child.props.name === "Picture")!;
    expect((rect.props.y as number) + 210).toBeLessThan(0.3 * LAYOUT_HEIGHT - 60);
  });

  it("keeps the channel tag up over the whole post, on top, in the top left or where it was put", () => {
    const tag = { src: "pictures/channel-tag.png", width: 400, height: 100, on: "tag" as const, x: null, y: null, in: "pop" as const };
    const scene = (images: PostImage[]) =>
      buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 12 }, { src: "clips/b.mp4", ...source, duration: 8 }], layoutId: "blurred", captions: { preset: "pop" }, hook, images });
    const made = scene([tag]);
    const rect = made.children.find((child) => child.props.name === "Channel tag")!;
    expect(made.children.indexOf(rect)).toBeGreaterThan(made.children.findIndex((child) => child.tag === "text"));
    expect(rect.props).toMatchObject({ start: 0, end: 20, x: 60, y: Math.round(0.1 * LAYOUT_HEIGHT - 50), width: 400, height: 100 });
    expect(rect.children.map((child) => child.props.type ?? child.tag)).toEqual(["imagePaint", "pop"]);
    const put = scene([{ ...tag, x: 0.5, y: 0.9, in: "none" }]).children.find((child) => child.props.name === "Channel tag")!;
    expect(put.props).toMatchObject({ x: 340, y: Math.round(0.9 * LAYOUT_HEIGHT - 50) });
    expect(put.children).toHaveLength(1);
  });

  it("shows a timed channel tag only for its stretch, leaving with a fade when it goes before the end", () => {
    expect(tagWindow({}, 20)).toEqual({ start: 0, end: 20, leaves: false });
    expect(tagWindow({ show: { at: "start", seconds: 4 } }, 20)).toEqual({ start: 0, end: 4, leaves: true });
    expect(tagWindow({ show: { at: "end", seconds: 4 } }, 20)).toEqual({ start: 16, end: 20, leaves: false });
    // Longer than the clip, it's up the whole clip.
    expect(tagWindow({ show: { at: "start", seconds: 25 } }, 20)).toEqual({ start: 0, end: 20, leaves: false });
    const tag = { src: "pictures/channel-tag.png", width: 400, height: 100, on: "tag" as const, x: null, y: null, in: "pop" as const, start: 0, end: 4, out: "fade" as const };
    const rect = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "blurred", captions: null, images: [tag] }).children.find((child) => child.props.name === "Channel tag")!;
    expect(rect.props).toMatchObject({ start: 0, end: 4 });
    expect(rect.children.map((child) => [child.props.type ?? child.tag, child.props.phase ?? "in"])).toEqual([
      ["imagePaint", "in"],
      ["pop", "in"],
      ["fade", "out"],
    ]);
  });

  it("keeps its keyframes inside a short hook", () => {
    const keys = dropKeys(1);
    for (const track of Object.values(keys)) for (const key of track) expect(key.time).toBeLessThanOrEqual(1);
    expect(keys.offsetY.at(-1)!.time).toBeLessThanOrEqual(keys.offsetX[0]!.time);
  });
});

describe("a wide video kept wide", () => {
  const { slots, crops } = postLayout(WHOLE_VIDEO, { width: 1920, height: 1080 });

  it("shows whole, as tall as the frame and past its sides", () => {
    expect(slots).toHaveLength(1);
    const { box } = slots[0]!;
    expect([box.y, box.height]).toEqual([0, 1920]);
    expect(box.width / box.height).toBeCloseTo(16 / 9);
    expect(box.x + box.width / 2).toBeCloseTo(540);
  });

  it("has its kills under the round timer and its captions low, both inside the picture", () => {
    const [box] = killfeedBoxes(slots, [{ width: 640, height: 80, start: 1, end: 6 }], { crops, source: { width: 1920, height: 1080 } });
    expect(box!.x + box!.width / 2).toBeCloseTo(540, 0);
    expect(box!.y).toBeLessThan(400);
    expect(captionsAt(slots)).toBeGreaterThan(1500);
    expect(captionsAt(slots)).toBeLessThan(1800);
  });
});

describe("killfeedBoxes", () => {
  const kill = (start: number, end: number) => ({ width: 640, height: 80, start, end });

  it("stacks kills as the game does: a new one under those still up, sliding up as ones above it leave", () => {
    const { slots } = postLayout("blurred", source);
    const step = KILL_HEIGHT + 8;
    // Phoenix in his ult, Phoenix for real, Fade, XUnseenProX.
    const boxes = killfeedBoxes(slots, [kill(3, 8.2), kill(7.5, 12.7), kill(9.1, 14.3), kill(10.7, 15.9)]);
    const top = boxes[0]!.y;
    const rowAt = (i: number, time: number) => (killYAt(boxes[i]!, time) - top) / step;
    // The second Phoenix comes in under the first, and moves up once it has gone.
    expect(rowAt(1, 7.5)).toBe(1);
    expect(rowAt(1, 8.2 + KILL_RISE_SECONDS)).toBe(0);
    // Fade comes in under Phoenix, never above it; XUnseenProX right under Fade.
    expect(rowAt(2, 9.1)).toBe(1);
    expect(rowAt(3, 10.7)).toBe(2);
    // Phoenix leaves and the two under it close up, in order.
    expect(rowAt(2, 12.7 + KILL_RISE_SECONDS)).toBe(0);
    expect(rowAt(3, 12.7 + KILL_RISE_SECONDS)).toBe(1);
    // Halfway through a slide it is between the two rows.
    expect(rowAt(1, 8.2 + KILL_RISE_SECONDS / 2)).toBeGreaterThan(0);
    expect(rowAt(1, 8.2 + KILL_RISE_SECONDS / 2)).toBeLessThan(1);
    for (const box of boxes) {
      expect(box.x + box.width / 2).toBeCloseTo(LAYOUT_WIDTH / 2, 0);
      expect(box.width).toBe(KILL_HEIGHT * 8);
    }
  });

  it("hangs under the round timer in the gameplay, as the game shows its own", () => {
    const { slots, crops } = postLayout("split", source);
    const game = slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
    const [top] = killfeedBoxes(slots, [kill(10, 15)], { crops, source });
    expect(top!.x + top!.width / 2).toBeCloseTo(LAYOUT_WIDTH / 2, 0);
    // Under the timer's box, which ends 7% down the stream, and well above the crosshair.
    expect(top!.y).toBeGreaterThan(game.y + 0.07 * game.height);
    expect(top!.y).toBeLessThan(game.y + 0.15 * game.height);

    // A hook over the timer goes as the first kill comes in; the kills keep their spot, stacked as one feed.
    const hook = { text: "4K", seconds: 3, y: (top!.y + 10) / LAYOUT_HEIGHT };
    const boxes = killfeedBoxes(slots, [kill(1.2, 6), kill(4, 9)], { crops, source });
    expect(boxes[0]!.y).toBe(top!.y);
    expect(boxes[1]!.y).toBe(top!.y + KILL_HEIGHT + 8);
    expect(hookSecondsBeside(slots, hook, boxes)).toBe(1.2);
    expect(hookSecondsBeside(slots, hook, killfeedBoxes(slots, [kill(10, 15)], { crops, source }))).toBe(3);
    // Clear of the kills, or with the feed put somewhere by hand, the hook keeps its time.
    expect(hookSecondsBeside(slots, { ...hook, y: 0.8 }, boxes)).toBe(3);
    expect(hookSecondsBeside(slots, hook, boxes, { x: 0.5, y: top!.y / LAYOUT_HEIGHT, size: 1 })).toBe(3);

    // A crop that leaves the timer out keeps the kills at the gameplay's top.
    const zoomed = { ...crops, gameplay: { ...crops.gameplay!, y: crops.gameplay!.y + 300 } };
    const [high] = killfeedBoxes(slots, [kill(10, 15)], { crops: zoomed, source });
    expect(high!.y).toBe(game.y + 32);
  });

  it("keeps the kills off a facecam lying on the gameplay", () => {
    for (const layout of ["small-facecam", "circle-facecam"]) {
      const { slots, crops } = postLayout(layout, source);
      const cam = slots.find((slot) => slot.crop === "facecam")!.box;
      const [box] = killfeedBoxes(slots, [kill(10, 15)], { crops, source });
      expect(box!.y).toBeGreaterThan(cam.y + cam.height);
      expect(box!.y).toBeLessThan(LAYOUT_HEIGHT / 2);
    }
  });

  it("hangs the kills big and centred from the seam under the facecam in the Killfeed layout, however many are up at once", () => {
    const { slots } = postLayout("valorant-killfeed", source);
    const cam = slots.find((slot) => slot.crop === "facecam")!.box;
    const game = slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
    expect(game.y).toBe(cam.y + cam.height);
    for (const count of [1, 2, 5]) {
      const boxes = killfeedBoxes(slots, Array.from({ length: count }, (_, i) => kill(i * 0.5, 5 + i * 0.5)));
      expect(boxes[0]!.y).toBe(game.y);
      for (const box of boxes) {
        expect(box.y + box.height).toBeLessThan(game.y + game.height / 3);
        expect(box.x + box.width / 2).toBeCloseTo(LAYOUT_WIDTH / 2, 0);
        expect(box.width / box.height).toBeCloseTo(8, 1);
      }
      for (let i = 1; i < count; i++) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y + boxes[i - 1]!.height);
      if (count < 4) expect(boxes[0]!.height).toBeGreaterThan(KILL_HEIGHT);
    }
  });

  it("stacks the kills down from where they were put, at the size picked, clear of nothing and inside the frame", () => {
    const { slots, crops } = postLayout("split", source);
    const place = { x: 0.4, y: 0.2, size: 1.5 };
    const boxes = killfeedBoxes(slots, [kill(0, 5), kill(1, 6)], { crops, source }, place);
    const height = KILL_HEIGHT * 1.5;
    expect(boxes.map((box) => box.height)).toEqual([height, height]);
    expect(boxes[0]!.y).toBe(0.2 * LAYOUT_HEIGHT);
    expect(boxes[1]!.y).toBe(boxes[0]!.y + height + 8);
    expect(boxes[0]!.x + boxes[0]!.width / 2).toBeCloseTo(0.4 * LAYOUT_WIDTH, 0);

    // Off the edge, a kill stays whole on the frame.
    const [edge] = killfeedBoxes(slots, [kill(0, 5)], undefined, { x: 1, y: 1, size: 1 });
    expect(edge!.x + edge!.width).toBeLessThanOrEqual(LAYOUT_WIDTH);
    expect(edge!.y + edge!.height).toBeLessThanOrEqual(LAYOUT_HEIGHT);

    // Grown past the frame's width, a kill is held to it.
    const [wide] = killfeedBoxes(slots, [{ width: 1200, height: 80, start: 0, end: 5 }], undefined, { x: 0.5, y: 0.2, size: 1.5 });
    expect(wide!.width).toBeLessThanOrEqual(LAYOUT_WIDTH);
    expect(wide!.x).toBeGreaterThanOrEqual(0);

    // Size alone keeps the usual place, the kills grown.
    const [usual] = killfeedBoxes(slots, [kill(10, 15)], { crops, source });
    const [grown] = killfeedBoxes(slots, [kill(10, 15)], { crops, source }, { x: null, y: null, size: 1.5 });
    expect(grown!.y).toBe(usual!.y);
    expect(grown!.height).toBe(height);
    expect(grown!.x + grown!.width / 2).toBeCloseTo(usual!.x + usual!.width / 2, 0);
  });

  it("moves captions placed by Auto clear of the kills, which stay stacked one under another", () => {
    const { slots, crops } = postLayout("split", source);
    const boxes = killfeedBoxes(slots, [kill(10, 15), kill(10.5, 15.5), kill(11, 16), kill(11.5, 16.5)], { crops, source });
    expect(boxes.map((box) => box.y - boxes[0]!.y)).toEqual([0, 1, 2, 3].map((row) => row * (KILL_HEIGHT + 8)));
    const foot = boxes[3]!.y + KILL_HEIGHT;
    // Captions the third kill would cover go under the fourth; ones the feed starts below go over it; others stay.
    expect(captionsClearOfKills(boxes[2]!.y + 20, 80, boxes)).toBeGreaterThanOrEqual(foot + 80);
    expect(captionsClearOfKills(boxes[0]!.y + 30, 50, boxes.slice(1))).toBeLessThanOrEqual(boxes[1]!.y - 50);
    expect(captionsClearOfKills(foot + 200, 80, boxes)).toBe(foot + 200);
  });

  it("keeps a name tag off two lines of captions and off the kills over them, at any size", () => {
    const { slots, crops } = postLayout("split", source);
    const boxes = killfeedBoxes(slots, [kill(10, 15), kill(10.5, 15.5)], { crops, source });
    const foot = Math.max(...boxes.map((box) => box.y + box.height));
    const tag = { width: 240, height: 72, x: null, y: null, row: "Neon" };
    for (const size of [50, 80, 130]) {
      const half = captionHalf(size);
      const middle = captionsClearOfKills(boxes[1]!.y + 20, size, boxes, tagRoom(half, tag.height));
      const box = captionImageBox(middle, tag, half);
      expect(box.y).toBeGreaterThan(foot);
      expect(box.y + box.height).toBeLessThanOrEqual(middle - size);
      expect(captionImageBox(150, tag, half).y).toBeGreaterThanOrEqual(150 + size);
    }
  });

  it("puts each kill in the post for its own time, under the captions", () => {
    const scene = buildPost({
      name: "Clip",
      clips: [{ src: "clips/a.mp4", ...source, duration: 20 }],
      layoutId: "split",
      captions: { preset: "pop" },
      kills: [{ src: "killfeed/a.png", width: 640, height: 80, start: 2, end: 7 }],
    });
    const tags = scene.children.map((child) => child.tag);
    expect(tags.indexOf("rect")).toBeLessThan(tags.indexOf("captions"));
    const rect = scene.children.find((child) => child.tag === "rect")!;
    expect(rect.props).toMatchObject({ start: 2, end: 7, height: KILL_HEIGHT });
    expect(rect.children[0]).toMatchObject({ tag: "imagePaint", props: { src: "killfeed/a.png" } });
    expect(rect.children.slice(1).map((child) => `${child.props.type}:${child.props.phase ?? "in"}`)).toEqual(["fade:in", "fade:out"]);
  });

  it("slides a kill up in the post where the preview does, once the one above it has gone", () => {
    const kills = [
      { src: "killfeed/a.png", width: 640, height: 80, start: 2, end: 7 },
      { src: "killfeed/b.png", width: 640, height: 80, start: 4, end: 9 },
    ];
    const rects = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "split", captions: null, kills }).children.filter((child) => child.tag === "rect");
    expect(rects[0]!.children.some((child) => child.tag === "keyframeTrack")).toBe(false);
    const track = rects[1]!.children.find((child) => child.tag === "keyframeTrack")!;
    expect(track.props.property).toBe("offsetY");
    const keys = track.children.map((key) => key.props as { time: number; value: number });
    // On the kill's own clock: still at 3 s in, when the first leaves, up a whole row once the slide is done.
    expect(keys[0]).toMatchObject({ time: 3, value: 0 });
    expect(keys[1]).toMatchObject({ time: 3 + KILL_RISE_SECONDS, value: -(KILL_HEIGHT + 8) });
    expect((rects[1]!.props.y as number) + keys[1]!.value).toBe(rects[0]!.props.y);
  });

  it("slides a kill up in the post where the preview does, once the one above it has gone", () => {
    const kills = [
      { src: "killfeed/a.png", width: 640, height: 80, start: 2, end: 7 },
      { src: "killfeed/b.png", width: 640, height: 80, start: 4, end: 9 },
    ];
    const rects = buildPost({ name: "Clip", clips: [{ src: "clips/a.mp4", ...source, duration: 20 }], layoutId: "split", captions: null, kills }).children.filter((child) => child.tag === "rect");
    expect(rects[0]!.children.some((child) => child.tag === "keyframeTrack")).toBe(false);
    const track = rects[1]!.children.find((child) => child.tag === "keyframeTrack")!;
    expect(track.props.property).toBe("offsetY");
    const keys = track.children.map((key) => key.props as { time: number; value: number });
    // On the kill's own clock: still at 3 s in, when the first leaves, up a whole row once the slide is done.
    expect(keys[0]).toMatchObject({ time: 3, value: 0 });
    expect(keys[1]).toMatchObject({ time: 3 + KILL_RISE_SECONDS, value: -(KILL_HEIGHT + 8) });
    expect((rects[1]!.props.y as number) + keys[1]!.value).toBe(rects[0]!.props.y);
  });


  it("gives each kill the animation, vibrate and shine picked, as the editor does", () => {
    const kill = (killMotion: Parameters<typeof buildPost>[0]["killMotion"]) =>
      buildPost({
        name: "Clip",
        clips: [{ src: "clips/a.mp4", ...source, duration: 20 }],
        layoutId: "split",
        captions: null,
        kills: [{ src: "killfeed/a.png", width: 640, height: 80, start: 2, end: 7 }],
        killMotion,
      }).children.find((child) => child.tag === "rect")!.children.slice(1);
    const shown = (children: ReturnType<typeof kill>) => children.map((child) => `${child.tag}:${child.props.type}:${child.props.phase ?? "in"}`);

    // The shader takes the picture straight below it as its input.
    expect(shown(kill({ animation: "fade", vibrate: true, shine: true }))).toEqual(["shaderPaint:undefined:in", "animation:fade:in", "animation:fade:out", "animation:vibrate:loop"]);
    expect(shown(kill({ animation: "none", vibrate: false, shine: false }))).toEqual([]);
  });
});

describe("layout lines", () => {
  const camLeft = { facecam: { x: 0, y: 0.6, width: 0.25, height: 0.4 } };
  const lines = (layout: string) => layoutLines(postLayout(layout, source, camLeft).slots, 6);
  const bars = (layout: string) => lines(layout).filter((line) => !line.outline).map((line) => line.box);

  it("runs a bar along each seam between cams, none on the frame's edges, and one per shared edge", () => {
    const { slots } = postLayout("deadlock-stacked", source, camLeft);
    const cam = slots.find((slot) => slot.crop === "facecam")!.box;
    const game = slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
    expect(bars("deadlock-stacked")).toEqual([
      { x: 0, y: cam.height - 3, width: LAYOUT_WIDTH, height: 6 },
      { x: 0, y: game.y + game.height - 3, width: LAYOUT_WIDTH, height: 6 },
    ]);
    // The two cams side by side share one upright line, and the gameplay's top is one line across both.
    expect(bars("duo-split").map((box) => (box.width === 6 ? "upright" : `across ${box.width}`))).toEqual(["across 1080", "upright"]);
  });

  it("outlines a floating cam and stops the seams at it", () => {
    const { slots } = postLayout("small-facecam", source, camLeft);
    const cam = slots.find((slot) => slot.crop === "facecam")!;
    const game = slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
    expect(lines("small-facecam").filter((line) => line.outline)).toEqual([{ box: cam.box, radius: cam.radius, outline: true }]);
    const top = bars("small-facecam").filter((box) => Math.abs(box.y + 3 - game.y) < 1);
    expect(top.map((box) => [box.x, box.x + box.width])).toEqual([
      [0, cam.box.x],
      [cam.box.x + cam.box.width, LAYOUT_WIDTH],
    ]);
  });

  it("puts a game's HUD in its own band under the gameplay, outlined", () => {
    for (const layout of ["deadlock-stacked", "deadlock-boxed", "deadlock-game", "cs2-stacked", "league-boxed"]) {
      const { slots } = postLayout(layout, source, camLeft);
      const hud = slots.find((slot) => slot.crop === "hud")!.box;
      const game = slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
      expect(hud.y).toBeGreaterThan(game.y + game.height);
      expect(hud.y + hud.height).toBeLessThan(LAYOUT_HEIGHT);
      expect(hud.x + hud.width / 2).toBeCloseTo(LAYOUT_WIDTH / 2, 0);
    }
  });

  it("gives Valorant no box of the stream's own HUD: its kills are drawn from the video instead", () => {
    for (const layout of GAME_LAYOUTS.filter((entry) => entry.game === "valorant")) {
      expect(postLayout(layout.id, source, camLeft).slots.some((slot) => slot.crop === "hud" || slot.crop === "facecam2")).toBe(false);
    }
  });

  it("finds a game's layouts from the stream's category", () => {
    expect(gameOf("VALORANT")?.id).toBe("valorant");
    expect(gameOf("Counter-Strike")?.id).toBe("cs2");
    expect(gameOf("Just Chatting")).toBeUndefined();
  });

  it("draws the lines in the post over the cams, in the colour and width picked, only when asked", () => {
    const spec = { name: "Clip", clips: [{ src: "clip.mp4", ...source, duration: 10 }], layoutId: "deadlock-boxed", captions: null, crops: camLeft };
    const drawn = (lines?: { width: number; color: string }) => buildPost({ ...spec, lines }).children.filter((child) => child.tag === "rect");
    expect(drawn()).toEqual([]);
    const shown = drawn({ width: 8, color: "#FFE14D" });
    const bar = shown.find((child) => child.props.name === "Line")!;
    expect(bar.props).toMatchObject({ fill: "#FFE14D", height: 8, start: 0, end: 10 });
    const outlines = shown.filter((child) => child.props.name === "Outline");
    expect(outlines).toHaveLength(2);
    for (const outline of outlines) expect(outline.children).toEqual([{ tag: "stroke", props: { color: "#FFE14D", width: 8, join: "round" }, children: [] }]);
  });

  it("draws only the lines asked for, see-through when asked", () => {
    const spec = { name: "Clip", clips: [{ src: "clip.mp4", ...source, duration: 10 }], layoutId: "deadlock-boxed", captions: null, crops: camLeft };
    const names = (places: "both" | "between" | "around") =>
      buildPost({ ...spec, lines: { width: 6, color: "#FFFFFF", places } }).children.filter((child) => child.tag === "rect").map((child) => child.props.name);
    expect(names("around")).toEqual(["Outline", "Outline"]);
    expect(names("between").every((name) => name === "Line")).toBe(true);
    expect(names("both")).toEqual([...names("between"), ...names("around")]);
    const faded = buildPost({ ...spec, lines: { width: 6, color: "#FFFFFF", opacity: 0.5 } }).children.filter((child) => child.tag === "rect");
    expect(faded.every((child) => child.props.opacity === 0.5)).toBe(true);
  });

  it("shows a part in a layout of its own: its picture, its sound, its lines and its kill flashes", () => {
    const parts = [
      { src: "clip.mp4", ...source, duration: 4 },
      { src: "clip.mp4", ...source, duration: 3, sourceIn: 4, layoutId: "fullscreen" },
      { src: "clip.mp4", ...source, duration: 3, sourceIn: 7 },
    ];
    const scene = buildPost({ name: "Clip", clips: parts, layoutId: "split", captions: null, crops: { facecam: { x: 0, y: 0, width: 0.25, height: 0.25 } }, lines: { width: 6, color: "#FFFFFF" }, visuals: [{ kind: "killFlash", strength: "medium", start: 5, end: 5.27 }] });
    const picture = scene.children[0]!.children;
    const tracks = picture.filter((child) => child.tag === "sequence");
    expect(tracks.map((track) => track.children.map((video) => [video.props.name, video.props.start]))).toEqual([
      [["Facecam 1", 0], ["Gameplay 2", 4], ["Facecam 3", 7]],
      [["Gameplay 1", 0], ["Gameplay 3", 7]],
    ]);
    expect(tracks.flatMap((track) => track.children).filter((video) => !video.props.muted).map((video) => video.props.name)).toEqual(["Gameplay 2", "Gameplay 1", "Gameplay 3"]);
    expect(new Set(picture.filter((child) => child.props.name === "Line").map((line) => `${line.props.start}-${line.props.end}`))).toEqual(new Set(["0-4", "7-10"]));
    const flashAt = picture.findIndex((child) => child.props.name === "Kill flash");
    expect(picture[flashAt]!.props).toMatchObject({ x: 0, y: 0, width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT, start: 5 });
    expect(picture[flashAt - 1]).toBe(tracks[0]);
  });
});

describe("the post's sound", () => {
  const clips = [
    { src: "clips/a.mp4", ...source, duration: 20 },
    { src: "clips/b.mp4", ...source, duration: 10 },
  ];
  const build = (extra: Partial<Parameters<typeof buildPost>[0]>) => buildPost({ name: "Clip", clips, layoutId: "split", captions: null, crops: { facecam: { x: 0, y: 0, width: 0.25, height: 0.25 } }, ...extra });
  const videos = (scene: ReturnType<typeof buildPost>) => scene.children.flatMap((track) => (track.tag === "sequence" ? track.children : []));
  const heard = (scene: ReturnType<typeof buildPost>) => videos(scene).filter((video) => !video.props.muted);

  it("plays each clip's gameplay alone, as loud as asked, and none of it when muted", () => {
    expect(heard(build({})).map((video) => video.props.volume)).toEqual([undefined, undefined]);
    expect(heard(build({ sound: 0.5 })).map((video) => video.props.volume)).toEqual([-6, -6]);
    expect(heard(build({ sound: 0 }))).toEqual([]);
  });

  it("plays a cleaned-up sound track in place of the gameplay's own, as loud as asked", () => {
    const soundTrack = { src: "sounds/clip-sound.wav" };
    const scene = build({ soundTrack, sound: 0.5 });
    expect(heard(scene)).toEqual([]);
    expect(scene.children.filter((child) => child.tag === "audio").map((child) => child.props)).toEqual([expect.objectContaining({ src: "sounds/clip-sound.wav", start: 0, end: 30, volume: -6 })]);
    expect(build({ soundTrack, sound: 0 }).children.some((child) => child.tag === "audio")).toBe(false);
  });

  it("plays the music from the post's start until the post or the file ends, at the volume asked", () => {
    const music = { src: "sounds/music.wav", seconds: 200, volume: 0.25 };
    const [song, ...rest] = build({ music }).children.filter((child) => child.tag === "audio");
    expect(rest).toEqual([]);
    expect(song!.props).toMatchObject({ src: "sounds/music.wav", start: 0, end: 30, volume: -12 });
    expect(build({ music: { ...music, seconds: 7.5 } }).children.find((child) => child.tag === "audio")!.props.end).toBe(7.5);
    expect(build({ music: { ...music, volume: 0 } }).children.some((child) => child.tag === "audio")).toBe(false);
    // Moved later, it comes in there and still stops with the post.
    expect(build({ music: { ...music, start: 12 } }).children.find((child) => child.tag === "audio")!.props).toMatchObject({ start: 12, end: 30 });
    expect(build({ music: { ...music, seconds: 5, start: 12 } }).children.find((child) => child.tag === "audio")!.props).toMatchObject({ start: 12, end: 17 });
  });

  it("plays each sound effect where it was put, as loud as asked, cut off where the post ends", () => {
    const effect = (start: number, end: number, volume = 0.5) => ({ src: "sounds/pop.wav", start, end, volume });
    const played = build({ effects: [effect(2, 2.4), effect(29, 31), effect(5, 6, 0), effect(30, 31)] })
      .children.filter((child) => child.tag === "audio")
      .map(({ props }) => [props.src, props.start, props.end, props.volume]);
    expect(played).toEqual([
      ["sounds/pop.wav", 2, 2.4, -6],
      ["sounds/pop.wav", 29, 30, -6],
    ]);
    // One trimmed at its start plays from that far into the sound.
    expect(build({ effects: [{ ...effect(2, 3), sourceIn: 0.4 }] }).children.find((child) => child.tag === "audio")!.props).toMatchObject({ start: 2, end: 3, sourceIn: 0.4 });
  });
});

describe("the post's effects", () => {
  const spec = { name: "Clip", clips: [{ src: "clip.mp4", ...source, duration: 10 }], layoutId: "split", captions: null, crops: { facecam: { x: 0, y: 0, width: 0.25, height: 0.25 } }, lines: { width: 6, color: "#FFFFFF" } };
  const visual = (kind: PostVisual["kind"], start: number, end: number, strength: PostVisual["strength"] = "medium"): PostVisual => ({ kind, strength, start, end });

  it("moves the cams, the game and the lines between them as one picture, under the words, each effect stacked over the last", () => {
    expect(buildPost(spec).children.some((child) => child.tag === "group" || child.tag === "adjustmentLayer")).toBe(false);
    const plain = buildPost(spec).children;
    const scene = buildPost({ ...spec, hook: { text: "no way", seconds: 2 }, visuals: [visual("flash", 1, 1.5), visual("zoomIn", 2, 3.5), visual("punchIn", 4, 5), visual("blackWhite", 6, 8)] });
    const [group, ...rest] = scene.children;
    expect(group!.tag).toBe("group");
    expect(group!.children).toEqual(plain.filter((child) => child.tag === "sequence" || child.tag === "rect"));
    // Each layer acts on what's under it, so the flash goes over them all and nothing moves it.
    expect(rest.slice(0, 4).map((child) => [child.tag, child.props.name, child.props.start, child.props.end])).toEqual([
      ["adjustmentLayer", "Zoom in", 2, 3.5],
      ["adjustmentLayer", "Zoom in", 4, 5],
      ["adjustmentLayer", "Black and white", 6, 8],
      ["rect", "Flash", 1, 1.5],
    ]);
    expect(rest[4]!.props.name).toBe("Hook");
    for (const layer of rest.slice(0, 3)) expect(layer.props).toMatchObject({ width: LAYOUT_WIDTH, height: LAYOUT_HEIGHT });
    // A punch in is held for its whole stretch; a zoom in eases in and back out.
    expect(rest[1]!.props.scale).toBe(1.2);
    expect(rest[0]!.children[0]!.children.map((key) => key.props.value)).toEqual([1, 1.2, 1.2, 1]);
    expect(rest[2]!.children).toEqual([{ tag: "effect", props: { type: "grayscale", value: 1 }, children: [] }]);

    // A grade colours that same picture, and only it: the words over it keep their colours.
    const graded = buildPost({ ...spec, hook: { text: "no way", seconds: 2 }, grade: { look: "moody", contrast: 12 } }).children;
    expect(graded[0]!.tag).toBe("group");
    expect(graded[0]!.children.slice(0, -1)).toEqual(plain.filter((child) => child.tag === "sequence" || child.tag === "rect"));
    expect(graded[0]!.children.at(-1)).toEqual({ tag: "grade", props: { look: "moody", contrast: 12 }, children: [] });
    expect(graded.filter((child) => child.tag === "grade")).toEqual([]);
  });

  it("starts and ends every move at rest, and the preview poses the picture as the project keys it", () => {
    for (const kind of ["zoomIn", "slowZoom", "zoomBlur", "pulse", "flash"] as const) {
      const tracks = visualTracks(kind, "strong", 1.3);
      for (const [track, keys] of Object.entries({ ...tracks.moves, ...(tracks.blur ? { blur: tracks.blur } : {}), ...(tracks.flash ? { flash: tracks.flash } : {}) })) {
        const rest = track === "scale" ? 1 : 0;
        expect(keys.at(-1), `${kind} ${track}`).toMatchObject({ time: 1.3, value: kind === "slowZoom" ? 1.3 : rest });
        if (kind !== "flash" && kind !== "pulse") expect(keys[0]!.value, `${kind} ${track}`).toBe(rest);
      }
    }
    const visuals = [visual("zoomIn", 2, 4), visual("shake", 3, 4)];
    expect(visualPose(visuals, 1.99)).toBeNull();
    expect(visualPose(visuals, 2.5)!.moves).toEqual([{ scale: 1.2, x: 0, y: 0, rotation: 0 }]);
    // Both up: the zoom, then the shake over it, as the layers stack.
    const both = visualPose(visuals, 3.5)!.moves;
    expect(both).toHaveLength(2);
    expect(both[1]!.scale).toBe(1.14);
    // Never so far that the punch in stops hiding the frame's edges, on an odd length too.
    for (const strength of ["subtle", "medium", "strong"] as const) {
      const { scale, moves } = visualTracks("shake", strength, 1.313);
      for (const [track, side] of [["x", 1080], ["y", 1920]] as const) {
        const turned = (Math.max(...moves.rotation!.map((key) => Math.abs(key.value))) * Math.PI) / 180;
        const across = track === "x" ? 1920 : 1080;
        const reach = Math.max(...moves[track]!.map((key) => Math.abs(key.value))) + (Math.sin(turned) * across * scale!) / 2;
        expect(reach, `${strength} ${track}`).toBeLessThan((side * (scale! - 1)) / 2);
        expect(moves[track]!.at(-1)!.time).toBeLessThanOrEqual(1.313);
      }
    }
    expect(visualPose(visuals, 4)).toBeNull();
    expect(visualPose([visual("flash", 0, 0.6)], 1 / 30)!.flash).toBeCloseTo(0.8, 2);
  });

  it("veils only the gameplay in white on a kill's first frames, under the cams and words, and fades it out in a quarter second", () => {
    const scene = buildPost({ ...spec, layoutId: "small-facecam", hook: { text: "no way", seconds: 2 }, visuals: [visual("killFlash", 1, 1.27)] });
    const picture = scene.children[0]!.children;
    const flashAt = picture.findIndex((child) => child.props.name === "Kill flash");
    const flash = picture[flashAt]!;
    const game = postLayout("small-facecam", source, spec.crops).slots.find((slot) => slot.crop === "gameplay" && !slot.blur)!.box;
    // Over the game's own box, right above it, so a cam over the game and the words stay clean.
    expect(picture[flashAt - 1]!.props.name).toBe("Gameplay");
    expect(flash.props).toMatchObject({ ...game, start: 1, end: 1.27, fill: "#FFFFFF", opacity: 0 });
    expect(picture.slice(flashAt + 1).some((child) => child.tag === "sequence")).toBe(true);
    expect(scene.children.some((child) => child.props.name === "Kill flash")).toBe(false);
    const keys = flash.children[0]!.children.map((key) => [key.props.time, key.props.value]);
    expect(keys).toEqual([[0, 0.5], [0.05, 0.5], [0.27, 0]]);
    const pose = (time: number) => visualPose([visual("killFlash", 1, 1.27)], time);
    expect(pose(1)!.veil).toBe(0.5);
    expect(pose(1.16)!.veil).toBeCloseTo(0.25, 2);
    expect(pose(1.27)).toBeNull();
    expect(pose(1)!.flash).toBe(0);
  });

  it("zooms in on one kill and back out on the next, over the picture but under the kills and the words", () => {
    const kills = [{ src: "k.png", width: 640, height: 64, start: 1, end: 5 }];
    const hits = [visual("killZoomIn", 1, 2.2), visual("killZoomOut", 2.2, 2.7), visual("killGlow", 8, 8.5, "strong")];
    const scene = buildPost({ ...spec, layoutId: "small-facecam", kills, captions: { preset: "pop" }, visuals: hits });
    const names = scene.children.map((child) => child.props.name ?? child.tag);
    const row = names.indexOf("Kill zoom and glow");
    expect(names.slice(row - 1)).toEqual(["Video", "Kill zoom and glow", "Killfeed 1", "captions"]);
    const layers = scene.children[row]!.children;
    expect(layers.map(({ props }) => [props.name, props.scope, props.start, props.end])).toEqual([
      ["Kill zoom in", "all", 1, 2.2],
      ["Kill zoom out", "all", 2.2, 2.7],
      ["Kill glow", "all", 8, 8.5],
    ]);
    expect(layers[0]!.children.map((child) => child.props.type ?? child.props.property)).toEqual(["scale", "brightness", "blur", "glow", "motionBlur"]);
    const at = (time: number) => visualPose(hits, time)!.hit!;
    expect(at(1).scale).toBe(1);
    // It holds until the next kill, and comes back from the same size.
    expect(at(1.5).scale).toBe(1.3);
    expect(at(2.199).scale).toBe(1.3);
    expect(at(2.2).scale).toBe(1.3);
    expect(at(2.69).scale).toBeLessThan(1.01);
    expect(at(1 + 4 / 30).light).toBeCloseTo(1.6, 2);
    expect(at(1.5).light).toBe(1);
    expect(at(8 + 4 / 30)).toMatchObject({ scale: 1, light: 2.2 });
    expect(visualPose(hits, 2.7)).toBeNull();
  });

});
