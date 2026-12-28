/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Runs on this device; nothing is uploaded. A facecam is a person who stays in one place, off to a side,
// across a stream's frames: a third-person game keeps its character in the middle, and people in a game move.

import type { Box, Crops } from "@/lib/stream-layouts";
import type { FacecamAnswer, FacecamFrame, FacecamRequest } from "./facecam-worker";

/** As fractions of the frame. */
export type FoundPerson = Box & { score: number };

/** `picture`: the part of the frame inside black bars that stay through the clip, when it has them. */
export type StreamLook = { layout: "split" | "fullscreen"; crops: Crops; picture?: Box };

const FRAMES = 6;
/** People are found on frames this wide; a camera's edges are read off frames up to `SHARP_WIDTH` wide. */
const FOUND_WIDTH = 640;
const SHARP_WIDTH = 1920;
const MIN_SCORE = 0.5;
const SAME_PLACE = 0.5;
const STAYS = 0.6;
/** A facecam's middle sits at least this far from the frame's middle, across. */
const OFF_CENTRE = 0.2;
/** A person narrower than this share of the frame is a game's portrait or icon: no one runs a camera that small. */
const MIN_WIDTH = 0.075;
const PADDING = 0.12;
/** The detector's box runs a few pixels past a person a camera cuts off; this much is left out at their foot. */
const CUT_OFF = 0.01;
/** A pixel is a black bar's when its brightness (0–255) stays at or under this in every frame. */
const BAR_DARK = 24;
/** A row or column is bar when this share of it is. */
const BAR_SHARE = 0.97;
/** Darkness past this share of the frame, on a side, is a dark game rather than a bar. */
const MAX_BAR = 0.2;
/** A pixel whose colour step (0–255) holds at least this much in every frame is on an edge. */
const EDGE_STEP = 10;
/** The same at the stream's own size, where video noise isn't averaged away. */
const SHARP_STEP = 12;
/** A frame drawn round a camera is at most this thick, as a share of the camera's shorter side; `CAMERA_ROOM` in post-builder keeps the gameplay that far off. */
const MOST_FRAME = 0.06;
/** The frames people are found on put a camera's side at most this many of the stream's pixels off. */
const SIDE_SLACK = 8;
/** Kept inside the picture's edge, in the stream's pixels: video smears a frame's colour a pixel or two into it. */
const SOFT_EDGE = 2;
/** A line is a camera's border when at least this share of it is edge: a head's outline covers only part. */
const MIN_BORDER = 0.5;
/** The picture's own edge counts as this much border, for cameras flush in a corner. */
const FRAME_BORDER = 0.75;
/** At the stream's size a camera's hard edge, and each line of a frame drawn round it, holds along this share of a side; a line in its room seldom does. */
const SURE_BORDER = 0.75;
/** How far past the person a camera's border is looked for, and how far into them, as shares of their size. */
const REACH_OUT = 0.8;
const REACH_IN = 0.25;
/** Further to the sides: people sit to one side of a wide camera. */
const REACH_ASIDE = 1.2;
/** A camera cuts its person off at its bottom edge, so it looks only this far below them: past it is an overlay's edge. */
const REACH_BELOW = 0.15;
/** The frame's edge counts as a border this far from the person, as a share of their size, when the room stays still out to it. */
const FRAME_REACH = 2;
/** How far a camera's edge blurs into the game around it when the frame is scaled down, as a share of the person's size. */
const BLUR = 0.06;
/** A pixel has changed between two frames when its brightness (0–255) moves by more than this. */
const CHANGE_STEP = 16;
/** A line across a camera's room has at most this share of moving pixels; one across a game, at least `MOVING_LINE`. */
const STILL_LINE = 0.1;
const MOVING_LINE = 0.5;
/** Change is measured on the middle of a person's box: its edges take in whatever is around them. */
const CHANGE_INSET = 0.2;
/** A live camera changes at least this share of a person in some frame; a picture, a game's portrait or icon never does. */
const MIN_CHANGING = 0.02;
/**
 * A gun in a player's hands changes more than this, drawn over a game that keeps moving behind it. A lively
 * streamer under changing lights does too, so past it a person counts only inside a camera's steady border.
 */
