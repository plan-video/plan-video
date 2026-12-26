/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { addSegments, lineSpot, replaceStretches, typedLine } from "@/lib/caption-add";

import type { Transcript } from "@plan.video/assets";

/** "a0 b1" is a line saying a from 0 to 1 and b from 1 to 2. */
const line = (said: string): Transcript[number] => {
  const words = said.split(" ").map((word) => ({ text: word[0]!, start: Number(word.slice(1)), end: Number(word.slice(1)) + 1 }));
  return { text: words.map((word) => word.text).join(" "), words };
};
const read = (transcript: Transcript) => transcript.map((segment) => segment.text);

describe("replaceStretches", () => {
  it("swaps only what's said in the clip, breaking the line that goes on past it", () => {
    const before = [line("a0 b1 c2 d3 e4 f5"), line("g8 h9")];
    const after = replaceStretches(before, [[2, 4]], [line("x2 y3")]);
    expect(read(after)).toEqual(["a b", "x y", "e f", "g h"]);
    expect(read(before)).toEqual(["a b c d e f", "g h"]);
  });

  it("takes several clips at once, and leaves what's between them", () => {
    expect(read(replaceStretches([line("a0 b1 c2 d3 e4")], [[0, 1], [3, 4]], [line("x0"), line("y3")]))).toEqual(["x", "b c", "y", "e"]);
  });

  it("adds to the captions when nothing was said there yet", () => {
    expect(read(addSegments([line("a5")], [line("x0 y1")]))).toEqual(["x y", "a"]);
  });
});

describe("lineSpot", () => {
  it("waits for the words being said, and skips a gap too short for a line", () => {
    const said = [line("a0"), { text: "b", words: [{ text: "b", start: 1.3, end: 2 }] }, line("c6")];
    expect(lineSpot(said, 0.5)).toEqual({ start: 2, until: 6 });
    expect(lineSpot(said, 3)).toEqual({ start: 3, until: 6 });
    expect(lineSpot(said, 6.5)).toEqual({ start: 7, until: Infinity });
  });
});

describe("typedLine", () => {
  const span = (segment: Transcript[number] | null) => [segment!.words[0]!.start, segment!.words.at(-1)!.end];

  it("never runs over the next words", () => {
    expect(span(typedLine([line("a2")], 1, "far too long to be read in one second"))).toEqual([1, 2]);
  });

  it("ends with the video, unless it starts at its end", () => {
    expect(span(typedLine([], 9, "a line long enough for two seconds", 10))).toEqual([9, 10]);
    expect(span(typedLine([], 10, "hello", 10))).toEqual([10, 11.2]);
  });

  it("is nothing without words", () => {
    expect(typedLine([], 0, "  ")).toBeNull();
  });
});
