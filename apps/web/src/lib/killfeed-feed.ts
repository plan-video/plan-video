/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { createStore, produce, type SetStoreFunction } from "solid-js/store";

/** As many as Valorant's shows at once, for a feed built by hand. Kills found in a video come in at their own times, so all are kept. */
export const MAX_FEED_ENTRIES = 7;

/** Read in full, so a drawing redraws when any setting changes. */
export const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export type Feed<T> = {
  entries: () => T[];
  selected: () => number;
  spec: () => T;
  /** As a store's setter would. */
  set: SetStoreFunction<T>;
  update: (change: (entry: T) => void) => void;
  select: (index: number) => void;
  /** Copies the edited entry in under it, changed by `next`, and edits the copy. */
  add: (next?: (copy: T) => void) => void;
  /** Then edits the one above it. */
  remove: () => void;
  /** Starts over with these, editing the first. */
  replace: (entries: T[]) => void;
  /** Changes every entry by `change`. */
  updateAll: (change: (entry: T) => void) => void;
};

export function createFeed<T extends object>(first: T): Feed<T> {
  const [feed, setFeed] = createStore<{ entries: T[] }>({ entries: [first] });
  const [selected, setSelected] = createSignal(0);
  const spec = () => feed.entries[selected()]!;
  const set = ((...args: unknown[]) => (setFeed as (...path: unknown[]) => void)("entries", selected(), ...args)) as SetStoreFunction<T>;
  return {
    entries: () => feed.entries,
    selected,
    spec,
    set,
    update: (change) => setFeed("entries", selected(), produce(change)),
    select: (index) => setSelected(Math.max(0, Math.min(feed.entries.length - 1, index))),
    add: (next) => {
      if (feed.entries.length >= MAX_FEED_ENTRIES) return;
      const at = selected() + 1;
      const copy = plain(spec());
      next?.(copy);
      setFeed("entries", (entries) => [...entries.slice(0, at), copy, ...entries.slice(at)]);
      setSelected(at);
    },
    remove: () => {
      if (feed.entries.length < 2) return;
      const at = selected();
      // The pick moves first, so nothing reads the entry while it is gone.
      setSelected(Math.max(0, at - 1));
      setFeed("entries", (entries) => entries.filter((_, index) => index !== at));
    },
    updateAll: (change) => setFeed(produce((state) => state.entries.forEach(change))),
    replace: (entries) => {
      if (!entries.length) return;
      setSelected(0);
      setFeed("entries", entries);
    },
  };
}

/** One cycle of a placed kill's vibrate loop, in seconds. */
export const VIBRATE_SECONDS = 0.5;

/** A placed kill's shine starts once it has come in, and crosses it in this long. */
export const SHINE_DELAY = 0.25;
export const SHINE_SECONDS = 0.7;
/** How far the light leans, in the kill's heights across its height. */
export const SHINE_SLANT = 0.6;
/** The light, in the kill's heights: a broad soft band and a slimmer streak trailing it, each a gaussian of `width`. */
export const SHINE_BANDS = [
  { at: 0, width: 0.3, strength: 0.75 },
  { at: -0.6, width: 0.1, strength: 0.85 },
] as const;

/** How far the light's middle starts and ends past the kill's edges, so all of it is off the kill. */
const shineReach = (height: number) => (Math.max(...SHINE_BANDS.map((band) => Math.abs(band.at) + 3 * band.width)) + SHINE_SLANT / 2) * height;

/** Where the light's middle is across a `width` × `height` px kill, `age` seconds in; null outside the sweep. It eases in and out. */
export function shineAt(age: number, width: number, height: number): number | null {
  const t = (age - SHINE_DELAY) / SHINE_SECONDS;
  if (t <= 0 || t >= 1) return null;
  const reach = shineReach(height);
  return -reach + (width + 2 * reach) * t * t * (3 - 2 * t);
}

const f = (value: number) => value.toFixed(3);

/**
 * The shine as a shader over the kill's picture, moving as `shineAt` says. It lights only the kill's own
 * pixels, each band screened over the last, as white drawn source-atop does in a 2D canvas.
 */
export const KILL_SHINE_WGSL = `
@fragment fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let color = sampleSource(uv);
  let size = globals.resolution;
  let t = (globals.time - ${f(SHINE_DELAY)}) / ${f(SHINE_SECONDS)};
  if (t <= 0.0 || t >= 1.0) { return color; }
  let reach = size.y * ${f(shineReach(1))};
  let middle = -reach + (size.x + 2.0 * reach) * t * t * (3.0 - 2.0 * t);
  let x = uv.x * size.x + (uv.y - 0.5) * size.y * ${f(SHINE_SLANT)};
  var dark = 1.0;
${SHINE_BANDS.map(
  (band) => `  dark *= 1.0 - ${f(band.strength)} * exp(-pow((x - middle - ${f(band.at)} * size.y) / (${f(band.width)} * size.y), 2.0));`,
).join("\n")}
  let light = 1.0 - dark;
  return vec4f(color.rgb + light * (vec3f(color.a) - color.rgb), color.a);
}
`;

/** How much wider than the usual entry a feed grows for long names, before they give way. */
const MAX_STRETCH = 1.4;

export const USUAL_NAME = "Username";

/** All one size: the widest, between `usual` and a little wider, or `ratio` times their height to match entries already up. */
export async function drawEvenFeed<T>(
  entries: T[],
  draw: (entry: T, scale: number, width?: number) => Promise<HTMLCanvasElement>,
  usual: T,
  scale: number,
  ratio?: number,
): Promise<HTMLCanvasElement[]> {
  if (!entries.length) return [];
  const [standard, ...natural] = await Promise.all([draw(usual, 1), ...entries.map((entry) => draw(entry, 1))]);
  const height = natural[0]!.height;
  const least = standard!.width / standard!.height;
  const widest = Math.max(...natural.map((picture) => picture.width / picture.height));
  const target = ratio ?? Math.min(least * MAX_STRETCH, Math.max(least, widest));
  return Promise.all(entries.map((entry) => draw(entry, scale, target * height)));
}
