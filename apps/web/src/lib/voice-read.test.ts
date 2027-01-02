/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { prepareVoiceArt, readTalks, VOICE_ICON, VOICE_RATE, VOICE_STRIP, VOICE_WIDTH } from "@/lib/voice-read";

import type { Rgba } from "@/lib/kill-read";

/** A steady run of numbers from 0 to 1, the same for the same seed. */
function noise(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** An icon of blocks in colours of its own. */
function icon(seed: number): Rgba {
  const next = noise(seed);
  const blocks = Array.from({ length: 81 }, () => [next() * 255, next() * 255, next() * 255]);
  const data = new Uint8ClampedArray(VOICE_ICON * VOICE_ICON * 4);
  for (let i = 0; i < VOICE_ICON * VOICE_ICON; i++) data.set([...blocks[Math.floor(i / VOICE_ICON / 4) * 9 + Math.floor((i % VOICE_ICON) / 4)]!, 255], i * 4);
  return { data, width: VOICE_ICON, height: VOICE_ICON };
}

const AGENTS = ["Sova", "Sage", "Neon"].map((name, i) => ({ name, picture: icon(1000 + i * 77) }));
const WHITE = [240, 240, 240];
const YELLOW = [235, 200, 90];

type Row = { agent: string; name: number[] };

/** The strip with `rows` from the bottom up, `shift` pixels from where the list usually is, `stretch` times as wide. */
function strip(seed: number, rows: Row[], shift: { x: number; y: number }, stretch: number): Rgba {
  const width = VOICE_WIDTH;
  const { height } = VOICE_STRIP;
  const next = noise(seed);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([90 + next() * 30, 80 + next() * 30, 70 + next() * 30, 255], i * 4);
  rows.forEach((row, index) => {
    const left = 24 + shift.x;
    const top = Math.round(172 - index * 38.5) + shift.y;
    const { picture } = AGENTS.find((agent) => agent.name === row.agent)!;
    for (let y = 0; y < VOICE_ICON; y++) data.set((picture.data as Uint8ClampedArray).subarray(y * VOICE_ICON * 4, (y + 1) * VOICE_ICON * 4), ((top + y) * width + left) * 4);
    for (let y = 4; y < 18; y++) for (let x = 0; x < 20; x += 2) data.set([...row.name, 255], ((top + y) * width + left + VOICE_ICON + 4 + x) * 4);
  });
  const wide = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) wide.set(data.subarray((y * width + Math.floor(x / stretch)) * 4).subarray(0, 4), (y * width + x) * 4);
  return { data: wide, width, height };
}

async function* video(seconds: number, rows: (time: number) => Row[], { stretch = 1, ...shift } = { x: -5, y: 0, stretch: 1 }) {
  for (let i = 0; i < seconds * VOICE_RATE; i++) yield { time: i / VOICE_RATE, frame: strip(i + 1, rows(i / VOICE_RATE), shift, stretch) };
}

const art = prepareVoiceArt(AGENTS);

test.each([1, 4 / 3])("teammates are heard while they're on the list, stacked or alone, and you aren't, in a game %f times too wide", async (stretch) => {
  const { talks, me } = await readTalks(
    video(8, (time) => [
      ...(time >= 1 && time < 4 ? [{ agent: "Sova", name: WHITE }] : []),
      ...(time >= 2 && time < 7 ? [{ agent: "Neon", name: YELLOW }] : []),
      ...(time >= 3 && time < 5 ? [{ agent: "Sage", name: WHITE }] : []),
    ], { x: -5, y: 0, stretch }),
    art,
  );
  expect(me).toBe("Neon");
  expect(talks.map(({ agent }) => agent)).toEqual(["Sova", "Sage"]);
  expect(talks[0]!.start).toBeCloseTo(1);
  expect(talks[0]!.end).toBeCloseTo(4);
  expect(talks[1]!.start).toBeCloseTo(3);
  expect(talks[1]!.end).toBeCloseTo(5);
});

test("a breath doesn't end a talk, a longer silence does, and a click of the button isn't one", async () => {
  const at = (time: number) => (time >= 1 && time < 2) || (time >= 2.4 && time < 3) || (time >= 5 && time < 6) || (time >= 8 && time < 8.2);
  const { talks } = await readTalks(video(9, (time) => (at(time) ? [{ agent: "Sage", name: WHITE }] : [])), art);
  expect(talks.map(({ start, end }) => [Math.round(start * 5) / 5, Math.round(end * 5) / 5])).toEqual([[1, 3], [5, 6]]);
});

test("nothing is heard where the list isn't on screen", async () => {
  expect(await readTalks(video(4, () => []), art)).toEqual({ talks: [], me: null });
});
