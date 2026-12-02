/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Every sound is computed here, so plan.video owns them outright and a self-hosted copy needs no files or service.
// Each has a fixed seed: the same bytes every time, so adding one twice reuses the file.

import { msg } from "@/lib/i18n";
import { encodeWav } from "@/lib/wav";

export const SOUND_FX_RATE = 48_000;

const PEAK = 0.7;
const FADE_IN_SECONDS = 0.001;
const FADE_OUT_SECONDS = 0.008;
const TAU = Math.PI * 2;

type Stereo = [Float32Array, Float32Array];
type Random = () => number;

function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const frames = (seconds: number) => Math.round(seconds * SOUND_FX_RATE);

function noise(length: number, random: Random): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = random() * 2 - 1;
  return out;
}

/** A biquad whose cutoff follows `frequency(position)`, position running 0 to 1. */
function filtered(input: Float32Array, kind: "band" | "low", frequency: (position: number) => number, q: number): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const omega = (TAU * Math.min(frequency(i / input.length), SOUND_FX_RATE * 0.45)) / SOUND_FX_RATE;
    const alpha = Math.sin(omega) / (2 * q);
    const cos = Math.cos(omega);
    const a0 = 1 + alpha;
    const b0 = kind === "band" ? alpha : (1 - cos) / 2;
    const b1 = kind === "band" ? 0 : 1 - cos;
    const b2 = kind === "band" ? -alpha : (1 - cos) / 2;
    const x0 = input[i]!;
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/** `pitch` is in hertz at each moment, so a slide stays continuous. */
function oscillator(length: number, pitch: (seconds: number) => number, shape: (phase: number) => number = Math.sin): Float32Array {
  const out = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    out[i] = shape(phase);
    phase += (TAU * pitch(i / SOUND_FX_RATE)) / SOUND_FX_RATE;
  }
  return out;
}

const saw = (phase: number) => (phase / Math.PI) % 2 - 1;
const square = (phase: number) => (Math.sin(phase) >= 0 ? 0.6 : -0.6);
const slide = (from: number, to: number, position: number) => from * Math.pow(to / from, Math.min(1, position));

function shaped(input: Float32Array, envelope: (seconds: number) => number): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = input[i]! * envelope(i / SOUND_FX_RATE);
  return out;
}

function mixInto(target: Float32Array, source: Float32Array, at = 0, gain = 1): void {
  const offset = frames(at);
  for (let i = 0; i < source.length && offset + i < target.length; i++) target[offset + i]! += source[i]! * gain;
}

const mono = (channel: Float32Array): Stereo => [channel, channel.slice()];

function bell(length: number, pitch: number, ring: number): Float32Array {
  const out = new Float32Array(length);
  const partials = [[1, 1, 1], [2.01, 0.5, 0.7], [2.76, 0.32, 0.45], [5.4, 0.12, 0.2]] as const;
  for (const [ratio, gain, decay] of partials) {
    mixInto(out, shaped(oscillator(length, () => pitch * ratio), (t) => Math.exp(-t / (ring * decay))), 0, gain);
  }
  return out;
}

function tick(length: number, random: Random, center: number, ring: number): Float32Array {
  return shaped(filtered(noise(length, random), "band", () => center, 1.4), (t) => Math.exp(-t / ring));
}

function sweep(seconds: number, random: Random, path: (position: number) => number, q: number): Stereo {
  const length = frames(seconds);
  const body = filtered(noise(length, random), "band", path, q);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const position = i / length;
    const swell = Math.sin(Math.PI * position) ** 2;
    const pan = (position * Math.PI) / 2;
    left[i] = body[i]! * swell * Math.cos(pan);
    right[i] = body[i]! * swell * Math.sin(pan);
  }
  return [left, right];
}

