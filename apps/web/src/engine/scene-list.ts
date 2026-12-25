/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Root, getEntityChildren, isScene } from '@plan.video/runtime';

import type { Entity, World } from 'koota';

export function projectScenes(world: World): Entity[] {
	const root = world.get(Root);
	return root ? getEntityChildren(world, root).filter(isScene) : [];
}

/** People only hear of scenes in a project that has more than one. */
export const hasSeveralScenes = (world: World): boolean => projectScenes(world).length > 1;
