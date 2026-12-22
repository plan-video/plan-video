/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Photoshop's Color Lookup layer keeps its look as an ICC device link, RGB to RGB. Its A2B0 tag is a lutAtoBType
// ("mAB "): A curves, a colour grid, M curves, a matrix, then B curves (ICC.1:2010, 10.12).

type Curve = (value: number) => number;
const clamp = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

function curveAt(view: DataView, at: number): { curve: Curve; bytes: number } {
  const type = String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  if (type === "curv") {
    const count = view.getUint32(at + 8);
    const bytes = 12 + count * 2;
    if (count === 0) return { curve: (value) => value, bytes };
    if (count === 1) {
      const gamma = view.getUint16(at + 12) / 256;
      return { curve: (value) => clamp(value) ** gamma, bytes };
    }
    const table = Array.from({ length: count }, (_, index) => view.getUint16(at + 12 + index * 2) / 65535);
    return {
      curve: (value) => {
        const spot = clamp(value) * (count - 1);
        const index = Math.min(count - 2, Math.floor(spot));
        return table[index] + (table[index + 1] - table[index]) * (spot - index);
      },
      bytes,
    };
  }
  if (type === "para") {
    const kind = view.getUint16(at + 8);
    const count = [1, 3, 4, 5, 7][kind];
    if (count === undefined) throw new Error(`para ${kind}`);
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: count }, (_, index) => view.getInt32(at + 12 + index * 4) / 65536);
    const power = (value: number) => Math.max(0, a * value + b) ** g;
    const curves: Curve[] = [
      (value) => Math.max(0, value) ** g,
      (value) => (value >= -b / a ? power(value) : 0),
      (value) => (value >= -b / a ? power(value) + c : c),
      (value) => (value >= d ? power(value) : c * value),
      (value) => (value >= d ? power(value) + e : c * value + f),
    ];
    return { curve: curves[kind], bytes: 12 + count * 4 };
  }
  throw new Error(type);
}

/** The colour a device link turns `rgb` (0 to 1) into, or null when it isn't an RGB to RGB link we can read. */
export function deviceLink(profile: Uint8Array): ((rgb: readonly number[]) => number[]) | null {
  try {
    const view = new DataView(profile.buffer, profile.byteOffset, profile.byteLength);
    let tag = -1;
    for (let index = 0, count = view.getUint32(128); index < count; index++) {
      const at = 132 + index * 12;
      if (view.getUint32(at) === 0x41324230 /* A2B0 */) tag = view.getUint32(at + 4);
    }
    if (tag < 0 || view.getUint32(tag) !== 0x6d414220 /* "mAB " */ || view.getUint8(tag + 8) !== 3 || view.getUint8(tag + 9) !== 3) return null;
    const offset = (at: number) => view.getUint32(tag + at);
    const curves = (at: number): Curve[] | null => {
      if (!at) return null;
      const list: Curve[] = [];
      for (let index = 0, spot = tag + at; index < 3; index++) {
        const { curve, bytes } = curveAt(view, spot);
        list.push(curve);
        spot += (bytes + 3) & ~3;
      }
      return list;
    };
    const [b, m, a] = [curves(offset(12)), curves(offset(20)), curves(offset(28))];
    const matrix = offset(16) ? Array.from({ length: 12 }, (_, index) => view.getInt32(tag + offset(16) + index * 4) / 65536) : null;
    let grid: { size: number[]; values: Float32Array } | null = null;
    if (offset(24)) {
      const at = tag + offset(24);
      const size = [view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2)];
      const wide = view.getUint8(at + 16) === 2;
      const values = new Float32Array(size[0] * size[1] * size[2] * 3);
      for (let index = 0; index < values.length; index++) values[index] = wide ? view.getUint16(at + 20 + index * 2) / 65535 : view.getUint8(at + 20 + index) / 255;
      grid = { size, values };
    }
    return (rgb) => {
      let value = a ? rgb.map((one, index) => a[index](one)) : [...rgb];
      if (grid) value = trilinear(grid.size, grid.values, value);
      if (m) value = value.map((one, index) => m[index](one));
      if (matrix) value = [0, 1, 2].map((row) => matrix[row * 3] * value[0] + matrix[row * 3 + 1] * value[1] + matrix[row * 3 + 2] * value[2] + matrix[9 + row]);
      if (b) value = value.map((one, index) => b[index](one));
      return value.map(clamp);
    };
  } catch {
    return null;
  }
}

