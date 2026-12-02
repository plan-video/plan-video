/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Cleaning up a clip's own sound on this device: steady noise taken out, and the loudness evened out.

export type CleanSettings = { noise: boolean; loudness: boolean };

/** Where short-form apps play everything; louder gets turned down by them, quieter sounds weak next to other posts. */
export const LOUDNESS_TARGET = -14;
/** The limiter's ceiling, a little under full scale so the AAC encoder doesn't clip it. */
export const PEAK_CEILING = 10 ** (-1 / 20);
const MOST_BOOST_DB = 24;
const MOST_CUT_DB = -20;

const SIZE = 2048;
const HOP = SIZE / 4;
/** How far the steady noise is pulled down at most, so voices over it don't sound underwater. */
const NOISE_FLOOR = 0.12;
const OVER_SUBTRACT = 3;
const SPREAD = 2;
/** The share of a clip's quietest moments the noise is learnt from. */
const QUIET_SHARE = 0.2;

export function cleanSound(channels: Float32Array[], sampleRate: number, settings: CleanSettings): Float32Array[] {
  let out = channels;
  if (settings.noise) out = out.map((channel) => reduceNoise(channel));
  if (settings.loudness) out = evenLoudness(out, sampleRate);
  return out;
}

/** Pulls down whatever stays the same through the clip (hum, fans, hiss), learnt from its quietest moments. */
export function reduceNoise(input: Float32Array): Float32Array {
  const bins = SIZE / 2 + 1;
  const starts: number[] = [];
  for (let start = -SIZE + HOP; start < input.length; start += HOP) starts.push(start);
  if (starts.length < 8) return input;

  const fft = fftOf(SIZE);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const frame = (start: number) => {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (input[start + i] ?? 0) * fft.window[i]!;
      im[i] = 0;
    }
    fft.run(re, im, false);
  };

  // Digital silence (padding, a muted stretch) says nothing about the noise.
  const energy = starts.map((start) => {
    let sum = 0;
    for (let i = Math.max(0, start); i < Math.min(input.length, start + SIZE); i++) sum += input[i]! * input[i]!;
    return sum;
  });
  const heard = starts.map((_, i) => i).filter((i) => energy[i]! > 1e-9);
  if (!heard.length) return input;
  heard.sort((a, b) => energy[a]! - energy[b]!);
  const quiet = heard.slice(0, Math.max(1, Math.round(heard.length * QUIET_SHARE)));
  const noise = new Float64Array(bins);
  for (const index of quiet) {
    frame(starts[index]!);
    for (let b = 0; b < bins; b++) noise[b]! += re[b]! * re[b]! + im[b]! * im[b]!;
  }
  for (let b = 0; b < bins; b++) noise[b]! /= quiet.length;

  const out = new Float64Array(input.length);
  const powers = new Float64Array(bins);
  const gain = new Float64Array(bins).fill(1);
  for (const start of starts) {
    frame(start);
    for (let b = 0; b < bins; b++) powers[b] = re[b]! * re[b]! + im[b]! * im[b]!;
    for (let b = 0; b < bins; b++) {
      // Judged on the power around each bin: a lone noisy bin doesn't open, a voice's spread does.
      let power = 0;
      let count = 0;
      for (let k = Math.max(0, b - SPREAD); k <= Math.min(bins - 1, b + SPREAD); k++, count++) power += powers[k]!;
      power /= count;
      const next = Math.max(NOISE_FLOOR, power > 0 ? Math.sqrt(Math.max(0, 1 - (OVER_SUBTRACT * noise[b]!) / power)) : 0);
      // Opens at once for a word, closes slowly after it: the warble of a gate that flickers is worse than the noise.
      gain[b] = next >= gain[b]! ? next : gain[b]! * 0.7 + next * 0.3;
    }
    for (let b = 0; b < bins; b++) {
      re[b]! *= gain[b]!;
      im[b]! *= gain[b]!;
      if (b > 0 && b < SIZE / 2) {
        re[SIZE - b] = re[b]!;
        im[SIZE - b] = -im[b]!;
      }
    }
    fft.run(re, im, true);
    for (let i = 0; i < SIZE; i++) {
      const at = start + i;
      if (at >= 0 && at < out.length) out[at]! += re[i]! * fft.window[i]!;
    }
  }
  // A periodic Hann window, squared, sums to 1.5 at a quarter-size hop.
  const result = new Float32Array(input.length);
  for (let i = 0; i < out.length; i++) result[i] = out[i]! / 1.5;
  return result;
}

/** Integrated loudness in LUFS (ITU-R BS.1770), or null when nothing in it is loud enough to measure. */
export function loudness(channels: Float32Array[], sampleRate: number): number | null {
  const block = Math.round(0.4 * sampleRate);
  const step = Math.round(0.1 * sampleRate);
  const length = channels[0]?.length ?? 0;
  if (length < block) return null;
  const weighted = channels.map((channel) => kWeighted(channel, sampleRate));
  const powers: number[] = [];
  for (let start = 0; start + block <= length; start += step) {
    let sum = 0;
    for (const channel of weighted) {
      let squares = 0;
      for (let i = start; i < start + block; i++) squares += channel[i]! * channel[i]!;
      sum += squares / block;
    }
    powers.push(sum);
  }
  const lufs = (power: number) => -0.691 + 10 * Math.log10(power);
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const loudEnough = powers.filter((power) => power > 0 && lufs(power) > -70);
  if (!loudEnough.length) return null;
  const relative = lufs(mean(loudEnough)) - 10;
  const gated = loudEnough.filter((power) => lufs(power) > relative);
  return lufs(mean(gated));
}

