/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { Transcript, TranscriptWord, TranscriptWordStyle } from "@plan.video/assets";

export interface ListedWord {
  /** Its place in the whole transcript: the numbering the timeline picks by. */
  position: number;
  segment: number;
  index: number;
  style?: TranscriptWordStyle;
  text: string;
  start: number;
  end: number;
  speaker?: string;
  unsure?: boolean;
  hold?: number;
  /** Seconds. */
  length: number;
  /** Longest it can run without speaking over the next word. */
  maxLength: number;
}

const MIN_LENGTH = 0.05;
const LAST_WORD_LIMIT = 30;

const round = (value: number) => Math.round(value * 100) / 100;

export function listWords(transcript: Transcript): ListedWord[] {
  const flat: Array<TranscriptWord & { segment: number; index: number }> = [];
  transcript.forEach((segment, segmentIndex) => {
    segment.words.forEach((word, index) => {
      flat.push({ ...word, segment: segmentIndex, index });
    });
  });

  return flat.map((word, position) => {
    const next = flat[position + 1];
    const length = Math.max(0, word.end - word.start);
    const room = next ? next.start - word.start : LAST_WORD_LIMIT;
    return {
      position,
      segment: word.segment,
      index: word.index,
      ...(word.style ? { style: word.style } : {}),
      ...(word.speaker ? { speaker: word.speaker } : {}),
      ...(word.unsure ? { unsure: true } : {}),
      ...(word.hold !== undefined ? { hold: word.hold } : {}),
      text: word.text,
      start: word.start,
      end: word.end,
      length,
      maxLength: Math.max(length, room, MIN_LENGTH),
    };
  });
}

export function transcriptEnd(transcript: Transcript): number {
  let end = 0;
  for (const segment of transcript) {
    for (const word of segment.words) {
      if (word.end > end) end = word.end;
    }
  }
  return end;
}

export function editWordText(transcript: Transcript, segment: number, index: number, text: string): Transcript {
  const next = clone(transcript);
  const word = next[segment]?.words[index];
  if (!word) return transcript;
  if (word.text !== text) delete word.unsure;
  word.text = text;
  retitle(next[segment]!);
  return next;
}

export function editWordLength(transcript: Transcript, segment: number, index: number, length: number): Transcript {
  const listed = listWords(transcript).find((word) => word.segment === segment && word.index === index);
  if (!listed) return transcript;

  const next = clone(transcript);
  const word = next[segment]?.words[index];
  if (!word) return transcript;
  const clamped = Math.min(listed.maxLength, Math.max(MIN_LENGTH, length));
  word.end = round(word.start + clamped);
  return next;
}

export function removeWord(transcript: Transcript, segmentIndex: number, index: number): Transcript {
  const next = clone(transcript);
  const segment = next[segmentIndex];
  if (!segment) return transcript;
  segment.words.splice(index, 1);
  if (segment.words.length === 0) next.splice(segmentIndex, 1);
  else retitle(segment);
  return next;
}

/** `afterPosition` -1 is the start. Later words move forward so the paste doesn't speak over them. */
export function insertWords(transcript: Transcript, afterPosition: number, words: TranscriptWord[]): Transcript {
  if (words.length === 0) return transcript;

  const copies = words.map((word) => ({
    ...word,
    ...(word.style ? { style: { ...word.style } } : {}),
  }));
  const origin = copies[0]!.start;
  const next = clone(transcript);
  const listed = listWords(next);
  const anchor = afterPosition >= 0 ? listed[afterPosition] : undefined;
  const base = anchor ? anchor.end : listed[0]?.start ?? 0;

  for (const word of copies) {
    const start = base + (word.start - origin);
    const end = base + (word.end - origin);
    word.start = round(start);
    word.end = round(Math.max(end, start + MIN_LENGTH));
  }

  const span = copies[copies.length - 1]!.end - copies[0]!.start;
  const insertAt = copies[0]!.start;
  for (const segment of next) {
    for (const word of segment.words) {
      if (word.start >= insertAt - 0.001) {
        word.start = round(word.start + span);
        word.end = round(word.end + span);
      }
    }
  }

  if (!anchor) {
    next.unshift({ text: "", words: copies });
    retitle(next[0]!);
    return next;
  }

  const segment = next[anchor.segment];
  if (!segment) return transcript;
  segment.words.splice(anchor.index + 1, 0, ...copies);
  retitle(segment);
  return next;
}

