/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Audio, Computed, Hidden, Name, findGeometryAsset, getEntityTree, isMask, isPaintEntity, store } from '@plan.video/runtime';

import type { Entity, World } from 'koota';

/** `start` and `end` in frames of the scene. */
export type Footage = { entity: Entity; type: 'VIDEO' | 'IMAGE' | 'SEQUENCE'; file: string; start: number; end: number };

/** The opening that plays the video backwards first: a picture of the footage, not a part of it. */
export const REWIND_NAME = 'Rewind';

/** The layers that are the video itself, not what lies on it: stickers and logos are small and have no sound. */
export function footageIn(world: World, scene: Entity): Footage[] {
	const computed = store(world, Computed);
	const frame = (computed.width[scene.id()] ?? 0) * (computed.height[scene.id()] ?? 0);
	return getEntityTree(world, scene).flatMap((entity) => {
		if (isMask(entity) || isPaintEntity(entity) || entity.has(Audio) || entity.has(Hidden) || entity.get(Name)?.value === REWIND_NAME) return [];
		const asset = findGeometryAsset(world, entity);
		if (asset?.type !== 'VIDEO' && asset?.type !== 'IMAGE' && asset?.type !== 'SEQUENCE') return [];
		const large = (computed.width[entity.id()] ?? 0) * (computed.height[entity.id()] ?? 0) >= frame / 4;
		if (!large && !(asset.type === 'VIDEO' && asset.channels)) return [];
		return [{ entity, type: asset.type, file: asset.id, start: computed.start[entity.id()] ?? 0, end: computed.end[entity.id()] ?? 0 }];
	});
}
