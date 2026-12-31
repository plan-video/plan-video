/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads CS2's own killfeed out of video frames. Yours are the entries it marks: a red outline round a dark panel for
// a kill, a panel filled red for your death. Lengths are in pixels of a 1080-tall frame, which `unit` scales.

import { readCs2Names, shownName, type Cs2Letters, type Cs2Name } from "./cs2-name-read";
import { correlation, matchShape, resample, sampleTimes, scanWindow, shapeTemplate, STEP, type FrameSource, type Rgba, type ShapeTemplate } from "./kill-read";

/** An entry of yours: its panel's edges, in the frame's pixels. */
export type Cs2Row = { left: number; right: number; top: number; bottom: number; death: boolean };

/** How tall an entry can be: the game's HUD size goes from small to large. */
const LEAST_TALL = 21;
const MOST_TALL = 48;

/** How red an outline is at the least, seen through a low bitrate, and how much redder than the scene. */
const LINE = 28;
const APART = 10;

/** `red` is how red it is on average. */
type Edge = { y: number; left: number; right: number; filled: number; red: number };

const redness = (data: ArrayLike<number>, at: number) => data[at]! - Math.max(data[at + 1]!, data[at + 2]!);

/** The long runs of `hot` along line `y`, over gaps up to `gap` where words or a gun reach the edge. */
function runs(hot: Uint8Array, red: Int16Array, width: number, y: number, gap: number, least: number, into: Edge[]) {
  let left = -1;
  let last = -1;
  let filled = 0;
  let sum = 0;
  const close = () => {
    if (left >= 0 && last + 1 - left >= least && filled >= 0.7 * (last + 1 - left)) into.push({ y, left, right: last + 1, filled, red: sum / filled });
  };
  for (let x = 0; x < width; x++) {
    if (!hot[y * width + x]) continue;
    if (left < 0 || x - last - 1 > gap) {
      close();
      left = x;
      filled = 0;
      sum = 0;
    }
    last = x;
    filled++;
    sum += red[y * width + x]!;
  }
  close();
}

/** Entries whose top edge is in `tops` and bottom edge in `bottoms`, the fullest first, none over another. */
function pairs(tops: Edge[], bottoms: Edge[], unit: number, death: boolean, sided: (row: Cs2Row) => number): (Cs2Row & { score: number })[] {
  const found: (Cs2Row & { score: number; red: number })[] = [];
  const near = 6 * unit;
  for (const top of tops) {
    for (const bottom of bottoms) {
      const tall = bottom.y + 1 - top.y;
      if (tall < LEAST_TALL * unit || tall > MOST_TALL * unit) continue;
      if (Math.abs(top.left - bottom.left) > near || Math.abs(top.right - bottom.right) > near) continue;
      const row = { left: Math.min(top.left, bottom.left), right: Math.max(top.right, bottom.right), top: top.y, bottom: bottom.y + 1, death };
      if (row.right - row.left < 4 * tall) continue;
      const sides = sided(row);
      if (sides < 0.5) continue;
      found.push({ ...row, score: (top.filled + bottom.filled) / (2 * (row.right - row.left)) + sides, red: top.red + bottom.red });
    }
  }
  // The outline itself is redder than what it stains.
  found.sort((a, b) => b.score - a.score + 0.001 * (b.red - a.red));
  const kept: (Cs2Row & { score: number; red: number })[] = [];
  for (const row of found) if (!kept.some((other) => row.top < other.bottom - 2 * unit && other.top < row.bottom - 2 * unit)) kept.push(row);
  return kept;
}