const MAX_CHANGING = 0.5;
/** Sides of a camera's steady border that sit inside the picture: one in a corner shows two. */
const MIN_FRAMED_SIDES = 2;
/** In those, a person shorter than this share of the frame is a camera laid over what the stream watches. */
const MAX_OVERLAY_HEIGHT = 0.5;
/** Twitch and Kick categories where the camera is the stream. */
const CAMERA_CATEGORIES = new Set(["just chatting", "irl", "talk shows & podcasts", "music", "asmr", "art", "makers & crafting", "food & drink", "travel & outdoors", "pools, hot tubs, and beaches", "fitness & health", "beauty & body art"]);

/** Without a facecam the game fills the post, centred on the crosshair. */
const noFacecam = (): StreamLook => ({ layout: "fullscreen", crops: {} });

export const cameraIsTheStream = (category: string) => CAMERA_CATEGORIES.has(category.trim().toLowerCase());

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function overlap(a: Box, b: Box): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (width <= 0 || height <= 0) return 0;
  const shared = width * height;
  return shared / (a.width * a.height + b.width * b.height - shared);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** How far apart pixels `a` and `b` of `data` are in colour: their widest gap in red, green or blue. */
const colourStep = (data: Uint8ClampedArray, a: number, b: number) =>
  Math.max(Math.abs(data[a * 4]! - data[b * 4]!), Math.abs(data[a * 4 + 1]! - data[b * 4 + 1]!), Math.abs(data[a * 4 + 2]! - data[b * 4 + 2]!));

type Seen = FoundPerson & { frame: number };

/** The person who stays in one place the most frames, with where they were each time. */
function steadiest(frames: FoundPerson[][], keep: (person: FoundPerson) => boolean): Seen[] {
  const seen = frames.map((people, frame) => people.filter((person) => person.score >= MIN_SCORE && keep(person)).map((person) => ({ ...person, frame })));
  let best: { score: number; matches: Seen[] } | null = null;
  for (const people of seen) {
    for (const person of people) {
      const matches = seen.flatMap((others) => {
        let match: Seen | null = null;
        for (const other of others) if (overlap(person, other) >= SAME_PLACE && (!match || overlap(person, other) > overlap(person, match))) match = other;
        return match ? [match] : [];
      });
      if (!best || matches.length > best.matches.length || (matches.length === best.matches.length && person.score > best.score)) best = { score: person.score, matches };
    }
  }
  return best && frames.length >= 3 && best.matches.length >= Math.ceil(frames.length * STAYS) ? best.matches : [];
}

const middleOf = (matches: FoundPerson[]): Box => ({
  x: median(matches.map((m) => m.x)),
  y: median(matches.map((m) => m.y)),
  width: median(matches.map((m) => m.width)),
  height: median(matches.map((m) => m.height)),
});

/**
 * Per pixel, how sharp its step in colour from the pixel above (`rows`) and to its left (`columns`) stays
 * in every frame: the second weakest, so one frame where both sides match doesn't hide it. A game moves
 * and its edges drop out; the border of a camera laid over it stays, and a coloured one can be as bright
 * as what's beside it. `moving` marks the pixels that change between most neighbouring frames, as a game
 * does and a camera's room doesn't.
 */
export type SteadyEdges = { width: number; height: number; rows: Float32Array; columns: Float32Array; moving: Uint8Array };

