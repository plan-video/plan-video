/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads the names off a CS2 killfeed entry. They are 12px tall in the game's own font, which general text recognition
// mostly guesses at, so this is a small network taught that one font: assets/cs2-letters.bin, trained on names drawn in
// the app's copy of the font and on lines cut by this file out of real clips.

import type { Rgba } from "./kill-read";

type Strip = { ink: Float32Array; width: number; height: number };

/** How far a name stands out from the panel behind it, 0 to about 1. Brightness only: video keeps colour at half the detail. */
function stripOf(picture: Rgba, from: number, to: number): Strip {
  const x0 = Math.max(0, Math.round(from));
  const x1 = Math.min(picture.width, Math.round(to));
  const width = Math.max(0, x1 - x0);
  const { height, data } = picture;
  const ink = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * picture.width + x0 + x) * 4;
      ink[y * width + x] = 0.2126 * data[at]! + 0.7152 * data[at + 1]! + 0.0722 * data[at + 2]!;
    }
  }
  const levels = [...ink.subarray(Math.round(0.2 * height) * width, Math.round(0.8 * height) * width)].sort((a, b) => a - b);
  const dark = levels[Math.floor(levels.length * 0.3)] ?? 0;
  const span = Math.max(20, (levels[Math.floor(levels.length * 0.96)] ?? 1) - dark);
  for (let i = 0; i < ink.length; i++) ink[i] = (ink[i]! - dark) / span;
  return { ink, width, height };
}

/** The line an entry's names stand on: where their ink drops off, but for the few letters that hang below it. */
function baselineOf(strips: Strip[]): number {
  const height = strips[0]?.height ?? 0;
  const ink = new Float32Array(height + 1);
  for (const strip of strips) for (let y = 0; y < height; y++) for (let x = 0; x < strip.width; x++) ink[y]! += Math.max(0, Math.min(1.2, strip.ink[y * strip.width + x]!));
  const drop = (y: number) => Math.max(0, ink[y - 1]! - ink[y]!);
  let at = 0;
  for (let y = Math.round(0.52 * height); y <= 0.8 * height; y++) if (!at || drop(y) > drop(at)) at = y;
  let sum = 0;
  let total = 0;
  for (let y = at - 2; y <= at + 2; y++) (sum += y * drop(y)), (total += drop(y));
  return total ? sum / total : 0.67 * height;
}

/** A line of text as the reader takes it: this many rows, `ABOVE` of them over the baseline, letters as wide as the font draws them. */
const LINE_ROWS = 26;
const ABOVE = 18.5;

function lineOf(strip: Strip, base: number, stretch: number): Strip {
  const width = Math.max(1, Math.round(strip.width / stretch));
  const ink = new Float32Array(width * LINE_ROWS);
  const STEPS = 3;
  for (let y = 0; y < LINE_ROWS; y++) {
    const sy = base - ABOVE + y;
    const y0 = Math.floor(sy);
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = 0; k < STEPS; k++) {
        const sx = Math.max(0, Math.min(strip.width - 1.001, (x + (k + 0.5) / STEPS) * stretch - 0.5));
        const x0 = Math.floor(sx);
        const row = (j: number) => {
          if (j < 0 || j >= strip.height) return 0;
          const a = strip.ink[j * strip.width + x0]!;
          return a + ((strip.ink[j * strip.width + x0 + 1] ?? a) - a) * (sx - x0);
        };
        sum += row(y0) * (1 - (sy - y0)) + row(y0 + 1) * (sy - y0);
      }
      ink[y * width + x] = Math.max(-0.5, Math.min(1.5, sum / STEPS));
    }
  }
  return { ink, width, height: LINE_ROWS };
}

type Layer = { inputs: number; outputs: number; tall: number; wide: number; weights: Float32Array; bias: Float32Array };
export type Cs2Letters = { alphabet: string[]; layers: Layer[] };

/**
 * The network as it is stored: the length of a JSON header, the header, then each layer's bias and scales as 32-bit
 * floats and its weights as whole numbers from -127 to 127, one scale to an output.
 */
export function parseLetters(file: ArrayBuffer): Cs2Letters {
  const view = new DataView(file);
  const length = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as {
    alphabet: string;
    layers: { inputs: number; outputs: number; tall: number; wide: number }[];
  };
  let at = 4 + length;
  const floats = (count: number) => Float32Array.from({ length: count }, () => view.getFloat32((at += 4) - 4, true));
  const layers = header.layers.map((shape) => {
    const each = shape.inputs * shape.tall * shape.wide;
    const bias = floats(shape.outputs);
    const scales = floats(shape.outputs);
    const weights = Float32Array.from({ length: each * shape.outputs }, (_, i) => view.getInt8(at++) * scales[Math.floor(i / each)]!);
    return { ...shape, weights, bias };
  });
  return { alphabet: [...header.alphabet], layers };
}

type Maps = { data: Float32Array; count: number; width: number; height: number };

