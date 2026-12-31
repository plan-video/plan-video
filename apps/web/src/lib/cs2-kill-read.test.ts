/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import {
  createCs2Tracker, gatherCs2Kills, placeCs2Kills, prepareCs2Art, readCs2Kill, readCs2Rows, sameName, whoIsCs2,
  type Cs2Sighting, type Cs2Track,
} from "./cs2-kill-read";
import type { FrameSource, Rgba } from "./kill-read";

const WIDTH = 1080;
const HEIGHT = 486;
const RIGHT = 1064;
const TALL = 30;
const PITCH = 34;

const GROUND = [150, 140, 125];
const PANEL = [25, 22, 22];
const OUTLINE = [190, 20, 25];
const DEATH = [135, 20, 28];
const WHITE = [245, 245, 245];

type Frame = Rgba & { data: Uint8ClampedArray };

function blank([r, g, b]: readonly number[] = GROUND): Frame {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  new Uint32Array(data.buffer).fill((255 << 24) | (b! << 16) | (g! << 8) | r!);
  return { data, width: WIDTH, height: HEIGHT };
}

function fill(frame: Frame, x0: number, y0: number, x1: number, y1: number, color: readonly number[], alpha = 1) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) frame.data[(y * WIDTH + x) * 4 + c] = color[c]! * alpha + frame.data[(y * WIDTH + x) * 4 + c]! * (1 - alpha);
  }
}

/** An entry with its killer's name, a gun, and a victim whose name's strokes are at `victim`. */
function entry(frame: Frame, top: number, victim: number[], options: { left?: number; kind?: "mine" | "death" | "other"; outline?: readonly number[]; alpha?: number } = {}) {
  const { left = 700, kind = "mine", outline = OUTLINE, alpha = 1 } = options;
  const bottom = top + TALL;
  if (kind === "mine") fill(frame, left, top, RIGHT, bottom, outline, alpha);
  const edge = kind === "mine" ? 2 : 0;
  fill(frame, left + edge, top + edge, RIGHT - edge, bottom - edge, kind === "death" ? DEATH : PANEL, alpha);
  for (const x of [12, 30, 44, 70, 84]) fill(frame, left + x, top + 10, left + x + 8, top + 20, WHITE, alpha);
  fill(frame, left + 130, top + 8, left + 200, top + 15, WHITE, alpha);
  for (const x of victim) fill(frame, RIGHT - 110 + x, top + 10, RIGHT - 110 + x + 8, top + 20, WHITE, alpha);
}

const ANN = [0, 24, 70];
const BOB = [12, 40, 54, 84];

describe("readCs2Rows", () => {
  it("finds your kills and your death, and no one else's", () => {
    const frame = blank();
    entry(frame, 72, ANN);
    entry(frame, 72 + PITCH, ANN, { kind: "other" });
    entry(frame, 72 + 2 * PITCH, BOB, { kind: "death", left: 640 });

    expect(readCs2Rows(frame, 1).map(({ left, top, death }) => ({ left: Math.round(left / 10) * 10, top, death }))).toEqual([
      { left: 700, top: 72, death: false },
      { left: 640, top: 72 + 2 * PITCH, death: true },
    ]);
  });

  it("finds entries whose outlines run together in the gap between them", () => {
    const frame = blank();
    for (let n = 0; n < 3; n++) entry(frame, 72 + n * PITCH, ANN, { outline: [160, 95, 92] });
    for (let n = 0; n < 2; n++) fill(frame, 700, 72 + n * PITCH + TALL, RIGHT, 72 + (n + 1) * PITCH, [180, 121, 118]);

    expect(readCs2Rows(frame, 1).map(({ top }) => top)).toEqual([72, 72 + PITCH, 72 + 2 * PITCH]);
  });

  it("leaves out others' entries when the screen glows red", () => {
    const frame = blank([200, 60, 55]);
    entry(frame, 72, ANN, { kind: "other" });
    entry(frame, 72 + PITCH, BOB, { kind: "other" });

    expect(readCs2Rows(frame, 1).filter(({ death }) => !death)).toEqual([]);
  });
});

/** Follows the feed `draw` paints on each frame, ten to a second. */
function follow(count: number, draw: (frame: Frame, index: number) => void): Cs2Track[] {
  const tracker = createCs2Tracker();
  for (let index = 0; index < count; index++) {
    const frame = blank();
    draw(frame, index);
    tracker.see(index / 10, frame, readCs2Rows(frame, 1), 1);
  }
  return tracker.tracks();
}

const spans = (tracks: Cs2Track[]) => tracks.map(({ first, last }) => [first, last]);

