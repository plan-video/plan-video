/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { listWords } from "@/lib/caption-edit";
import { segmentWords } from "@/lib/transcribe";

import type { SpeechEnvelope } from "@/lib/speech-timing";
import type { Transcript, TranscriptWord } from "@plan.video/assets";

export interface VoiceLevel {
  /** dB below full scale: the middle of its words' loudest moments. */
  level: number;
  words: number;
}

/** The mic is the loudest thing in a recording; game voices and voice chat sit this far under it or more. */
const QUIET_DB = 4;
/** A voice that says less than this share of the most talkative one's words can't set the level. */
const MIN_SHARE = 0.25;

/** By speaker, on the envelope's clock. */
export function voiceLevels(transcript: Transcript, envelope: SpeechEnvelope): Map<string, VoiceLevel> {
  const peaks = new Map<string, number[]>();
  for (const segment of transcript) {
    for (const word of segment.words) {
      if (!word.speaker) continue;
      const from = Math.max(0, Math.floor(word.start / envelope.step));
      const to = Math.min(envelope.levels.length, Math.max(from + 1, Math.ceil(word.end / envelope.step)));
      if (from >= to) continue;
      let peak = -Infinity;
      for (let frame = from; frame < to; frame++) peak = Math.max(peak, envelope.levels[frame]!);
      let list = peaks.get(word.speaker);
      if (!list) peaks.set(word.speaker, (list = []));
      list.push(peak);
    }
  }
  const levels = new Map<string, VoiceLevel>();
  for (const [speaker, list] of peaks) {
    list.sort((a, b) => a - b);
    levels.set(speaker, { level: list[Math.floor(list.length / 2)]!, words: list.length });
  }
  return levels;
}

/** Voices well under the loudest one that talks a fair share: in gameplay, the game and teammates rather than the streamer. */
export function quietVoices(levels: ReadonlyMap<string, VoiceLevel>): Set<string> {
  const voices = [...levels.values()];
  const most = Math.max(0, ...voices.map((voice) => voice.words));
  const loudest = Math.max(-Infinity, ...voices.filter((voice) => voice.words >= most * MIN_SHARE).map((voice) => voice.level));
  return new Set([...levels].filter(([, voice]) => voice.level < loudest - QUIET_DB).map(([speaker]) => speaker));
}

/** Takes `speakers`' words out of the captions; the words set aside for them before are replaced. */
export function setVoicesAside(
  transcript: Transcript,
  aside: readonly TranscriptWord[],
  speakers: ReadonlySet<string>,
): { transcript: Transcript; aside: TranscriptWord[] } {
  const taken: TranscriptWord[] = [];
  const kept: Transcript = [];
  for (const segment of transcript) {
    const words = segment.words.filter((word) => {
      if (!word.speaker || !speakers.has(word.speaker)) return true;
      taken.push({ ...word });
      return false;
    });
    if (words.length === 0) continue;
    kept.push(words.length === segment.words.length ? segment : { text: words.map((word) => word.text).join(" "), words });
  }
  return {
    transcript: kept,
    aside: [...aside.filter((word) => !word.speaker || !speakers.has(word.speaker)), ...taken],
  };
}

const sameWord = (a: TranscriptWord, b: TranscriptWord) => a.text === b.text && Math.abs(a.start - b.start) < 0.005;

/**
 * Puts `speaker`'s set-aside words back among the rest. They stay set aside too, so undoing
 * this can't lose them; a word already in the captions isn't added twice.
 */
export function bringVoiceBack(transcript: Transcript, aside: readonly TranscriptWord[], speaker: string): Transcript {
  const shown = transcript.flatMap((segment) => segment.words);
  const back = aside.filter((word) => word.speaker === speaker && !shown.some((other) => sameWord(other, word)));
  if (back.length === 0) return transcript;
  const start = (segment: Transcript[number]) => segment.words[0]?.start ?? 0;
  return [...transcript, ...segmentWords(back.map((word) => ({ ...word })))].sort((a, b) => start(a) - start(b));
}

export interface Voice {
  speaker: string;
  /** Its words in the captions, as `listWords` numbers them: none while it's off. */
  positions: number[];
  words: number;
  /** The first thing it says, to tell it by. */
  opening: string;
  /** Set aside: none of its words show. */
  off: boolean;
}

const OPENING_WORDS = 8;

/** In the order they're first heard. Words with no speaker belong to none. */
export function listVoices(transcript: Transcript, aside: readonly TranscriptWord[] = []): Voice[] {
  const said = new Map<string, { positions: number[]; words: TranscriptWord[] }>();
  const voice = (speaker: string) => {
    let found = said.get(speaker);
    if (!found) said.set(speaker, (found = { positions: [], words: [] }));
    return found;
  };
  for (const word of listWords(transcript)) {
    if (!word.speaker) continue;
    const found = voice(word.speaker);
    found.positions.push(word.position);
    found.words.push(word);
  }
  for (const word of aside) {
    if (!word.speaker) continue;
    const found = voice(word.speaker);
    if (found.positions.length === 0) found.words.push(word);
  }
  return [...said]
    .map(([speaker, { positions, words }]) => {
      const ordered = [...words].sort((a, b) => a.start - b.start);
      return {
        speaker,
        positions,
        words: ordered.length,
        opening: ordered.slice(0, OPENING_WORDS).map((word) => word.text).join(" "),
        off: positions.length === 0,
        first: ordered[0]?.start ?? 0,
      };
    })
    .sort((a, b) => a.first - b.first)
    .map(({ first: _, ...rest }) => rest);
}

export interface Person {
  name: string;
  voices: Voice[];
}

/** Each clip's voices are numbered on their own, so one person can be several voices: those given the same name are theirs. */
export function peopleByName(named: ReadonlyArray<{ voice: Voice; name: string }>): Person[] {
  const people = new Map<string, Person>();
  for (const { voice, name } of named) {
    const key = name.toLocaleLowerCase();
    const person = people.get(key);
    if (person) person.voices.push(voice);
    else people.set(key, { name, voices: [voice] });
  }
  return [...people.values()];
}
