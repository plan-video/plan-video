/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Sound effects dropped on a clip: ones made in the browser, or short sounds of the person's own.

import { chatLookOf, clipChats, type ClipChat, type ClipChatLook } from "@/lib/clip-chat-messages";
import { clipCuts, clipLength, toClipTime, type CutClip } from "@/lib/clip-cuts";
import { SOUND_FX, SOUND_FX_RATE, renderSoundFx, type SoundFxId } from "@/lib/sound-fx";

/**
 * `at`: broadcast seconds it starts at. `volume`: a share of the sound's own loudness.
 * `file`: a sound of the person's own, kept on the device like an upload.
 * `from`, `length`: trimmed on the timeline, the seconds into the sound it starts at and how long it plays.
 */
export type ClipSoundEffect = { id: string; at: number; volume: number; from?: number; length?: number } & EffectSound;

/** What plays, and for how long. */
export type EffectSound = { seconds: number } & ({ sound: SoundFxId } | { file: string; name: string });

/** Effects sit on top of the voices, a little under full loudness. */
export const EFFECT_VOLUME = 0.8;

/** Longer than this, a sound is music, not an effect. */
export const MOST_EFFECT_SECONDS = 15;

type EffectClip = CutClip & { effects?: ClipSoundEffect[]; chats?: ClipChat[]; chatLook?: Partial<ClipChatLook> };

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

/** A made sound's label, or the name of a file of one's own. */
export const effectLabel = (effect: ClipSoundEffect) => ("sound" in effect ? (SOUND_FX.find((entry) => entry.id === effect.sound)?.label ?? effect.sound) : effect.name);

/** The sound each chat message comes in with, as an effect at its moment. */
function chatEffects(clip: EffectClip): ClipSoundEffect[] {
  const { sound, volume } = chatLookOf(clip);
  if (!sound) return [];
  return clipChats(clip).map(({ chat }) => ({ id: `chat-${chat.id}`, at: chat.at, volume, sound, seconds: soundFxSeconds(sound) }));
}

/** The effects the post plays, chat messages' own included, on its own clock and in order; ones starting in a cut or outside the trim are left out. */
export function clipEffects(clip: EffectClip): { effect: ClipSoundEffect; start: number; end: number }[] {
  const cuts = clipCuts(clip);
  const length = clipLength(clip);
  return [...(clip.effects ?? []), ...chatEffects(clip)]
    .filter((effect) => effect.volume > 0 && effect.at >= clip.start && effect.at < clip.end && !cuts.some(([from, to]) => effect.at >= from && effect.at < to))
    .map((effect) => {
      const start = toClipTime(clip, effect.at);
      return { effect, start, end: round(Math.min(length, start + effectPlays(effect))) };
    })
    .filter((entry) => entry.end > entry.start)
    .sort((a, b) => a.start - b.start);
}

/** Every file of one's own the effects use, to keep on the device. */
export const effectFiles = (clip: EffectClip): string[] => (clip.effects ?? []).flatMap((effect) => ("file" in effect ? [effect.file] : []));