/** Your entries in a crop of a frame's top right, top to bottom. */
export function readCs2Rows(frame: Rgba, unit: number): Cs2Row[] {
  const { data, width, height } = frame;
  const red = new Int16Array(width * height);
  for (let i = 0, at = 0; i < red.length; i++, at += 4) red[i] = redness(data, at);

  const inside = Math.max(3, Math.round(4 * unit));
  const out = Math.max(2, Math.round(2.5 * unit));
  const least = 4 * LEAST_TALL * unit;
  // A pistol's picture is as tall as the panel and breaks its top edge.
  const gap = 50 * unit;

  // A kill's outline: red, with the dark panel just inside it, and redder than outside it: as you die the whole
  // screen glows red, round every entry.
  const lineTop = new Uint8Array(width * height);
  const lineBottom = new Uint8Array(width * height);
  // A death's panel: red inside its edge, something else outside it.
  const fillTop = new Uint8Array(width * height);
  const fillBottom = new Uint8Array(width * height);
  const luma = (at: number) => data[at]! + data[at + 1]! + data[at + 2]!;
  // Low on bitrate, the few pixels between two entries take on the red of both their outlines.
  const between = Math.round(8 * unit);
  /** Whether line `y`, `way` out of an entry's edge at `i`, is another entry's edge or inside. */
  const neighbour = (i: number, y: number, way: number) => {
    const inner = i + way * (between + inside) * width;
    return y + way * (between + inside) >= 0 && y + way * (between + inside) < height && red[inner]! < LINE && luma(inner * 4) < 330;
  };
  const filled = (i: number) => red[i]! >= 26 && data[i * 4 + 1]! < 130 && data[i * 4]! < 235;
  const differs = (a: number, b: number) =>
    Math.abs(data[a * 4]! - data[b * 4]!) + Math.abs(data[a * 4 + 1]! - data[b * 4 + 1]!) + Math.abs(data[a * 4 + 2]! - data[b * 4 + 2]!) >= 26;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (red[i]! >= LINE) {
        const below = i + inside * width;
        const above = i - inside * width;
        const drop = y + inside < height ? red[i]! - red[below]! : 0;
        const rise = y - inside >= 0 ? red[i]! - red[above]! : 0;
        // The next entry's own outline is only 4px further.
        if (drop >= 0.6 * LINE && (y < out || red[i]! - red[i - out * width]! >= APART || neighbour(i, y, -1)) && luma(below * 4) < 330) lineTop[i] = 1;
        if (rise >= 0.6 * LINE && (y + out >= height || red[i]! - red[i + out * width]! >= APART || neighbour(i, y, 1)) && luma(above * 4) < 330) lineBottom[i] = 1;
      }
      if (filled(i)) {
        if (y >= out && y + out < height && filled(i + out * width) && differs(i, i - out * width)) fillTop[i] = 1;
        if (y >= out && y + out < height && filled(i - out * width) && differs(i, i + out * width)) fillBottom[i] = 1;
      }
    }
  }
  const collect = (hot: Uint8Array) => {
    const edges: Edge[] = [];
    for (let y = 0; y < height; y++) runs(hot, red, width, y, gap, least, edges);
    return edges;
  };

  /** The share of an entry's two ends that show its outline. */
  const outlined = (row: Cs2Row) => {
    let both = 0;
    let count = 0;
    const reach = Math.max(2, Math.round(3 * unit));
    for (let y = row.top + inside; y < row.bottom - inside; y++) {
      for (const [from, step] of [[row.left - reach, 1], [row.right - 1 + reach, -1]] as const) {
        count++;
        let peak = -255;
        for (let k = 0; k <= 2 * reach; k++) {
          const x = from + k * step;
          if (x >= 0 && x < width) peak = Math.max(peak, red[y * width + x]!);
        }
        const x = from + (2 * reach + inside) * step;
        const beyond = from - reach * step;
        const apart = beyond < 0 || beyond >= width || peak - red[y * width + beyond]! >= APART;
        if (x >= 0 && x < width && apart && peak >= LINE && peak - red[y * width + x]! >= LINE / 2) both++;
      }
    }
    return count ? both / count : 0;
  };
  /** The share of a death's margins, where no words reach, that is filled red. */
  const filledIn = (row: Cs2Row) => {
    let on = 0;
    let count = 0;
    const margin = Math.max(2, Math.round((row.bottom - row.top) * 0.14));
    for (let k = 1; k <= margin; k++) {
      for (const y of [row.top + k, row.bottom - 1 - k]) {
        for (let x = row.left + 4; x < row.right - 4; x += 2) {
          count++;
          if (filled(y * width + x)) on++;
        }
      }
    }
    return count ? on / count : 0;
  };

  const kills = pairs(collect(lineTop), collect(lineBottom), unit, false, outlined);
  const deaths = pairs(collect(fillTop), collect(fillBottom), unit, true, filledIn).filter(
    (row) => row.score >= 1.6 && !kills.some((kill) => row.top < kill.bottom && kill.top < row.bottom),
  );
  return [...kills, ...deaths].map(({ left, right, top, bottom, death }) => ({ left, right, top, bottom, death })).sort((a, b) => a.top - b.top);
}

/** An entry's height once cut out. */
const TALL = 40;

/** One entry followed from frame to frame, and the average of its sightings: the scene behind it blurs away, the words and pictures on it sharpen. */
export type Cs2Track = {
  first: number;
  last: number;
  times: number[];
  /** How often it was found outlined, and how often filled red. */
  kills: number;
  deaths: number;
  row: Cs2Row;
  arrived: Cs2Row;
  /** Where it stood until it last moved up, and when it did. */
  moved?: { row: Cs2Row; time: number };
  look: Float32Array;
  /** Its look once faded in. */
  settled: Float32Array;
  /** The sightings added up, `MARGIN` past the first one's edges all round, and where the entry's own edges lay in them. */
  sum: Float32Array;
  added: number;
  width: number;
  height: number;
  edges: { left: number; right: number; top: number; bottom: number };
};

const MARGIN = 4;

const LOOK_W = 64;
const LOOK_H = 5;

/** How bright the entry is, coarsely, away from its edges: its words and pictures, whatever shows through the panel. */
function lookOf(frame: Rgba, row: Cs2Row): Float32Array {
  const tall = row.bottom - row.top;
  const small = resample(frame, row.left + 0.2 * tall, row.top + 0.2 * tall, row.right - row.left - 0.4 * tall, 0.6 * tall, LOOK_W * 2, LOOK_H * 2);
  const out = new Float32Array(LOOK_W * LOOK_H);
  for (let y = 0; y < LOOK_H * 2; y++) {
    for (let x = 0; x < LOOK_W * 2; x++) {
      const at = (y * LOOK_W * 2 + x) * 4;
      out[(y >> 1) * LOOK_W + (x >> 1)]! += Math.max(small.data[at]!, small.data[at + 1]!, small.data[at + 2]!);
    }
  }
  return out;
}

