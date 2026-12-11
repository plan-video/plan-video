/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Each track is heard on its own, so each numbers its speakers from 0: the track in the name keeps two tracks' "speaker_0" apart. */
export const trackVoice = (track: number, speaker: string): string => `t${track}:${speaker}`;

/** The audio track a voice was heard on, if it was heard on one of several. */
export function voiceTrack(speaker: string | undefined): number | undefined {
  const match = speaker && /(?:^|:)t(\d+):/.exec(speaker);
  return match ? Number(match[1]) : undefined;
}

/** The same word this close on two tracks was said once and heard twice: a mic picking up voice chat from speakers, or a track carrying the whole mix. */
const ECHO_SECONDS = 0.25;

const plain = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** `added` without the words `heard` already has at the same moment. */
export function withoutEchoes<W extends { text: string; start: number }>(heard: readonly W[], added: readonly W[]): W[] {
  if (heard.length === 0) return [...added];
  const starts = heard.map((word) => ({ start: word.start, text: plain(word.text) })).sort((a, b) => a.start - b.start);
  return added.filter((word) => {
    const text = plain(word.text);
    if (!text) return true;
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (starts[middle]!.start < word.start - ECHO_SECONDS) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < starts.length && starts[index]!.start <= word.start + ECHO_SECONDS; index++) {
      if (starts[index]!.text === text) return false;
    }
    return true;
  });
}