export function steadyEdges(frames: FacecamFrame[]): SteadyEdges | null {
  const first = frames[0];
  if (!first || frames.length < 3 || frames.some((frame) => frame.width !== first.width || frame.height !== first.height)) return null;
  const { width, height } = first;
  const size = width * height;
  const rows = [new Float32Array(size).fill(Infinity), new Float32Array(size).fill(Infinity)] as const;
  const columns = [new Float32Array(size).fill(Infinity), new Float32Array(size).fill(Infinity)] as const;
  const keep = ([weakest, next]: readonly [Float32Array, Float32Array], i: number, value: number) => {
    if (value < weakest[i]!) {
      next[i] = weakest[i]!;
      weakest[i] = value;
    } else if (value < next[i]!) next[i] = value;
  };
  let luma = new Float32Array(size);
  let before = new Float32Array(size);
  const changes = new Uint8Array(size);
  frames.forEach(({ data }, f) => {
    [luma, before] = [before, luma];
    for (let i = 0; i < size; i++) luma[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
    for (let i = 0; i < size; i++) {
      if (i >= width) keep(rows, i, colourStep(data, i, i - width));
      if (i % width) keep(columns, i, colourStep(data, i, i - 1));
      if (f && Math.abs(luma[i]! - before[i]!) > CHANGE_STEP) changes[i]!++;
    }
  });
  for (const map of [rows[1], columns[1]]) for (let i = 0; i < size; i++) if (map[i] === Infinity) map[i] = 0;
  const pairs = frames.length - 1;
  const moving = changes.map((count) => (count * 2 >= pairs ? 1 : 0));
  return { width, height, rows: rows[1], columns: columns[1], moving };
}

type Sides = Record<"left" | "top" | "right" | "bottom", number | null>;

/**
 * The steadiest straight edge near each side of `person`, as a share of the frame: the border of the camera they sit in.
 * Null where none is clear. The camera is the still room around them, so a border past moving game is no border, and
 * the frame's edge counts, up to `FRAME_REACH`, when the room stays still all the way to it.
 */
function borderOf(person: Box, edges: SteadyEdges): Sides {
  const { width, height, rows, columns, moving } = edges;
  const px = (share: number, size: number) => Math.round(clamp(share, 0, 1) * size);
  // Lines are measured along the person's middle, which lies inside the camera however wide it is.
  const x0 = px(person.x + person.width * 0.15, width);
  const x1 = Math.max(x0 + 1, px(person.x + person.width * 0.85, width));
  const y0 = px(person.y + person.height * 0.15, height);
  const y1 = Math.max(y0 + 1, px(person.y + person.height * 0.85, height));
  const rowScore = (from: number, to: number) => (y: number) => {
    if (y <= 0 || y >= height) return FRAME_BORDER;
    let on = 0;
    for (let x = from; x < to; x++) if (rows[y * width + x]! >= EDGE_STEP) on++;
    return on / (to - from);
  };
  const columnScore = (from: number, to: number) => (x: number) => {
    if (x <= 0 || x >= width) return FRAME_BORDER;
    let on = 0;
    for (let y = from; y < to; y++) if (columns[y * width + x]! >= EDGE_STEP) on++;
    return on / (to - from);
  };
  const rowMoving = (y: number) => {
    let on = 0;
    for (let x = x0; x < x1; x++) on += moving[y * width + x]!;
    return on / (x1 - x0);
  };
  const columnMoving = (x: number) => {
    let on = 0;
    for (let y = y0; y < y1; y++) on += moving[y * width + x]!;
    return on / (y1 - y0);
  };
  /** Walking out from pixel line `start`: the first line of game past the still room, or the frame's edge when the room reaches it. */
  const roomEnd = (lineMoving: (at: number) => number, start: number, step: 1 | -1, size: number): { game: number | null; edge: boolean } => {
    let still = false;
    for (let at = start; at >= 0 && at < size; at += step) {
      const share = lineMoving(at);
      if (share >= MOVING_LINE && still) return { game: at, edge: false };
      if (share <= STILL_LINE) still = true;
    }
    return { game: null, edge: still };
  };
  /**
   * Edge `at` lies between pixel lines `at - 1` and `at`. `outward` is -1 for the left and top. The frame's edge counts
   * up to `frameReach` away, as a share of the frame. Of the lines `score` makes a border, the one `rank` puts first.
   */
  const strongest = (score: (at: number) => number, lineMoving: (at: number) => number, near: number, from: number, to: number, outward: 1 | -1, size: number, extent: number, frameReach: number, rank = score) => {
    const room = roomEnd(lineMoving, outward < 0 ? Math.floor(near * size) - 1 : Math.ceil(near * size), outward, size);
    let low = Math.max(0, Math.round(from * size));
    let high = Math.min(size, Math.round(to * size));
    if (room.game !== null) {
      const blur = Math.max(2, Math.round(extent * BLUR * size));
      if (outward < 0) low = Math.max(low, room.game + 1 - blur);
      else high = Math.min(high, room.game + blur);
    }
    const candidates = Array.from({ length: Math.max(0, high - low + 1) }, (_, i) => low + i);
    const frameEdge = outward < 0 ? 0 : 1;
    if (room.edge && Math.abs(frameEdge - near) <= frameReach) candidates.push(frameEdge * size);
    let best: number | null = null;
    let first = 0;
    for (const at of candidates) {
      if (score(at) <= MIN_BORDER) continue;
      const value = rank(at);
      if (value > first) {
        first = value;
        best = at;
      }
    }
    return best === null ? null : best / size;
  };
  const right = person.x + person.width;
  const bottom = person.y + person.height;
  const alongPerson = rowScore(x0, x1);
  const topBy = (reachIn: number, rank?: (at: number) => number) =>
    strongest(alongPerson, rowMoving, person.y, person.y - person.height * REACH_OUT, person.y + person.height * reachIn, -1, height, person.height, person.height * FRAME_REACH, rank);
  const head = topBy(REACH_IN);
  const foot = strongest(alongPerson, rowMoving, bottom, bottom - person.height * REACH_IN, bottom + person.height * REACH_BELOW, 1, height, person.height, person.height * REACH_BELOW);
  // A camera's side runs its full height; a shelf or door in the room beside the person doesn't.
  const from = head === null ? y0 : px(head, height);
  const sideScore = columnScore(from, foot === null ? y1 : Math.max(from + 1, px(foot, height)));
  const left = strongest(sideScore, columnMoving, person.x, person.x - person.width * REACH_ASIDE, person.x + person.width * REACH_IN, -1, width, person.width, person.width * FRAME_REACH);
  const end = strongest(sideScore, columnMoving, right, right - person.width * REACH_IN, right + person.width * REACH_ASIDE, 1, width, person.width, person.width * FRAME_REACH);
  // Its top runs its full width too, where a shelf or a lamp over the person's head stops short, so there both count. Not at the bottom: bars and badges sit over its corners.
  const across = left === null ? x0 : px(left, width);
  const alongTop = rowScore(across, end === null ? x1 : Math.max(across + 1, px(end, width)));
  const both = (at: number) => alongPerson(at) + alongTop(at);
  // A line through the person's head is a shelf behind them, unless there is none over it.
  return { left, top: topBy(BLUR, both) ?? topBy(REACH_IN, both), right: end, bottom: foot };
}

/** Each side of `padded` moved to the camera's border around `person`; a side with no clear edge stays where it was. */
export function cameraAround(person: Box, padded: Box, edges: SteadyEdges): Box {
  const sides = borderOf(person, edges);
  const or = (side: number | null, fallback: number, size: number) => side ?? Math.round(fallback * size) / size;
  const left = or(sides.left, padded.x, edges.width);
  const top = or(sides.top, padded.y, edges.height);
  const end = or(sides.right, padded.x + padded.width, edges.width);
  const foot = or(sides.bottom, padded.y + padded.height, edges.height);
  return { x: left, y: top, width: end - left, height: foot - top };
}

/**
 * The camera's own picture around `camera`, read off `frames` at the stream's own size. A frame drawn round a
 * camera has an outer edge and an inner one, too close to tell apart on the frames people are found on, so
 * each side moves to the innermost sure line within a frame's thickness of it. A side with no line stays.
 */
export function pictureInside(camera: Box, frames: FacecamFrame[]): Box {
  const first = frames[0];
  if (!first || frames.length < 3 || frames.some((frame) => frame.width !== first.width || frame.height !== first.height)) return camera;
  const { width, height } = first;
  const left = Math.round(camera.x * width);
  const top = Math.round(camera.y * height);
  const right = Math.round((camera.x + camera.width) * width);
  const bottom = Math.round((camera.y + camera.height) * height);
  const reach = Math.max(SIDE_SLACK, Math.round(Math.min(right - left, bottom - top) * MOST_FRAME));
  if (right - left <= 4 * reach || bottom - top <= 4 * reach) return camera;
  /** Whether the step in colour between pixel lines `at - 1` and `at` holds, `along` the line, in all frames but one. */
  const holds = (across: boolean, at: number, along: number) => {
    const here = across ? at * width + along : along * width + at;
    const there = here - (across ? width : 1);
    let weakest = Infinity;
    let next = Infinity;
    for (const { data } of frames) {
      const step = colourStep(data, here, there);
      if (step < weakest) [weakest, next] = [step, weakest];
      else if (step < next) next = step;
    }
    return next >= SHARP_STEP;
  };
  type Line = { at: number; share: number };
  /** How much of the line at `at` holds, measured clear of the camera's corners. */
  const shareOf = (across: boolean, at: number) => {
    const from = (across ? left : top) + reach;
    const to = (across ? right : bottom) - reach;
    let on = 0;
    for (let along = from; along < to; along++) if (holds(across, at, along)) on++;
    return on / (to - from);
  };
  /** The lines near the side at `near`, innermost first, from `reach` inside it to the slack outside: further out is the far edge of a bar or a thick frame. */
  const linesBy = (across: boolean, near: number, outward: 1 | -1, size: number) => {
    const found: Line[] = [];
    for (let at = near - outward * reach; at !== near + outward * (SIDE_SLACK + 1); at += outward) {
      if (at < 1 || at > size - 1) continue;
      const share = shareOf(across, at);
      if (share >= MIN_BORDER) found.push({ at, share });
    }
    return found;
  };
  /** The line a side sits on: the innermost sure one, which is the inside of a frame when one is drawn, else the strongest. */
  const sideOn = (found: Line[]) => found.find((line) => line.share >= SURE_BORDER) ?? found.reduce<Line | null>((best, line) => (line.share > (best?.share ?? 0) ? line : best), null);
  const tops = linesBy(true, top, -1, height);
  const feet = linesBy(true, bottom, 1, height);
  // The frame's own edge shows no line to follow.
  const borders = [...(top > 0 ? [tops] : []), ...(bottom < height ? [feet] : [])];
  /**
   * A camera's top and bottom borders end at its corners, so a side with no sure line of its own, drawn on a shelf's
   * edge or a lamp's glow in the room, moves out to where they stop, or to the first sure line on the way: a bar
   * under a camera can run on past its corner. A stretch of border is twice the slack long.
   */
  const side = (near: number, outward: 1 | -1) => {
    const own = sideOn(linesBy(false, near, outward, width));
    if (!borders.length || borders.some((rows) => !rows.length) || (own && own.share >= SURE_BORDER)) return own?.at ?? null;
    const stretch = 2 * SIDE_SLACK;
    const runs = (rows: Line[], from: number) => {
      let on = 0;
      for (let x = from; x < from + stretch; x++) if (rows.some((row) => holds(true, row.at, x))) on++;
      return on >= stretch * MIN_BORDER;
    };
    let far = near;
    while (far > 0 && far < width) {
      const from = clamp(outward < 0 ? far - stretch : far, 0, width - stretch);
      if (!borders.every((rows) => runs(rows, from))) break;
      far += outward;
      if (far > 0 && far < width && shareOf(false, far) >= SURE_BORDER) break;
    }
    if (far === near) return own?.at ?? null;
    if (far <= 0 || far >= width) return far;
    return sideOn(linesBy(false, far, outward, width))?.at ?? far;
  };
  const start = side(left, -1);
  const end = side(right, 1);
  const head = sideOn(tops);
  const foot = sideOn(feet);
  // The frame's own edge has no frame's colour smeared into it.
  const x = start === null ? camera.x : start === 0 ? 0 : (start + SOFT_EDGE) / width;
  const y = head === null ? camera.y : (head.at + SOFT_EDGE) / height;
  const far = end === null ? camera.x + camera.width : end === width ? 1 : (end - SOFT_EDGE) / width;
  const low = foot === null ? camera.y + camera.height : (foot.at - SOFT_EDGE) / height;
  return { x, y, width: far - x, height: low - y };
}

/** Whether a steady border runs around `person` inside the picture, away from its edges, as a camera laid over a game has. */
const framed = (person: Box, edges: SteadyEdges) =>
  Object.values(borderOf(person, edges)).filter((side) => side !== null && side > 0 && side < 1).length >= MIN_FRAMED_SIDES;

/**
 * The share of the middle of `box` that changes between frame `at` and the frame next to it that
 * changes it least: a picture that stays put shows no change beside at least one of its neighbours,
 * even when the next frame is a different screen.
 */
function changingShare(pictures: FacecamFrame[], at: number, box: Box): number {
  const first = pictures[0];
  if (!first || pictures.length < 2 || pictures.some((picture) => picture.width !== first.width || picture.height !== first.height)) return 1;
  const { width, height } = first;
  const x0 = clamp(Math.floor((box.x + box.width * CHANGE_INSET) * width), 0, width);
  const x1 = clamp(Math.ceil((box.x + box.width * (1 - CHANGE_INSET)) * width), x0, width);
  const y0 = clamp(Math.floor((box.y + box.height * CHANGE_INSET) * height), 0, height);
  const y1 = clamp(Math.ceil((box.y + box.height * (1 - CHANGE_INSET)) * height), y0, height);
  const area = (x1 - x0) * (y1 - y0);
  if (!area) return 1;
  const luma = (data: Uint8ClampedArray, i: number) => 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  const here = pictures[at]!.data;
  const shares = [at - 1, at + 1].flatMap((other) => {
    const there = pictures[other]?.data;
    if (!there) return [];
    let changed = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4;
        if (Math.abs(luma(here, i) - luma(there, i)) > CHANGE_STEP) changed++;
      }
    }
    return [changed / area];
  });
  return Math.min(...shares);
}

