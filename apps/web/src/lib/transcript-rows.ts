/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { ListedWord } from "./caption-edit";

/** A few words one voice says together, as the transcript lists them. `first` and `last` are words' places in the whole transcript. */
export type TranscriptRow = { first: number; last: number; start: number; end: number; text: string };

const MOST_WORDS = 8;
/** Seconds of silence that end a line. */
const PAUSE = 0.7;

export function transcriptRows(words: ListedWord[]): TranscriptRow[] {
  const lines: TranscriptRow[] = [];
  let segment = -1;
  let speaker: string | undefined;
  for (const word of words) {
    const line = lines.at(-1);
    const full = !line || segment !== word.segment || word.position - line.first >= MOST_WORDS || word.start - line.end > PAUSE || word.speaker !== speaker;
    segment = word.segment;
    speaker = word.speaker;
    if (full) {
      lines.push({ first: word.position, last: word.position, start: word.start, end: word.end, text: word.text.trim() });
      continue;
    }
    line.last = word.position;
    line.end = word.end;
    line.text = `${line.text} ${word.text.trim()}`;
  }
  return lines;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^\p{Letter}\p{Number}\s]+/gu, "").replace(/\s+/g, " ").trim();

/** Lines that say `search`, whatever its case, accents and punctuation; a phrase counts across two lines, for both. */
export function searchRows(lines: TranscriptRow[], search: string): TranscriptRow[] {
  const wanted = plain(search);
  if (!wanted) return lines;
  const said = lines.map((line) => plain(line.text));
  return lines.filter((_, index) => {
    if (said[index]!.includes(wanted)) return true;
    const withNext = index + 1 < said.length && !said[index + 1]!.includes(wanted) && `${said[index]} ${said[index + 1]}`.includes(wanted);
    const withLast = index > 0 && !said[index - 1]!.includes(wanted) && `${said[index - 1]} ${said[index]}`.includes(wanted);
    return withNext || withLast;
  });
}
