/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { OPENING_SOUNDS, SITE_SOUNDS, SOUNDS, SOUND_FX, isSoundFxId, soundFx } from "./sound-fx";
import { encodeWav } from "./wav";

const FOLDER = new URL("../../../../assets/sounds/effects/", import.meta.url);
const SITE_FOLDER = new URL("../../site/sounds/", import.meta.url);
const OPENING_FOLDER = new URL("openings/", SITE_FOLDER);
const wavs = (folder: URL) => readdirSync(folder).filter((name) => name.endsWith(".wav")).sort();
const files = (ids: string[]) => ids.map((id) => `${id}.wav`).sort();

describe("sound effects", () => {
  it("lists every recording once, with its credit", () => {
    const ids = Object.keys(SOUNDS);
    expect(wavs(FOLDER)).toEqual(files(ids));
    const credits = readFileSync(new URL("../CREDITS.md", FOLDER), "utf8");
    expect(ids.filter((id) => !credits.includes(`effects/${id}.wav`))).toEqual([]);
  });

  it.runIf(existsSync(SITE_FOLDER))("lists every one of the site's, each with its file", () => {
    expect(wavs(SITE_FOLDER)).toEqual(files(Object.keys(SITE_SOUNDS)));
    expect(Object.values(SITE_SOUNDS).filter((sound) => !sound.url)).toEqual([]);
    expect(SOUND_FX.map((sound) => sound.id)).toEqual(Object.keys(SITE_SOUNDS));
    expect(wavs(OPENING_FOLDER)).toEqual(files(Object.keys(OPENING_SOUNDS)));
    expect(Object.values(OPENING_SOUNDS).filter((sound) => !sound.url)).toEqual([]);
  });

  it("still plays every sound a clip could be saved with before", () => {
    const before = ["whoosh", "swipe", "pop", "bubble", "click", "shutter", "ding", "chime", "notification", "wrong", "impact", "riser", "bassDrop", "glitch", "heartbeat", "crickets", "typing"];
    expect(before.filter((id) => !isSoundFxId(id))).toEqual([]);
  });

  it("still plays something for a saved sound that was taken down", () => {
    expect(soundFx("takenDown")).toMatchObject({ id: "pop", seconds: SOUNDS.pop.seconds });
    expect(isSoundFxId("takenDown")).toBe(false);
  });

  const sounds = [...Object.entries(SOUNDS).map(([id, sound]) => ({ id, folder: FOLDER, ...sound })), ...Object.entries(SITE_SOUNDS).map(([id, sound]) => ({ id, folder: SITE_FOLDER, ...sound })), ...Object.entries(OPENING_SOUNDS).map(([id, sound]) => ({ id, folder: OPENING_FOLDER, ...sound }))];
  for (const { id, folder, seconds, shape } of sounds) {
    it(`${folder !== FOLDER ? "the site's " : ""}${id} runs as long and looks as listed, and starts and ends silent`, () => {
      const file = readFileSync(new URL(`${id}.wav`, folder));
      const data = file.indexOf("data", 12);
      expect([file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)]).toEqual([1, 48_000, 16]);
      const samples = Array.from({ length: file.readUInt32LE(data + 4) / 2 }, (_, i) => file.readInt16LE(data + 8 + i * 2) / 32768);

      expect(samples.length / 48_000).toBeCloseTo(seconds, 2);
      const peaks = shape.map((_, bar) => samples.slice(Math.floor((bar * samples.length) / shape.length), Math.floor(((bar + 1) * samples.length) / shape.length)).reduce((most, sample) => Math.max(most, Math.abs(sample)), 0));
      const loudest = Math.max(...peaks);
      expect(loudest).toBeGreaterThan(0.2);
      expect(loudest).toBeLessThan(0.9);
      peaks.forEach((peak, bar) => expect(Math.abs((100 * peak) / loudest - shape[bar]!)).toBeLessThanOrEqual(1));
      expect(samples[0]).toBeCloseTo(0, 2);
      expect(samples.at(-1)).toBeCloseTo(0, 2);
    });
  }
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
