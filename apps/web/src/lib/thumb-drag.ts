/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Moving and resizing something on a thumbnail by hand, for both kinds of thumbnail.

type Box = { x: number; y: number; w: number; h: number };
export type Corner = "nw" | "ne" | "sw" | "se";
export const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];

/** How near a line, in screen pixels, a dragged edge is before it snaps to it. */
export const SNAP = 6;

/**
 * How far to shift something at `start`, `size` long, onto the nearest line within `reach`, on a thumbnail `room`
 * long: its edges go to the thumbnail's own and to a `margin` inside them, its middle to the middle. Edges skip the
 * middle line, and the middle skips the edges, so a drag isn't caught all along the way.
 */
export function snapOf(start: number, size: number, room: number, margin: number, reach: number): { by: number; at: number } | null {
  const pairs = [
    [start, 0],
    [start, margin],
    [start + size / 2, room / 2],
    [start + size, room - margin],
    [start + size, room],
  ];
  let best: { by: number; at: number } | null = null;
  for (const [edge, at] of pairs) if (Math.abs(at - edge) <= reach && (!best || Math.abs(at - edge) < Math.abs(best.by))) best = { by: at - edge, at };
  return best;
}

/** How many times bigger `box` gets as `corner` is pulled by `dx`, `dy`: the pull along its diagonal, so every direction counts. */
export function pulled(box: Box, corner: Corner, dx: number, dy: number): number {
  const across = corner.endsWith("e") ? dx : -dx;
  const down = corner.startsWith("s") ? dy : -dy;
  return 1 + (across * box.w + down * box.h) / (box.w ** 2 + box.h ** 2);
}

/** The corner across from `corner`, 0 to 1 across and down, which stays put while it's pulled. */
export const anchorOf = (corner: Corner): [number, number] => [corner.endsWith("e") ? 0 : 1, corner.startsWith("s") ? 0 : 1];