describe("createCs2Tracker", () => {
  it("tells kills with one gun apart as the ones above them leave", () => {
    const tracks = follow(40, (frame, index) => {
      const feed = [
        { from: 0, to: 20, victim: ANN },
        { from: 5, to: 30, victim: BOB },
        { from: 10, to: 40, victim: ANN },
      ].filter(({ from, to }) => index >= from && index < to);
      feed.forEach(({ victim }, slot) => entry(frame, 72 + slot * PITCH, victim));
    });

    expect(spans(tracks)).toEqual([[0, 1.9], [0.5, 2.9], [1, 3.9]]);
  });

  it("follows the entries under a red line of the scene that comes and goes", () => {
    const tracks = follow(20, (frame, index) => {
      if (index === 10) entry(frame, 24, ANN, { left: 860 });
      entry(frame, 72, ANN);
      entry(frame, 72 + PITCH, BOB);
    });

    expect(spans(tracks).filter(([first, last]) => last! > first!)).toEqual([[0, 1.9], [0, 1.9]]);
  });

  it("holds on to an entry whose outline is lost for longer than a flash", () => {
    const tracks = follow(40, (frame, index) => entry(frame, 72, ANN, { outline: index > 5 && index < 30 ? PANEL : OUTLINE }));

    expect(spans(tracks)).toEqual([[0, 3.9]]);
  });

  it("isn't fooled by the feed a flashbang leaves on the screen", () => {
    const tracks = follow(30, (frame, index) => {
      if (index < 10) entry(frame, 72, ANN, { kind: "other" });
      entry(frame, index < 10 ? 72 + PITCH : 72, BOB, { left: 640 });
      // What was on the screen, fading.
      if (index >= 10 && index < 20) entry(frame, 72 + PITCH, BOB, { left: 640, alpha: 0.8 });
    });

    expect(tracks).toHaveLength(1);
  });

  it("keeps an entry through a line of the scene that makes it look wider", () => {
    const tracks = follow(20, (frame, index) => {
      if (index >= 15 && index < 18) entry(frame, 72, [], { left: 600 });
      entry(frame, 72, ANN, { outline: index >= 15 && index < 18 ? PANEL : OUTLINE });
      if (index >= 15 && index < 18) for (const y of [72, 100]) fill(frame, 600, y, RIGHT, y + 2, OUTLINE);
    });

    expect(spans(tracks)).toEqual([[0, 1.9]]);
  });

  it("takes the whole of an entry it first found part of", () => {
    const tracks = follow(20, (frame, index) => {
      entry(frame, 72, ANN, { left: 640 });
      if (index < 3) fill(frame, 640, 60, 800, 110, GROUND);
    });

    expect(tracks.map(({ row }) => Math.round(row.left / 10) * 10)).toEqual([640]);
  });
});

describe("readCs2Kill", () => {
  it("reads the gun and the marks after it", () => {
    const size = 64;
    /** White where `on`, on clear. */
    const shape = (width: number, on: (x: number, y: number) => boolean): Rgba => {
      const data = new Uint8ClampedArray(width * size * 4);
      for (let y = 0; y < size; y++) for (let x = 0; x < width; x++) data.set([255, 255, 255, on(x, y) ? 255 : 0], (y * width + x) * 4);
      return { data, width, height: size };
    };
    const rifle = shape(192, (x, y) => (y > 20 && y < 32) || (x > 60 && x < 80 && y >= 32 && y < 56));
    const pistol = shape(96, (x, y) => (y > 14 && y < 30) || (x > 60 && x < 84 && y >= 30));
    const headshot = shape(64, (x, y) => (x - 32) ** 2 + (y - 32) ** 2 < 24 ** 2 && !(y > 28 && y < 36));
    const smoke = shape(64, (x, y) => y > 30 && y < 52 && (x >> 3) % 2 === 0);
    const art = prepareCs2Art({ weapons: [{ id: "rifle", picture: rifle }, { id: "pistol", picture: pistol }], marks: [{ id: "headshot", picture: headshot }, { id: "smoke", picture: smoke }] }, { alphabet: [], layers: [] });

    const width = 420;
    const picture = { data: new Uint8ClampedArray(width * 40 * 4), width, height: 40 };
    for (let at = 0; at < picture.data.length; at += 4) picture.data.set([...PANEL, 255], at);
    /** Half the size of the picture it is drawn from. */
    const draw = (from: Rgba, left: number) => {
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < from.width / 2; x++) if (from.data[(y * 2 * from.width + x * 2) * 4 + 3]) picture.data.set([...WHITE, 255], ((y + 4) * width + left + x) * 4);
      }
    };
    draw(pistol, 130);
    draw(headshot, 184);

    expect(readCs2Kill(picture, art, 1)).toMatchObject({ weapon: "pistol", extras: ["headshot"] });
  });
});