/** The part of the frame inside black bars (letterbox or pillarbox) that stay in every frame, or null without any. `cover` and a frame round it are left out: a camera may sit over a bar. */
export function pictureArea(frames: FacecamFrame[], cover?: Box): Box | null {
  const first = frames[0];
  if (!first || frames.some((frame) => frame.width !== first.width || frame.height !== first.height)) return null;
  const { width, height } = first;
  const brightest = new Float32Array(width * height);
  for (const { data } of frames) {
    for (let i = 0; i < brightest.length; i++) brightest[i] = Math.max(brightest[i]!, 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!);
  }
  // The extra pixel is the one a frame's edge blurs into at this size.
  const reach = cover ? MOST_FRAME * Math.min(cover.width * width, cover.height * height) + 1 : 0;
  const covered = (x: number, y: number) =>
    !!cover && x >= cover.x * width - reach && x < (cover.x + cover.width) * width + reach && y >= cover.y * height - reach && y < (cover.y + cover.height) * height + reach;
  const isBar = (pixels: [number, number][]) => {
    let seen = 0;
    let dark = 0;
    for (const [x, y] of pixels) {
      if (covered(x, y)) continue;
      seen++;
      if (brightest[y * width + x]! <= BAR_DARK) dark++;
    }
    return seen > 0 && dark >= seen * BAR_SHARE;
  };
  const row = (y: number, x0 = 0, x1 = width) => Array.from({ length: x1 - x0 }, (_, i): [number, number] => [x0 + i, y]);
  const column = (x: number, y0: number, y1: number) => Array.from({ length: y1 - y0 }, (_, i): [number, number] => [x, y0 + i]);
  const most = (size: number) => Math.floor(size * MAX_BAR);
  let top = 0;
  while (top < most(height) && isBar(row(top))) top++;
  let bottom = 0;
  while (bottom < most(height) && isBar(row(height - 1 - bottom))) bottom++;
  let left = 0;
  while (left < most(width) && isBar(column(left, top, height - bottom))) left++;
  let right = 0;
  while (right < most(width) && isBar(column(width - 1 - right, top, height - bottom))) right++;
  if (!top && !bottom && !left && !right) return null;
  return { x: left / width, y: top / height, width: (width - left - right) / width, height: (height - top - bottom) / height };
}

