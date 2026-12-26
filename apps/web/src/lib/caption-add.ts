/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { Transcript, TranscriptWord } from "@plan.video/assets";

import type { TimeRange } from "@/lib/caption-edit";

type Segment = Transcript[number];

const startOf = (segment: Segment) => segment.words[0]?.start ?? 0;
const segmentOf = (words: TranscriptWord[]): Segment => ({ text: words.map((word) => word.text).join(" "), words });

/** Puts `added` where it's said. A line it falls in the middle of is broken there, so the words stay in order. */
export function addSegments(transcript: Transcript, added: Transcript): Transcript {
  const breaks = added.map(startOf);
  const broken = transcript.flatMap((segment) => {
    const parts: TranscriptWord[][] = [];
    segment.words.forEach((word, index) => {
      const before = segment.words[index - 1];
      if (!before || breaks.some((at) => at >= before.start && at < word.start)) parts.push([]);
      parts.at(-1)!.push(word);
    });
    return parts.length === 1 ? [segment] : parts.map(segmentOf);
  });
  return [...broken, ...added].sort((a, b) => startOf(a) - startOf(b));
}

/** Whether the word is said mostly inside one of `ranges`. */
export function saidIn(word: TranscriptWord, ranges: readonly TimeRange[]): boolean {
  const middle = (word.start + word.end) / 2;
  return ranges.some(([from, to]) => middle >= from && middle < to);
}

/** `fresh` in place of everything said in `ranges`. */
export function replaceStretches(transcript: Transcript, ranges: readonly TimeRange[], fresh: Transcript): Transcript {
  const kept = transcript.flatMap((segment) => {
    const words = segment.words.filter((word) => !saidIn(word, ranges));
    if (words.length === segment.words.length) return [segment];
    return words.length ? [segmentOf(words)] : [];
  });
  return addSegments(kept, fresh);
}

/** Seconds free that a line needs at least. */
const LEAST_ROOM = 0.6;
const LETTERS_A_SECOND = 14;
const SHORTEST_LINE = 1.2;
const LONGEST_LINE = 7;

/** The first free moment for a line from `at` on, and when the next words come. */
export function lineSpot(transcript: Transcript, at: number): { start: number; until: number } {
  let start = Math.max(0, at);
  for (const word of transcript.flatMap((segment) => segment.words).sort((a, b) => a.start - b.start)) {
    if (word.end <= start) continue;
    if (word.start - start >= LEAST_ROOM) return { start, until: word.start };
    start = word.end;
  }
  return { start, until: Infinity };
}

/** A typed line from `at` on, up for as long as it takes to read, or null with nothing in it. `end`: where the video does, which it stays inside when it can. */
export function typedLine(transcript: Transcript, at: number, text: string, end = Infinity): Segment | null {
  const texts = text.split(/\s+/).filter(Boolean);
  if (texts.length === 0) return null;
  const { start, until } = lineSpot(transcript, at);
  const letters = texts.reduce((sum, word) => sum + word.length + 1, 0);
  const latest = Math.min(until, end - start >= LEAST_ROOM ? end : Infinity);
  const length = Math.min(latest - start, LONGEST_LINE, Math.max(SHORTEST_LINE, letters / LETTERS_A_SECOND));
  const round = (value: number) => Math.round(value * 1000) / 1000;
  let said = 0;
  const words = texts.map((word) => {
    const from = start + (length * said) / letters;
    said += word.length + 1;
    return { text: word, start: round(from), end: round(start + (length * said) / letters) };
  });
  return segmentOf(words);
}
