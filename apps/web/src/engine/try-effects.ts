/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What each tile in Effects, Animate and Transitions shows on the video while it is pointed at (see try-out.ts).

import { Computed, FrameRate, Playback, getSelection, store } from '@plan.video/runtime';

import { aimAt } from './aim';
import { autoZoomTarget, drawAutoZoom } from './auto-zoom';
import { sceneOf } from './clip-sound';
import { clipsInStep } from './clips-in-step';
import { addEffect, effectDefaults, selectedHost } from './effects';
import { applyTransition, clipAtPlayhead, clipSpots, spotTransition } from './transitions';
import { playTryOut } from './try-out';

import type { TransitionType as TransitionName } from '@plan.video/jsx';
import type { Entity, World } from 'koota';
import type { EffectKind, EffectOptions } from './effects';
import type { Spot } from './transitions';
import type { Span } from './try-out';

const SHOWN_SECONDS = 3;

function clock(world: World, scene: Entity) {
	const computed = store(world, Computed);
	const origin = computed.origin[scene.id()] ?? 0;
	return {
		fps: world.get(FrameRate)?.value || 30,
		playhead: Math.round(computed.localTime[scene.id()] ?? 0),
		span: (entity: Entity): Span => ({ start: (computed.start[entity.id()] ?? 0) - origin, end: (computed.end[entity.id()] ?? 0) - origin }),
	};
}

/** Null when a click would find no clip either. */
export function tryEffect(world: World, kind: EffectKind, options?: EffectOptions[EffectKind]): (() => void) | null {
	const scene = sceneOf(world);
	const host = selectedHost(world);
	const target = autoZoomTarget(world);
	if (!scene?.has(Playback) || !(host || target)) return null;
	const { fps, playhead, span } = clock(world, scene);

	/** What lasts a while is shown from the playhead, not from its own start. */
	const from = (entity: Entity): Span => {
		const { start, end } = span(entity);
		const at = end - start > SHOWN_SECONDS * fps && playhead > start && playhead < end - fps ? playhead : start;
		return { start: at, end };
	};

	return playTryOut(world, () => {
		if (kind === 'autoZoom') {
			const aim = aimAt(world, effectDefaults.autoZoom.on ?? 'face');
			if (!aim) return null;
			const { slot } = aim;
			const { start, end } = from(slot);
			// A real one follows the voice, which takes a while to listen to.
			const at = (start - span(slot).start) / fps;
			const result = drawAutoZoom(world, aim, effectDefaults.autoZoom, [{ start: at + 0.4, end: at + 1.6 }]);
			return result.ok ? { start, end: Math.min(end, start + 2.4 * fps) } : null;
		}
		const result = addEffect(world, kind, options as never);
		return result.ok ? from(result.entity) : null;
	});
}

/** On the ends a click would set: shown at a cut between two clips when there is one, else at the end nearest the playhead. */
export function tryTransition(world: World, name: TransitionName): (() => void) | null {
	const scene = sceneOf(world);
	if (!scene?.has(Playback)) return null;
	let spots = clipSpots(world, getSelection(world));
	if (!spots.length) {
		const clip = clipAtPlayhead(world);
		if (clip) spots = clipSpots(world, clipsInStep(world, clip));
	}
	if (!spots.length) return null;

	const { playhead, span } = clock(world, scene);
	const edge = (spot: Spot) => (spot.prop === 'transition' ? span(spot.clip).end : span(spot.clip).start);
	const cuts = spots.filter((spot) => spot.partner);
	const shown = (cuts.length ? cuts : spots).reduce((best, spot) => (Math.abs(edge(spot) - playhead) < Math.abs(edge(best) - playhead) ? spot : best));

	return playTryOut(world, () => {
		applyTransition(world, spots, name);
		const length = spotTransition(shown)?.duration ?? 0;
		const at = edge(shown);
		if (shown.partner) return { start: at - length / 2, end: at + length / 2 };
		return shown.prop === 'transition' ? { start: at - length, end: at } : { start: at, end: at + length };
	});
}
