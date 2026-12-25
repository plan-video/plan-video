/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
	Animation,
	AnimationPhase,
	ChildOf,
	FrameRate,
	Host,
	IsMask,
	framesToSeconds,
	getLocalWindow,
	handOffDecoders,
} from '@plan.video/runtime';

import { getDocumentEditor } from './editor';
import { cloneFramesForSplit, clonePeaksForSplit } from './timeline';
import { trimIn, trimOut } from './timing';

import type { Entity, World } from 'koota';

type Window = { in: number; out: number };

/** Makes two halves of a clip and its fresh copy, leaving out `[from, to)`. Call before either is trimmed. */
export function cutApart(world: World, original: Entity, copy: Entity, from: number, to = from): void {
	const editor = getDocumentEditor(world);
	const layers = [original, ...world.query(IsMask, ChildOf(original))];
	const copies = [copy, ...world.query(IsMask, ChildOf(copy))];
	const windows = layers.map(getLocalWindow);

	trimOut(world, original, from);
	trimIn(world, copy, to);
	handOffDecoders(world, original, copy);
	clonePeaksForSplit(original.id(), copy.id());
	cloneFramesForSplit(original.id(), copy.id());

	// A cut is not an end: what plays at the head stays on the first half, what plays at the tail on the second.
	for (const name of ['transition', 'fadeOut'] as const) {
		if (original.get(Host)?.props[name] !== undefined) editor.editProperty(original, name, false);
	}
	for (const name of ['transitionIn', 'fadeIn'] as const) {
		if (copy.get(Host)?.props[name] !== undefined) editor.editProperty(copy, name, false);
	}
	layers.forEach((layer, index) => holdAnimations(world, layer, windows[index]!));
	if (copies.length === layers.length) copies.forEach((layer, index) => holdAnimations(world, layer, windows[index]!));
}

/** Animations count from their layer's edges. Each keeps the time it played at, and one with nothing left to play goes. */
function holdAnimations(world: World, layer: Entity, before: Window): void {
	const editor = getDocumentEditor(world);
	const after = getLocalWindow(layer);
	const headCut = after.in - before.in;
	const tailCut = before.out - after.out;
	const fps = world.get(FrameRate)?.value ?? 30;
	const over: Entity[] = [];

	for (const entity of [...world.query(Animation, ChildOf(layer))]) {
		const { phase, delay, duration } = entity.get(Animation)!;
		const cut = phase === AnimationPhase.OUT ? tailCut : headCut;
		if (cut === 0) continue;

		let next = delay - cut;
		if (phase === AnimationPhase.LOOP) {
			if (next < 0) next = -(-next % duration);
		} else if (next + duration <= 0) {
			over.push(entity);
			continue;
		}
		editor.editProperty(entity, 'delay', next === 0 ? false : framesToSeconds(next, fps));
	}
	if (over.length > 0) editor.remove(over);
}