/**
 * The layout and crops a stream's frames call for, from the people found on each (on a 16:9 source).
 * `sharp` are the same frames at the stream's own size, for a camera's edges to the pixel.
 */
export function lookOf(
  frames: FoundPerson[][],
  { cameraOnly = false, edges = null, pictures = null, sharp = null }: { cameraOnly?: boolean; edges?: SteadyEdges | null; pictures?: FacecamFrame[] | null; sharp?: FacecamFrame[] | null } = {},
): StreamLook {
  const facecam = (person: FoundPerson) =>
    person.width >= MIN_WIDTH && Math.abs(person.x + person.width / 2 - 0.5) >= OFF_CENTRE && (!cameraOnly || person.height < MAX_OVERLAY_HEIGHT);
  // Judged across the clip: someone who sits still for a few frames, or moves a lot for a few, is still on camera.
  const live = (track: Seen[]) => {
    if (!pictures) return true;
    const shares = track.map((person) => changingShare(pictures, person.frame, person));
    if (Math.max(...shares) < MIN_CHANGING) return false;
    return shares.filter((share) => share <= MAX_CHANGING).length >= Math.ceil(frames.length * STAYS) || (!!edges && framed(middleOf(track), edges));
  };
  const track = steadiest(frames, facecam);
  const matches = track.length && live(track) ? track : [];
  if (cameraOnly && !matches.length) {
    const person = steadiest(frames, () => true);
    const centre = person.length ? (() => { const box = middleOf(person); return box.x + box.width / 2; })() : 0.5;
    // The 9:16 crop, as tall as the frame, centred on the person.
    const width = (9 / 16) * (9 / 16);
    return { layout: "fullscreen", crops: { gameplay: { x: clamp(centre - width / 2, 0, 1 - width), y: 0, width, height: 1 } } };
  }
  const withPicture = (look: StreamLook, camera?: Box): StreamLook => {
    const picture = pictures && pictureArea(pictures, camera);
    return picture ? { ...look, picture } : look;
  };
  if (!matches.length) return withPicture(noFacecam());
  const box = middleOf(matches);
  const padX = box.width * PADDING;
  const padY = box.height * PADDING;
  const x = clamp(box.x - padX, 0, 1);
  const y = clamp(box.y - padY, 0, 1);
  // No margin below: a camera cuts its person off at its bottom edge, so one there would be game.
  const padded = { x, y, width: Math.min(1 - x, box.width + 2 * padX), height: Math.min(1, box.y + box.height - CUT_OFF) - y };
  const camera = edges ? cameraAround(box, padded, edges) : padded;
  const shown = sharp ? pictureInside(camera, sharp) : camera;
  // Black bars are looked for clear of both: the picture can reach past the camera first drawn.
  const x0 = Math.min(camera.x, shown.x);
  const y0 = Math.min(camera.y, shown.y);
  const both = { x: x0, y: y0, width: Math.max(camera.x + camera.width, shown.x + shown.width) - x0, height: Math.max(camera.y + camera.height, shown.y + shown.height) - y0 };
  return withPicture({ layout: "split", crops: { facecam: shown } }, both);
}