/** Longest a flash can hide the feed with its entries still up. */
const HIDDEN = 1.5;
/** Longest a flash leaves the feed as it was on the screen. */
const GHOST = 3;
const ALIKE = 0.6;
/** An entry looks this much like itself a moment before, found or not. */
const STILL = 0.85;
/** By this sighting an entry has faded in. */
const SETTLED = 4;
/** What a new row above one that isn't costs: entries come in at the bottom. */
const OUT_OF_ORDER = 0.1;

/** How alike two looks are, the victim's end counting twice: the rest is the same for all your kills with one gun. */
function alike(a: Float32Array, b: Float32Array): number {
  const end = (look: Float32Array) => look.filter((_, i) => i % LOOK_W >= 0.75 * LOOK_W);
  return (correlation(a, b) + correlation(end(a), end(b))) / 2;
}

/** Which of `tracks` each of `rows` is, both top to bottom, in that order; -1 where it's new. `fit` is 0 where they can't be one. */
function inOrder(rows: number, tracks: number, fit: (row: number, track: number) => number): number[] {
  type Best = { score: number; picks: number[]; matched: boolean };
  // best[t]: the rows so far, from the bottom up, matched among the tracks from `t` down.
  let best: Best[] = Array.from({ length: tracks + 1 }, () => ({ score: 0, picks: [], matched: false }));
  for (let r = rows - 1; r >= 0; r--) {
    const next: Best[] = [];
    for (let t = tracks; t >= 0; t--) {
      const passed = best[t]!;
      let top: Best = { score: passed.score - (passed.matched ? OUT_OF_ORDER : 0), picks: [-1, ...passed.picks], matched: passed.matched };
      if (t < tracks) {
        if (next[t + 1]!.score > top.score) top = next[t + 1]!;
        const fits = fit(r, t);
        const below = best[t + 1]!;
        if (fits > ALIKE && below.score + fits - ALIKE > top.score) top = { score: below.score + fits - ALIKE, picks: [t, ...below.picks], matched: true };
      }
      next[t] = top;
    }
    best = next;
  }
  return best[0]!.picks;
}

export function createCs2Tracker() {
  /** As they stand in the feed, top to bottom. */
  const tracks: Cs2Track[] = [];
  /** Two found in one place at once: one is only part of the other, or a line of the scene. */
  const rivals: [Cs2Track, Cs2Track][] = [];
  const found = (track: Cs2Track) => track.kills + track.deaths;
  return {
    see(time: number, frame: Rgba, rows: Cs2Row[], unit: number) {
      const open = tracks.filter((track) => time - track.last <= HIDDEN);
      const looks = rows.map((row) => lookOf(frame, row));
      const picks = inOrder(rows.length, open.length, (r, t) => {
        const row = rows[r]!;
        const track = open[t]!;
        if (Math.abs(track.row.left - row.left) > 6 * unit || Math.abs(track.row.right - row.right) > 6 * unit) return 0;
        // The stack only moves up.
        if (row.top > track.row.top + 6 * unit) return 0;
        return alike(track.look, looks[r]!) - 0.001 * Math.abs(row.top - track.row.top) - 0.1 * (time - track.last);
      });

      const update = (track: Cs2Track, row: Cs2Row, look: Float32Array, same: number) => {
        if (row.top < track.row.top - 6 * unit) track.moved = { row: track.row, time };
        track.last = time;
        track.times.push(time);
        track.row = row;
        track.look = look;
        if (track.times.length <= SETTLED) track.settled = look;
        // Half faded, or half under something else, it would only smudge the average.
        if (same >= STILL) add(track, frame, row);
      };

      const moves = new Set([0]);
      const over = (a: Cs2Row, b: Cs2Row) => a.top < b.bottom - 2 * unit && b.top < a.bottom - 2 * unit;
      rows.forEach((row, r) => {
        const track = open[picks[r]!];
        if (!track) return;
        moves.add(row.top - track.row.top);
        update(track, row, looks[r]!, correlation(track.look, looks[r]!));
      });

      // An entry whose outline is lost against the scene, or in the bitrate, is still where it was or has moved up with the rest.
      for (const track of open) {
        if (track.last === time) continue;
        let still: { row: Cs2Row; look: Float32Array; same: number } | undefined;
        for (const move of moves) {
          const row = { ...track.row, top: track.row.top + move, bottom: track.row.bottom + move };
          if (open.some((other) => other.last === time && over(row, other.row))) continue;
          const look = lookOf(frame, row);
          const same = alike(track.look, look);
          if (same >= (still?.same ?? STILL)) still = { row, look, same };
        }
        if (still) update(track, still.row, still.look, still.same);
      }

      // From the bottom, so a new entry goes in above the one below it.
      let below: Cs2Track | undefined;
      for (let r = rows.length - 1; r >= 0; r--) {
        const row = rows[r]!;
        let track = open[picks[r]!];
        if (!track) {
          const look = looks[r]!;
          // What a flashbang leaves on the screen of an entry that has since moved up.
          const ghost = open.some(
            (other) =>
              other.moved &&
              time - other.moved.time <= GHOST &&
              over(row, other.moved.row) &&
              Math.abs(other.moved.row.left - row.left) <= 4 * unit &&
              Math.abs(other.moved.row.right - row.right) <= 4 * unit &&
              alike(other.look, look) > ALIKE,
          );
          if (ghost) continue;
          const under = tracks.filter((other) => other.last === time && over(row, other.row));
          const width = row.right - row.left + 2 * MARGIN;
          const height = row.bottom - row.top + 2 * MARGIN;
          const edges = { left: 0, right: 0, top: 0, bottom: 0 };
          track = { first: time, last: time, times: [], kills: 0, deaths: 0, row, arrived: row, look, settled: look, sum: new Float32Array(width * height * 3), added: 0, width, height, edges };
          tracks.splice(below ? tracks.indexOf(below) : tracks.length, 0, track);
          update(track, row, look, 1);
          for (const other of under) rivals.push([other, track]);
        }
        if (row.death) track.deaths++;
        else track.kills++;
        below = track;
      }
    },
    tracks(): Cs2Track[] {
      const lost = new Set<Cs2Track>();
      for (const [a, b] of rivals) {
        const [less, more] = found(a) < found(b) ? [a, b] : [b, a];
        if (less.first >= more.first - 1 && less.last <= more.last + 1) lost.add(less);
      }
      return tracks.filter((track) => !lost.has(track));
    },
  };
}

