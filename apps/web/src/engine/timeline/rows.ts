/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { buildTimelineLayers } from '@plan.video/runtime';

import { TriedOut } from '../traits';

import type { TimelineNode } from '@plan.video/runtime';
import type { Entity, World } from 'koota';

/** Every row the timeline shows. Something only being tried out has none. */
export function timelineRows(world: World, scene: Entity): TimelineNode[] {
	const layers = buildTimelineLayers(world, scene);
	return world.query(TriedOut).length > 0 ? layers.filter(kept) : layers;
}

function kept(node: TimelineNode): boolean {
	if (node.entity.has(TriedOut)) return false;
	node.children = node.children.filter(kept);
	return true;
}