/** By their place in the whole transcript, as `listWords` and the timeline number them. */
export function removeWords(transcript: Transcript, positions: ReadonlySet<number>): Transcript {
  return filterWords(transcript, (position) => !positions.has(position));
}

export function keepWords(transcript: Transcript, positions: ReadonlySet<number>): Transcript {
  return filterWords(transcript, (position) => positions.has(position));
}

function filterWords(transcript: Transcript, keep: (position: number) => boolean): Transcript {
  let position = 0;
  const next: Transcript = [];
  for (const segment of transcript) {
    const words = segment.words.filter(() => keep(position++)).map((word) => ({ ...word }));
    if (words.length === 0) continue;
    const kept = { text: segment.text, words };
    retitle(kept);
    next.push(kept);
  }
  return next;
}

export function wordsText(transcript: Transcript, positions: ReadonlySet<number>): string {
  let position = 0;
  const picked: string[] = [];
  for (const segment of transcript) {
    for (const word of segment.words) {
      if (positions.has(position++)) picked.push(word.text);
    }
  }
  return picked.join(" ");
}

const normal = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The words a caption shows at `time` (transcript seconds), as positions `[from, to)`. Every look
 * shows a run of words joined by spaces, so the run is found from the text on screen; when it
 * appears more than once, the one being said at `time` wins.
 */
export function findShownWords(transcript: Transcript, time: number, shown: string): [from: number, to: number] | null {
  const target = normal(shown);
  if (!target) return null;

  const words = listWords(transcript);
  let best: [number, number] | null = null;
  let bestDistance = Infinity;

  for (let from = 0; from < words.length; from++) {
    let joined = "";
    for (let to = from; to < words.length; to++) {
      joined = normal(joined ? `${joined} ${words[to]!.text}` : words[to]!.text);
      if (joined.length > target.length) break;
      if (joined !== target) continue;

      const start = words[from]!.start;
      const end = words[to]!.end;
      const distance = time < start ? start - time : time > end ? time - end : 0;
      if (distance < bestDistance) {
        best = [from, to + 1];
        bestDistance = distance;
      }
    }
  }
  return best;
}

/**
 * Puts `text`'s words in place of words `[from, to)`, over the same stretch of time. The same
 * number of words keeps each one's timing and style; otherwise the time is shared out by length.
 */
export function replaceWords(transcript: Transcript, from: number, to: number, text: string): Transcript {
  const listed = listWords(transcript);
  const old = listed.slice(from, to);
  if (old.length === 0) return transcript;

  const texts = text.split(/\s+/).filter(Boolean);
  const start = old[0]!.start;
  const end = old[old.length - 1]!.end;
  const weights = texts.map((word) => word.length + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);

  let at = start;
  const fresh: TranscriptWord[] = texts.map((word, i) => {
    const kept = old[Math.min(i, old.length - 1)]!;
    const style = {
      ...(kept.style ? { style: { ...kept.style } } : {}),
      ...(kept.speaker ? { speaker: kept.speaker } : {}),
      ...(i === texts.length - 1 && old.at(-1)!.hold !== undefined ? { hold: old.at(-1)!.hold } : {}),
    };
    if (texts.length === old.length) return { text: word, start: kept.start, end: kept.end, ...style };

    const wordStart = at;
    at = i === texts.length - 1 ? end : at + ((end - start) * weights[i]!) / total;
    return { text: word, start: round(wordStart), end: round(at), ...style };
  });

  const next: Transcript = [];
  let position = 0;
  for (const segment of transcript) {
    const words: TranscriptWord[] = [];
    for (const word of segment.words) {
      if (position === from) words.push(...fresh);
      if (position < from || position >= to) words.push({ ...word });
      position++;
    }
    if (words.length === 0) continue;
    const kept = { text: segment.text, words };
    retitle(kept);
    next.push(kept);
  }
  return next;
}

