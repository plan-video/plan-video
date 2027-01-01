/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads who's talking off Valorant's voice list: the agents' icons stacked at the frame's left edge, above the minimap's
// chat. Lengths are in pixels of a 1080-tall frame, which the strip handed in is already scaled to.

import type { Rgba } from "@/lib/kill-read";

/** The part of the frame the list is in. */
export const VOICE_STRIP = { x: 0, y: 512, width: 112, height: 216 };
/** An icon's side as the list draws it; the art is handed in at this size. */
export const VOICE_ICON = 36;
/** Frames read a second. */
export const VOICE_RATE = 5;

/** The bottom row's icon, its top left in the strip; rows stack upwards. */
const FIRST = { x: 24, y: 172 };
const ROW_STEP = 38.5;
const ROWS = 5;
/** How far the list sits from there: by a few pixels, and the same all through a video. */
const REACH = { left: -10, right: 4, up: -5, down: 3 };
/** One frame in this many is searched all over for where the list sits. */
const SEARCHED = 3;
/** Found in the same place this many times, it needn't be searched for again. */
const SETTLED = 8;

/** Real icons score 0.4 to 0.8 and lead the runner-up; scenery stays under 0.35. */
const SURE = { score: 0.5, lead: 0.12 };
const ENOUGH = { score: 0.42, lead: 0.1 };

/** Seconds: a shorter silence is a breath, and a shorter talk a click of the button. */
const BREATH = 0.6;
const LEAST_TALK = 0.4;

export type VoiceArt = { name: string; pixels: Int32Array; values: Float32Array }[];

export type Talk = { agent: string; start: number; end: number };

/** `me`: the agent you play, where you're on the list yourself. */
export type VoiceRead = { talks: Talk[]; me: string | null };

type Strip = { time: number; detail: Int8Array; yellow: number[] };
type Match = { agent: string; score: number; lead: number; x: number; y: number };

const BLUR = 4;
const kernel = (() => {
  const reach = BLUR * 3;
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * BLUR ** 2)));
  const sum = weights.reduce((a, b) => a + b, 0);
  return Float32Array.from(weights, (weight) => weight / sum);
})();

/** `from` blurred along one side of the picture, of which `along` tells a value's place and `step` how far apart they are. */
function blurred(from: Float32Array, length: number, step: number, along: (at: number) => number): Float32Array {
  const reach = (kernel.length - 1) / 2;
  const to = new Float32Array(from.length);
  for (let at = 0; at < from.length; at++) {
    const place = along(at);
    let sum = 0;
    if (place >= reach && place < length - reach) for (let k = 0, i = at - reach * step; k < kernel.length; k++, i += step) sum += kernel[k]! * from[i]!;
    else for (let k = 0; k < kernel.length; k++) sum += kernel[k]! * from[at + (Math.min(length - 1, Math.max(0, place + k - reach)) - place) * step]!;
    to[at] = sum;
  }
  return to;
}

/** The picture's edges and marks without its light and colour, which the game behind a see-through icon changes. */
function detailOf(rgb: Float32Array, width: number, height: number): Int8Array {
  const across = blurred(rgb, width, 3, (at) => Math.floor(at / 3) % width);
  const soft = blurred(across, height, width * 3, (at) => Math.floor(at / (width * 3)));
  return Int8Array.from(rgb, (value, at) => Math.min(127, Math.max(-127, Math.round(value - soft[at]!))));
}

/** `agents` are their icons at `VOICE_ICON`, on a clear background. */
export function prepareVoiceArt(agents: { name: string; picture: Rgba }[]): VoiceArt {
  return agents.map(({ name, picture: { data, width, height } }) => {
    const rgb = new Float32Array(width * height * 3);
    const inside: number[] = [];
    for (let i = 0; i < width * height; i++) {
      const alpha = data[i * 4 + 3]! / 255;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c]! * alpha + 60 * (1 - alpha);
      if (alpha > 0.6) inside.push(i);
    }
    const detail = detailOf(rgb, width, height);
    const values = new Float32Array(inside.length * 3);
    inside.forEach((pixel, i) => {
      for (let c = 0; c < 3; c++) values[i * 3 + c] = detail[pixel * 3 + c]!;
    });
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const length = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0)) || 1;
    return {
      name,
      pixels: Int32Array.from(inside, (pixel) => (Math.floor(pixel / width) * VOICE_STRIP.width + (pixel % width)) * 3),
      values: values.map((value) => (value - mean) / length),
    };
  });
}

const rowTop = (row: number) => Math.round(FIRST.y - row * ROW_STEP);

/** Where a row's name starts, its first two letters: from the icon's top left. */
const NAME = { x: 36, y: 2, width: 24, height: 18 };
/** The letters' brightest pixels, of all the name's. */
const LETTERS = 40;
/** Your own row says "Me" in yellow beside the icon, where a teammate's name is white, or purple in a party. */
const MINE = 0.2;

/**
 * How yellow a row's name is: how much further the letters lift red than blue towards white, over what's behind them.
 * The list is see-through and fades, so the colour itself says little. White is up to 0.17 on an orange wall, yellow 0.23 to 0.55.
 */
function yellowness({ data, width }: Rgba, top: number): number {
  const pixels: number[] = [];
  for (let y = Math.max(0, top + NAME.y); y < top + NAME.y + NAME.height; y++) for (let x = 0; x < NAME.width; x++) pixels.push((y * width + FIRST.x + NAME.x + x) * 4);
  const middle = (c: number) => pixels.map((at) => data[at + c]!).sort((a, b) => a - b)[pixels.length >> 1]!;
  const letters = pixels.sort((a, b) => data[b]! + data[b + 1]! + data[b + 2]! - data[a]! - data[a + 1]! - data[a + 2]!).slice(0, LETTERS);
  const lift = (c: number) => {
    const behind = middle(c);
    return (letters.reduce((sum, at) => sum + data[at + c]!, 0) / letters.length - behind) / Math.max(20, 255 - behind);
  };
  return lift(0) - lift(2);
}

