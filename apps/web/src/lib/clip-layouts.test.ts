/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { layoutAt, layoutParts, layoutPieces, layoutStrip, withLayout, type LayoutClip } from "./clip-layouts";

const clip: LayoutClip = { start: 100, end: 130, layout: "small-facecam", cuts: [[110, 112]] };

describe("clip layouts", () => {
  it("plays a part in its own layout and the rest in the clip's", () => {
    const parts = withLayout(clip, 104, 108, "fullscreen");
    const split = { ...clip, layoutParts: parts };
    expect(parts).toEqual([{ start: 104, end: 108, layout: "fullscreen" }]);
    expect([layoutAt(split, 103.9), layoutAt(split, 104), layoutAt(split, 107.9), layoutAt(split, 108)]).toEqual(["small-facecam", "fullscreen", "fullscreen", "small-facecam"]);
    expect(layoutPieces(split)).toEqual([
      { start: 100, end: 104, layout: "small-facecam" },
      { start: 104, end: 108, layout: "fullscreen" },
      { start: 108, end: 110, layout: "small-facecam" },
      { start: 112, end: 130, layout: "small-facecam" },
    ]);
  });

  it("joins neighbours in one layout, and the clip's own layout takes a part away", () => {
    let next: LayoutClip = { ...clip, layoutParts: withLayout(clip, 104, 108, "fullscreen") };
    next = { ...next, layoutParts: withLayout(next, 108, 115, "fullscreen") };
    expect(next.layoutParts).toEqual([{ start: 104, end: 115, layout: "fullscreen" }]);
    next = { ...next, layoutParts: withLayout(next, 106, 107, "small-facecam") };
    expect(next.layoutParts).toEqual([
      { start: 104, end: 106, layout: "fullscreen" },
      { start: 107, end: 115, layout: "fullscreen" },
    ]);
    expect(withLayout(next, 100, 130, "small-facecam")).toEqual([]);
  });

  it("forgets parts in the layout the whole clip changed to, and ones in a layout that's gone", () => {
    const parts = [{ start: 104, end: 108, layout: "fullscreen" }, { start: 120, end: 125, layout: "gone" }];
    expect(layoutParts({ ...clip, layout: "fullscreen", layoutParts: parts })).toEqual([]);
    expect(layoutParts({ ...clip, layoutParts: parts })).toEqual([parts[0]]);
  });

  it("keeps a part outside the trim for when the clip grows again", () => {
    const trimmed = { ...clip, start: 106, layoutParts: [{ start: 100, end: 108, layout: "split" }] };
    expect(layoutParts(trimmed)).toEqual([{ start: 106, end: 108, layout: "split" }]);
    expect(layoutParts({ ...trimmed, start: 108.05 })).toEqual([]);
    expect(layoutParts({ ...trimmed, start: 100 })).toEqual(trimmed.layoutParts);
  });

  it("shows a part for each split as well as each change of layout", () => {
    const split = { ...clip, layoutParts: [{ start: 120, end: 125, layout: "split" }] };
    expect(layoutStrip(split, [105, 111]).map((piece) => [piece.start, piece.end, piece.layout])).toEqual([
      [100, 105, "small-facecam"],
      [105, 110, "small-facecam"],
      [112, 120, "small-facecam"],
      [120, 125, "split"],
      [125, 130, "small-facecam"],
    ]);
  });
});
