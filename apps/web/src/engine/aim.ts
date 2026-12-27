/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Which part of the picture a zoom, a shake or a hit is for: the face, the game, or all of it.

import { AdjustsAll, Cache, Computed, Geometry, Group, Selected, Spill, getEntityTree, getParentNode, isAdjustmentLayer, isScene, store } from '@plan.video/runtime';
import { Or } from 'koota';

import { autoZoomTarget, clipAim, coversPicture, frameOf, siblingBefore, slotOf, wholeAim } from './auto-zoom';
import { sceneOf } from './clip-sound';
import { layoutParts } from './stream-layout';

import type { Entity, World } from 'koota';
import type { Aim, AimAt } from './auto-zoom';
import type { LayoutPart } from './stream-layout';

type PartId = Exclude<AimAt, 'all'>;

/** The part named, or all of it when the layout has no such part. One clip picked is always just that clip. */
export function aimAt(world: World, on: AimAt): Aim | null {
	const target = autoZoomTarget(world);
	if (!target) return null;
	const parts = layoutParts(world);
	const picked = [...world.query(Selected, Or(Geometry, Group))].filter((entity) => !isScene(entity) && !isAdjustmentLayer(entity));
	if (parts) {
		const alone = picked.length === 1 ? picked[0]! : null;
		for (const id of ['face', 'game'] as const) {
			if (alone && slotOf(alone) === slotOf(parts[id].clip)) return partAim(world, id, parts[id]);
		}
		const inLayout = !alone || getEntityTree(world, alone).includes(parts.face.clip);
		if (on !== 'all' && inLayout) return partAim(world, on, parts[on]);
	}
	return coversPicture(world, target) ? wholeAim(world, slotOf(target)) : clipAim(world, target);
}

/** What a layer already there acts on, or another part of the same layout. */
export function aimOfLayer(world: World, layer: Entity, on?: AimAt): Aim | null {
	const now = aimedAt(layer);
	const parts = on === 'all' && now === 'all' ? null : layoutParts(world, store(world, Computed).start[layer.id()] ?? 0);
	const at = on ?? now;
	if (parts && at !== 'all') return partAim(world, at, parts[at]);
	if (parts && now !== 'all') {
		const slots = [slotOf(parts.face.clip), slotOf(parts.game.clip)];
		const siblings = getParentNode(slots[0]!)?.get(Cache)?.children ?? [];
		return wholeAim(world, siblings.indexOf(slots[0]!) > siblings.indexOf(slots[1]!) ? slots[0]! : slots[1]!);
	}
	const below = siblingBefore(layer);
	if (!below) return null;
	return layer.has(AdjustsAll) ? wholeAim(world, slotOf(below)) : clipAim(world, below);
}

export const aimedAt = (layer: Entity): AimAt => ({ front: 'face', clip: 'game', none: 'all' } as const)[layer.get(Spill)?.value ?? 'none'];

/** Whether the picture under a layer has a face and a game to choose between. */
export const hasParts = (world: World, layer: Entity): boolean => layoutParts(world, store(world, Computed).start[layer.id()] ?? 0) !== null;

function partAim(world: World, id: PartId, { clip, box, radius, crop }: LayoutPart): Aim {
	const slot = slotOf(clip);
	const frame = frameOf(world, sceneOf(world) ?? getParentNode(slot)!);
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const within = (at: number, from: number, size: number) => Math.min(from + size, Math.max(from, at));
	return {
		at: id,
		slot,
		scope: 'clip',
		spill: id === 'face' ? 'front' : 'clip',
		box,
		radius,
		// A face grows away from the edges its box is on; a game closes in on the crosshair, the middle of the stream.
		point: id === 'face'
			? { x: awayFrom(box.x, box.width, frame.width), y: awayFrom(box.y, box.height, frame.height) }
			: { x: within(box.x + ((0.5 - crop.x) / crop.width) * box.width, box.x, box.width), y: within(box.y + ((0.5 - crop.y) / crop.height) * box.height, box.y, box.height) },
		middle,
	};
}

const awayFrom = (from: number, size: number, frame: number) => {
	const first = from <= 2;
	const last = from + size >= frame - 2;
	return first === last ? from + size / 2 : first ? from : from + size;
};
