/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export type Searchable = { folded: string; name: string[]; also: string[]; where: string[] };

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const words = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function searchable(name: string, also = "", where = ""): Searchable {
  return { folded: fold(name), name: words(name), also: words(also), where: words(where) };
}

/** Left out of a longer search, so a question finds what it asks about. */
const FILLER = new Set("how to do does i the a an my can in on of for is it change make where set add put video".split(" "));

const WORD_POINTS = { name: [10, 8, 4], also: [6, 5, 2], where: [3, 3, 1] } as const;
const TYPO_POINTS = 1;

/** Part of a word counts from three letters, and at any length where words aren't spaced. */
const countsInside = (word: string) => word.length >= 3 || /[^\p{ASCII}]/u.test(word);

function wordPoints(entry: Searchable, word: string): number {
  let best = 0;
  for (const field of ["name", "also", "where"] as const) {
    const [exact, start, inside] = WORD_POINTS[field];
    for (const own of entry[field]) {
      const points = own === word ? exact : own.startsWith(word) ? start : countsInside(word) && own.includes(word) ? inside : 0;
      if (points > best) best = points;
    }
  }
  return best;
}

/** One letter wrong, missing, extra or swapped with the next. */
function oneTypo(typed: string, own: string): boolean {
  if (Math.abs(typed.length - own.length) > 1) return false;
  let at = 0;
  while (at < typed.length && typed[at] === own[at]) at++;
  const rest = (text: string, from: number) => text.slice(from);
  return (
    rest(typed, at + 1) === rest(own, at + 1)
    || rest(typed, at + 1) === rest(own, at)
    || rest(typed, at) === rest(own, at + 1)
    || (typed[at] === own[at + 1] && typed[at + 1] === own[at] && rest(typed, at + 2) === rest(own, at + 2))
  );
}

const typoPoints = (entry: Searchable, word: string) =>
  word.length >= 4 && [...entry.name, ...entry.also].some((own) => oneTypo(word, own)) ? TYPO_POINTS : 0;

function points(entry: Searchable, wanted: string[], whole: string, forgiving: boolean): number {
  let total = 0;
  for (const word of wanted) {
    const found = wordPoints(entry, word) || (forgiving ? typoPoints(entry, word) : 0);
    if (!found) return 0;
    total += found;
  }
  const phrase = entry.folded === whole ? 12 : entry.folded.startsWith(whole) ? 6 : 0;
  return total / wanted.length + phrase;
}

/** Best first; equal ones keep their order. */
export function findMatches<T extends Searchable>(entries: readonly T[], query: string): T[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const telling = typed.filter((word) => !FILLER.has(word));
  const wanted = telling.length ? telling : typed;
  const whole = fold(query);

  const ranked = (forgiving: boolean) =>
    entries
      .map((entry) => ({ entry, points: points(entry, wanted, whole, forgiving) }))
      .filter((match) => match.points > 0)
      .sort((a, b) => b.points - a.points)
      .map((match) => match.entry);

  const exact = ranked(false);
  return exact.length ? exact : ranked(true);
}
