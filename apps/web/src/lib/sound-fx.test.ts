/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { SOUND_FX, SOUND_FX_RATE, renderSoundFx } from "./sound-fx";
import { encodeWav } from "./wav";

describe("sound effects", () => {
  for (const { id } of SOUND_FX) {
    it(`${id} is audible, levelled and starts and ends silent`, () => {
      const [left, right] = renderSoundFx(id);
      expect(left.length).toBe(right.length);
      expect(left.length).toBeGreaterThan(SOUND_FX_RATE * 0.03);

      let peak = 0;
      for (const channel of [left, right]) {
        for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
        expect(channel[0]).toBeCloseTo(0, 3);
        expect(channel[channel.length - 1]).toBeCloseTo(0, 3);
      }
      expect(peak).toBeCloseTo(0.7, 3);
    });
  }

  it("renders the same bytes every time, so adding one twice reuses the file", () => {
    const first = new Uint8Array(encodeWav(renderSoundFx("glitch"), SOUND_FX_RATE));
    const second = new Uint8Array(encodeWav(renderSoundFx("glitch"), SOUND_FX_RATE));
    expect(Buffer.compare(first, second)).toBe(0);
  });
});

describe("encodeWav", () => {
  const read = (buffer: ArrayBuffer) => new DataView(buffer);

  it("writes a header that matches the samples", () => {
    const view = read(encodeWav([new Float32Array(3), new Float32Array(3)], 48_000));
    expect(view.byteLength).toBe(44 + 3 * 2 * 2);
    expect(view.getUint32(4, true)).toBe(36 + 12);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(28, true)).toBe(48_000 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint32(40, true)).toBe(12);
  });

  it("clamps samples past full scale instead of wrapping them", () => {
    const view = read(encodeWav([Float32Array.of(2, -2, 1, -1)], 48_000));
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(32767);
    expect(view.getInt16(50, true)).toBe(-32768);
  });
});
