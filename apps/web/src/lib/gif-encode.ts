/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** One palette for every frame (median cut), so colours don't flicker from frame to frame. */
export function paletteOf(frames: Uint8ClampedArray[], colors: number): number[][] {
  const count = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i += 4) {
      const key = ((frame[i]! >> 3) << 10) | ((frame[i + 1]! >> 3) << 5) | (frame[i + 2]! >> 3);
      count[key]!++;
      sums[key * 3] += frame[i]!;
      sums[key * 3 + 1] += frame[i + 1]!;
      sums[key * 3 + 2] += frame[i + 2]!;
    }
  }
  const used: number[] = [];
  for (let key = 0; key < 32768; key++) if (count[key]) used.push(key);
  if (!used.length) return [[0, 0, 0]];

  const part = (key: number, channel: number) => (key >> (10 - channel * 5)) & 31;
  type Box = { keys: number[]; weight: number; channel: number; range: number };
  const boxOf = (keys: number[]): Box => {
    let weight = 0;
    let best = { channel: 0, range: -1 };
    for (let channel = 0; channel < 3; channel++) {
      let low = 31;
      let high = 0;
      for (const key of keys) {
        const value = part(key, channel);
        if (value < low) low = value;
        if (value > high) high = value;
      }
      if (high - low > best.range) best = { channel, range: high - low };
    }
    for (const key of keys) weight += count[key]!;
    return { keys, weight, ...best };
  };

  const boxes = [boxOf(used)];
  while (boxes.length < colors) {
    let pick = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]!;
      if (box.keys.length > 1 && (pick < 0 || box.range * box.weight > boxes[pick]!.range * boxes[pick]!.weight)) pick = i;
    }
    if (pick < 0) break;
    const { keys, weight, channel } = boxes[pick]!;
    keys.sort((a, b) => part(a, channel) - part(b, channel));
    let seen = 0;
    let cut = 1;
    for (; cut < keys.length - 1; cut++) {
      seen += count[keys[cut - 1]!]!;
      if (seen >= weight / 2) break;
    }
    boxes.splice(pick, 1, boxOf(keys.slice(0, cut)), boxOf(keys.slice(cut)));
  }

  return boxes.map(({ keys, weight }) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const key of keys) {
      r += sums[key * 3]!;
      g += sums[key * 3 + 1]!;
      b += sums[key * 3 + 2]!;
    }
    return [Math.round(r / weight), Math.round(g / weight), Math.round(b / weight)];
  });
}

function indexer(palette: number[][]) {
  const cache = new Int16Array(32768).fill(-1);
  return (r: number, g: number, b: number) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let found = cache[key]!;
    if (found >= 0) return found;
    let least = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const [pr, pg, pb] = palette[i]!;
      const distance = (pr! - r) ** 2 * 2 + (pg! - g) ** 2 * 4 + (pb! - b) ** 2 * 3;
      if (distance < least) {
        least = distance;
        found = i;
      }
    }
    cache[key] = found;
    return found;
  };
}

class Bytes {
  private data = new Uint8Array(1 << 16);
  length = 0;
  byte(value: number) {
    if (this.length === this.data.length) {
      const grown = new Uint8Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = value;
  }
  word(value: number) {
    this.byte(value & 255);
    this.byte((value >> 8) & 255);
  }
  text(value: string) {
    for (const char of value) this.byte(char.charCodeAt(0));
  }
  result() {
    return this.data.slice(0, this.length);
  }
}

/** GIF's variable-width LZW, in 255-byte sub-blocks. Mirrors omggif's encoder. */
function writeLzw(out: Bytes, minCodeSize: number, indices: Uint8Array) {
  out.byte(minCodeSize);
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let nextCode = endCode + 1;
  let codeSize = minCodeSize + 1;
  let table = new Map<number, number>();
  let block: number[] = [];
  let bits = 0;
  let shift = 0;

  const flushBlock = () => {
    out.byte(block.length);
    for (const value of block) out.byte(value);
    block = [];
  };
  const emit = (code: number) => {
    bits |= code << shift;
    shift += codeSize;
    while (shift >= 8) {
      block.push(bits & 255);
      if (block.length === 255) flushBlock();
      bits >>>= 8;
      shift -= 8;
    }
  };

  emit(clearCode);
  let current = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const next = indices[i]!;
    const key = (current << 8) | next;
    const known = table.get(key);
    if (known !== undefined) {
      current = known;
      continue;
    }
    emit(current);
    if (nextCode === 4096) {
      emit(clearCode);
      nextCode = endCode + 1;
      codeSize = minCodeSize + 1;
      table = new Map();
    } else {
      if (nextCode >= 1 << codeSize) codeSize++;
      table.set(key, nextCode++);
    }
    current = next;
  }
  emit(current);
  emit(endCode);
  if (shift > 0) block.push(bits & 255);
  if (block.length) flushBlock();
  out.byte(0);
}

/**
 * An endlessly looping GIF from same-sized RGBA frames; `delays` are in hundredths of a second.
 * A pixel that shows the same colour as the frame before is left transparent, which shrinks the file a lot.
 */
export function encodeGif(width: number, height: number, frames: Uint8ClampedArray[], delays: number[], colors = 256): Uint8Array {
  const palette = paletteOf(frames, Math.max(2, Math.min(255, colors - 1)));
  const transparent = palette.length;
  let tableBits = 1;
  while (1 << tableBits < palette.length + 1) tableBits++;
  const nearest = indexer(palette);

  const out = new Bytes();
  out.text("GIF89a");
  out.word(width);
  out.word(height);
  out.byte(0x80 | 0x70 | (tableBits - 1));
  out.byte(0);
  out.byte(0);
  for (let i = 0; i < 1 << tableBits; i++) {
    const [r, g, b] = palette[i] ?? [0, 0, 0];
    out.byte(r!);
    out.byte(g!);
    out.byte(b!);
  }
  out.byte(0x21);
  out.byte(0xff);
  out.byte(11);
  out.text("NETSCAPE2.0");
  out.byte(3);
  out.byte(1);
  out.word(0);
  out.byte(0);

  const shown = new Int16Array(width * height).fill(-1);
  const indices = new Uint8Array(width * height);
  frames.forEach((frame, index) => {
    for (let p = 0; p < indices.length; p++) {
      const color = nearest(frame[p * 4]!, frame[p * 4 + 1]!, frame[p * 4 + 2]!);
      if (color === shown[p]) indices[p] = transparent;
      else indices[p] = shown[p] = color;
    }
    out.byte(0x21);
    out.byte(0xf9);
    out.byte(4);
    // Leave each frame in place, so the next one's transparent pixels show it through.
    out.byte((1 << 2) | 1);
    out.word(Math.max(2, Math.round(delays[index] ?? 10)));
    out.byte(transparent);
    out.byte(0);
    out.byte(0x2c);
    out.word(0);
    out.word(0);
    out.word(width);
    out.word(height);
    out.byte(0);
    writeLzw(out, Math.max(2, tableBits), indices);
  });
  out.byte(0x3b);
  return out.result();
}
