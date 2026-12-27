/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The clip's sound effects in the preview, as the playhead passes them.

import { clipEffects, type ClipSoundEffect } from "@/lib/clip-sound-effects";
import { uploadedFile } from "@/lib/clip-uploads";
import { soundFxFile, type SavedSoundFxId } from "@/lib/sound-fx";

import type { ClipEdit } from "@/lib/clip-studio";

const urls = new Map<string, Promise<string | null>>();
const playing = new Set<HTMLAudioElement>();
let stops = 0;

function urlOf(effect: Pick<ClipSoundEffect, "id"> & ({ sound: SavedSoundFxId } | { file: string })): Promise<string | null> {
  const key = "sound" in effect ? `fx:${effect.sound}` : `file:${effect.file}`;
  let url = urls.get(key);
  if (!url) {
    url = ("sound" in effect ? soundFxFile(effect.sound) : uploadedFile(effect.file)).then((file) => URL.createObjectURL(file)).catch(() => null);
    urls.set(key, url);
  }
  return url;
}

/** Plays from `from` seconds into the sound; with `until`, stops that far into it. */
async function play(effect: Parameters<typeof urlOf>[0], volume: number, from = 0, until?: number) {
  const asked = stops;
  const url = await urlOf(effect);
  if (!url) {
    // A sound the network lost is asked for again next time.
    if ("sound" in effect) urls.delete(`fx:${effect.sound}`);
    return;
  }
  if (stops !== asked) return;
  const audio = new Audio(url);
  audio.volume = Math.max(0, Math.min(1, volume));
  audio.currentTime = from;
  playing.add(audio);
  audio.onended = () => playing.delete(audio);
  void audio
    .play()
    .then(() => {
      if (until !== undefined)
        setTimeout(() => {
          audio.pause();
          playing.delete(audio);
        }, (until - from) * 1000);
    })
    .catch(() => playing.delete(audio));
}

/** Plays one of the app's sounds once, as a tile is tried. */
export const tryEffect = (sound: SavedSoundFxId, volume = 1) => {
  stopEffects();
  void play({ id: sound, sound }, volume);
};

/** Plays the effects whose start the playhead passed going from `from` to `to` (the clip's clock), `volume` 0–1 over theirs. */
export function playEffects(clip: ClipEdit, from: number, to: number, volume: number) {
  if (to <= from || to - from > 0.5 || volume <= 0) return;
  for (const { effect, start, end } of clipEffects(clip)) {
    // Read ahead, so it's there when the playhead arrives.
    void urlOf(effect);
    const into = effect.from ?? 0;
    if (from < start + 0.001 && to >= start) void play(effect, effect.volume * volume, into + to - start, into + end - start);
  }
}

export function stopEffects() {
  stops++;
  for (const audio of playing) audio.pause();
  playing.clear();
}