/** Adds a sighting where it lies closest to the ones before: an edge read a pixel off would blur the words. */
function add(track: Cs2Track, frame: Rgba, row: Cs2Row) {
  const { sum, width, height, added, edges } = track;
  const NEAR = added ? 2 : 0;
  let at = { x: row.left - MARGIN, y: row.top - MARGIN, off: Infinity };
  for (let y = row.top - MARGIN - NEAR; y <= row.top - MARGIN + NEAR; y++) {
    for (let x = row.left - MARGIN - NEAR; x <= row.left - MARGIN + NEAR; x++) {
      let off = 0;
      let count = 0;
      for (let j = 0; j < height; j += 2) {
        if (y + j < 0 || y + j >= frame.height) continue;
        for (let i = j & 2 ? 1 : 0; i < width; i += 2) {
          if (x + i < 0 || x + i >= frame.width) continue;
          off += Math.abs(frame.data[((y + j) * frame.width + x + i) * 4 + 1]! - (added ? sum[(j * width + i) * 3 + 1]! / added : 0));
          count++;
        }
      }
      if (count && off / count < at.off) at = { x, y, off: off / count };
    }
  }
  for (let j = 0; j < height; j++) {
    const y = Math.max(0, Math.min(frame.height - 1, at.y + j));
    for (let i = 0; i < width; i++) {
      const from = (y * frame.width + Math.max(0, Math.min(frame.width - 1, at.x + i))) * 4;
      for (let c = 0; c < 3; c++) sum[(j * width + i) * 3 + c]! += frame.data[from + c]!;
    }
  }
  edges.left += row.left - at.x;
  edges.right += row.right - at.x;
  edges.top += row.top - at.y;
  edges.bottom += row.bottom - at.y;
  track.added++;
}

export function pictureOf(track: Cs2Track): Rgba {
  const { sum, added, width, height, edges } = track;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, at = 0; i < sum.length; i += 3, at += 4) {
    for (let c = 0; c < 3; c++) data[at + c] = sum[i + c]! / added;
    data[at + 3] = 255;
  }
  const wide = (edges.right - edges.left) / added;
  const tall = (edges.bottom - edges.top) / added;
  return stretched({ data, width, height }, edges.left / added, edges.top / added, wide, tall, Math.round((wide * TALL) / tall), TALL);
}

/** Part of `source` at another size, blended between its pixels: the words are small enough for a repeated pixel to change a letter. */
function stretched(source: Rgba, left: number, top: number, wide: number, tall: number, width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(source.height - 1.001, top + ((y + 0.5) * tall) / height - 0.5));
    const y0 = Math.floor(sy);
    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, Math.min(source.width - 1.001, left + ((x + 0.5) * wide) / width - 0.5));
      const x0 = Math.floor(sx);
      const at = (y0 * source.width + x0) * 4;
      const under = at + source.width * 4;
      for (let c = 0; c < 4; c++) {
        const upper = source.data[at + c]! + (source.data[at + 4 + c]! - source.data[at + c]!) * (sx - x0);
        const lower = source.data[under + c]! + (source.data[under + 4 + c]! - source.data[under + c]!) * (sx - x0);
        data[(y * width + x) * 4 + c] = upper + (lower - upper) * (sy - y0);
      }
    }
  }
  return { data, width, height };
}

/** The game's pictures, white on clear, at any size a few times the feed's. */
export type Cs2Art = { weapons: { id: string; picture: Rgba }[]; marks: { id: string; picture: Rgba }[] };

export type Cs2Reading = {
  weapon: string;
  /** Marks between the weapon and the victim, before the weapon, and before the killer, by id. */
  extras: string[];
  flashAssist: boolean;
  /** The killer's side, by the colour of the name. */
  side: "ct" | "t";
  scores: { weapon: number };
  /** Where each name is written across the picture. */
  names: { killer: [number, number]; assister: [number, number] | null; victim: [number, number] };
  /** How much wider than drawn the game's picture is, as for a 4:3 game filling a 16:9 screen. */
  stretch: number;
};

