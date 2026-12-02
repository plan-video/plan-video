/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { clipCuts, clipLength, editPoints, fillerCuts, keptPieces, liveSplits, newCuts, pauseCuts, pieceAt, resizedCuts, toBroadcast, toClipTime, withCuts, withoutCut, wordsCut } from "./clip-cuts";

const clip = { start: 100, end: 130, cuts: [[105, 108], [120, 121]] as [number, number][] };

describe("clip cuts", () => {
  it("plays the clip without its cuts, on a clock that skips them", () => {
    expect(keptPieces(clip)).toEqual([[100, 105], [108, 120], [121, 130]]);
    expect(clipLength(clip)).toBe(26);
    expect([toClipTime(clip, 104), toClipTime(clip, 106), toClipTime(clip, 108), toClipTime(clip, 125)]).toEqual([4, 5, 5, 21]);
    expect([toBroadcast(clip, 4), toBroadcast(clip, 5), toBroadcast(clip, 17), toBroadcast(clip, 26)]).toEqual([104, 108, 121, 130]);
  });

  it("keeps cuts outside the trim for when it grows again, and joins cuts a sliver apart", () => {
    const trimmed = { start: 106, end: 125, cuts: [[90, 95], [105, 108], [108.05, 110]] as [number, number][] };
    expect(clipCuts(trimmed)).toEqual([[106, 110]]);
    expect(keptPieces(trimmed)).toEqual([[110, 125]]);
    expect(toBroadcast(trimmed, 0)).toBe(110);
  });

  it("never cuts a clip down to nothing", () => {
    expect(withCuts(clip, [[100, 129.5]])).toBeNull();
    expect(withCuts(clip, [[110, 115]])).toEqual([[105, 108], [110, 115], [120, 121]]);
    expect(withoutCut(clip, 106)).toEqual([[120, 121]]);
  });

  it("moves a cut's edges, keeping what lies outside the trim, and drops one dragged shut", () => {
    const trimmed = { start: 100, end: 130, cuts: [[90, 103], [120, 121]] as [number, number][] };
    expect(resizedCuts(trimmed, [100, 103], [100, 106])).toEqual([[90, 106], [120, 121]]);
    expect(resizedCuts(clip, [105, 108], [105, 112])).toEqual([[105, 112], [120, 121]]);
    // Dragged over the next cut, the two join.
    expect(resizedCuts(clip, [105, 108], [105, 120.5])).toEqual([[105, 121]]);
    expect(resizedCuts(clip, [105, 108], [105, 105.05])).toEqual([[120, 121]]);
    expect(resizedCuts(clip, [105, 108], [100, 129.5])).toBeNull();
  });

  it("splits only kept parts, and picks the part between the nearest edits", () => {
    expect(liveSplits(clip, [112, 106, 100.01, 115, 112])).toEqual([112, 115]);
    expect(pieceAt(clip, [112], 110)).toEqual([108, 112]);
    expect(pieceAt(clip, [112], 113)).toEqual([112, 120]);
    expect(pieceAt(clip, [], 102)).toEqual([100, 105]);
    expect(pieceAt(clip, [112], 106)).toBeNull();
    expect(editPoints(clip, [112])).toEqual([0, 5, 9, 17, 26]);
  });

  it("finds pauses and filler words among every voice heard, keeping a breath and the ending", () => {
    const talk = {
      start: 100,
      end: 120,
      words: [
        { text: "so", start: 101, end: 101.3 },
        { text: "um", start: 101.4, end: 101.7 },
        { text: "look", start: 101.8, end: 102 },
        { text: "there!", start: 105, end: 105.5, speaker: "b" },
      ],
    };
    expect(pauseCuts(talk)).toEqual([[100, 100.85], [102.15, 104.85]]);
    expect(fillerCuts(talk)).toEqual([[101.4, 101.7]]);
    expect(wordsCut(talk, 2, 3)).toEqual([[101.8, 105.5]]);
    // Pauses already cut aren't counted again.
    expect(newCuts({ ...talk, cuts: [[100, 101]] }, pauseCuts(talk))).toBe(1);
  });
});
