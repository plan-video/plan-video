/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Voices made for a clip, kept on the device like its uploads.

import { captionVoiceLines, hookVoiceReady, type CaptionVoice, type HookVoice } from "@/lib/clip-sound-effects";
import { textVoiceReady, type ClipText } from "@/lib/clip-texts";
import { keepFile, uploadedFile } from "@/lib/clip-uploads";
import { speak, type VoiceWord } from "@/lib/voiceover";

import type { ClipEdit } from "@/lib/clip-studio";

/** The same words in the same voice keep one file. */
async function voiceFileId(voice: string, text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${voice}\n${text}`));
  return `voice-${[...new Uint8Array(digest).slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export type MadeVoice = { file: string; text: string; seconds: number; words: VoiceWord[] };

export async function makeClipVoice(text: string, voice: string): Promise<MadeVoice> {
  const words = text.replace(/\s+/g, " ").trim();
  const spoken = await speak(words, voice);
  const file = await voiceFileId(voice, words);
  await keepFile(file, spoken.file);
  return { file, text: words, seconds: Math.round(spoken.seconds * 1000) / 1000, words: spoken.words };
}

/** The hook's voice made for its words now, when they changed since it was last made. */
export async function madeHookVoice(clip: ClipEdit): Promise<HookVoice | null> {
  const { voice } = clip.hook;
  const text = clip.hook.text.trim();
  if (!clip.hook.on || !voice || !text) return null;
  // Clips are kept per device: one opened elsewhere has the words but not the file.
  if (hookVoiceReady(clip) && (await uploadedFile(voice.file!).then(() => true, () => false))) return voice;
  const made = await makeClipVoice(text, voice.voice);
  return { voice: voice.voice, file: made.file, text: made.text, seconds: made.seconds };
}

/** The clip's texts, each with a voice picked made for its words now; ones whose file is missing on this device made again. */
export async function madeTextVoices(clip: ClipEdit): Promise<ClipText[] | undefined> {
  if (!clip.texts?.some((text) => text.voice)) return clip.texts;
  return Promise.all(
    clip.texts.map(async (text) => {
      const words = text.text.trim();
      if (!text.voice || !words) return text;
      if (textVoiceReady(text) && (await uploadedFile(text.voice.file!).then(() => true, () => false))) return text;
      const made = await makeClipVoice(words, text.voice.voice);
      return { ...text, voice: { voice: text.voice.voice, file: made.file, text: made.text, seconds: made.seconds } };
    }),
  );
}

const kept = (file: string) => uploadedFile(file).then(() => true, () => false);

/** Caption lines with no voice made for their words yet. */
export const unvoicedLines = (clip: ClipEdit): string[] => {
  const made = new Set((clip.captions.voice?.made ?? []).map((entry) => entry.text));
  return [...new Set(captionVoiceLines(clip).map((line) => line.text))].filter((text) => !made.has(text));
};

/**
 * The captions' voice with a voice made for each line's words now, keeping the ones already made and on this device;
 * lines no longer in the captions are let go. `onMade` hears each new one as it's made, so a stop halfway keeps them.
 */
export async function madeCaptionVoice(
  clip: ClipEdit,
  onMade?: (made: NonNullable<CaptionVoice["made"]>[number], done: number, of: number) => void,
): Promise<CaptionVoice | undefined> {
  const voice = clip.captions.voice;
  if (!voice) return voice;
  const texts = [...new Set(captionVoiceLines(clip).map((line) => line.text))];
  const before = new Map((voice.made ?? []).map((entry) => [entry.text, entry]));
  const made: NonNullable<CaptionVoice["made"]> = [];
  let done = 0;
  // A few at a time: each line is its own request to the voice service.
  const queue = [...texts];
  const work = async () => {
    for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
      const had = before.get(text);
      if (had && (await kept(had.file))) {
        made.push(had);
        done++;
        continue;
      }
      const next = await makeClipVoice(text, voice.voice);
      const entry = { text, file: next.file, seconds: next.seconds };
      made.push(entry);
      onMade?.(entry, ++done, texts.length);
    }
  };
  await Promise.all([work(), work(), work()]);
  return { ...voice, made: texts.map((text) => made.find((entry) => entry.text === text)!) };
}