const RENDERERS = {
  whoosh: { seed: 11, render: (random) => sweep(0.9, random, (p) => (p < 0.5 ? slide(280, 3400, p * 2) : slide(3400, 420, (p - 0.5) * 2)), 1.1) },
  swipe: { seed: 12, render: (random) => sweep(0.32, random, (p) => slide(900, 7000, p), 0.9) },
  pop: {
    seed: 13,
    render: (random) => {
      const length = frames(0.14);
      const out = shaped(oscillator(length, (t) => slide(980, 170, t / 0.05)), (t) => Math.exp(-t / 0.028));
      mixInto(out, tick(frames(0.012), random, 3200, 0.002), 0, 0.5);
      return mono(out);
    },
  },
  bubble: {
    seed: 14,
    render: () => {
      const out = new Float32Array(frames(0.3));
      const blip = (from: number, to: number) => shaped(oscillator(frames(0.11), (t) => slide(from, to, t / 0.09)), (t) => Math.sin(Math.min(1, t / 0.11) * Math.PI) ** 2);
      mixInto(out, blip(340, 1100), 0);
      mixInto(out, blip(520, 1500), 0.14, 0.8);
      return mono(out);
    },
  },
  click: {
    seed: 15,
    render: (random) => {
      const length = frames(0.05);
      const out = tick(length, random, 3600, 0.005);
      mixInto(out, shaped(oscillator(length, () => 2200), (t) => Math.exp(-t / 0.004)), 0, 0.5);
      return mono(out);
    },
  },
  shutter: {
    seed: 16,
    render: (random) => {
      const out = new Float32Array(frames(0.26));
      mixInto(out, tick(frames(0.08), random, 2400, 0.012), 0);
      mixInto(out, filtered(tick(frames(0.1), random, 1500, 0.02), "low", () => 3000, 0.7), 0.1, 1.2);
      return mono(out);
    },
  },
  ding: { seed: 17, render: () => mono(bell(frames(1.5), 1568, 0.42)) },
  chime: {
    seed: 18,
    render: () => {
      const out = new Float32Array(frames(1.1));
      [1047, 1319, 1568].forEach((pitch, index) => mixInto(out, bell(frames(0.85), pitch, 0.22), index * 0.11, 0.8));
      return mono(out);
    },
  },
  notification: {
    seed: 19,
    render: () => {
      const out = new Float32Array(frames(0.55));
      const note = (pitch: number) => shaped(oscillator(frames(0.32), () => pitch), (t) => Math.min(1, t / 0.006) * Math.exp(-t / 0.09));
      mixInto(out, note(880), 0);
      mixInto(out, note(1319), 0.14);
      return mono(out);
    },
  },
  wrong: {
    seed: 20,
    render: () => {
      const out = new Float32Array(frames(0.7));
      const note = (pitch: number, seconds: number) =>
        shaped(filtered(oscillator(frames(seconds), () => pitch, square), "low", () => 1400, 0.7), (t) => Math.min(1, t / 0.008) * Math.min(1, (seconds - t) / 0.04));
      mixInto(out, note(233, 0.2), 0);
      mixInto(out, note(165, 0.42), 0.24);
      return mono(out);
    },
  },
  impact: {
    seed: 21,
    render: (random) => {
      const length = frames(1.6);
      const out = shaped(oscillator(length, (t) => slide(120, 36, t / 0.35)), (t) => Math.exp(-t / 0.42));
      mixInto(out, shaped(filtered(noise(length, random), "low", (p) => slide(5200, 160, p * 5), 0.8), (t) => Math.exp(-t / 0.13)), 0, 2.2);
      for (let i = 0; i < length; i++) out[i] = Math.tanh(out[i]! * 1.9);
      return mono(out);
    },
  },
  riser: {
    seed: 22,
    render: (random) => {
      const length = frames(2.8);
      const hiss = filtered(noise(length, random), "band", (p) => slide(240, 8200, p), 1.3);
      const tone = oscillator(length, (t) => slide(110, 880, t / 2.8), saw);
      const detuned = oscillator(length, (t) => slide(111.5, 892, t / 2.8), saw);
      const out = new Float32Array(length);
      for (let i = 0; i < length; i++) {
        const position = i / length;
        out[i] = (hiss[i]! * 2.4 + (tone[i]! + detuned[i]!) * 0.1) * position ** 2.4;
      }
      return mono(out);
    },
  },
  bassDrop: {
    seed: 23,
    render: (random) => {
      const length = frames(2);
      const out = shaped(oscillator(length, (t) => slide(760, 38, t / 1.5)), (t) => Math.exp(-t / 0.75));
      mixInto(out, shaped(filtered(noise(length, random), "low", (p) => slide(7000, 120, p * 1.3), 0.8), (t) => Math.exp(-t / 0.5)), 0, 0.7);
      for (let i = 0; i < length; i++) out[i] = Math.tanh(out[i]! * 1.5);
      return mono(out);
    },
  },
  glitch: {
    seed: 24,
    render: (random) => {
      const out = new Float32Array(frames(0.55));
      let at = 0;
      while (at < 0.5) {
        const seconds = 0.012 + random() * 0.04;
        const length = frames(seconds);
        if (random() > 0.22) {
          const pitch = 90 + random() * 1800;
          const source = random() > 0.5 ? oscillator(length, () => pitch, square) : noise(length, random);
          const hold = 2 + Math.floor(random() * 18);
          for (let i = 0; i < length; i++) source[i] = source[i - (i % hold)]!;
          mixInto(out, source, at, 0.5 + random() * 0.5);
        }
        at += seconds;
      }
      return mono(out);
    },
  },
  heartbeat: {
    seed: 25,
    render: () => {
      const out = new Float32Array(frames(1.05));
      const beat = () => shaped(oscillator(frames(0.3), (t) => slide(74, 42, t / 0.16)), (t) => Math.min(1, t / 0.006) * Math.exp(-t / 0.07));
      mixInto(out, beat(), 0);
      mixInto(out, beat(), 0.27, 0.72);
      return mono(out);
    },
  },
  crickets: {
    seed: 27,
    render: (random) => {
      const out = new Float32Array(frames(1.7));
      const pulse = (pitch: number) => shaped(oscillator(frames(0.02), () => pitch), (t) => Math.sin((Math.min(1, t / 0.02) * Math.PI)) ** 2);
      for (const [chirp, at] of [0, 0.5, 1.05].entries()) {
        const pitch = 4300 + random() * 250;
        for (let n = 0; n < 4; n++) mixInto(out, pulse(pitch), at + n * 0.034, chirp === 1 ? 0.8 : 1);
      }
      return mono(out);
    },
  },
  typing: {
    seed: 26,
    render: (random) => {
      const out = new Float32Array(frames(1.25));
      let at = 0;
      while (at < 1.1) {
        mixInto(out, tick(frames(0.03), random, 1800 + random() * 1700, 0.006), at, 0.65 + random() * 0.35);
        mixInto(out, tick(frames(0.03), random, 320, 0.009), at, 0.45);
        at += 0.075 + random() * 0.12;
      }
      return mono(out);
    },
  },
} satisfies Record<string, { seed: number; render: (random: Random) => Stereo }>;

