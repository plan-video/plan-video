/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The audio tracks a `<captions audioTrack>` hears, counted from 1, in order: one number or a list. None for
 * the file's main track alone, which is how track 1 is written, so it keeps the transcripts made before tracks could be picked.
 */
export function audioTracksOf(value: unknown): number[] {
	const listed = Array.isArray(value) ? value : value === undefined || value === null || value === false ? [] : [value];
	const tracks = [...new Set(listed.map(Number).filter((track) => Number.isInteger(track) && track >= 1))].sort((a, b) => a - b);
	return tracks.length === 1 && tracks[0] === 1 ? [] : tracks;
}

/** As traits hold them: "2,3", or "" for the main track. */
export const packTracks = (tracks: readonly number[]): string => tracks.join(',');
export const unpackTracks = (packed: string): number[] => (packed ? packed.split(',').map(Number) : []);