/** One layer over `input`: as wide as it, and as tall too unless the layer takes in every row at once. */
function convolve(input: Maps, layer: Layer): Maps {
  const { width, height } = input;
  const whole = layer.tall === height;
  const rows = whole ? 1 : height;
  const data = new Float32Array(layer.outputs * rows * width);
  const up = whole ? 0 : layer.tall >> 1;
  const side = layer.wide >> 1;
  let w = 0;
  for (let to = 0; to < layer.outputs; to++) {
    const start = to * rows * width;
    data.fill(layer.bias[to]!, start, start + rows * width);
    for (let from = 0; from < layer.inputs; from++) {
      for (let j = 0; j < layer.tall; j++) {
        for (let i = 0; i < layer.wide; i++) {
          const weight = layer.weights[w++]!;
          if (!weight) continue;
          const left = Math.max(0, side - i);
          const right = Math.min(width, width + side - i);
          for (let y = 0; y < rows; y++) {
            const sy = y + j - up;
            if (sy < 0 || sy >= height) continue;
            const read = (from * height + sy) * width + i - side;
            const write = start + y * width;
            for (let x = left; x < right; x++) data[write + x]! += weight * input.data[read + x]!;
          }
        }
      }
    }
  }
  return { data, count: layer.outputs, width, height: rows };
}

/** Clears what's below 0, then keeps the greatest of each `tall` by `wide` pixels. */
function squeeze({ data, count, width, height }: Maps, tall: number, wide: number): Maps {
  const outWidth = Math.floor(width / wide);
  const outHeight = Math.floor(height / tall);
  const out = new Float32Array(count * outWidth * outHeight);
  for (let c = 0; c < count; c++) {
    for (let y = 0; y < outHeight * tall; y++) {
      for (let x = 0; x < outWidth * wide; x++) {
        const to = (c * outHeight + Math.floor(y / tall)) * outWidth + Math.floor(x / wide);
        const value = data[(c * height + y) * width + x]!;
        if (value > out[to]!) out[to] = value;
      }
    }
  }
  return { data: out, count, width: outWidth, height: outHeight };
}

/** How many pixels each layer's output is squeezed to one, down and across. */
const SQUEEZE = [
  [2, 1],
  [2, 2],
  [1, 1],
  [1, 1],
] as const;

export type Cs2Name = {
  text: string;
  /** How sure of its letters the reader is, 0 to 1. */
  sure: number;
};

/** Letters the font or the reader doesn't have, such as Cyrillic or a star. */
const UNKNOWN = "¤";

function readLine(line: Strip, { alphabet, layers }: Cs2Letters): Cs2Name {
  let maps: Maps = { data: line.ink, count: 1, width: line.width, height: line.height };
  layers.forEach((layer, index) => {
    maps = convolve(maps, layer);
    const by = SQUEEZE[index];
    if (by) maps = squeeze(maps, by[0], by[1]);
  });
  // A letter is the likeliest one of each run of columns; the first output stands for "no letter here".
  let text = "";
  let sum = 0;
  let count = 0;
  let before = 0;
  for (let x = 0; x < maps.width; x++) {
    let top = 0;
    let total = 0;
    const at = (c: number) => maps.data[c * maps.width + x]!;
    for (let c = 1; c < maps.count; c++) if (at(c) > at(top)) top = c;
    for (let c = 0; c < maps.count; c++) total += Math.exp(at(c) - at(top));
    if (top && top !== before) {
      text += alphabet[top - 1];
      sum += 1 / total;
      count++;
    }
    before = top;
  }
  return { text: text.replace(/\s+/g, " ").trim(), sure: count ? sum / count : 0 };
}

/** Where the names are written across the picture, which way it is stretched. */
type Spans = { names: { killer: [number, number]; assister: [number, number] | null; victim: [number, number] }; stretch: number };

/** The names on an entry, clan tags left out. */
export function readCs2Names(picture: Rgba, { names: { killer, assister, victim }, stretch }: Spans, letters: Cs2Letters): { killer: Cs2Name; assister: Cs2Name | null; victim: Cs2Name } {
  // Clear of the pictures either side and the outline.
  const strips = {
    killer: stripOf(picture, killer[0], killer[1] - 2),
    assister: assister && stripOf(picture, assister[0] + 1, assister[1] - 2),
    victim: stripOf(picture, victim[0] + 2, victim[1] - 6),
  };
  const base = baselineOf([strips.killer, strips.assister, strips.victim].filter((strip) => strip !== null));
  const read = (strip: Strip): Cs2Name => (strip.width < 6 ? { text: "", sure: 0 } : readLine(lineOf(strip, base, stretch), letters));
  return { killer: read(strips.killer), assister: strips.assister && read(strips.assister), victim: read(strips.victim) };
}

/** A name as it is shown: letters that couldn't be read left out, or nothing if they were most of it. */
export function shownName(text: string): string {
  const known = text.replaceAll(UNKNOWN, "").replace(/\s+/g, " ").trim();
  return known.length * 2 >= text.replaceAll(" ", "").length && /[\p{L}\p{N}]/u.test(known) ? known : "";
}