export type SoundFxId = keyof typeof RENDERERS;

export const SOUND_FX: { id: SoundFxId; label: string }[] = [
  { id: "whoosh", label: msg("Whoosh") },
  { id: "swipe", label: msg("Swipe") },
  { id: "pop", label: msg("Pop") },
  { id: "bubble", label: msg("Bubble") },
  { id: "click", label: msg("Click") },
  { id: "shutter", label: msg("Shutter") },
  { id: "ding", label: msg("Ding") },
  { id: "chime", label: msg("Chime") },
  { id: "notification", label: msg("Notification") },
  { id: "wrong", label: msg("Wrong answer") },
  { id: "impact", label: msg("Impact") },
  { id: "riser", label: msg("Riser") },
  { id: "bassDrop", label: msg("Bass drop") },
  { id: "glitch", label: msg("Glitch") },
  { id: "heartbeat", label: msg("Heartbeat") },
  { id: "crickets", label: msg("Crickets") },
  { id: "typing", label: msg("Typing") },
];

/** Levelled to one peak so effects sit together, and ramped at both ends so neither starts or stops with a click. */
export function renderSoundFx(id: SoundFxId): Stereo {
  const { seed, render } = RENDERERS[id]!;
  const channels = render(seeded(seed));
  const fadeIn = frames(FADE_IN_SECONDS);
  const fadeOut = frames(FADE_OUT_SECONDS);

  let peak = 0;
  for (const channel of channels) {
    const length = channel.length;
    for (let i = 0; i < length; i++) {
      channel[i]! *= Math.min(1, i / fadeIn, (length - 1 - i) / fadeOut);
      peak = Math.max(peak, Math.abs(channel[i]!));
    }
  }

  const gain = peak > 0 ? PEAK / peak : 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
  }
  return channels;
}

export function soundFxFile(id: SoundFxId): File {
  return new File([encodeWav(renderSoundFx(id), SOUND_FX_RATE)], `${id}.wav`, { type: "audio/wav" });
}
