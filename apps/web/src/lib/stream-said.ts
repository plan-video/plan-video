/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Finds what was said in a stream, as typed: "test" finds "contest" too, and a few words find them said in a row.

import type { HeardWord } from "@/lib/stream-clips";

/** One place the words are said: `text` is what was said around it, `from` to `to` the part of it that matched. */
export type SaidAt = { start: number; end: number; text: string; from: number; to: number };

/** Words either side of a match, while they were said within a few seconds of it. */
const BEFORE = 9;
const AFTER = 14;
const NEAR_SECONDS = 8;

/** Everything said as one searchable string: lower case, letters and numbers only, one space between words. */
export type SaidIndex = { words: HeardWord[]; plain: string; /** Where each word starts in `plain`. */ starts: Uint32Array };

const kept = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, "");

export function indexSaid(words: HeardWord[]): SaidIndex {
  const starts = new Uint32Array(words.length);
  const parts: string[] = [];
  let at = 0;
  words.forEach((word, index) => {
    const plain = kept(word[0]).trim();
    starts[index] = at;
    // A word of only punctuation takes no room, so it never keeps two words apart.
    if (!plain) return;
    parts.push(plain);
    at += plain.length + 1;
  });
  return { words, plain: parts.join(" "), starts };
}

/** The last word starting at or before `at`. */
function wordAt(starts: Uint32Array, at: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The part of `word` that `from` to `to` of its plain letters are, with its own capitals and punctuation. */
function lettersOf(word: string, from: number, to: number): [number, number] {
  let plain = 0;
  let start = -1;
  let end = word.length;
  let at = 0;
  for (const letter of word) {
    const size = kept(letter).trim().length;
    if (size) {
      if (start < 0 && plain + size > from) start = at;
      plain += size;
      if (plain >= to) {
        end = at + letter.length;
        break;
      }
    }
    at += letter.length;
  }
  return [Math.max(0, start), end];
}

export function findSaid(index: SaidIndex, typed: string, most = 200): { matches: SaidAt[]; total: number } {
  const wanted = kept(typed).replace(/\s+/g, " ").trim();
  if (wanted.length < 2) return { matches: [], total: 0 };
  const { words, plain, starts } = index;
  const matches: SaidAt[] = [];
  let total = 0;
  for (let at = plain.indexOf(wanted); at >= 0; at = plain.indexOf(wanted, at + wanted.length)) {
    total += 1;
    if (matches.length >= most) continue;
    const first = wordAt(starts, at);
    const last = wordAt(starts, at + wanted.length - 1);
    const start = words[first]![1];
    const end = words[last]![2];
    let a = first;
    while (a > 0 && first - a < BEFORE && start - words[a - 1]![2] < NEAR_SECONDS) a -= 1;
    let b = last;
    while (b < words.length - 1 && b - last < AFTER && words[b + 1]![1] - end < NEAR_SECONDS) b += 1;
    const lead = words.slice(a, first).map((word) => `${word[0]} `).join("");
    const text = lead + words.slice(first, b + 1).map((word) => word[0]).join(" ");
    const said = words.slice(first, last).reduce((sum, word) => sum + word[0].length + 1, 0);
    const [from] = lettersOf(words[first]![0], at - starts[first]!, Infinity);
    const [, to] = lettersOf(words[last]![0], 0, at + wanted.length - starts[last]!);
    matches.push({ start, end, text, from: lead.length + from, to: lead.length + said + to });
  }
  return { matches, total };
}
