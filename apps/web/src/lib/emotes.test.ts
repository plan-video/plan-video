import { describe, expect, it } from "vitest";

import { clipOfLink, frameDelays, frameTimes, thinned, MOST_FRAMES, TOP_FPS } from "./emotes";
import { encodeGif } from "./gif-encode";

/** A plain GIF reader: the frames as a viewer composes them, plus each frame's delay and the loop count. */
function readGif(bytes: Uint8Array) {
  let at = 0;
  const byte = () => bytes[at++]!;
  const word = () => byte() | (byte() << 8);
  expect(String.fromCharCode(...bytes.slice(0, 6))).toBe("GIF89a");
  at = 6;
  const width = word();
  const height = word();
  const packed = byte();
  at += 2;
  const table: number[][] = [];
  for (let i = 0; i < 1 << ((packed & 7) + 1); i++) table.push([byte(), byte(), byte()]);

  const canvas = new Uint8Array(width * height * 3);
  const frames: Uint8Array[] = [];
  const delays: number[] = [];
  let loops: number | undefined;
  let transparent = -1;
  for (;;) {
    const kind = byte();
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = byte();
      const blocks: number[][] = [];
      for (let size = byte(); size; size = byte()) blocks.push([...bytes.slice(at, (at += size))]);
      if (label === 0xf9) {
        const [flags, lo, hi, index] = blocks[0]!;
        delays.push(lo! | (hi! << 8));
        transparent = flags! & 1 ? index! : -1;
      } else if (label === 0xff && String.fromCharCode(...blocks[0]!) === "NETSCAPE2.0") loops = blocks[1]![1]! | (blocks[1]![2]! << 8);
      continue;
    }
    expect(kind).toBe(0x2c);
    at += 8;
    byte();
    const minSize = byte();
    const data: number[] = [];
    for (let size = byte(); size; size = byte()) data.push(...bytes.slice(at, (at += size)));
    const indices = unLzw(data, minSize, width * height);
    for (let p = 0; p < width * height; p++) {
      if (indices[p] === transparent) continue;
      canvas.set(table[indices[p]!]!, p * 3);
    }
    frames.push(canvas.slice());
  }
  return { width, height, frames, delays, loops };
}

function unLzw(data: number[], minSize: number, pixels: number): number[] {
  const clear = 1 << minSize;
  let size = minSize + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => [i]);
    size = minSize + 1;
  };
  reset();
  const out: number[] = [];
  let bit = 0;
  let previous: number[] | null = null;
  while (out.length < pixels) {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3]! >> (bit & 7)) & 1) << i;
    if (code === clear) {
      reset();
      previous = null;
      continue;
    }
    if (code === clear + 1) break;
    const entry: number[] = code < dict.length ? dict[code]! : [...previous!, previous![0]!];
    out.push(...entry);
    if (previous && dict.length < 4096) dict.push([...previous, entry[0]!]);
    if (dict.length === 1 << size && size < 12) size++;
    previous = entry;
  }
  return out;
}

function frameOf(width: number, height: number, color: (x: number, y: number) => [number, number, number]) {
  const frame = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      frame.set([...color(x, y), 255], (y * width + x) * 4);
    }
  return frame;
}

const rgb = (frame: Uint8ClampedArray) => Uint8Array.from(frame.filter((_, i) => i % 4 !== 3));

