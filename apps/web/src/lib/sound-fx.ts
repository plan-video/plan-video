/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Recordings, each in the public domain: assets/sounds/CREDITS.md says who made them and where they're from.
// plan.video's private site has its own (site/src/lib/sounds.ts), which take over any with the same id here.

import { msg } from "@/lib/i18n";

/** `shape`: the loudest moment in each of 28 stretches, 0 to 100, drawn beside its name. */
export const SOUNDS = {
  whoosh: { label: msg("Whoosh"), seconds: 0.95, shape: [0, 0, 0, 2, 4, 4, 11, 9, 13, 35, 62, 99, 100, 49, 37, 26, 26, 24, 12, 15, 7, 8, 9, 10, 6, 2, 1, 0] },
  swipe: { label: msg("Swipe"), seconds: 0.447, shape: [5, 4, 7, 56, 87, 83, 100, 47, 36, 16, 16, 13, 6, 7, 7, 7, 4, 4, 5, 3, 3, 2, 2, 2, 1, 1, 0, 0] },
  pop: { label: msg("Pop"), seconds: 0.261, shape: [100, 86, 15, 8, 7, 13, 12, 9, 6, 5, 4, 3, 4, 3, 2, 2, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0] },
  click: { label: msg("Click"), seconds: 0.142, shape: [11, 100, 19, 11, 17, 9, 9, 8, 6, 5, 6, 4, 3, 4, 3, 2, 3, 2, 2, 2, 11, 3, 3, 2, 1, 1, 0, 0] },
  shutter: { label: msg("Shutter"), seconds: 0.264, shape: [8, 4, 7, 9, 20, 20, 67, 21, 11, 15, 100, 76, 13, 12, 12, 12, 76, 42, 25, 16, 16, 11, 10, 11, 4, 2, 1, 0] },
  ding: { label: msg("Ding"), seconds: 2.137, shape: [100, 82, 72, 51, 33, 25, 18, 17, 13, 13, 12, 10, 9, 7, 8, 5, 6, 4, 4, 3, 2, 2, 2, 1, 1, 0, 0, 0] },
  notification: { label: msg("Notification"), seconds: 0.656, shape: [93, 53, 38, 35, 31, 24, 18, 100, 75, 57, 47, 38, 34, 26, 22, 17, 14, 15, 14, 12, 10, 8, 7, 7, 7, 6, 3, 0] },
  wrong: { label: msg("Wrong answer"), seconds: 0.8, shape: [50, 80, 88, 100, 93, 94, 85, 82, 80, 79, 80, 82, 84, 91, 90, 93, 96, 92, 88, 96, 93, 91, 92, 93, 94, 93, 95, 85] },
  impact: { label: msg("Impact"), seconds: 3.0, shape: [100, 92, 63, 84, 68, 72, 61, 58, 54, 52, 50, 36, 45, 32, 25, 23, 20, 14, 14, 7, 9, 5, 3, 2, 1, 1, 0, 0] },
  riser: { label: msg("Riser"), seconds: 2.3, shape: [0, 1, 1, 3, 10, 9, 11, 15, 18, 15, 17, 20, 20, 16, 24, 31, 27, 40, 34, 35, 42, 47, 50, 65, 70, 91, 96, 100] },
  bassDrop: { label: msg("Bass drop"), seconds: 2.536, shape: [67, 100, 70, 49, 38, 26, 34, 29, 23, 31, 30, 21, 22, 22, 23, 19, 19, 18, 17, 17, 17, 16, 15, 15, 14, 13, 10, 3] },
  heartbeat: { label: msg("Heartbeat"), seconds: 1.284, shape: [45, 48, 10, 7, 11, 10, 88, 100, 14, 12, 12, 13, 44, 41, 9, 8, 12, 8, 77, 98, 19, 11, 6, 6, 44, 31, 10, 7] },
  crickets: { label: msg("Crickets"), seconds: 3.44, shape: [16, 70, 89, 32, 63, 100, 86, 29, 77, 89, 29, 64, 100, 86, 29, 89, 48, 29, 100, 86, 61, 29, 89, 36, 29, 78, 48, 13] },
  typing: { label: msg("Typing"), seconds: 1.873, shape: [100, 18, 15, 43, 53, 5, 19, 26, 17, 44, 8, 32, 1, 1, 1, 1, 1, 10, 3, 7, 1, 1, 15, 3, 2, 2, 1, 0] },
  cash: { label: msg("Cha-ching"), seconds: 1.787, shape: [100, 49, 44, 44, 29, 19, 17, 21, 11, 11, 7, 6, 6, 5, 4, 4, 2, 2, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0] },
} satisfies Record<string, Sound>;

type Sound = { label: string; seconds: number; shape: number[] };

type SiteSounds = Record<string, Sound & { url: string }>;
const found = Object.values(import.meta.glob<{ SITE_SOUNDS: SiteSounds; OPENING_SOUNDS?: SiteSounds }>("../../site/src/lib/sounds.ts", { eager: true }))[0];

/** Empty when the app is built without the site. */
export const SITE_SOUNDS = found?.SITE_SOUNDS ?? {};
/** Only for the hook openings: not in the list to pick from. */
export const OPENING_SOUNDS = found?.OPENING_SOUNDS ?? {};
const SITE_OWN: SiteSounds = { ...OPENING_SOUNDS, ...SITE_SOUNDS };

export const isSiteSound = (id: string) => Object.hasOwn(SITE_OWN, id);

/** Sounds the app once made itself, still on saved clips and templates, and the recording each plays now. */
const RETIRED = { bubble: "pop", chime: "ding", glitch: "swipe" } as const satisfies Record<string, keyof typeof SOUNDS>;

export type SoundFxId = keyof typeof SOUNDS;
/** What a clip or template saved earlier may hold: one of these, a retired one or one of the site's. */
export type SavedSoundFxId = string;

export type SoundFx = { id: string; label: string; seconds: number; shape: number[] };

/** The ones to pick from: the site's alone where it has them. The rest still play in clips saved with them and under chat messages. */
export const SOUND_FX: SoundFx[] = Object.keys(Object.keys(SITE_SOUNDS).length ? SITE_SOUNDS : SOUNDS).map(soundFx);

export const isSoundFxId = (id: string) => [SITE_OWN, SOUNDS, RETIRED].some((sounds) => Object.hasOwn(sounds, id));

/** One that's gone plays the recording here with its id, or a pop, so a saved clip still opens and downloads. */
export function soundFx(saved: SavedSoundFxId): SoundFx {
  if (isSiteSound(saved)) {
    const { label, seconds, shape } = SITE_OWN[saved]!;
    return { id: saved, label, seconds, shape };
  }
  const id = Object.hasOwn(SOUNDS, saved) ? (saved as SoundFxId) : Object.hasOwn(RETIRED, saved) ? RETIRED[saved as keyof typeof RETIRED] : "pop";
  return { id, ...SOUNDS[id] };
}

const URLS = import.meta.glob<string>("../../../../assets/sounds/effects/*.wav", { query: "?url", import: "default", eager: true });

export async function soundFxFile(saved: SavedSoundFxId): Promise<File> {
  const { id } = soundFx(saved);
  const response = await fetch(SITE_OWN[id]?.url ?? URLS[`../../../../assets/sounds/effects/${id}.wav`]!);
  if (!response.ok) throw new Error(`${id}.wav: ${response.status}`);
  return new File([await response.blob()], `${id}.wav`, { type: "audio/wav" });
}
