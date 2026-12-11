/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { detectorSize, lookOf, pictureArea, steadyEdges, type FoundPerson } from "./facecam-find";

const person = (x: number, y: number, width: number, height: number, score = 0.9): FoundPerson => ({ x, y, width, height, score });

describe("lookOf", () => {
  it("takes the person who stays in a corner as the facecam, not the ones running around the game", () => {
    const cam = (jitter: number) => person(0.02 + jitter, 0.6, 0.18, 0.35);
    const frames = [
      [cam(0), person(0.5, 0.4, 0.05, 0.15)],
      [cam(0.004), person(0.3, 0.5, 0.05, 0.15)],
      [person(0.7, 0.3, 0.06, 0.18)],
      [cam(0.002)],
      [cam(0), person(0.4, 0.45, 0.05, 0.14)],
      [cam(0.003), person(0.62, 0.42, 0.05, 0.15)],
    ];
    const look = lookOf(frames);
    expect(look.layout).toBe("split");
    const crop = look.crops.facecam!;
    expect(crop.x).toBeLessThan(0.02);
    expect(crop.y).toBeLessThan(0.6);
    expect(crop.x + crop.width).toBeGreaterThan(0.2);
    expect(crop.y + crop.height).toBeLessThanOrEqual(1);
  });

  it("crops to the camera's own edges, not a margin around the person in it", () => {
    // A camera at x 0–44, y 10–34 over a game that moves; the person is cut off by its bottom edge.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 44 && y >= 10 && y < 34;
          const inPerson = ((x - 23 - (f % 2)) / 11) ** 2 + ((y - 30) / 13) ** 2 < 1;
          const value = inCamera ? (inPerson ? 50 : 170 + x) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(12 / width, 17 / height, 23 / width, 17 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.x).toBeCloseTo(0, 2);
    expect(crop.y).toBeCloseTo(10 / height, 2);
    expect(crop.x + crop.width).toBeCloseTo(44 / width, 2);
    expect(crop.y + crop.height).toBeCloseTo(34 / height, 2);
  });

  it("reaches the frame's edge across a still room and its shelves, and stops at a top border the game washes out", () => {
    // A camera at x 0–44, y 6–34; the person sits well in from its left edge, beside a shelf whose edge runs
    // down the room from y 14, and in two frames the game above matches the camera along part of its top border.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 44 && y >= 6 && y < 34;
          const inPerson = ((x - 28 - (f % 2)) / 6) ** 2 + ((y - 30) / 13) ** 2 < 1;
          const game = f < 2 && y === 5 && x < 27 ? 170 + x : 60 + 40 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          const value = inCamera ? (inPerson ? 50 : x < 14 && y >= 14 ? 90 : 170 + x) : game;
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(22 / width, 12 / height, 12 / width, 22 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.y).toBeCloseTo(6 / height, 2);
    expect(crop.x).toBeCloseTo(0, 2);
    expect(crop.x + crop.width).toBeCloseTo(44 / width, 2);
  });

  it("takes the camera's top edge where it blurs into the game, over a lamp's line in the room", () => {
    // A camera at x 0–44, y 10–34 whose first two rows flicker with the game, as a scaled-down frame's do,
    // under a lamp that lights the room's top left down to y 16.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 44 && y >= 10 && y < 34;
          const inPerson = ((x - 23 - (f % 2)) / 11) ** 2 + ((y - 30) / 13) ** 2 < 1;
          const room = x < 26 && y < 16 ? 230 : 170 + x;
          const blurred = y === 10 ? (f % 2 ? 240 : 60) : f % 2 ? 120 : room;
          const value = inCamera ? (inPerson ? 50 : y < 12 ? blurred : room) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(12 / width, 17 / height, 23 / width, 17 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.y).toBeGreaterThanOrEqual(10 / height);
    expect(crop.y).toBeLessThanOrEqual(11 / height);
  });

  it("doesn't reach the far edge of a frozen game for a camera's faint top border", () => {
    // A camera at x 0–44, y 40–64 over a game that stands still, as in a timeout; the game above
    // matches the camera's top row along part of it.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 44 && y >= 40 && y < 64;
          const inPerson = ((x - 23 - (f % 2)) / 11) ** 2 + ((y - 60) / 13) ** 2 < 1;
          const game = y === 39 && x < 20 ? 170 + x : 128 + 100 * Math.sin(x * 0.21 + y * 0.13);
          const value = inCamera ? (inPerson ? 50 : 170 + x) : game;
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(12 / width, 47 / height, 23 / width, 17 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.y).toBeCloseTo(40 / height, 2);
  });

  it("ends the camera at the person's cut-off when its bottom border is lost on a dark game", () => {
    // A dark hoodie at the camera's bottom edge, and the game under it as dark in two frames.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 44 && y >= 10 && y < 34;
          const inPerson = ((x - 23 - (f % 2)) / 11) ** 2 + ((y - 30) / 13) ** 2 < 1;
          const game = f < 2 ? 50 : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          const value = inCamera ? (inPerson ? 50 : 170 + x) : game;
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    // The detector's box runs half a row past the camera, as it does on real streams.
    const found = Array.from({ length: 6 }, () => [person(12 / width, 17 / height, 23 / width, 17.5 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.y + crop.height).toBeLessThanOrEqual(34 / height);
    expect(crop.y + crop.height).toBeGreaterThan(33 / height);
  });

  it("ends the camera at its own edge, not at a name plate under it", () => {
    // A camera at x 0–44, y 10–34; under it a name plate (y 34–42), then a still black panel to the frame's
    // bottom. The plate is see-through, with the game moving behind it, or solid and as dark as the person's
    // shirt, which hides the camera's bottom edge. The person runs half a row past the camera, into the plate.
    const width = 160;
    const height = 90;
    for (const plate of ["see-through", "solid"] as const) {
      const pictures = Array.from({ length: 6 }, (_, f) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inCamera = x < 44 && y >= 10 && y < 34;
            const inPerson = ((x - 23 - (f % 2)) / 11) ** 2 + ((y - 30) / 13) ** 2 < 1;
            const game = 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
            const onPlate = plate === "see-through" ? 30 + game * 0.8 : 52;
            const value = inCamera ? (inPerson ? 50 : 170 + x) : x < 44 && y >= 34 ? (y < 42 ? onPlate : 4) : game;
            data.set([value, value, value, 255], (y * width + x) * 4);
          }
        }
        return { data, width, height };
      });
      const found = Array.from({ length: 6 }, () => [person(12 / width, 17 / height, 23 / width, 17.5 / height)]);
      const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
      expect(crop.y).toBeCloseTo(10 / height, 2);
      expect(crop.y + crop.height).toBeLessThanOrEqual(34.5 / height);
      expect(crop.y + crop.height).toBeGreaterThan(33 / height);
    }
  });

  it("finds black bars that stay through the clip, beside a camera that sits over one", () => {
    // Bars 9 rows tall at the top and bottom; the camera at x 0–40, y 2–30 reaches into the top one.
    const width = 160;
    const height = 90;
    const frames = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 40 && y >= 2 && y < 30;
          const inBar = y < 9 || y >= 81;
          const value = inCamera ? 170 : inBar ? 6 : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const camera = { x: 0, y: 2 / height, width: 40 / width, height: 28 / height };
    const picture = pictureArea(frames, camera)!;
    expect(picture.x).toBe(0);
    expect(picture.width).toBe(1);
    expect(picture.y).toBeCloseTo(9 / height, 5);
    expect(picture.y + picture.height).toBeCloseTo(81 / height, 5);
    expect(pictureArea(frames.map((frame) => ({ ...frame, data: frame.data.map(() => 200) })))).toBeNull();
  });

  it("doesn't take a game that's dark for a moment for black bars", () => {
    const width = 160;
    const height = 90;
    const frames = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const value = f === 3 || y > 20 ? 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7) : 4;
          data.set([Math.max(0, value), Math.max(0, value), Math.max(0, value), 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    expect(pictureArea(frames)).toBeNull();
  });

  it("doesn't take a still picture of someone over the camera's spot for a facecam", () => {
    const width = 160;
    const height = 90;
    const film = (live: boolean) =>
      Array.from({ length: 6 }, (_, f) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inCorner = x < 40 && y >= 50;
            // Someone who shifts in their chair, in front of a still room.
            const inPerson = ((x - 19 - (live ? (f % 2) * 3 : 0)) / 9) ** 2 + ((y - 72) / 12) ** 2 < 1;
            const room = 128 + 100 * Math.sin(x * 0.4 + y * 0.3);
            const value = inCorner ? (inPerson ? 40 : room) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
            data.set([value, value, value, 255], (y * width + x) * 4);
          }
        }
        return { data, width, height };
      });
    const found = Array.from({ length: 6 }, () => [person(4 / width, 54 / height, 30 / width, 34 / height)]);
    expect(lookOf(found, { pictures: film(false) }).layout).toBe("fullscreen");
    expect(lookOf(found, { pictures: film(true) }).layout).toBe("split");
  });

  it("keeps a camera whose streamer moves a lot under changing lights, or sits still most of the clip", () => {
    // A camera at x 0–44, y 10–34 over a game that moves.
    const width = 160;
    const height = 90;
    const film = (kind: "lively" | "still") =>
      Array.from({ length: 6 }, (_, f) => {
        const data = new Uint8ClampedArray(width * height * 4);
        const shift = kind === "lively" ? (f % 2) * 2 : f === 0 ? 3 : 0;
        const shade = kind === "lively" ? 40 + (f % 2) * 90 : 50;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inCamera = x < 44 && y >= 10 && y < 34;
            const inPerson = ((x - 23 - shift) / 11) ** 2 + ((y - 30) / 13) ** 2 < 1;
            const value = inCamera ? (inPerson ? shade : 170 + x) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
            data.set([value, value, value, 255], (y * width + x) * 4);
          }
        }
        return { data, width, height };
      });
    const found = Array.from({ length: 6 }, () => [person(12 / width, 17 / height, 23 / width, 17 / height)]);
    for (const kind of ["lively", "still"] as const) {
      const pictures = film(kind);
      expect(lookOf(found, { pictures, edges: steadyEdges(pictures) }).layout).toBe("split");
    }
  });

  it("doesn't take a game's portrait that stays until the screen changes for a facecam", () => {
    // A killer's portrait on a death card for four frames, then a different screen, as a round ends.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const onCard = f < 4 && x >= 120 && x < 136 && y >= 30 && y < 50;
          const value = onCard ? 128 + 100 * Math.sin(x * 0.4 + y * 0.3) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, (_, f) => (f < 4 ? [person(120 / width, 30 / height, 16 / width, 20 / height)] : []));
    expect(lookOf(found, { pictures }).layout).toBe("fullscreen");
  });

  it("doesn't take the hands and gun of a shooter, over a game that keeps moving, for a facecam", () => {
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const value = 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(0.58, 0.58, 0.4, 0.41)]);
    expect(lookOf(found, { pictures, edges: steadyEdges(pictures) }).layout).toBe("fullscreen");
  });

  it("doesn't take a game's small player portrait for a facecam, even over a moving game", () => {
    const frames = Array.from({ length: 6 }, () => [person(0.01, 0.75, 0.06, 0.06)]);
    expect(lookOf(frames).layout).toBe("fullscreen");
  });

  it("goes full screen on the person when the camera is the stream", () => {
    const frames = Array.from({ length: 6 }, (_, i) => [person(0.3 + i * 0.002, 0.1, 0.45, 0.9)]);
    const look = lookOf(frames, { cameraOnly: true });
    expect(look.layout).toBe("fullscreen");
    const crop = look.crops.gameplay!;
    expect(crop.x + crop.width / 2).toBeCloseTo(0.525, 1);
    expect(crop.height).toBe(1);
    // Someone who fills the camera off to one side is still the whole stream.
    expect(lookOf(Array.from({ length: 6 }, () => [person(0.02, 0.15, 0.3, 0.85)]), { cameraOnly: true }).layout).toBe("fullscreen");
  });

  it("splits a reaction stream whose camera sits small in a corner over what it watches", () => {
    const frames = Array.from({ length: 6 }, (_, i) => [person(0.01 + (i % 2) * 0.003, 0.02, 0.15, 0.3), person(0.25 + i * 0.08, 0.35, 0.12, 0.6)]);
    const look = lookOf(frames, { cameraOnly: true });
    expect(look.layout).toBe("split");
    expect(look.crops.facecam!.x + look.crops.facecam!.width).toBeLessThan(0.25);
  });

  it("doesn't take a third-person game's character in the middle for a facecam", () => {
    const frames = Array.from({ length: 6 }, (_, i) => [person(0.3 + (i % 2) * 0.01, 0.05, 0.32, 0.9)]);
    expect(lookOf(frames).layout).toBe("fullscreen");
    expect(lookOf(Array.from({ length: 6 }, () => [person(0.42, 0.4, 0.16, 0.3)])).layout).toBe("fullscreen");
  });

  it("keeps the whole game in view when no one stays put", () => {
    const frames = Array.from({ length: 6 }, (_, i) => [person(0.1 * i, 0.4, 0.06, 0.16)]);
    expect(lookOf(frames).layout).toBe("fullscreen");
    expect(lookOf([[person(0.02, 0.6, 0.18, 0.35, 0.3)], [], []]).layout).toBe("fullscreen");
  });
});

describe("detectorSize", () => {
  it("hands YOLOS a stream frame at 512 on its short side, not scaled up to 1333 across", async () => {
    const { RawImage, YolosFeatureExtractor } = await import("@huggingface/transformers");
    // Xenova/yolos-tiny's preprocessor_config.json.
    const processor = new YolosFeatureExtractor({
      do_normalize: true, do_rescale: true, do_resize: true, resample: 2, rescale_factor: 1 / 255,
      image_mean: [0.485, 0.456, 0.406], image_std: [0.229, 0.224, 0.225], size: { longest_edge: 1333, shortest_edge: 512 },
    });
    processor.size = detectorSize(640, 360);
    const { pixel_values } = await processor(new RawImage(new Uint8ClampedArray(640 * 360 * 4), 640, 360, 4));
    expect(pixel_values.dims).toEqual([1, 3, 512, 911]);
  });
});