/**
 * YOLOS's input size: 512 on the short side, as it was trained. transformers.js scales a frame up until
 * its long side reaches 1333, which on a 16:9 frame is about four times the work for no better finds.
 */
export const detectorSize = (width: number, height: number) => ({ shortest_edge: 512, longest_edge: Math.ceil((512 * Math.max(width, height)) / Math.min(width, height)) });

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { resolve(people: FoundPerson[][]): void; reject(error: Error): void }>();

/** The people in each frame, found in a worker so the page keeps moving. */
function detect(frames: FacecamFrame[]): Promise<FoundPerson[][]> {
  if (!worker) {
    worker = new Worker(new URL("./facecam-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<FacecamAnswer>) => {
      const pending = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      if (!pending) return;
      if (event.data.error || !event.data.people) pending.reject(new Error(event.data.error ?? "The facecam couldn't be looked for."));
      else pending.resolve(event.data.people);
    };
    worker.onerror = (event) => {
      for (const pending of waiting.values()) pending.reject(new Error(event.message || "The facecam couldn't be looked for."));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++asked;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    // Copied, not transferred: the frames are read again here once the people come back.
    worker!.postMessage({ id, frames } satisfies FacecamRequest);
  });
}

/** Loads the detector ahead of the first clip's frames, so it is ready by the time they are. */
export function warmFacecamFinder() {
  void detect([]).catch(() => {});
}

/** Looks at frames between `from` and `to` seconds of `video`, a file or its address, and says how to lay out the clip. */
export async function findStreamLook(
  video: Blob | string,
  from: number,
  to: number,
  { category = "", signal }: { category?: string; signal?: AbortSignal } = {},
): Promise<StreamLook> {
  const { ALL_FORMATS, BlobSource, CanvasSink, Input, UrlSource } = await import("mediabunny");
  // An address is read by range: the few frames looked at, not the whole video.
  const input = new Input({ formats: ALL_FORMATS, source: typeof video === "string" ? new UrlSource(video) : new BlobSource(video) });
  const frames: FacecamFrame[] = [];
  const sharp: FacecamFrame[] = [];
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return noFacecam();
    const width = Math.min(SHARP_WIDTH, track.displayWidth);
    const height = Math.round((width * track.displayHeight) / track.displayWidth);
    const sink = new CanvasSink(track, { width, height, fit: "fill", poolSize: 1 });
    const small = smallCanvas(Math.min(FOUND_WIDTH, width), width, height);
    const times = Array.from({ length: FRAMES }, (_, i) => from + ((to - from) * (i + 0.5)) / FRAMES);
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      if (!wrapped) continue;
      const canvas = wrapped.canvas as HTMLCanvasElement | OffscreenCanvas;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      sharp.push({ data: image.data, width: image.width, height: image.height });
      small.ctx.drawImage(canvas, 0, 0, small.width, small.height);
      const shrunk = small.ctx.getImageData(0, 0, small.width, small.height);
      frames.push({ data: shrunk.data, width: shrunk.width, height: shrunk.height });
    }
  } finally {
    input.dispose();
  }
  if (!frames.length) return noFacecam();
  return lookOf(await detect(frames), { cameraOnly: cameraIsTheStream(category), edges: steadyEdges(frames), pictures: frames, sharp });
}

/** The same for `pictures` of a stream already here, all one size. */
export async function findLookIn(pictures: ImageBitmap[], category = ""): Promise<StreamLook> {
  const first = pictures[0];
  if (!first) return noFacecam();
  const read = (width: number) => {
    const { ctx, height } = smallCanvas(width, first.width, first.height);
    return pictures.map((picture): FacecamFrame => {
      ctx.drawImage(picture, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height);
    });
  };
  const frames = read(Math.min(FOUND_WIDTH, first.width));
  return lookOf(await detect(frames), { cameraOnly: cameraIsTheStream(category), edges: steadyEdges(frames), pictures: frames, sharp: read(Math.min(SHARP_WIDTH, first.width)) });
}

/** A canvas `width` wide, shaped like a frame of `fullWidth` by `fullHeight`, to draw frames down onto. */
function smallCanvas(width: number, fullWidth: number, fullHeight: number) {
  const height = Math.round((width * fullHeight) / fullWidth);
  const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  return { ctx, width, height };
}

/** Frames a second of `file`'s picture, or null when it can't be read. */
export async function frameRateOf(file: Blob): Promise<number | null> {
  const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    return (await track?.computePacketStats(120))?.averagePacketRate ?? null;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}
