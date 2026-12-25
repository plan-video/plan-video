/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Computed, Geometry, findGeometryAsset, getEntityTree, getSceneAncestor, getSourceFrameAt, store } from '@plan.video/runtime';

import type { Entity, World } from 'koota';

/** `clip`, then the other layers showing the same footage at the same moment, such as the facecam cut from its gameplay. */
export function clipsInStep(world: World, clip: Entity): Entity[] {
	const scene = getSceneAncestor(clip);
	const asset = findGeometryAsset(world, clip);
	if (!scene || asset?.type !== 'VIDEO') return [clip];
	const computed = store(world, Computed);
	const start = computed.start[clip.id()] ?? 0;
	const source = getSourceFrameAt(clip, start);
	const others = getEntityTree(world, scene).filter((entity) =>
		entity !== clip
		&& entity.has(Geometry)
		&& Math.abs((computed.start[entity.id()] ?? 0) - start) <= 1
		&& findGeometryAsset(world, entity)?.id === asset.id
		&& Math.abs(getSourceFrameAt(entity, start) - source) <= 1);
	return [clip, ...others];
}
