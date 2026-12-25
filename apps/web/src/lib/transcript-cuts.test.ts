/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { dragWordTimes, findShownWords, replaceWords } from "@/lib/caption-edit";
import { soundRanges, speechEnvelope } from "@/lib/speech-timing";
import { pauseRanges, quietRanges } from "@/lib/transcript-cuts";

import type { Transcript } from "@plan.video/assets";

const transcript = (...times: [number, number][]): Transcript => [
  { text: "", words: times.map(([start, end], index) => ({ text: `w${index}`, start, end })) },
];

const close = (ranges: ReadonlyArray<readonly [number, number]>) => ranges.map(([from, to]) => [+from.toFixed(3), +to.toFixed(3)]);

describe("pauseRanges", () => {
  const words = transcript([0, 1], [3, 4]);

  it("cuts a gap between words, keeping a breath each side", () => {
    expect(close(pauseRanges(words))).toEqual([[1.15, 2.85]]);
  });

  it("keeps a gap the transcript missed sound in", () => {
    expect(pauseRanges(words, 0, [[0, 4]])).toEqual([]);
  });

  it("cuts only the quiet part of a gap", () => {
    expect(close(pauseRanges(words, 0, [[0, 1.05], [1.4, 2.2], [2.95, 4]]))).toEqual([[2.35, 2.8]]);
  });
});

it("finds the pauses in the sound alone, up to where it ends", () => {
  expect(close(quietRanges([[1, 2], [2.3, 3], [5, 6]]))).toEqual([[0, 0.85], [3.15, 4.85]]);
  expect(quietRanges([])).toEqual([]);
});

describe("soundRanges", () => {
  const rate = 8000;
  const track = (parts: [seconds: number, level: number][]) => {
    const samples = new Float32Array(parts.reduce((sum, [seconds]) => sum + seconds * rate, 0));
    let offset = 0;
    for (const [seconds, level] of parts) {
      for (let i = 0; i < seconds * rate; i++) samples[offset + i] = level * Math.sin(i / 3);
      offset += seconds * rate;
    }
    return speechEnvelope(samples, rate);
  };

  it("finds the quiet between sounds", () => {
    expect(close(soundRanges(track([[1, 0.5], [1, 0.0005], [1, 0.5]])))).toEqual([[0, 1], [2, 3]]);
  });

  it("hears sound that never stops as one stretch", () => {
    expect(close(soundRanges(track([[1, 0.5], [1, 0.2], [1, 0.5]])))).toEqual([[0, 3]]);
  });

  it("hears nothing in a silent track", () => {
    expect(soundRanges(track([[3, 0]]))).toEqual([]);
  });
});

describe("editing the words a caption shows", () => {
  const said: Transcript = [
    { text: "so it was", words: [{ text: "so", start: 0, end: 0.5 }, { text: "it", start: 0.5, end: 1 }, { text: "was", start: 1, end: 1.5 }] },
    { text: "nothing. it was", words: [{ text: "nothing.", start: 2, end: 3, style: { color: 0xff0000 } }, { text: "it", start: 3, end: 3.5 }, { text: "was", start: 3.5, end: 4 }] },
  ];
  const texts = (transcript: Transcript) => transcript.flatMap((segment) => segment.words.map((word) => word.text));

  it("finds the run on screen, whatever its case, and the one being said when it repeats", () => {
    expect(findShownWords(said, 2.5, "NOTHING.")).toEqual([3, 4]);
    expect(findShownWords(said, 0.7, "it was")).toEqual([1, 3]);
    expect(findShownWords(said, 3.6, "it  was")).toEqual([4, 6]);
    expect(findShownWords(said, 2.5, "")).toBeNull();
  });

  it("keeps timing and style when a word is retyped", () => {
    const next = replaceWords(said, 3, 4, "everything.");
    expect(next[1]!.words[0]).toEqual({ text: "everything.", start: 2, end: 3, style: { color: 0xff0000 } });
    expect(next[1]!.text).toBe("everything. it was");
  });

  it("keeps each word's own timing when the count stays the same", () => {
    const next = replaceWords(said, 1, 3, "that is");
    expect(next[0]!.words.slice(1)).toEqual([{ text: "that", start: 0.5, end: 1 }, { text: "is", start: 1, end: 1.5 }]);
  });

  it("shares the time out when the number of words changes", () => {
    const next = replaceWords(said, 3, 4, "not a thing");
    expect(texts(next)).toEqual(["so", "it", "was", "not", "a", "thing", "it", "was"]);
    const added = next[1]!.words.slice(0, 3);
    expect(added[0]!.start).toBe(2);
    expect(added[2]!.end).toBe(3);
    expect(added.every((word, i) => i === 0 || word.start === added[i - 1]!.end)).toBe(true);
  });

  it("takes the words out when the text is cleared", () => {
    expect(texts(replaceWords(said, 1, 3, " "))).toEqual(["so", "nothing.", "it", "was"]);
  });
});

describe("dragWordTimes", () => {
  const spoken = [{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }, { start: 5, end: 6 }];
  const times = (list: ReadonlyArray<{ start: number; end: number }>) => list.map(({ start, end }) => [+start.toFixed(3), +end.toFixed(3)]);

  it("moves a word into its neighbour by shortening the neighbour", () => {
    expect(times(dragWordTimes(spoken, [1], "move", 0.5))).toEqual([[0, 1], [1.5, 2.5], [2.5, 3], [5, 6]]);
  });

  it("pushes a neighbour along once it is as short as it can be, and leaves words it never reaches", () => {
    expect(times(dragWordTimes(spoken, [1], "move", 1.5))).toEqual([[0, 1], [2.5, 3.5], [3.5, 3.55], [5, 6]]);
  });

  it("squeezes the words before when moving left, and stops where they all still fit", () => {
    expect(times(dragWordTimes(spoken, [2], "move", -5))).toEqual([[0, 0.05], [0.05, 0.1], [0.1, 1.1], [5, 6]]);
  });

  it("moves picked words together", () => {
    expect(times(dragWordTimes(spoken, [0, 1], "move", 0.25))).toEqual([[0.25, 1.25], [1.25, 2.25], [2.25, 3], [5, 6]]);
  });

  it("stretches an edge over the next word", () => {
    expect(times(dragWordTimes(spoken, [0], "out", 0.4))).toEqual([[0, 1.4], [1.4, 2], [2, 3], [5, 6]]);
  });

  it("never trims a word shorter than it can be shown", () => {
    expect(times(dragWordTimes(spoken, [1], "in", 3))).toEqual([[0, 1], [1.95, 2], [2, 3], [5, 6]]);
    expect(times(dragWordTimes(spoken, [1], "out", -3))).toEqual([[0, 1], [1, 1.05], [2, 3], [5, 6]]);
  });
});
