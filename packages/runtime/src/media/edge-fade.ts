/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Long enough that sound cut mid-wave doesn't click, too short to hear as a fade. */
export const EDGE_FADE_SECONDS = 0.005;

const NO_FADE = { in: 0, out: 0 };

/**
 * Ramps `data` (starting `timestamp` seconds into the clip's sound) up from silence at `trimStart`
 * and down to silence at `trimEnd`, in place. `fade` is how long the clip asks for; fades longer than
 * the clip share it.
 */
export function fadeEdges(data: Float32Array[], timestamp: number, sampleRate: number, trimStart: number, trimEnd: number, fade: { in: number; out: number } = NO_FADE): void {
	const room = Math.min(1, (trimEnd - trimStart) / (fade.in + fade.out || 1));
	const rise = Math.max(EDGE_FADE_SECONDS, fade.in * room);
	const fall = Math.max(EDGE_FADE_SECONDS, fade.out * room);
	const length = data[0]?.length ?? 0;
	const end = timestamp + length / sampleRate;
	if (timestamp >= trimStart + rise && end <= trimEnd - fall) return;
	for (let i = 0; i < length; i++) {
		const time = timestamp + i / sampleRate;
		const gain = Math.min(1, (time - trimStart) / rise, (trimEnd - time) / fall);
		if (gain >= 1) continue;
		for (const channel of data) channel[i]! *= Math.max(0, gain);
	}
}
