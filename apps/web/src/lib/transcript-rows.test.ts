/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { listWords } from "./caption-edit";
import { transcriptRows, searchRows } from "./transcript-rows";

const segment = (start: number, ...texts: string[]) => {
  const words = texts.map((text, index) => ({ text, start: start + index * 0.3, end: start + index * 0.3 + 0.25 }));
  return { text: texts.join(" "), start, end: words.at(-1)!.end, words };
};
const linesOf = (...segments: ReturnType<typeof segment>[]) => transcriptRows(listWords(segments as never));

test("a line keeps its words' places in the whole transcript, across segments and long sentences", () => {
  const lines = linesOf(segment(0, "one", "two"), segment(2, "a", "b", "c", "d", "e", "f", "g", "h", "i"));
  expect(lines.map((line) => [line.first, line.last, line.text])).toEqual([
    [0, 1, "one two"],
    [2, 9, "a b c d e f g h"],
    [10, 10, "i"],
  ]);
});

test("a pause ends a line", () => {
  const words = segment(0, "wait", "for", "it");
  words.words[2]!.start = 3;
  words.words[2]!.end = 3.2;
  expect(linesOf(words).map((line) => line.text)).toEqual(["wait for", "it"]);
});

test("a line is one voice's", () => {
  const words = segment(0, "no", "way", "what");
  Object.assign(words.words[2]!, { speaker: "0:b" });
  expect(linesOf(words).map((line) => line.text)).toEqual(["no way", "what"]);
});

test("search ignores case, accents and punctuation, and finds a phrase split over two lines", () => {
  const lines = linesOf(segment(0, "Café,", "now!"), segment(3, "Let's", "go"), segment(6, "again"));
  expect(searchRows(lines, "cafe now").map((line) => line.first)).toEqual([0]);
  expect(searchRows(lines, "now lets").map((line) => line.first)).toEqual([0, 2]);
  expect(searchRows(lines, " ")).toHaveLength(3);
});
