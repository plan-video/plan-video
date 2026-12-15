/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Sound effects dropped on a clip: ones made in the browser, or short sounds of the person's own.

import { chatLookOf, clipChats, type ClipChat, type ClipChatLook } from "@/lib/clip-chat-messages";
import { captionLines, type CaptionClip } from "@/lib/caption-lines";
import { clipCuts, clipLength, toBroadcast, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { clipTexts, textVoiceReady, type ClipText } from "@/lib/clip-texts";
import { SOUND_FX, SOUND_FX_RATE, renderSoundFx, type SoundFxId } from "@/lib/sound-fx";
import { hideSwears } from "@/lib/swear-words";

import type { VoiceWord } from "@/lib/voiceover";

/**
 * `at`: broadcast seconds it starts at. `volume`: a share of the sound's own loudness.
 * `file`: a sound of the person's own, kept on the device like an upload.
 * `from`, `length`: trimmed on the timeline, the seconds into the sound it starts at and how long it plays.
 */
export type ClipSoundEffect = { id: string; at: number; volume: number; from?: number; length?: number } & EffectSound;

/** What plays, and for how long. `voice`: typed words a voice reads, which the captions show too. `recorded`: the person's own voice, from their microphone. */
export type EffectSound = { seconds: number } & ({ sound: SoundFxId } | { file: string; name: string; voice?: SpokenWords; recorded?: true });

/** `voice`: the voice's id; `words`: their times from the voice's start. */
export type SpokenWords = { voice: string; text: string; words: VoiceWord[] };

/** The hook read aloud as it comes in. `file`, `text` and `seconds` are what was last made: made for other words, it stays silent until made again. */
export type HookVoice = { voice: string; file?: string; text?: string; seconds?: number };

/** The captions read aloud, a voice made for each line's words; a line with no voice made for its words stays silent. */
export type CaptionVoice = { voice: string; volume?: number; made?: { text: string; file: string; seconds: number }[] };

export type Voiceover = ClipSoundEffect & { file: string; name: string; voice: SpokenWords };

export const isVoiceover = (effect: ClipSoundEffect): effect is Voiceover => "file" in effect && !!effect.voice;

/** A voice over the clip, made from typed words or recorded, with its own volume apart from the sound effects. */
export const isSpoken = (effect: ClipSoundEffect): effect is ClipSoundEffect & { file: string; name: string } => "file" in effect && (!!effect.voice || !!effect.recorded);

/** Voices read over what's heard, at full loudness. */
export const VOICEOVER_VOLUME = 1;

/** Effects sit on top of the voices, a little under full loudness. */
export const EFFECT_VOLUME = 0.8;

/** Longer than this, a sound is music, not an effect. */
export const MOST_EFFECT_SECONDS = 15;

type EffectClip = CutClip & { effects?: ClipSoundEffect[]; chats?: ClipChat[]; chatLook?: Partial<ClipChatLook>; hook?: { on: boolean; text: string; voice?: HookVoice }; texts?: ClipText[]; words?: CaptionClip["words"]; captions?: CaptionClip["captions"] & { on: boolean; clean?: boolean; voice?: CaptionVoice } };

const round = (value: number) => Math.round(value * 1000) / 1000;

const lengths = new Map<SoundFxId, number>();

/** How long a made sound runs. */
export function soundFxSeconds(id: SoundFxId): number {
  let seconds = lengths.get(id);
  if (seconds === undefined) lengths.set(id, (seconds = round(renderSoundFx(id)[0].length / SOUND_FX_RATE)));
  return seconds;
}

/** Seconds it plays: its `length`, or until the sound ends. */
export const effectPlays = (effect: Pick<ClipSoundEffect, "seconds" | "from" | "length">) => Math.max(0, Math.min(effect.length ?? Infinity, effect.seconds - (effect.from ?? 0)));

/** Where a sound added at `at` goes: after the sounds already starting there, so a second one isn't hidden under the first. */
export function nextEffectAt(clip: CutClip & { effects?: ClipSoundEffect[] }, at: number): number {
  const latest = clip.end - 0.05;
  const asked = round(Math.min(latest, Math.max(clip.start, at)));
  const sounds = (clip.effects ?? []).filter((effect) => !isSpoken(effect));
  let when = asked;
  for (let there = sounds.find((effect) => Math.abs(effect.at - when) < 0.05); there; there = sounds.find((effect) => Math.abs(effect.at - when) < 0.05)) {
    const after = round(toBroadcast(clip, toClipTime(clip, there.at) + effectPlays(there)));
    if (after <= when || after > latest) return asked;
    when = after;
  }
  return when;
}

/** A made sound's label, or the name of a file of one's own. */
export const effectLabel = (effect: ClipSoundEffect) => ("sound" in effect ? (SOUND_FX.find((entry) => entry.id === effect.sound)?.label ?? effect.sound) : effect.name);

/** The sound each chat message comes in with, as an effect at its moment. */
function chatEffects(clip: EffectClip): ClipSoundEffect[] {
  const { sound, volume } = chatLookOf(clip);
  if (!sound) return [];
  return clipChats(clip).map(({ chat }) => ({ id: `chat-${chat.id}`, at: chat.at, volume, sound, seconds: soundFxSeconds(sound) }));
}

/** Whether the hook's voice was made for the words the hook now says. */
export const hookVoiceReady = (clip: EffectClip): boolean => {
  const voice = clip.hook?.voice;
  return !!voice?.file && !!voice.seconds && voice.text === clip.hook?.text.trim();
};

/** The hook's voice, as an effect at the clip's start, when the hook shows and the voice says its words. */
function hookVoiceEffect(clip: EffectClip): ClipSoundEffect[] {
  const voice = clip.hook?.voice;
  if (!clip.hook?.on || !voice?.file || !voice.seconds || !hookVoiceReady(clip)) return [];
  return [{ id: "hook-voice", at: clip.start, volume: VOICEOVER_VOLUME, file: voice.file, name: clip.hook.text.trim(), seconds: voice.seconds }];
}

/** Each text's voice, as an effect where the text comes up, when it says the text's words. */
function textVoiceEffects(clip: EffectClip): ClipSoundEffect[] {
  return clipTexts(clip).flatMap(({ text }) =>
    textVoiceReady(text) ? [{ id: `text-voice:${text.id}`, at: text.at, volume: text.volume ?? VOICEOVER_VOLUME, file: text.voice!.file!, name: text.text.trim(), seconds: text.voice!.seconds! }] : [],
  );
}

/** What each caption line's voice says, from the line's first word, in broadcast seconds: the words as the captions show them. */
export function captionVoiceLines(clip: EffectClip): { text: string; at: number }[] {
  const { words, captions } = clip;
  if (!words?.length || !captions?.on) return [];
  return captionLines({ ...clip, words, captions }).map((line) => ({ text: captions.clean ? hideSwears(line.text) : line.text, at: words[line.from]!.start }));
}

/** Each caption line's voice from where the line starts, or once the one before has finished, so two never talk over each other. */
function captionVoiceEffects(clip: EffectClip): ClipSoundEffect[] {
  const voice = clip.captions?.voice;
  if (!voice?.made?.length) return [];
  const volume = voice.volume ?? VOICEOVER_VOLUME;
  let free = 0;
  return captionVoiceLines(clip).flatMap(({ text, at }) => {
    const made = voice.made!.find((entry) => entry.text === text);
    if (!made) return [];
    const start = Math.max(toClipTime(clip, at), free);
    free = start + made.seconds;
    return [{ id: `caption-voice:${round(at)}`, at: round(toBroadcast(clip, start)), volume, file: made.file, name: text, seconds: made.seconds }];
  });
}

/** The effects the post plays, chat messages' and the voices of the hook, texts and captions included, on its own clock and in order; ones starting in a cut or outside the trim are left out. */
export function clipEffects(clip: EffectClip): { effect: ClipSoundEffect; start: number; end: number }[] {
  const cuts = clipCuts(clip);
  const length = clipLength(clip);
  return [...hookVoiceEffect(clip), ...textVoiceEffects(clip), ...captionVoiceEffects(clip), ...(clip.effects ?? []), ...chatEffects(clip)]
    .filter((effect) => effect.volume > 0 && effect.at >= clip.start && effect.at < clip.end && !cuts.some(([from, to]) => effect.at >= from && effect.at < to))
    .map((effect) => {
      const start = toClipTime(clip, effect.at);
      return { effect, start, end: round(Math.min(length, start + effectPlays(effect))) };
    })
    .filter((entry) => entry.end > entry.start)
    .sort((a, b) => a.start - b.start);
}

/** The voiceovers' words where they play, on the clip's clock, for the captions. */
export function voiceoverWords(clip: EffectClip): VoiceWord[] {
  return clipEffects(clip).flatMap(({ effect, start, end }) =>
    isVoiceover(effect)
      ? effect.voice.words.filter((word) => start + word.start < end).map((word) => ({ text: word.text, start: round(start + word.start), end: round(Math.min(end, start + word.end)) }))
      : [],
  );
}

/** Every file of one's own the effects and the voices use, to keep on the device. */
export const effectFiles = (clip: EffectClip): string[] => [
  ...(clip.effects ?? []).flatMap((effect) => ("file" in effect ? [effect.file] : [])),
  ...(clip.hook?.voice?.file ? [clip.hook.voice.file] : []),
  ...(clip.texts ?? []).flatMap((text) => (text.voice?.file ? [text.voice.file] : [])),
  ...(clip.captions?.voice?.made ?? []).map((made) => made.file),
];