describe("encodeGif", () => {
  it("plays back every frame exactly when they share few colours, looping forever", () => {
    const red: [number, number, number] = [220, 30, 40];
    const blue: [number, number, number] = [20, 60, 200];
    const white: [number, number, number] = [255, 255, 255];
    const frames = [
      frameOf(9, 7, (x) => (x < 4 ? red : blue)),
      frameOf(9, 7, (x, y) => (y === 3 ? white : x < 4 ? red : blue)),
      frameOf(9, 7, () => blue),
    ];
    const gif = readGif(encodeGif(9, 7, frames, [5, 5, 10]));
    expect(gif.width).toBe(9);
    expect(gif.loops).toBe(0);
    expect(gif.delays).toEqual([5, 5, 10]);
    expect(gif.frames.map((frame) => [...frame])).toEqual(frames.map((frame) => [...rgb(frame)]));
  });

  it("survives the LZW table filling up and starting over", () => {
    // Noise defeats LZW, so 120×120 runs well past 4096 codes in one frame.
    let seed = 7;
    const noise = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 6;
    const shades: [number, number, number][] = [
      [0, 0, 0],
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 0],
      [255, 255, 255],
    ];
    const frames = [frameOf(120, 120, () => shades[noise()]!), frameOf(120, 120, () => shades[noise()]!)];
    const gif = readGif(encodeGif(120, 120, frames, [10, 10]));
    expect(gif.frames.map((frame) => [...frame])).toEqual(frames.map((frame) => [...rgb(frame)]));
  });

  it("keeps a photo's colours close with a small palette", () => {
    const frames = [frameOf(64, 64, (x, y) => [x * 4, y * 4, 128])];
    const [shown] = readGif(encodeGif(64, 64, frames, [10], 32)).frames;
    const source = rgb(frames[0]!);
    let worst = 0;
    for (let i = 0; i < source.length; i++) worst = Math.max(worst, Math.abs(source[i]! - shown![i]!));
    expect(worst).toBeLessThan(40);
  });
});

describe("emote timing", () => {
  it("never takes more frames than Twitch allows", () => {
    expect(frameTimes(0, 10, TOP_FPS)).toHaveLength(MOST_FRAMES);
    expect(frameTimes(4, 6.5, TOP_FPS)).toHaveLength(50);
    expect(frameTimes(4, 6.5, TOP_FPS)[0]).toBe(4);
  });

  it("keeps the loop as long as the moment whatever the frame count", () => {
    for (const [count, seconds] of [
      [50, 2.5],
      [37, 2.5],
      [7, 1],
      [60, 3],
    ] as const) {
      const delays = frameDelays(count, seconds);
      expect(delays).toHaveLength(count);
      expect(delays.reduce((a, b) => a + b, 0)).toBe(Math.round(seconds * 100));
      expect(Math.max(...delays) - Math.min(...delays)).toBeLessThanOrEqual(1);
    }
  });

  it("thins frames evenly to a lower rate", () => {
    const frames = Array.from({ length: 60 }, (_, i) => i);
    expect(thinned(frames, 20)).toBe(frames);
    expect(thinned(frames, 10)).toEqual(Array.from({ length: 30 }, (_, i) => i * 2));
    expect(thinned(frames, 15)).toHaveLength(45);
  });
});

describe("clipOfLink", () => {
  it("reads Twitch and Kick clip links in the shapes people copy them", () => {
    expect(clipOfLink("https://clips.twitch.tv/FunnyBraveOtterPogChamp-AbC_12")).toBe("twclip:FunnyBraveOtterPogChamp-AbC_12");
    expect(clipOfLink("clips.twitch.tv/FunnyOtter?tt_medium=clips_api")).toBe("twclip:FunnyOtter");
    expect(clipOfLink("https://www.twitch.tv/lirik/clip/FunnyOtter-x1?filter=clips")).toBe("twclip:FunnyOtter-x1");
    expect(clipOfLink("https://m.twitch.tv/lirik/clip/FunnyOtter")).toBe("twclip:FunnyOtter");
    expect(clipOfLink("https://clips.twitch.tv/embed?clip=FunnyOtter&parent=x")).toBe("twclip:FunnyOtter");
    expect(clipOfLink(" https://kick.com/xqc/clips/clip_01HZX3K8M9Q2W4E6R8T0Y2U4I6 ")).toBe("kickclip:clip_01HZX3K8M9Q2W4E6R8T0Y2U4I6");
    expect(clipOfLink("https://kick.com/xqc?clip=clip_01HZX3K8M9Q2W4E6R8T0Y2U4I6")).toBe("kickclip:clip_01HZX3K8M9Q2W4E6R8T0Y2U4I6");
  });

  it("turns down streams, channels and other sites", () => {
    for (const link of ["https://www.twitch.tv/videos/2345678901", "https://www.twitch.tv/lirik", "https://kick.com/xqc", "https://youtube.com/clip/Ugkx", "https://evil.com/lirik/clip/FunnyOtter", "https://clips.twitch.tv.evil.com/FunnyOtter", "not a link", ""]) {
      expect(clipOfLink(link)).toBeNull();
    }
  });
});