/** The grid at `rgb`, the first channel varying slowest. */
function trilinear(size: readonly number[], values: Float32Array, rgb: readonly number[]): number[] {
  const spot = rgb.map((one, index) => clamp(one) * (size[index] - 1));
  const low = spot.map((one, index) => Math.min(Math.max(0, size[index] - 2), Math.floor(one)));
  const share = spot.map((one, index) => one - low[index]);
  const out = [0, 0, 0];
  for (let r = 0; r < 2; r++)
    for (let g = 0; g < 2; g++)
      for (let b = 0; b < 2; b++) {
        const weight = (r ? share[0] : 1 - share[0]) * (g ? share[1] : 1 - share[1]) * (b ? share[2] : 1 - share[2]);
        if (!weight) continue;
        const at = (((low[0] + r) * size[1] + low[1] + g) * size[2] + low[2] + b) * 3;
        for (let channel = 0; channel < 3; channel++) out[channel] += weight * values[at + channel];
      }
  return out;
}

export const SIDE = 33;

/** `link` sampled on a 33-point grid, for lookUp. */
export function lookupTable(link: (rgb: readonly number[]) => number[]): Float32Array {
  const table = new Float32Array(SIDE * SIDE * SIDE * 3);
  for (let r = 0; r < SIDE; r++)
    for (let g = 0; g < SIDE; g++)
      for (let b = 0; b < SIDE; b++) table.set(link([r / (SIDE - 1), g / (SIDE - 1), b / (SIDE - 1)]), ((r * SIDE + g) * SIDE + b) * 3);
  return table;
}

// Each 0–255 value's grid cell and how far into it it falls, the same on every channel.
const CELL = new Int32Array(256);
const SHARE = new Float32Array(256);
for (let value = 0; value < 256; value++) {
  const spot = (value * (SIDE - 1)) / 255;
  CELL[value] = Math.min(SIDE - 2, spot | 0);
  SHARE[value] = spot - CELL[value];
}

/** Turns RGBA pixels through a lookupTable in place, mixed in by `opacity`, and by a mask's see-through when there's one. */
export function lookUp(pixels: Uint8ClampedArray, table: Float32Array, opacity: number, mask?: Uint8ClampedArray): void {
  const dr = SIDE * SIDE * 3;
  const dg = SIDE * 3;
  const db = 3;
  for (let at = 0; at < pixels.length; at += 4) {
    const share = mask ? (opacity * mask[at + 3]) / 255 : opacity;
    if (!share) continue;
    const r = pixels[at];
    const g = pixels[at + 1];
    const b = pixels[at + 2];
    const tr = SHARE[r];
    const tg = SHARE[g];
    const tb = SHARE[b];
    const corner = ((CELL[r] * SIDE + CELL[g]) * SIDE + CELL[b]) * 3;
    for (let channel = 0; channel < 3; channel++) {
      const c = corner + channel;
      const near = (table[c] * (1 - tb) + table[c + db] * tb) * (1 - tg) + (table[c + dg] * (1 - tb) + table[c + dg + db] * tb) * tg;
      const far = (table[c + dr] * (1 - tb) + table[c + dr + db] * tb) * (1 - tg) + (table[c + dr + dg] * (1 - tb) + table[c + dr + dg + db] * tb) * tg;
      const out = near * (1 - tr) + far * tr;
      pixels[at + channel] += (out * 255 - pixels[at + channel]) * share;
    }
  }
}
