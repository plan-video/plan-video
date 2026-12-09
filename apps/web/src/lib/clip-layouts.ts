/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Parts of a clip shown in a layout other than its own, on the broadcast's timeline.

import { keptPieces, liveSplits, type CutClip } from "@/lib/clip-cuts";
import { findStreamLayout } from "@/lib/stream-layouts";

/** Broadcast seconds. Ones outside the trim come back if it grows again, as cuts do. */
export type LayoutPart = { start: number; end: number; layout: string };

export type LayoutClip = CutClip & { layout: string; layoutParts?: LayoutPart[] };

/** A stretch of the clip that plays, and the layout it plays in. */
export type LayoutPiece = { start: number; end: number; layout: string };

/** Shorter than this, a part is a flicker, not a change of layout. */
const LEAST = 0.1;

const round = (value: number) => Math.round(value * 1000) / 1000;

/** The parts inside the clip in a layout other than its own, in order. */
export function layoutParts(clip: LayoutClip): LayoutPart[] {
  return (clip.layoutParts ?? [])
    .map((part) => ({ ...part, start: Math.max(clip.start, part.start), end: Math.min(clip.end, part.end) }))
    .filter((part) => part.end - part.start >= LEAST && part.layout !== clip.layout && !!findStreamLayout(part.layout))
    .sort((a, b) => a.start - b.start);
}

/** The layout playing at broadcast second `at`. */
export const layoutAt = (clip: LayoutClip, at: number): string =>
  layoutParts(clip).find((part) => at >= part.start && at < part.end)?.layout ?? clip.layout;

/** The clip's parts with `from`–`to` shown in `layout`; the clip's own layout there takes the part away. */
export function withLayout(clip: LayoutClip, from: number, to: number, layout: string): LayoutPart[] {
  const rest = (clip.layoutParts ?? []).flatMap((part): LayoutPart[] =>
    part.end <= from || part.start >= to
      ? [part]
      : [...(part.start < from ? [{ ...part, end: from }] : []), ...(part.end > to ? [{ ...part, start: to }] : [])],
  );
  const parts = (layout === clip.layout ? rest : [...rest, { start: from, end: to, layout }])
    .filter((part) => part.end - part.start >= LEAST && part.layout !== clip.layout)
    .sort((a, b) => a.start - b.start);
  const joined: LayoutPart[] = [];
  for (const part of parts) {
    const last = joined[joined.length - 1];
    if (last && last.layout === part.layout && part.start - last.end < LEAST) last.end = Math.max(last.end, part.end);
    else joined.push({ ...part });
  }
  return joined.map((part) => ({ start: round(part.start), end: round(part.end), layout: part.layout }));
}

/** Each kept piece, split at `marks` lying clear of its edges, with the layout each stretch plays in. */
function piecesAt(clip: LayoutClip, marks: number[]): LayoutPiece[] {
  return keptPieces(clip).flatMap(([a, b]) => {
    const inside = [...new Set(marks)].filter((mark) => mark - a >= LEAST && b - mark >= LEAST).sort((x, y) => x - y);
    const edges = [a, ...inside, b];
    return edges.slice(1).map((end, i) => {
      const start = edges[i]!;
      return { start, end, layout: layoutAt(clip, (start + end) / 2) };
    });
  });
}

/** What the post plays: the kept pieces, split where the layout changes. */
export function layoutPieces(clip: LayoutClip): LayoutPiece[] {
  return piecesAt(clip, layoutParts(clip).flatMap((part) => [part.start, part.end]));
}

/** The parts the timeline shows a layout for: split where the layout changes and at each split. */
export function layoutStrip(clip: LayoutClip, splits: ReadonlyArray<number>): LayoutPiece[] {
  return piecesAt(clip, [...liveSplits(clip, splits), ...layoutParts(clip).flatMap((part) => [part.start, part.end])]);
}
