/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { LOUDNESS_TARGET, PEAK_CEILING, evenLoudness, loudness, reduceNoise } from "./clean-sound";

const RATE = 48_000;

function noise(seconds: number, level: number, seed = 1): Float32Array {
  let state = seed;
  return Float32Array.from({ length: seconds * RATE }, () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return (state / 2 ** 30 - 1) * level;
  });
}

const tone = (seconds: number, level: number, hz = 440) => Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE) * level);
const rms = (samples: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / (to - from));
};
const db = (ratio: number) => 20 * Math.log10(ratio);
const peak = (channels: Float32Array[]) => Math.max(...channels.map((channel) => channel.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)));

describe("reduceNoise", () => {
  it("pulls steady noise down and keeps what's said over it", () => {
    const hiss = noise(4, 0.02);
    const voice = tone(4, 0.05);
    const mixed = hiss.map((sample, i) => sample + (i >= 2 * RATE ? voice[i]! : 0));
    const out = reduceNoise(mixed);
    expect(out.length).toBe(mixed.length);
    // The quiet half was only noise.
    expect(db(rms(out, RATE / 2, RATE + RATE / 2) / rms(mixed, RATE / 2, RATE + RATE / 2))).toBeLessThan(-12);
    const spoken = [2.5 * RATE, 3.5 * RATE] as const;
    expect(Math.abs(db(rms(out, ...spoken) / rms(voice, ...spoken)))).toBeLessThan(0.5);
  });

  it("leaves a clip too short to learn from, or silent, as it was", () => {
    const short = noise(0.02, 0.1);
    expect(reduceNoise(short)).toBe(short);
    const silent = new Float32Array(RATE);
    expect(reduceNoise(silent)).toBe(silent);
  });
});

describe("loudness", () => {
  it("reads a full-scale 1 kHz tone on one channel as -3 LUFS", () => {
    expect(loudness([tone(3, 1, 1000)], RATE)).toBeCloseTo(-3.01, 1);
  });

  it("has nothing to say about silence", () => {
    expect(loudness([new Float32Array(RATE * 2)], RATE)).toBeNull();
  });
});

describe("evenLoudness", () => {
  it("brings a quiet clip up to the target", () => {
    const out = evenLoudness([tone(3, 0.02, 1000), tone(3, 0.02, 1000)], RATE);
    expect(loudness(out, RATE)).toBeCloseTo(LOUDNESS_TARGET, 0);
    expect(peak(out)).toBeLessThanOrEqual(PEAK_CEILING);
  });

  it("turns a loud clip down", () => {
    const out = evenLoudness([tone(3, 0.9, 1000)], RATE);
    expect(loudness(out, RATE)).toBeCloseTo(LOUDNESS_TARGET, 0);
  });

  it("never lets a bang go over the ceiling when it lifts the rest", () => {
    const quiet = tone(3, 0.05, 1000);
    for (let i = RATE; i < RATE + 20; i++) quiet[i] = i % 2 ? 0.95 : -0.95;
    const out = evenLoudness([quiet], RATE);
    expect(peak(out)).toBeLessThanOrEqual(PEAK_CEILING);
    // The rest still came up.
    expect(db(rms(out[0]!, 2 * RATE, 3 * RATE) / rms(quiet, 2 * RATE, 3 * RATE))).toBeGreaterThan(10);
  });
});
