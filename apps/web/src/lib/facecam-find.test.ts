/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { detectorSize, lookOf, pictureArea, pictureInside, steadyEdges, type FoundPerson } from "./facecam-find";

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

  it("finds the far side of a wide camera whose person sits to one side of it, past a fridge's edge", () => {
    // A camera at x 90–154, y 10–54; the person sits at its right, and a fridge stands most of the way down its left side.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x >= 90 && x < 154 && y >= 10 && y < 54;
          const inPerson = ((x - 137 - (f % 2)) / 13) ** 2 + ((y - 50) / 24) ** 2 < 1;
          const room = x < 104 && y < 41 ? 90 : 170 + x * 0.3;
          const value = inCamera ? (inPerson ? 50 : room) : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const found = Array.from({ length: 6 }, () => [person(122 / width, 26 / height, 30 / width, 28 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.x).toBeCloseTo(90 / width, 2);
    expect(crop.x + crop.width).toBeCloseTo(154 / width, 2);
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

  it("takes the top border that runs the camera's whole width, not a shelf's line over the person's head", () => {
    // A camera at x 0–60, 44 rows tall, flush with the frame's top or 10 rows down where the game washes a little
    // of its border out in two frames. A shelf 5 rows down crosses the person and stops short of both sides.
    const width = 160;
    const height = 90;
    for (const top of [0, 10]) {
      const pictures = Array.from({ length: 6 }, (_, f) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inCamera = x < 60 && y >= top && y < top + 44;
            const inPerson = ((x - 34 - (f % 2)) / 11) ** 2 + ((y - top - 44) / 32) ** 2 < 1;
            const onShelf = x >= 18 && x < 44 && y >= top + 5 && y < top + 7;
            const game = f < 2 && y === top - 1 && x >= 26 && x < 29 ? 170 + x : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
            const value = inCamera ? (inPerson ? 50 : onShelf ? 90 : 170 + x) : game;
            data.set([value, value, value, 255], (y * width + x) * 4);
          }
        }
        return { data, width, height };
      });
      const found = Array.from({ length: 6 }, () => [person(22 / width, (top + 12) / height, 24 / width, 32 / height)]);
      const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
      expect(crop.y).toBeCloseTo(top / height, 2);
      expect(crop.x + crop.width).toBeCloseTo(60 / width, 2);
    }
  });

  it("takes a faint top border over the person's head before a shelf's line through it", () => {
    // A camera at x 0–60, y 10–54 whose top border the game washes out along a good part in two frames. A shelf
    // runs the room's whole width 5 rows under the top of the person's head, hidden only behind the head itself.
    const width = 160;
    const height = 90;
    const pictures = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x < 60 && y >= 10 && y < 54;
          const inPerson = ((x - 34 - (f % 2)) / 11) ** 2 + ((y - 54) / 32) ** 2 < 1;
          const onShelf = y >= 27 && y < 29;
          const game = f < 2 && y === 9 && x < 26 ? 170 + x : 128 + 100 * Math.sin(x * 0.21 + y * 0.13 + f * 1.7);
          const value = inCamera ? (inPerson ? 50 : onShelf ? 90 : 170 + x) : game;
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    // The detector's box takes in the shoulders, so the shelf shows inside it on both sides of the head.
    const found = Array.from({ length: 6 }, () => [person(14 / width, 22 / height, 40 / width, 32 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures) }).crops.facecam!;
    expect(crop.y).toBeCloseTo(10 / height, 2);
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
    // Within a row, which the stream's own size settles: the strip that matches the camera has an edge of its own a row up.
    expect(crop.y).toBeGreaterThanOrEqual(39 / height);
    expect(crop.y).toBeLessThanOrEqual(40 / height);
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

  it("crops to the picture inside a frame drawn round the camera, on every side, whatever colour the frame turns", () => {
    // At the stream's size a camera at x 12–132, y 30–102 with a frame 3 px thick, so its picture is x 15–129,
    // y 33–99. The frame changes colour: as bright as the room in two frames, as bright as the game in the rest.
    const width = 480;
    const height = 270;
    const sharp = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      const frame = f < 2 ? [255, 170, 230] : [150, 110, 255];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x >= 12 && x < 132 && y >= 30 && y < 102;
          const inPicture = x >= 15 && x < 129 && y >= 33 && y < 99;
          const inPerson = ((x - 72 - (f % 2) * 6) / 20) ** 2 + ((y - 90) / 40) ** 2 < 1;
          const room = 200 + (x % 7);
          const game = 128 + 60 * Math.sin(x * 0.07 + y * 0.043 + f * 1.7);
          const pixel = inPicture ? (inPerson ? [50, 50, 50] : [room, room, room]) : inCamera ? frame : [game, game, game];
          data.set([...pixel, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    // The frames people are found on are a third the size, each pixel the mean of nine.
    const pictures = sharp.map((frame) => {
      const data = new Uint8ClampedArray((width / 3) * (height / 3) * 4);
      for (let y = 0; y < height / 3; y++) {
        for (let x = 0; x < width / 3; x++) {
          for (let c = 0; c < 4; c++) {
            let sum = 0;
            for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) sum += frame.data[((y * 3 + dy) * width + x * 3 + dx) * 4 + c]!;
            data[(y * (width / 3) + x) * 4 + c] = sum / 9;
          }
        }
      }
      return { data, width: width / 3, height: height / 3 };
    });
    const found = Array.from({ length: 6 }, () => [person(42 / width, 50 / height, 60 / width, 52 / height)]);
    const crop = lookOf(found, { edges: steadyEdges(pictures), pictures, sharp }).crops.facecam!;
    // Inside the frame, and within a few pixels of the picture's own edge.
    expect(crop.x * width).toBeGreaterThanOrEqual(15);
    expect(crop.x * width).toBeLessThanOrEqual(18);
    expect(crop.y * height).toBeGreaterThanOrEqual(33);
    expect(crop.y * height).toBeLessThanOrEqual(36);
    expect((crop.x + crop.width) * width).toBeLessThanOrEqual(129);
    expect((crop.x + crop.width) * width).toBeGreaterThanOrEqual(126);
    expect((crop.y + crop.height) * height).toBeLessThanOrEqual(99);
    expect((crop.y + crop.height) * height).toBeGreaterThanOrEqual(96);
  });

  it("keeps a camera without a frame to its own edges at the stream's size", () => {
    // A camera at x 12–132, y 30–102 straight over the game, with a door's edge down the room 5 px in from its left.
    const width = 480;
    const height = 270;
    const sharp = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inCamera = x >= 12 && x < 132 && y >= 30 && y < 102;
          const inPerson = ((x - 72 - (f % 2) * 3) / 30) ** 2 + ((y - 90) / 40) ** 2 < 1;
          const room = x < 17 ? 120 : 200 + (x % 7);
          const value = inCamera ? (inPerson ? 50 : room) : 128 + 60 * Math.sin(x * 0.07 + y * 0.043 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const camera = { x: 12 / width, y: 30 / height, width: 120 / width, height: 72 / height };
    const crop = pictureInside(camera, sharp);
    // The door costs a few pixels of room, never more than a frame is thick; the other sides stay put.
    expect(crop.x * width).toBeGreaterThanOrEqual(12);
    expect(crop.x * width).toBeLessThanOrEqual(12 + 0.06 * 72 + 8);
    expect(crop.y * height).toBeGreaterThanOrEqual(30);
    expect(crop.y * height).toBeLessThanOrEqual(32);
    expect((crop.x + crop.width) * width).toBeLessThanOrEqual(132);
    expect((crop.x + crop.width) * width).toBeGreaterThanOrEqual(130);
    expect((crop.y + crop.height) * height).toBeLessThanOrEqual(102);
    expect((crop.y + crop.height) * height).toBeGreaterThanOrEqual(100);
  });

  it("widens a camera cut at a shelf's edge to where its top and bottom borders end, never past a hard edge", () => {
    // The camera is drawn at x 80–200, 72 px tall from `top`, its left side on a line that is there only part of the way down.
    const width = 480;
    const height = 270;
    const stream = (left: number, panel: boolean, top = 30, bar = false) =>
      Array.from({ length: 6 }, (_, f) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inCamera = x >= left && x < 200 && y >= top && y < top + 72;
            const inPerson = ((x - 140 - (f % 2) * 3) / 30) ** 2 + ((y - top - 60) / 40) ** 2 < 1;
            const onShelf = !panel && x >= 60 && x < 80 && y >= top + 4 && y < top + 43;
            const room = panel && x < 80 ? 90 : onShelf ? 120 : 200 + (x % 7);
            const inBar = bar && x < 200 && y >= top + 72 && y < top + 84;
            const value = inCamera ? (inPerson ? 50 : room) : inBar ? 20 : 128 + 60 * Math.sin(x * 0.07 + y * 0.043 + f * 1.7);
            data.set([value, value, value, 255], (y * width + x) * 4);
          }
        }
        return { data, width, height };
      });
    const drawn = { x: 80 / width, y: 30 / height, width: 120 / width, height: 72 / height };
    // The room runs on past a shelf to the camera's real left side, 12 px in or at the frame's edge.
    for (const left of [12, 0]) {
      const crop = pictureInside(drawn, stream(left, false));
      expect(crop.x * width).toBeGreaterThanOrEqual(left);
      expect(crop.x * width).toBeLessThanOrEqual(left + 2);
      expect((crop.x + crop.width) * width).toBeGreaterThanOrEqual(198);
      expect((crop.x + crop.width) * width).toBeLessThanOrEqual(200);
      expect(crop.y * height).toBeLessThanOrEqual(32);
      expect((crop.y + crop.height) * height).toBeGreaterThanOrEqual(100);
    }
    // A still panel as tall as the camera sits beside it: their borders run on, but the camera's side is a hard line.
    const beside = pictureInside(drawn, stream(12, true));
    expect(beside.x * width).toBeGreaterThanOrEqual(80);
    expect(beside.x * width).toBeLessThanOrEqual(82);
    // Flush with the frame's top there is only a bottom border to follow, and a bar under it that runs on past its corner.
    for (const bar of [false, true]) {
      const flush = pictureInside({ ...drawn, y: 0 }, stream(12, false, 0, bar));
      expect(flush.x * width).toBeGreaterThanOrEqual(12);
      expect(flush.x * width).toBeLessThanOrEqual(14);
    }
  });

  it("doesn't stretch a camera down to the far edge of a dark bar under it", () => {
    // A camera at x 60–360, y 30–230 whose dark desk runs into a bar just as dark, 11 px tall, under it.
    const width = 480;
    const height = 270;
    const sharp = Array.from({ length: 6 }, (_, f) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const across = x >= 60 && x < 360;
          const room = y >= 200 ? 44 : 200 + (x % 7);
          const value = across && y >= 30 && y < 230 ? room : across && y >= 230 && y < 241 ? 40 : 128 + 60 * Math.sin(x * 0.07 + y * 0.043 + f * 1.7);
          data.set([value, value, value, 255], (y * width + x) * 4);
        }
      }
      return { data, width, height };
    });
    const crop = pictureInside({ x: 60 / width, y: 30 / height, width: 300 / width, height: 200 / height }, sharp);
    expect((crop.y + crop.height) * height).toBeLessThanOrEqual(230);
    expect((crop.y + crop.height) * height).toBeGreaterThanOrEqual(228);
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
    // A frame drawn round the camera, bright where it crosses the bar, is left out with it.
    const framed = frames.map((frame) => {
      const data = frame.data.slice();
      for (let y = 1; y < 31; y++) for (let x = 0; x < 41; x++) if (x === 40 || y === 1 || y === 30) data.set([255, 170, 230, 255], (y * width + x) * 4);
      return { ...frame, data };
    });
    expect(pictureArea(framed, camera)).toEqual(picture);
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
