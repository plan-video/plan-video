/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Photoshop's Curves and Hue/Saturation layers as colour in, colour out (0 to 1), for lookupTable (see icc-link.ts).

/** Points of a curve from the darkest up, 0 to 255 in and out. */
export type CurvePoints = [input: number, output: number][];
/** `curves` are those for red, green and blue together, then each alone; `hue` is in degrees, the rest -100 to 100. */
export type Adjustment = { type: "curves"; curves: (CurvePoints | null)[] } | { type: "hue"; hue: number; saturation: number; lightness: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The smooth curve Photoshop draws through `points` (a natural cubic spline), level beyond its ends. */
export function curveThrough(points: CurvePoints): (value: number) => number {
  const [xs, ys] = [0, 1].map((side) => points.map((point) => point[side] / 255));
  const last = xs.length - 1;
  if (last < 1) return (value) => value;
  // The bend at each point, none at the ends.
  const bend = xs.map(() => 0);
  const carry = xs.map(() => 0);
  for (let at = 1; at < last; at++) {
    const share = (xs[at] - xs[at - 1]) / (xs[at + 1] - xs[at - 1]);
    const by = share * bend[at - 1] + 2;
    const turn = (ys[at + 1] - ys[at]) / (xs[at + 1] - xs[at]) - (ys[at] - ys[at - 1]) / (xs[at] - xs[at - 1]);
    bend[at] = (share - 1) / by;
    carry[at] = ((6 * turn) / (xs[at + 1] - xs[at - 1]) - share * carry[at - 1]) / by;
  }
  bend[last] = 0;
  for (let at = last - 1; at >= 0; at--) bend[at] = at ? bend[at] * bend[at + 1] + carry[at] : 0;
  return (value) => {
    if (value <= xs[0]) return clamp(ys[0]);
    if (value >= xs[last]) return clamp(ys[last]);
    const at = xs.findIndex((x) => x > value) - 1;
    const wide = xs[at + 1] - xs[at];
    const [a, b] = [(xs[at + 1] - value) / wide, (value - xs[at]) / wide];
    return clamp(a * ys[at] + b * ys[at + 1] + (((a ** 3 - a) * bend[at] + (b ** 3 - b) * bend[at + 1]) * wide ** 2) / 6);
  };
}

function hueTurned([r, g, b]: readonly number[], degrees: number): number[] {
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
  const spread = high - low;
  if (!spread || degrees % 360 === 0) return [r, g, b];
  const sixth = high === r ? (g - b) / spread : high === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
  const turned = (((sixth + degrees / 60) % 6) + 6) % 6;
  return [5, 3, 1].map((from) => {
    const k = (from + turned) % 6;
    return high - spread * Math.max(0, Math.min(k, 4 - k, 1));
  });
}

/** What `adjustment` turns a colour into. */
export function adjusterOf(adjustment: Adjustment): (rgb: readonly number[]) => number[] {
  if (adjustment.type === "curves") {
    const [all, ...each] = [0, 1, 2, 3].map((index) => (adjustment.curves[index] ? curveThrough(adjustment.curves[index]) : (value: number) => value));
    return (rgb) => rgb.map((one, index) => all(each[index](one)));
  }
  const { hue } = adjustment;
  const [saturation, lightness] = [adjustment.saturation / 100, adjustment.lightness / 100];
  return (rgb) => {
    const color = hueTurned(rgb, hue);
    const [high, low] = [Math.max(...color), Math.min(...color)];
    const middle = (high + low) / 2;
    const vivid = high === low ? 0 : (high - low) / (middle < 0.5 ? high + low : 2 - high - low);
    const stretch = saturation <= 0 ? 1 + saturation : 1 / (saturation + vivid >= 1 ? Math.max(vivid, 1e-6) : 1 - saturation);
    return color.map((one) => {
      const kept = clamp(middle + (one - middle) * stretch);
      return clamp(lightness < 0 ? kept * (1 + lightness) : kept + (1 - kept) * lightness);
    });
  };
}