/** A weapon's or mark's height on an entry `TALL` high. */
const ICON = 32;
/** 16:9 as it is, then 16:10, 4:3 and 5:4 filling a 16:9 screen, and what lies between them. */
const STRETCHES = [1, 1.06, 1.11, 1.18, 1.25, 1.33, 1.42];
/** Below this no weapon was found, so it isn't an entry; with an outline that stays up it is one, whatever a stream has over the weapon. */
const SURE_WEAPON = 0.8;
const COVERED_WEAPON = 0.65;
const STAYS = 20;
const SURE_MARK = 0.6;
/** Clear space matched either side of a picture, so a silenced pistol isn't taken for the shorter one it starts with. */
const CLEAR = 0.2;

export type Cs2Prepared = { letters: Cs2Letters; weapons: { id: string; picture: Rgba }[]; marks: Map<string, Rgba>; cut: Map<string, ShapeTemplate> };

/** The "+" between the killer and whoever helped, on a canvas as tall as the pictures. */
function plusSign(): Rgba {
  const width = 44;
  const height = 128;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const across = Math.abs(x + 0.5 - width / 2);
      const down = Math.abs(y + 0.5 - height / 2);
      if ((across < 21 && down < 5.5) || (down < 21 && across < 5.5)) data[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { data, width, height };
}

export function prepareCs2Art(art: Cs2Art, letters: Cs2Letters): Cs2Prepared {
  return { letters, weapons: art.weapons, marks: new Map([...art.marks.map(({ id, picture }) => [id, picture] as const), ["plus", plusSign()]]), cut: new Map() };
}

function template(art: Cs2Prepared, id: string, picture: Rgba, height: number, stretch: number): ShapeTemplate {
  const width = Math.max(1, Math.round((picture.width / picture.height) * height * stretch));
  const key = `${id}:${width}:${height}`;
  let made = art.cut.get(key);
  if (!made) {
    const clear = Math.round(CLEAR * height);
    const small = resample(picture, 0, 0, picture.width, picture.height, width, height);
    const data = new Uint8ClampedArray((width + 2 * clear) * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[(y * (width + 2 * clear) + x + clear) * 4 + 3] = small.data[(y * width + x) * 4 + 3]!;
    made = shapeTemplate({ data, width: width + 2 * clear, height });
    art.cut.set(key, made);
  }
  return made;
}

/** The white of the pictures; names, in their side's colour, stay faint. */
function whiteOf(picture: Rgba): Float32Array {
  const out = new Float32Array(picture.width * picture.height);
  for (let i = 0, at = 0; i < out.length; i++, at += 4) out[i] = Math.min(picture.data[at]!, picture.data[at + 1]!, picture.data[at + 2]!) / 255;
  return out;
}

/** `x` and `width` are the picture's own, without the clear space. */
type Found = { id: string; score: number; x: number; y: number; width: number; height: number; stretch: number };

type Coarse = { id: string; score: number; x: number; stretch: number };

/** Where each weapon fits best at half size, for each stretch. */
function coarseWeapons(picture: Rgba, art: Cs2Prepared, stretches: number[]): Coarse[] {
  const width = Math.round(picture.width / 2);
  const height = TALL / 2;
  const white = whiteOf(resample(picture, 0, 0, picture.width, picture.height, width, height));
  const found: Coarse[] = [];
  for (const { id, picture: own } of art.weapons) {
    for (const stretch of stretches) {
      const shape = template(art, id, own, ICON / 2, stretch);
      let best: Coarse | null = null;
      for (let x = 2; x <= width - shape.width - 2; x++) {
        for (let y = 1; y <= 3; y++) {
          const score = matchShape(white, width, height, shape, x, y);
          if (!best || score > best.score) best = { id, score, x, stretch };
        }
      }
      if (best) found.push(best);
    }
  }
  return found;
}

/** How much wider than it draws them a video shows the game's pictures: the same for all its entries, so all are asked. */
export function stretchOf(pictures: Rgba[], art: Cs2Prepared): number {
  const totals = STRETCHES.map(() => 0);
  for (const picture of pictures) {
    const found = coarseWeapons(picture, art, STRETCHES);
    STRETCHES.forEach((stretch, index) => (totals[index]! += Math.max(0, ...found.filter((guess) => guess.stretch === stretch).map((guess) => guess.score))));
  }
  return STRETCHES[totals.indexOf(Math.max(...totals))]!;
}

function findWeapon(picture: Rgba, white: Float32Array, art: Cs2Prepared, stretch: number): Found | null {
  const guesses = coarseWeapons(picture, art, [stretch]).sort((a, b) => b.score - a.score);
  let top: Found | null = null;
  for (const guess of guesses.slice(0, 8)) {
    const own = art.weapons.find(({ id }) => id === guess.id)!.picture;
    for (const wider of [0.94, 0.97, 1, 1.03, 1.06]) {
      for (let height = ICON - 2; height <= ICON + 2; height++) {
        const clear = Math.round(CLEAR * height);
        const shape = template(art, guess.id, own, height, stretch * wider);
        for (let x = guess.x * 2 - 4; x <= guess.x * 2 + 4; x++) {
          for (let y = 2; y <= TALL - height - 2; y++) {
            const score = matchShape(white, picture.width, TALL, shape, x, y);
            if (!top || score > top.score) top = { id: guess.id, score, x: x + clear, y, width: shape.width - 2 * clear, height, stretch: stretch * wider };
          }
        }
      }
    }
  }
  return top;
}

/** How white a found picture is against what's round it. */
function brightness(white: Float32Array, width: number, art: Cs2Prepared, found: Found, own: Rgba): number {
  const shape = template(art, found.id, own, found.height, found.stretch);
  const left = found.x - Math.round(CLEAR * found.height);
  let on = 0;
  let onCount = 0;
  let off = 0;
  let offCount = 0;
  for (let y = 0; y < shape.height; y++) {
    for (let x = 0; x < shape.width; x++) {
      const alpha = shape.alpha[y * shape.width + x]!;
      const value = white[(found.y + y) * width + left + x] ?? 0;
      if (alpha > 0.8) (on += value), onCount++;
      else if (alpha < 0.05) (off += value), offCount++;
    }
  }
  return onCount && offCount ? on / onCount - off / offCount : 0;
}

export function readCs2Kill(picture: Rgba, art: Cs2Prepared, stretch: number, sure = SURE_WEAPON): Cs2Reading | null {
  const white = whiteOf(picture);
  const { width } = picture;
  const weapon = findWeapon(picture, white, art, stretch);
  if (!weapon || weapon.score < sure) return null;
  const glow = brightness(white, width, art, weapon, art.weapons.find(({ id }) => id === weapon.id)!.picture);
  /** The mark among `ids` whose left edge is between `from` and `to`, in widths of a square picture. */
  const wide = weapon.stretch * weapon.height;
  const mark = (ids: string[], from: number, to: number, sure = SURE_MARK, bright = 0.45): Found | null => {
    let top: Found | null = null;
    const clear = Math.round(CLEAR * weapon.height);
    for (const id of ids) {
      const own = art.marks.get(id);
      if (!own) continue;
      const shape = template(art, id, own, weapon.height, weapon.stretch);
      for (let x = Math.round(from); x <= Math.round(to); x++) {
        for (let y = Math.max(0, weapon.y - 2); y <= weapon.y + 2; y++) {
          const score = matchShape(white, width, TALL, shape, x - clear, y);
          if (!top || score > top.score) top = { id, score, x, y, width: shape.width - 2 * clear, height: weapon.height, stretch: weapon.stretch };
        }
      }
    }
    // The smoke is drawn grey; a coloured name is fainter still.
    return top && top.score >= sure && brightness(white, width, art, top, art.marks.get(top.id)!) >= bright * glow ? top : null;
  };

  const extras: string[] = [];
  let right = weapon.x + weapon.width;
  for (let count = 0; count < 4; count++) {
    const next = mark(["noscope", "smoke", "wallbang", "headshot"].filter((id) => !extras.includes(id)), right - 0.1 * wide, right + 0.6 * wide);
    if (!next) break;
    extras.push(next.id);
    right = next.x + next.width;
    // The game always draws the headshot last.
    if (next.id === "headshot") break;
  }
  let left = weapon.x;
  const jump = mark(["inair"], left - 1.6 * wide, left - 0.9 * wide);
  if (jump) {
    extras.unshift(jump.id);
    left = jump.x;
  }
  let start = 0.2 * wide;
  const blind = mark(["blind"], 0.1 * wide, 0.7 * wide);
  if (blind) {
    extras.unshift(blind.id);
    start = blind.x + blind.width;
  }
  // Its thin strokes come out dim, but nothing else has its shape.
  const plus = mark(["plus"], start + 0.4 * wide, left - 0.8 * wide, 0.75, 0.25);
  const flash = plus && mark(["flash"], plus.x + plus.width, plus.x + plus.width + 0.7 * wide);
  const helped = flash ? flash.x + flash.width : plus ? plus.x + plus.width : 0;

  return {
    weapon: weapon.id,
    extras,
    flashAssist: !!flash,
    side: leansBlue(picture, start, plus ? plus.x : left) ? "ct" : "t",
    scores: { weapon: weapon.score },
    names: { killer: [start, plus ? plus.x : left], assister: plus ? [helped, left] : null, victim: [right, width] },
    stretch: weapon.stretch,
  };
}

/** Whether the name written between `from` and `to` is a CT's blue rather than a T's gold, by its brightest pixels: the panel takes on the scene's colour. */
function leansBlue(picture: Rgba, from: number, to: number): boolean {
  const seen: { light: number; lean: number }[] = [];
  for (let y = Math.round(0.25 * TALL); y < 0.75 * TALL; y++) {
    for (let x = Math.round(from) + 2; x < Math.min(to - 2, picture.width); x++) {
      const at = (y * picture.width + x) * 4;
      const [r, g, b] = [picture.data[at]!, picture.data[at + 1]!, picture.data[at + 2]!];
      seen.push({ light: Math.max(r, g, b), lean: b - r });
    }
  }
  seen.sort((a, b) => b.light - a.light);
  return seen.slice(0, Math.ceil(seen.length * 0.12)).reduce((sum, { lean }) => sum + lean, 0) > 0;
}

/** Whether an entry's panel is the red of your own death, not just a red scene behind an ordinary one. */
function isRed(picture: Rgba): boolean {
  const middle = (c: number) => {
    const values: number[] = [];
    for (const y of [2, 3, 4, 5, TALL - 6, TALL - 5, TALL - 4, TALL - 3]) for (let x = 8; x < picture.width - 8; x += 2) values.push(picture.data[(y * picture.width + x) * 4 + c]!);
    return values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  };
  const [r, g, b] = [middle(0), middle(1), middle(2)];
  return r >= 88 && r - g >= 44 && b - g >= -20;
}

export type Cs2Sighting = {
  /** First and last seen, in the video's seconds. */
  time: number;
  last: number;
  times: number[];
  row: Cs2Row;
  look: Float32Array;
  /** Its panel is filled red. */
  red: boolean;
  /** It has the red outline of a kill or an assist of yours. */
  outlined: boolean;
  kill: Cs2Reading;
  names: { killer: Cs2Name; assister: Cs2Name | null; victim: Cs2Name };
};

export type Cs2FoundKill = {
  time: number;
  death: boolean;
  weapon: string;
  side: "ct" | "t";
  extras: string[];
  flashAssist: boolean;
  /** Empty where the name couldn't be read. */
  killer: string;
  victim: string;
  assister: string;
};

/** Letters a low bitrate makes the same. */
const LOOKALIKES: Record<string, string> = { i: "l", "1": "l", "|": "l", "!": "l", "0": "o", d: "o", q: "o", "5": "s", "8": "b", "6": "b", z: "s", a: "e" };
const plainly = (name: string) => [...name.toLowerCase()].map((char) => LOOKALIKES[char] ?? char).join("");

/** Whether two readings are of one name, give or take a third of its letters. */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [plainly(a), plainly(b)];
  if (!x || !y) return false;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[y.length]! <= Math.floor(Math.max(x.length, y.length) / 3);
}

/** Your name: the one on most of your entries, as read most often and most surely. */
export function whoIsCs2(sightings: Cs2Sighting[]): string {
  // A lone entry with a helper is likelier your kill than your assist.
  const said = sightings.flatMap(({ red, outlined, names }) => [
    ...(outlined ? [{ ...names.killer, weight: 1 }] : []),
    ...(outlined && names.assister ? [{ ...names.assister, weight: 0.9 }] : []),
    ...(red ? [{ ...names.victim, weight: 1 }] : []),
  ]).filter(({ text }) => text);
  const totals = said.map((one) => said.reduce((sum, other) => sum + (sameName(one.text, other.text) ? other.weight : 0), 0));
  const most = Math.max(0, ...totals);
  const one = said[totals.indexOf(most)];
  if (!one) return "";
  const spellings = new Map<string, number>();
  for (const { text, sure } of said) if (sameName(one.text, text)) spellings.set(text, (spellings.get(text) ?? 0) + sure);
  return [...spellings].sort((a, b) => b[1] - a[1])[0]![0];
}

/** Longest one entry stays up. */
const ENTRY_LIFE = 8.5;
/** How many times two followed as one moves up the feed can be seen at once. */
const HANDOVER = 15;

/**
 * One entry can be followed in pieces, as when a flash or a stream's alert hides it for seconds. An entry is up for
 * eight, so two pieces of different ones hardly fit in one's life without being up together.
 */
function joinSightings(sightings: Cs2Sighting[]): Cs2Sighting[] {
  const joined: Cs2Sighting[] = [];
  for (const next of [...sightings].sort((a, b) => a.time - b.time)) {
    const at = joined.findIndex(
      (one) =>
        one.kill.weapon === next.kill.weapon &&
        sameName(one.names.killer.text, next.names.killer.text) &&
        (sameName(one.names.victim.text, next.names.victim.text) || (Math.abs(one.row.left - next.row.left) <= 4 && Math.abs(one.row.right - next.row.right) <= 4)) &&
        Math.max(one.last, next.last) - one.time <= ENTRY_LIFE &&
        next.times.filter((time) => one.times.includes(time)).length <= HANDOVER,
    );
    if (at < 0) {
      joined.push(next);
      continue;
    }
    const one = joined[at]!;
    const fuller = next.times.length > one.times.length ? next : one;
    joined[at] = {
      ...one,
      kill: fuller.kill,
      names: fuller.names,
      red: one.red && next.red,
      outlined: one.outlined || next.outlined,
      last: Math.max(one.last, next.last),
      times: [...one.times, ...next.times],
    };
  }
  return joined;
}

type Told = { sighting: Cs2Sighting; death: boolean };

/** Which entries are your kills and your deaths; the rest are your assists, and others' kills on a red scene. */
export function gatherCs2Kills(sightings: Cs2Sighting[], me = whoIsCs2(sightings)): Told[] {
  return joinSightings(sightings).flatMap((sighting): Told[] => {
    const { names, red, outlined } = sighting;
    if (sameName(names.killer.text, me)) return [{ sighting, death: false }];
    if (red && sameName(names.victim.text, me)) return [{ sighting, death: true }];
    if (!outlined || (names.assister && sameName(names.assister.text, me))) return [];
    return [{ sighting, death: false }];
  });
}

export type Cs2Watched = { start: number; end: number; from: number; to: number; sightings: Cs2Sighting[] };

/** Fewest sightings, `STEP` apart, for something to be an entry. */
const LEAST_SEEN = 3;

/** Your entries, and red ones, while `start` to `end` shows, read once a tenth of a second. */
export async function watchCs2Feed(source: FrameSource, start: number, end: number, art: Cs2Prepared, onFrame?: () => void): Promise<Cs2Watched> {
  const { from, to } = scanWindow(source, start, end);
  const tracker = createCs2Tracker();
  for await (const read of source.frames(sampleTimes(from, to, STEP))) {
    onFrame?.();
    if (read) tracker.see(read.time, read.frame, readCs2Rows(read.frame, source.unit), source.unit);
  }
  const tracks = tracker.tracks().flatMap((track) => {
    if (track.kills + track.deaths < LEAST_SEEN) return [];
    const picture = pictureOf(track);
    const red = track.deaths > track.kills && isRed(picture);
    return [{ track, picture, red, outlined: !red && track.kills >= LEAST_SEEN }];
  });
  const stretch = stretchOf(tracks.filter(({ red, outlined }) => red || outlined).slice(0, 8).map(({ picture }) => picture), art);
  const sightings = tracks.flatMap(({ track, picture, red, outlined }): Cs2Sighting[] => {
    const kill = readCs2Kill(picture, art, stretch, outlined && track.kills >= STAYS ? COVERED_WEAPON : SURE_WEAPON);
    if (!kill) return [];
    const { first, last, times, arrived, settled } = track;
    return [{ time: first, last, times, row: arrived, look: settled, red, outlined, kill, names: readCs2Names(picture, kill, art.letters) }];
  });
  return { start, end, from, to, sightings };
}

/** How long before it was first caught an entry is looked for: it fades in over a fifth of a second. */
const LOOKBACK = 0.6;
/** An entry fading in looks this much like itself; the scene behind it doesn't. */
const COMING = 0.5;

function toPlace(source: FrameSource, watched: Cs2Watched, me?: string) {
  const { start, end, from } = watched;
  const rate = source.frameRate;
  const kills = gatherCs2Kills(watched.sightings, me).filter(({ sighting: { time } }) => time >= start - 1 / rate && time <= end + LOOKBACK);
  const frames = new Set<number>();
  for (const { sighting } of kills) {
    for (let index = Math.ceil(Math.max(from, sighting.time - LOOKBACK) * rate - 1e-6); index <= Math.floor(sighting.time * rate + 1e-6); index++) frames.add(index);
  }
  return { kills, times: [...frames].sort((a, b) => a - b).map((index) => index / rate), step: 1 / rate };
}

/** How many frames `placeCs2Kills` reads, for progress. */
export function placeCs2Length(source: FrameSource, watched: Cs2Watched, me?: string): number {
  return toPlace(source, watched, me).times.length;
}

/** Your kills and deaths that come in while the clip shows, each on the frame it did. `me` can come from more of the video than this clip. */
export async function placeCs2Kills(source: FrameSource, watched: Cs2Watched, me = whoIsCs2(watched.sightings), onFrame?: () => void): Promise<Cs2FoundKill[]> {
  const { start, end } = watched;
  const { kills, times, step } = toPlace(source, watched, me);
  const looks = kills.map((): { time: number; alike: number }[] => []);
  let index = 0;
  for await (const read of source.frames(times)) {
    const asked = times[index++]!;
    onFrame?.();
    if (!read) continue;
    kills.forEach(({ sighting: { time, row, look } }, at) => {
      if (asked < time - LOOKBACK - 1e-6 || asked > time + 1e-6) return;
      let alike = 0;
      // The stack may still be moving up as it comes in.
      for (let down = -2; down <= 8; down += 2) {
        const by = Math.round(down * source.unit);
        alike = Math.max(alike, correlation(look, lookOf(read.frame, { ...row, top: row.top + by, bottom: row.bottom + by })));
      }
      looks[at]!.push({ time: read.time, alike });
    });
  }
  // A frame is the clip's if it shows at its start; one showing at its end is the next clip's.
  const shows = (time: number) => time >= start - step + 1e-6 && time < end - step + 1e-6;
  return kills.flatMap(({ sighting, death }, at) => {
    let { time } = sighting;
    for (const look of looks[at]!.reverse()) {
      if (look.alike < COMING) break;
      time = Math.min(time, look.time);
    }
    if (!shows(time)) return [];
    const { kill, names } = sighting;
    const named = (name: Cs2Name | null) => (name ? shownName(name.text) : "");
    return [
      {
        time: Math.max(start, time),
        death,
        weapon: kill.weapon,
        side: kill.side,
        extras: kill.extras,
        flashAssist: kill.flashAssist,
        killer: death ? named(names.killer) : shownName(me),
        victim: death ? shownName(me) : named(names.victim),
        assister: named(names.assister),
      },
    ];
  });
}
