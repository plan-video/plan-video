/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { trait } from 'koota';

// Audio volume in decibels (0 dB = unity, -Infinity = silence).
export const Volume = trait({ value: 0 });

export const Muted = trait();

/** Seconds a clip's sound rises from silence where it starts, and falls to it where it ends. */
export const SoundFade = trait({ in: 0, out: 0 });

/** What is done to a clip's own sound before it plays (see `setSoundCleaner`). */
export const SoundCleanup = trait({ noise: false, loudness: false });

/** Runtime-only, not serialized. */
export const Soloed = trait();

// Runtime-only: maps timeline time to AudioContext time while playing.
export const AudioPlayback = trait({
	wasPlaying: false,
	contextOffsetInSeconds: 0,
	timelineOffsetInSeconds: 0,
	/** Where the last frame left the playhead: anywhere else on the next one, it was moved. */
	leftAtInSeconds: 0,
});
