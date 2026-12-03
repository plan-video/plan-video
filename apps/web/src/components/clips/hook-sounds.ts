/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The hook's sounds in the clip preview, at the times and loudness the project plays them.

import { HOOK_SOUND_SECONDS } from "@/lib/post-builder";

import hookInUrl from "../../../../../assets/sounds/hook-in.wav?url";
import hookOutUrl from "../../../../../assets/sounds/hook-out.wav?url";

let players: { in: HTMLAudioElement; out: HTMLAudioElement } | null = null;

function play(which: "in" | "out", volume: number) {
  players ??= { in: new Audio(hookInUrl), out: new Audio(hookOutUrl) };
  const audio = players[which];
  audio.volume = Math.max(0, Math.min(1, volume));
  audio.currentTime = 0;
  void audio.play().catch(() => {});
}

/** When each sound starts, on the hook's clock. */
export const hookSoundTimes = (seconds: number) => ({ in: 0, out: Math.max(0, seconds - HOOK_SOUND_SECONDS.out) });

/** Plays the sounds whose start the playhead passed going from `from` to `to`, at `volume` (0–1). */
export function playHookSounds(seconds: number, from: number, to: number, volume: number) {
  if (to <= from || to - from > 0.5 || volume <= 0) return;
  const times = hookSoundTimes(seconds);
  for (const which of ["in", "out"] as const) {
    if (from < times[which] + 0.001 && to >= times[which]) play(which, volume);
  }
}
