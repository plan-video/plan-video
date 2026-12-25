/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Cache, Computed, Paint, PaintType, Root, getActiveEntity, getEntityChildren, isScene, store } from '@plan.video/runtime';

import type { Entity, World } from 'koota';

/** The scene a post's video is made from. */
export function postScene(world: World): Entity | null {
	const root = world.get(Root);
	return getActiveEntity(world) ?? (root ? getEntityChildren(world, root)[0] : undefined) ?? null;
}

export function hasSomethingToPost(world: World): boolean {
	const scene = postScene(world);
	if (!scene) return false;
	if (!isScene(scene)) return true;

	// Not the scene's own `empty`: one with a set length never counts as empty.
	const { empty } = store(world, Computed);
	const held = scene.get(Cache);
	return (held?.children ?? []).some((child) => !empty[child.id()])
		// A project written in code can draw straight onto its scene.
		|| (held?.fills ?? []).some((fill) => fill.get(Paint)?.value !== PaintType.SOLID);
}