function readStrip(time: number, frame: Rgba): Strip {
  const { data, width, height } = frame;
  const rgb = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c]!;
  return { time, detail: detailOf(rgb, width, height), yellow: Array.from({ length: ROWS }, (_, row) => yellowness(frame, rowTop(row))) };
}

/** How alike the icon and the strip are with the icon's top left at `x`, `y`: 1 for the same picture. */
function likeness(detail: Int8Array, art: VoiceArt[number], x: number, y: number): number {
  const { pixels, values } = art;
  const origin = (y * VOICE_STRIP.width + x) * 3;
  let dot = 0;
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < pixels.length; i++) {
    const at = origin + pixels[i]!;
    for (let c = 0; c < 3; c++) {
      const value = detail[at + c]!;
      dot += value * values[i * 3 + c]!;
      sum += value;
      squares += value * value;
    }
  }
  const spread = squares - (sum * sum) / values.length;
  return spread > 1 ? dot / Math.sqrt(spread) : 0;
}

function bestMatch(strip: Strip, art: VoiceArt, row: number, xs: number[], ys: number[]): Match | null {
  let best: Match | null = null;
  let second = 0;
  for (const agent of art) {
    let own: Match = { agent: agent.name, score: 0, lead: 0, x: 0, y: 0 };
    for (const dy of ys) {
      const y = rowTop(row) + dy;
      if (y < 0 || y + VOICE_ICON > VOICE_STRIP.height) continue;
      for (const dx of xs) {
        const score = likeness(strip.detail, agent, FIRST.x + dx, y);
        if (score > own.score) own = { ...own, score, x: dx, y: dy };
      }
    }
    if (!best || own.score > best.score) {
      second = best?.score ?? 0;
      best = own;
    } else if (own.score > second) second = own.score;
  }
  return best && { ...best, lead: best.score - second };
}

const reach = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const near = (at: number) => [at - 1, at, at + 1];

/** The times each agent is heard, breaths bridged, in the order they start. */
export function talksOf(heard: { agent: string; time: number }[], step: number): Talk[] {
  const talks: Talk[] = [];
  const last = new Map<string, Talk>();
  for (const { agent, time } of [...heard].sort((a, b) => a.time - b.time)) {
    const talk = last.get(agent);
    if (talk && time - talk.end <= BREATH) talk.end = Math.max(talk.end, time + step);
    else {
      const next = { agent, start: time, end: time + step };
      last.set(agent, next);
      talks.push(next);
    }
  }
  return talks.filter((talk) => talk.end - talk.start >= LEAST_TALK - 1e-6);
}

/**
 * Who talks through `strips`, frames of `VOICE_STRIP` at `VOICE_RATE` a second, in their own seconds. Your
 * own talking is left out. Nothing is found where a camera or an overlay covers the list.
 */
export async function readTalks(strips: AsyncIterable<{ time: number; frame: Rgba }>, art: VoiceArt): Promise<VoiceRead> {
  const kept: Strip[] = [];
  const spots = new Map<string, { x: number; y: number; seen: number }>();
  const all = { xs: reach(REACH.left, REACH.right), ys: reach(REACH.up, REACH.down) };
  let index = 0;
  let settled = false;
  for await (const { time, frame } of strips) {
    const strip = readStrip(time, frame);
    kept.push(strip);
    if (settled || index++ % SEARCHED) continue;
    // Whoever talks is on the bottom row first; the ones above only fill once it is.
    const match = bestMatch(strip, art, 0, all.xs, all.ys);
    if (!match || match.score < SURE.score || match.lead < SURE.lead) continue;
    const key = `${match.x},${match.y}`;
    const seen = (spots.get(key)?.seen ?? 0) + 1;
    spots.set(key, { x: match.x, y: match.y, seen });
    settled = seen >= SETTLED;
  }
  const spot = [...spots.values()].sort((a, b) => b.seen - a.seen)[0];
  if (!spot) return { talks: [], me: null };

  const heard: { agent: string; time: number }[] = [];
  const rows = new Map<string, { all: number; yellow: number }>();
  for (const [at, strip] of kept.entries()) {
    // A long clip's worth is a second or two of work: the page stays alive through it.
    if (at % 20 === 19) await new Promise((resume) => setTimeout(resume));
    for (let row = 0; row < ROWS; row++) {
      const match = bestMatch(strip, art, row, [spot.x], near(spot.y));
      if (!match || match.score < ENOUGH.score || match.lead < ENOUGH.lead) continue;
      heard.push({ agent: match.agent, time: strip.time });
      const seen = rows.get(match.agent) ?? { all: 0, yellow: 0 };
      rows.set(match.agent, { all: seen.all + 1, yellow: seen.yellow + strip.yellow[row]! });
    }
  }
  // A team never has two of an agent, so the one whose name is yellow on the whole is you throughout.
  const [mine] = [...rows].map(([agent, { all, yellow }]) => ({ agent, yellow: yellow / all })).sort((a, b) => b.yellow - a.yellow);
  const me = mine && mine.yellow > MINE ? mine.agent : null;
  return { talks: talksOf(heard.filter(({ agent }) => agent !== me), 1 / VOICE_RATE), me };
}