/** An entry as read, up from `time` for two seconds. */
function sighting(time: number, killer: string, victim: string, more: { assister?: string; red?: boolean; outlined?: boolean; weapon?: string } = {}): Cs2Sighting {
  const name = (text: string) => ({ text, sure: 0.9 });
  const { assister, red = false, outlined = !red, weapon = "ak47" } = more;
  return {
    time,
    last: time + 2,
    times: Array.from({ length: 21 }, (_, i) => time + i / 10),
    row: { left: 700, right: RIGHT, top: 72, bottom: 102, death: red },
    look: new Float32Array(320),
    red,
    outlined,
    kill: { weapon, extras: [], flashAssist: false, side: "t", scores: { weapon: 1 }, names: { killer: [0, 1], assister: null, victim: [2, 3] }, stretch: 1 },
    names: { killer: name(killer), assister: assister ? name(assister) : null, victim: name(victim) },
  };
}

describe("gatherCs2Kills", () => {
  const told = (sightings: Cs2Sighting[]) => gatherCs2Kills(sightings).map(({ sighting: { names }, death }) => (death ? `died to ${names.killer.text}` : `killed ${names.victim.text}`));

  it("keeps your kills and your death, not your assists or others' kills on a red screen", () => {
    expect(
      told([
        sighting(1, "Kubala5", "Ceylon", { assister: "fotaldoss" }),
        sighting(5, "fotaldoss", "ayer1el", { assister: "Kubala5" }),
        sighting(9, "Kubala5", "sn666"),
        sighting(20, "krazy", "fotaldoss", { red: true }),
        sighting(20, "krazy", "Kubala5", { red: true }),
      ]),
    ).toEqual(["killed Ceylon", "killed sn666", "died to krazy"]);
  });

  it("counts an entry lost for a moment once, and two up together twice", () => {
    expect(told([sighting(1, "tried", "seberya"), sighting(6.2, "tried", "seberye")])).toEqual(["killed seberya"]);
    // An alert over the victim's name.
    expect(told([sighting(1, "tried", "seberya"), sighting(4, "tried", "")])).toEqual(["killed seberya"]);
    expect(told([sighting(1, "tried", "Orange"), sighting(1.5, "tried", "Orange")])).toEqual(["killed Orange", "killed Orange"]);
  });

  it("counts a kill on the same player again, next round", () => {
    expect(told([sighting(1, "tried", "Orange"), sighting(60, "tried", "Orange")])).toHaveLength(2);
  });
});

describe("whoIsCs2", () => {
  it("is you on both ends of the feed, spelled as read most often", () => {
    expect(whoIsCs2([sighting(1, "tried", "a1"), sighting(5, "trled", "b2"), sighting(9, "krazy", "tried", { red: true })])).toBe("tried");
  });
});

describe("sameName", () => {
  it("allows for letters a low bitrate mixes up, not for another name", () => {
    expect(sameName("B1k1n1Bottom", "BlklnlBott0m")).toBe(true);
    expect(sameName("Green", "Orange")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});

describe("placeCs2Kills", () => {
  /** A 60 frames a second video, in which an entry fades in from `arrives`. */
  const video = (arrives: number): FrameSource => ({
    unit: 1,
    frameRate: 60,
    duration: 20,
    async *frames(times) {
      for (const time of times) {
        const frame = blank();
        const alpha = Math.min(1, (time - arrives + 1 / 60 + 1e-6) * 10);
        if (alpha > 0) entry(frame, 72, ANN, { alpha });
        yield { time, frame };
      }
    },
  });
  const place = async (start: number, end: number, arrives: number, caught: number) => {
    const [track] = follow(5, (frame) => entry(frame, 72, ANN));
    const found = { ...sighting(caught, "tried", "Ann"), row: track!.arrived, look: track!.settled };
    return (await placeCs2Kills(video(arrives), { start, end, from: start - 1, to: end + 1.5, sightings: [found] })).map(({ time }) => time);
  };

  it("puts a kill on the frame it starts to show, not the one it was caught on", async () => {
    const [time] = await place(3, 9, 5, 5.3);
    expect(Math.abs(time! - 5)).toBeLessThan(0.05);
  });

  it("gives a kill on a cut to one clip, when a video is cut in pieces", async () => {
    expect(await place(3, 5, 5, 5.3)).toEqual([]);
    expect(await place(5, 7, 5, 5.3)).toHaveLength(1);
  });
});
