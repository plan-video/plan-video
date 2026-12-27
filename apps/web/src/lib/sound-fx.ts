/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Recordings, each in the public domain: assets/sounds/CREDITS.md says who made them and where they're from.
// plan.video's private site adds the ones streamers know (site/src/lib/sounds.ts), and its own take over the same id here.

import { msg } from "@/lib/i18n";

/** `shape`: the loudest moment in each of 28 stretches, 0 to 100, drawn beside its name. */
export const SOUNDS = {
  boom: { label: msg("Boom"), seconds: 1.8, shape: [55, 100, 80, 75, 85, 51, 52, 54, 42, 27, 35, 24, 29, 26, 20, 17, 14, 14, 11, 13, 10, 6, 3, 2, 2, 1, 0, 0] },
  impact: { label: msg("Impact"), seconds: 3.0, shape: [100, 92, 63, 84, 68, 72, 61, 58, 54, 52, 50, 36, 45, 32, 25, 23, 20, 14, 14, 7, 9, 5, 3, 2, 1, 1, 0, 0] },
  bassDrop: { label: msg("Bass drop"), seconds: 2.536, shape: [67, 100, 70, 49, 38, 26, 34, 29, 23, 31, 30, 21, 22, 22, 23, 19, 19, 18, 17, 17, 17, 16, 15, 15, 14, 13, 10, 3] },
  thud: { label: msg("Thud"), seconds: 1.147, shape: [99, 98, 100, 92, 89, 60, 92, 86, 92, 61, 58, 61, 58, 51, 55, 43, 35, 26, 25, 14, 14, 9, 9, 2, 2, 1, 0, 0] },
  punch: { label: msg({ message: "Punch", context: "sound effect" }), seconds: 0.298, shape: [12, 14, 93, 97, 100, 83, 84, 64, 64, 40, 46, 43, 37, 56, 44, 24, 21, 9, 4, 4, 4, 3, 3, 3, 2, 1, 0, 0] },
  slap: { label: msg("Slap"), seconds: 0.576, shape: [100, 92, 98, 94, 86, 72, 60, 47, 32, 23, 24, 14, 13, 8, 6, 7, 8, 4, 5, 2, 2, 2, 1, 1, 1, 0, 0, 0] },
  pipe: { label: msg("Metal pipe"), seconds: 2.562, shape: [100, 88, 79, 71, 64, 59, 50, 41, 25, 17, 11, 9, 8, 6, 4, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0] },
  glass: { label: msg("Glass breaking"), seconds: 1.231, shape: [43, 55, 39, 40, 38, 29, 23, 16, 50, 100, 47, 46, 35, 33, 19, 20, 18, 21, 12, 17, 9, 4, 2, 31, 4, 5, 1, 0] },
  explosion: { label: msg("Explosion"), seconds: 2.6, shape: [100, 80, 78, 67, 86, 72, 64, 50, 65, 75, 57, 40, 28, 36, 31, 29, 31, 16, 11, 10, 8, 4, 4, 3, 2, 1, 0, 0] },
  airHorn: { label: msg("Air horn"), seconds: 3.126, shape: [100, 100, 100, 100, 100, 92, 93, 58, 53, 59, 60, 53, 64, 60, 58, 46, 38, 22, 20, 18, 9, 6, 5, 5, 3, 1, 0, 0] },
  cash: { label: msg("Cha-ching"), seconds: 1.787, shape: [100, 49, 44, 44, 29, 19, 17, 21, 11, 11, 7, 6, 6, 5, 4, 4, 2, 2, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0] },
  scratch: { label: msg("Record scratch"), seconds: 0.629, shape: [5, 64, 89, 76, 88, 76, 75, 75, 87, 86, 100, 86, 68, 61, 60, 66, 63, 86, 86, 74, 12, 4, 2, 0, 0, 0, 0, 0] },
  crickets: { label: msg("Crickets"), seconds: 3.44, shape: [16, 70, 89, 32, 63, 100, 86, 29, 77, 89, 29, 64, 100, 86, 29, 89, 48, 29, 100, 86, 61, 29, 89, 36, 29, 78, 48, 13] },
  wrong: { label: msg("Wrong answer"), seconds: 0.8, shape: [50, 80, 88, 100, 93, 94, 85, 82, 80, 79, 80, 82, 84, 91, 90, 93, 96, 92, 88, 96, 93, 91, 92, 93, 94, 93, 95, 85] },
  joke: { label: msg("Ba dum tss"), seconds: 2.36, shape: [88, 100, 10, 4, 2, 55, 78, 65, 49, 41, 27, 26, 23, 25, 18, 14, 12, 9, 7, 5, 4, 4, 2, 2, 1, 0, 0, 0] },
  dun: { label: msg("Dun dun dun"), seconds: 4.247, shape: [51, 31, 20, 60, 43, 27, 11, 78, 89, 92, 99, 98, 80, 97, 100, 70, 75, 63, 73, 75, 81, 71, 23, 14, 5, 2, 1, 0] },
  trombone: { label: msg("Sad trombone"), seconds: 4.456, shape: [31, 87, 99, 100, 10, 9, 23, 85, 96, 73, 4, 11, 75, 86, 73, 10, 4, 12, 44, 56, 72, 83, 60, 42, 36, 29, 15, 3] },
  laugh: { label: msg("Audience laugh"), seconds: 2.7, shape: [10, 20, 32, 49, 52, 70, 75, 71, 81, 88, 88, 80, 100, 72, 93, 91, 63, 63, 48, 34, 28, 28, 16, 13, 11, 6, 5, 0] },
  applause: { label: msg("Applause"), seconds: 4.467, shape: [42, 66, 61, 75, 83, 68, 87, 68, 92, 97, 98, 96, 97, 97, 98, 99, 100, 96, 97, 95, 80, 83, 74, 65, 45, 21, 6, 3] },
  gasp: { label: msg("Crowd gasp"), seconds: 1.154, shape: [31, 32, 34, 38, 43, 61, 66, 64, 100, 81, 94, 75, 88, 80, 88, 61, 59, 33, 22, 22, 14, 13, 9, 5, 4, 2, 1, 0] },
  aww: { label: msg("Crowd aww"), seconds: 1.885, shape: [27, 44, 67, 66, 80, 100, 84, 78, 79, 85, 57, 53, 55, 48, 44, 43, 40, 41, 40, 24, 18, 20, 20, 18, 16, 5, 1, 0] },
  boing: { label: msg("Boing"), seconds: 0.789, shape: [81, 100, 83, 91, 75, 71, 66, 47, 37, 28, 31, 31, 29, 25, 27, 24, 22, 12, 10, 6, 6, 5, 6, 5, 2, 1, 0, 0] },
  heartbeat: { label: msg("Heartbeat"), seconds: 1.284, shape: [45, 48, 10, 7, 11, 10, 88, 100, 14, 12, 12, 13, 44, 41, 9, 8, 12, 8, 77, 98, 19, 11, 6, 6, 44, 31, 10, 7] },
  clock: { label: msg("Clock ticking"), seconds: 3.12, shape: [81, 3, 38, 5, 4, 63, 1, 33, 1, 67, 34, 2, 35, 1, 100, 7, 26, 29, 4, 94, 2, 19, 2, 2, 52, 3, 19, 1] },
  whoosh: { label: msg("Whoosh"), seconds: 0.95, shape: [0, 0, 0, 2, 4, 4, 11, 9, 13, 35, 62, 99, 100, 49, 37, 26, 26, 24, 12, 15, 7, 8, 9, 10, 6, 2, 1, 0] },
  swipe: { label: msg("Swipe"), seconds: 0.447, shape: [5, 4, 7, 56, 87, 83, 100, 47, 36, 16, 16, 13, 6, 7, 7, 7, 4, 4, 5, 3, 3, 2, 2, 2, 1, 1, 0, 0] },
  deepWhoosh: { label: msg("Deep whoosh"), seconds: 0.38, shape: [0, 0, 1, 2, 4, 7, 15, 36, 57, 91, 100, 95, 83, 59, 55, 40, 40, 31, 25, 14, 14, 7, 5, 4, 3, 1, 0, 0] },
  riser: { label: msg("Riser"), seconds: 2.3, shape: [0, 1, 1, 3, 10, 9, 11, 15, 18, 15, 17, 20, 20, 16, 24, 31, 27, 40, 34, 35, 42, 47, 50, 65, 70, 91, 96, 100] },
  pop: { label: msg("Pop"), seconds: 0.261, shape: [100, 86, 15, 8, 7, 13, 12, 9, 6, 5, 4, 3, 4, 3, 2, 2, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0] },
  click: { label: msg("Click"), seconds: 0.142, shape: [11, 100, 19, 11, 17, 9, 9, 8, 6, 5, 6, 4, 3, 4, 3, 2, 3, 2, 2, 2, 11, 3, 3, 2, 1, 1, 0, 0] },
  shutter: { label: msg("Shutter"), seconds: 0.264, shape: [8, 4, 7, 9, 20, 20, 67, 21, 11, 15, 100, 76, 13, 12, 12, 12, 76, 42, 25, 16, 16, 11, 10, 11, 4, 2, 1, 0] },
  typing: { label: msg("Typing"), seconds: 1.873, shape: [100, 18, 15, 43, 53, 5, 19, 26, 17, 44, 8, 32, 1, 1, 1, 1, 1, 10, 3, 7, 1, 1, 15, 3, 2, 2, 1, 0] },
  ding: { label: msg("Ding"), seconds: 2.137, shape: [100, 82, 72, 51, 33, 25, 18, 17, 13, 13, 12, 10, 9, 7, 8, 5, 6, 4, 4, 3, 2, 2, 2, 1, 1, 0, 0, 0] },
  notification: { label: msg("Notification"), seconds: 0.656, shape: [93, 53, 38, 35, 31, 24, 18, 100, 75, 57, 47, 38, 34, 26, 22, 17, 14, 15, 14, 12, 10, 8, 7, 7, 7, 6, 3, 0] },
  fart: { label: msg("Fart"), seconds: 0.621, shape: [95, 95, 98, 94, 97, 100, 94, 97, 99, 98, 96, 92, 93, 90, 85, 76, 55, 59, 63, 53, 48, 38, 25, 19, 12, 5, 3, 0] },
  reverbFart: { label: msg("Fart with reverb"), seconds: 3.521, shape: [67, 100, 82, 59, 44, 26, 20, 17, 11, 8, 4, 4, 3, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bonk: { label: msg("Bonk"), seconds: 0.4, shape: [100, 88, 52, 23, 90, 100, 83, 75, 68, 64, 54, 49, 36, 33, 27, 22, 21, 17, 13, 10, 8, 7, 4, 4, 2, 1, 0, 0] },
  boneCrack: { label: msg("Bone crack"), seconds: 0.557, shape: [78, 2, 1, 2, 94, 94, 77, 80, 100, 76, 85, 82, 76, 80, 76, 18, 27, 4, 3, 2, 2, 16, 4, 1, 0, 0, 0, 0] },
  wilhelm: { label: msg("Wilhelm scream"), seconds: 1.101, shape: [49, 80, 93, 95, 92, 100, 97, 95, 88, 78, 69, 76, 77, 82, 85, 74, 71, 78, 75, 61, 42, 30, 30, 19, 19, 15, 6, 1] },
  scream: { label: msg("Man screaming"), seconds: 1.877, shape: [26, 51, 56, 74, 81, 96, 79, 81, 79, 86, 99, 72, 77, 68, 84, 83, 86, 91, 100, 66, 75, 77, 80, 79, 86, 36, 11, 0] },
  sheep: { label: msg("Screaming sheep"), seconds: 1.792, shape: [26, 64, 81, 64, 67, 67, 64, 69, 80, 77, 100, 91, 70, 57, 62, 65, 48, 50, 50, 62, 71, 68, 71, 68, 63, 28, 5, 1] },
  slideWhistle: { label: msg("Slide whistle"), seconds: 1.6, shape: [11, 19, 21, 24, 32, 55, 70, 71, 84, 87, 85, 100, 97, 94, 99, 99, 93, 92, 82, 80, 63, 68, 65, 44, 34, 21, 11, 5] },
  ahooga: { label: msg("Awooga"), seconds: 1.879, shape: [80, 99, 96, 90, 100, 93, 94, 93, 92, 91, 88, 88, 87, 87, 91, 94, 96, 87, 69, 57, 89, 77, 52, 49, 26, 13, 7, 4] },
  squeakyToy: { label: msg("Squeaky toy"), seconds: 1.089, shape: [9, 18, 25, 93, 100, 90, 96, 97, 95, 94, 95, 66, 9, 34, 52, 67, 77, 95, 89, 86, 90, 93, 70, 85, 62, 26, 3, 1] },
  violin: { label: msg("Sad violin"), seconds: 4.697, shape: [35, 55, 71, 97, 95, 54, 72, 76, 76, 71, 78, 88, 95, 100, 58, 52, 88, 88, 51, 45, 39, 39, 34, 36, 35, 32, 25, 14] },
  yay: { label: msg("Kids cheering"), seconds: 3.0, shape: [89, 100, 90, 99, 90, 80, 84, 84, 72, 71, 83, 82, 79, 72, 91, 79, 96, 88, 93, 89, 79, 83, 86, 90, 74, 45, 26, 6] },
  babyLaugh: { label: msg("Baby laugh"), seconds: 1.894, shape: [30, 8, 30, 79, 15, 100, 88, 81, 92, 20, 80, 81, 69, 33, 7, 49, 60, 3, 1, 1, 26, 12, 6, 21, 30, 27, 20, 6] },
  evilLaugh: { label: msg("Evil laugh"), seconds: 3.109, shape: [18, 23, 70, 84, 89, 73, 81, 87, 97, 96, 60, 70, 35, 8, 6, 12, 100, 87, 96, 100, 97, 95, 98, 94, 97, 43, 52, 18] },
  snore: { label: msg("Snoring"), seconds: 2.627, shape: [42, 53, 68, 86, 85, 95, 89, 87, 66, 31, 2, 0, 0, 0, 0, 0, 0, 72, 83, 82, 85, 100, 92, 93, 89, 75, 46, 5] },
  cat: { label: msg("Cat meow"), seconds: 1.017, shape: [5, 7, 7, 7, 22, 31, 39, 42, 49, 92, 97, 96, 98, 91, 98, 100, 100, 100, 99, 99, 96, 94, 90, 82, 70, 49, 2, 0] },
  duck: { label: msg("Duck quack"), seconds: 0.25, shape: [11, 55, 94, 95, 100, 100, 100, 99, 99, 94, 83, 55, 40, 24, 20, 15, 11, 11, 15, 7, 6, 5, 6, 1, 1, 0, 0, 0] },
  dogBark: { label: msg("Dog bark"), seconds: 1.131, shape: [91, 100, 90, 77, 49, 30, 23, 10, 4, 2, 0, 0, 0, 0, 0, 0, 47, 78, 76, 70, 44, 17, 4, 0, 0, 0, 0, 0] },
  rooster: { label: msg("Rooster"), seconds: 1.95, shape: [89, 99, 98, 5, 49, 99, 65, 90, 77, 87, 88, 78, 88, 77, 76, 83, 78, 89, 100, 88, 77, 72, 54, 58, 60, 50, 16, 1] },
  censor: { label: msg("Censor beep"), seconds: 1.005, shape: [95, 97, 98, 92, 98, 98, 100, 92, 96, 96, 95, 96, 99, 97, 97, 98, 97, 99, 96, 98, 96, 98, 97, 92, 95, 99, 98, 98] },
  drumRoll: { label: msg("Drum roll"), seconds: 2.57, shape: [13, 12, 15, 18, 27, 35, 39, 51, 41, 52, 61, 79, 61, 71, 61, 62, 64, 59, 73, 74, 76, 58, 62, 66, 100, 56, 14, 2] },
  bell: { label: msg("Church bell"), seconds: 4.294, shape: [85, 100, 90, 86, 80, 71, 68, 54, 59, 48, 46, 55, 64, 72, 63, 59, 42, 33, 17, 20, 14, 8, 5, 3, 1, 0, 0, 0] },
  siren: { label: msg("Siren"), seconds: 2.761, shape: [93, 98, 98, 98, 88, 87, 88, 99, 94, 100, 98, 82, 93, 82, 48, 61, 60, 56, 51, 36, 41, 44, 30, 29, 32, 37, 10, 2] },
  gunshot: { label: msg("Gunshot"), seconds: 2.205, shape: [95, 100, 100, 87, 80, 56, 40, 44, 24, 16, 22, 13, 11, 8, 11, 10, 6, 8, 7, 5, 5, 4, 3, 1, 1, 0, 0, 0] },
  knock: { label: msg("Door knock"), seconds: 0.952, shape: [91, 85, 69, 53, 40, 22, 94, 88, 80, 61, 55, 28, 16, 100, 100, 95, 72, 57, 44, 27, 16, 14, 12, 7, 6, 2, 2, 0] },
  whip: { label: msg("Whip crack"), seconds: 1.3, shape: [16, 18, 18, 13, 96, 100, 93, 87, 72, 54, 39, 31, 16, 12, 6, 5, 3, 2, 7, 3, 2, 2, 1, 1, 1, 0, 0, 0] },
} satisfies Record<string, Sound>;

type Sound = { label: string; seconds: number; shape: number[] };

const found = import.meta.glob<Record<string, Sound & { url: string }>>("../../site/src/lib/sounds.ts", { eager: true, import: "SITE_SOUNDS" });

/** Empty when the app is built without the site. */
export const SITE_SOUNDS = Object.values(found)[0] ?? {};

/** Sounds the app once made itself, still on saved clips and templates, and the recording each plays now. */
const RETIRED = { bubble: "pop", chime: "ding", glitch: "swipe" } as const satisfies Record<string, keyof typeof SOUNDS>;

export type SoundFxId = keyof typeof SOUNDS;
/** What a clip or template saved earlier may hold: one of these, a retired one or one of the site's. */
export type SavedSoundFxId = string;

export type SoundFx = { id: string; label: string; seconds: number; shape: number[] };

export const SOUND_FX_GROUPS: { label: string; sounds: SoundFx[] }[] = [
  { label: msg("Popular"), sounds: Object.keys(SITE_SOUNDS).map(soundFx) },
  { label: msg("Memes"), sounds: named(["fart", "reverbFart", "bonk", "boneCrack", "wilhelm", "scream", "sheep", "slideWhistle", "ahooga", "squeakyToy", "violin", "yay", "babyLaugh", "evilLaugh", "snore", "cat", "duck", "dogBark", "rooster", "censor", "drumRoll", "bell", "siren", "gunshot", "knock", "whip"]) },
  { label: msg("Hits"), sounds: named(["boom", "impact", "bassDrop", "thud", "punch", "slap", "pipe", "glass", "explosion", "boing"]) },
  { label: msg("Reactions"), sounds: named(["airHorn", "cash", "scratch", "crickets", "wrong", "joke", "dun", "trombone", "laugh", "applause", "gasp", "aww", "heartbeat", "clock"]) },
  { label: msg("Whooshes"), sounds: named(["whoosh", "swipe", "deepWhoosh", "riser"]) },
  { label: msg("Pops and clicks"), sounds: named(["pop", "click", "shutter", "typing", "ding", "notification"]) },
].filter((group) => group.sounds.length);

export const SOUND_FX = SOUND_FX_GROUPS.flatMap((group) => group.sounds);

function named(ids: SoundFxId[]): SoundFx[] {
  return ids.filter((id) => !Object.hasOwn(SITE_SOUNDS, id)).map((id) => ({ id, ...SOUNDS[id] }));
}

export const isSoundFxId = (id: string) => [SITE_SOUNDS, SOUNDS, RETIRED].some((sounds) => Object.hasOwn(sounds, id));

/** One the site no longer has plays the recording here with its id, or a pop, so a saved clip still opens and downloads. */
export function soundFx(saved: SavedSoundFxId): SoundFx {
  if (Object.hasOwn(SITE_SOUNDS, saved)) {
    const { label, seconds, shape } = SITE_SOUNDS[saved]!;
    return { id: saved, label, seconds, shape };
  }
  const id = Object.hasOwn(SOUNDS, saved) ? (saved as SoundFxId) : Object.hasOwn(RETIRED, saved) ? RETIRED[saved as keyof typeof RETIRED] : "pop";
  return { id, ...SOUNDS[id] };
}

const URLS = import.meta.glob<string>("../../../../assets/sounds/effects/*.wav", { query: "?url", import: "default", eager: true });

export async function soundFxFile(saved: SavedSoundFxId): Promise<File> {
  const { id } = soundFx(saved);
  const response = await fetch(SITE_SOUNDS[id]?.url ?? URLS[`../../../../assets/sounds/effects/${id}.wav`]!);
  if (!response.ok) throw new Error(`${id}.wav: ${response.status}`);
  return new File([await response.blob()], `${id}.wav`, { type: "audio/wav" });
}