/** Brought to `LOUDNESS_TARGET`, with a limiter catching what would go over `PEAK_CEILING`. */
export function evenLoudness(channels: Float32Array[], sampleRate: number): Float32Array[] {
  const measured = loudness(channels, sampleRate);
  if (measured === null) return channels;
  const decibels = Math.min(MOST_BOOST_DB, Math.max(MOST_CUT_DB, LOUDNESS_TARGET - measured));
  const scale = 10 ** (decibels / 20);
  const scaled = channels.map((channel) => channel.map((sample) => sample * scale));
  return limited(scaled, sampleRate);
}

/** Never over the ceiling: the gain drops just before a peak (a 5 ms look-ahead) and recovers over 150 ms. */
function limited(channels: Float32Array[], sampleRate: number): Float32Array[] {
  const length = channels[0]?.length ?? 0;
  const ahead = Math.max(1, Math.round(0.005 * sampleRate));
  const release = 1 - Math.exp(-1 / (0.15 * sampleRate));
  const needed = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    let peak = 0;
    for (const channel of channels) peak = Math.max(peak, Math.abs(channel[i]!));
    needed[i] = peak > PEAK_CEILING ? PEAK_CEILING / peak : 1;
  }
  // The lowest gain needed over the next `ahead` samples, then averaged over the last `ahead`: every
  // sample's average includes a window that saw it, so it never lets a peak through, and it has no step.
  const lowest = new Float64Array(length);
  const queue = new Int32Array(length + ahead + 1);
  let head = 0;
  let tail = 0;
  for (let i = length - 1; i >= 0; i--) {
    while (tail > head && needed[queue[tail - 1]!]! >= needed[i]!) tail--;
    queue[tail++] = i;
    while (queue[head]! > i + ahead) head++;
    lowest[i] = needed[queue[head]!]!;
  }
  const gain = new Float64Array(length);
  let sum = 0;
  let previous = 1;
  for (let i = 0; i < length; i++) {
    sum += lowest[i]!;
    if (i >= ahead + 1) sum -= lowest[i - ahead - 1]!;
    const smooth = sum / Math.min(i + 1, ahead + 1);
    previous = Math.min(smooth, previous + (1 - previous) * release);
    gain[i] = previous;
  }
  return channels.map((channel) => channel.map((sample, i) => Math.max(-PEAK_CEILING, Math.min(PEAK_CEILING, sample * gain[i]!))));
}

/** The two BS.1770 filters: a high shelf for how the head hears, then a high-pass. */
function kWeighted(input: Float32Array, sampleRate: number): Float64Array {
  const shelf = (() => {
    const K = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
    const Q = 0.7071752369554196;
    const Vh = 10 ** (3.999843853973347 / 20);
    const Vb = Vh ** 0.4996667741545416;
    const a0 = 1 + K / Q + K * K;
    return { b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  })();
  const highPass = (() => {
    const K = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
    const Q = 0.5003270373238773;
    const a0 = 1 + K / Q + K * K;
    return { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  })();
  return biquad(biquad(input, shelf), highPass);
}

function biquad(input: ArrayLike<number>, { b, a }: { b: number[]; a: number[] }): Float64Array {
  const out = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i]!;
    const y = b[0]! * x + b[1]! * x1 + b[2]! * x2 - a[0]! * y1 - a[1]! * y2;
    out[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  return out;
}

type Fft = { window: Float64Array; run(re: Float64Array, im: Float64Array, inverse: boolean): void };
const ffts = new Map<number, Fft>();

/** An in-place radix-2 FFT of `size` (a power of two), with its periodic Hann window. */
function fftOf(size: number): Fft {
  const made = ffts.get(size);
  if (made) return made;
  const bits = Math.log2(size);
  const reversed = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    reversed[i] = r;
  }
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = Math.sin((2 * Math.PI * i) / size);
  }
  const window = new Float64Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const fft: Fft = {
    window,
    run(re, im, inverse) {
      for (let i = 0; i < size; i++) {
        const j = reversed[i]!;
        if (j > i) {
          [re[i], re[j]] = [re[j]!, re[i]!];
          [im[i], im[j]] = [im[j]!, im[i]!];
        }
      }
      const sign = inverse ? 1 : -1;
      for (let half = 1; half < size; half *= 2) {
        const stride = size / (half * 2);
        for (let start = 0; start < size; start += half * 2) {
          for (let k = 0; k < half; k++) {
            const wr = cos[k * stride]!;
            const wi = sign * sin[k * stride]!;
            const a = start + k;
            const b = a + half;
            const tr = re[b]! * wr - im[b]! * wi;
            const ti = re[b]! * wi + im[b]! * wr;
            re[b] = re[a]! - tr;
            im[b] = im[a]! - ti;
            re[a]! += tr;
            im[a]! += ti;
          }
        }
      }
      if (inverse) for (let i = 0; i < size; i++) re[i]! /= size;
    },
  };
  ffts.set(size, fft);
  return fft;
}
