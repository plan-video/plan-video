/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How the timeline moves instead of jumping: the view gliding to where a button sends it, and clips sliding
// to where an edit put them. Only what is drawn trails behind; what the pointer hits is already in place.

import type { Entity } from 'koota';

export type View = { resolution: number; scrollX: number };

export type Glide = { scene: Entity; from: View; to: View; since: number };

export const GLIDE_MS = 240;

/** Scales by even steps around the one point both views show in the same place, so nothing swims sideways. */
export function viewBetween(from: View, to: View, share: number): View {
	if (share >= 1) return to;
	const resolution = from.resolution * (to.resolution / from.resolution) ** share;
	const across = 1 / from.resolution - 1 / to.resolution;
	const moved = Math.abs(across) < 1e-9 ? share : (1 / from.resolution - 1 / resolution) / across;
	return { resolution, scrollX: from.scrollX + (to.scrollX - from.scrollX) * moved };
}

export function glideAt(glide: Glide, now: number): { view: View; done: boolean } {
	const share = Math.min(1, Math.max(0, (now - glide.since) / GLIDE_MS));
	return { view: viewBetween(glide.from, glide.to, 1 - (1 - share) ** 3), done: share >= 1 };
}

/** In frames. `behind` is how far from its place the clip is still drawn, `speed` how fast that changes in a second. */
type Place = { start: number; behind: number; speed: number; at: number; pass: number };

export type ClipPlaces = { pass: number; now: number; still: boolean; clips: Map<Entity, Place> };

export const createClipPlaces = (): ClipPlaces => ({ pass: 0, now: 0, still: true, clips: new Map() });

/** A critically damped spring: it sets off gently, never overshoots, and is there in about 300 ms. */
const SLIDE_OMEGA = 21;

/** Once a pass. `still` draws every clip exactly where it is. */
export function beginPlaces(places: ClipPlaces, still: boolean, now: number): void {
	for (const [clip, place] of places.clips) if (place.pass < places.pass) places.clips.delete(clip);
	places.pass++;
	places.now = now;
	places.still = still;
}

/** How far from `start` to draw a clip that is there now, in frames. A clip not drawn the pass before is simply there. */
export function clipBehind({ clips, pass, now, still }: ClipPlaces, clip: Entity, start: number): number {
	const last = clips.get(clip);
	if (still || !last) {
		clips.set(clip, { start, behind: 0, speed: 0, at: now, pass });
		return 0;
	}
	const from = last.behind + last.start - start;
	const seconds = (now - last.at) / 1000;
	const pull = last.speed + SLIDE_OMEGA * from;
	const decay = Math.exp(-SLIDE_OMEGA * seconds);
	const behind = (from + pull * seconds) * decay;
	clips.set(clip, { start, behind, speed: (last.speed - SLIDE_OMEGA * pull * seconds) * decay, at: now, pass });
	return behind;
}
