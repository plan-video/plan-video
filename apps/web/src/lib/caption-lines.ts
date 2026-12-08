/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip's captions as lines: which words show, and where one line ends and the next begins.

import { toClipTime, wordCut, type CutClip } from "@/lib/clip-cuts";

import type { TranscriptWord } from "@plan.video/assets";

export type CaptionClip = CutClip & { words: TranscriptWord[]; captions: { off?: string[] } };

export const insideClip = (clip: CutClip, word: TranscriptWord) => word.end > clip.start + 0.05 && word.start < clip.end - 0.05;

/** Whether the word's voice is switched off. Words with no speaker always show. */
export const voiceOff = (clip: CaptionClip, word: TranscriptWord) => !!word.speaker && !!clip.captions.off?.includes(word.speaker);

/** A caption line: words `from`–`to` of the clip's word list, said by one voice. `unsure`: the ones the transcription may have misheard, by place in the line. */
export type CaptionLine = { from: number; to: number; text: string; unsure: number[] };

/** In the clip, said by a voice that's on, and not cut out. */
export const captioned = (clip: CaptionClip, word: TranscriptWord) => insideClip(clip, word) && !voiceOff(clip, word) && !wordCut(clip, word);

/** The clip's captioned words as lines, one voice each, broken at a sentence's end, a pause, or 10 words. */
export function captionLines(clip: CaptionClip): CaptionLine[] {
  const lines: CaptionLine[] = [];
  let from = -1;
  const flush = (to: number) => {
    if (from < 0) return;
    const words = clip.words.slice(from, to + 1);
    lines.push({ from, to, text: words.map((word) => word.text).join(" "), unsure: words.flatMap((word, index) => (word.unsure ? [index] : [])) });
    from = -1;
  };
  clip.words.forEach((word, index) => {
    if (!captioned(clip, word)) {
      flush(index - 1);
      return;
    }
    const previous = clip.words[index - 1];
    if (from >= 0 && previous && (toClipTime(clip, word.start) - toClipTime(clip, previous.end) > 0.45 || index - from >= 10 || word.speaker !== previous.speaker)) flush(index - 1);
    if (from < 0) from = index;
    if (/[.!?]$/.test(word.text)) flush(index);
  });
  flush(clip.words.length - 1);
  return lines;
}