export type WordTime = { start: number; end: number };

/**
 * Word times after dragging words `moving` (in order, by position) by `delta` seconds: their middle (`move`) or one edge.
 * Words in the way are shortened to make room, then pushed once they are as short as a word can be; order never changes.
 */
export function dragWordTimes(
  times: readonly WordTime[],
  moving: readonly number[],
  mode: "in" | "out" | "move",
  delta: number,
): WordTime[] {
  const next = times.map(({ start, end }) => ({ start, end }));
  const picked = [...moving].filter((at) => times[at]).sort((a, b) => a - b);
  if (picked.length === 0) return next;
  const first = picked[0]!;
  const last = picked[picked.length - 1]!;

  let min = mode === "out" ? Number.NEGATIVE_INFINITY : first * MIN_LENGTH - times[first]!.start;
  let max = Number.POSITIVE_INFINITY;
  for (const at of picked) {
    const { start, end } = times[at]!;
    if (mode === "in") max = Math.min(max, end - MIN_LENGTH - start);
    if (mode === "out") min = Math.max(min, start + MIN_LENGTH - end);
  }
  const shift = Math.min(Math.max(delta, min), max);

  for (const at of picked) {
    if (mode !== "out") next[at]!.start += shift;
    if (mode !== "in") next[at]!.end += shift;
  }

  let limit = next[first]!.start;
  for (let at = first - 1; at >= 0; at--) {
    const word = next[at]!;
    if (word.end <= limit) break;
    word.end = limit;
    if (word.end - word.start < MIN_LENGTH) word.start = word.end - MIN_LENGTH;
    limit = word.start;
  }

  limit = next[last]!.end;
  for (let at = last + 1; at < next.length; at++) {
    const word = next[at]!;
    if (word.start >= limit) break;
    word.start = limit;
    if (word.end - word.start < MIN_LENGTH) word.end = word.start + MIN_LENGTH;
    limit = word.end;
  }
  return next;
}

/** `[from, to)`. */
export type TimeRange = readonly [from: number, to: number];

/** Overlapping and touching ones joined, empty ones dropped. */
export function mergeRanges(ranges: ReadonlyArray<TimeRange>): TimeRange[] {
  const sorted = ranges.filter(([from, to]) => to > from).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/** As cutting the video does: a word said mostly inside a range goes; one only partly inside keeps the part outside. */
export function cutTranscript(transcript: Transcript, ranges: ReadonlyArray<TimeRange>): Transcript {
  const cuts = mergeRanges(ranges);
  if (cuts.length === 0) return transcript;

  // A time after a cut moves up by its length; one inside it lands on its start.
  const close = (time: number) => {
    let removed = 0;
    for (const [from, to] of cuts) {
      if (time >= to) removed += to - from;
      else if (time > from) removed += time - from;
    }
    return Math.round((time - removed) * 1000) / 1000;
  };
  const inCut = (time: number) => cuts.some(([from, to]) => time >= from && time < to);

  const next: Transcript = [];
  for (const segment of transcript) {
    const words = segment.words
      .filter((word) => !inCut((word.start + word.end) / 2))
      .map((word) => {
        const start = close(word.start);
        return { ...word, start, end: Math.max(start, close(word.end)) };
      });
    if (words.length === 0) continue;
    const kept = { text: segment.text, words };
    retitle(kept);
    next.push(kept);
  }
  return next;
}

function clone(transcript: Transcript): Transcript {
  return transcript.map((segment) => ({
    text: segment.text,
    words: segment.words.map((word) => ({ ...word })),
  }));
}

function retitle(segment: { text: string; words: TranscriptWord[] }): void {
  segment.text = segment.words.map((word) => word.text).join(" ");
}
