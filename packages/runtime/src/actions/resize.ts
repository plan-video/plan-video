/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { store } from '../world/store';
import { ConstraintType } from '../constants';
import {
	ChildOf, Group, Size, Position, Constraint, ConstraintCache,
	KeepAspectRatio, Sequential, Computed,
	Host,
} from '../traits';
import { getParentEntity, getParentNode } from '../queries/hierarchy';

import type { Entity, World } from 'koota';

type ResizeParams = { width?: number; height?: number };

/** The pinned dimensions, or with an empty pin (neither bound authored), the box's current ratio. */
function lockedRatio(entity: Entity): number | undefined {
	const aspect = entity.get(KeepAspectRatio);
	if (!aspect) return undefined;
	if (aspect.width > 0 && aspect.height > 0) return aspect.width / aspect.height;

	const computed = entity.get(Computed);
	return computed && computed.width > 0 && computed.height > 0
		? computed.width / computed.height
		: undefined;
}

/**
 * Group/Sequential entities don't own a Size, so this strips it from them. Doesn't write keyframes:
 * one minted here would never reach the project, so the editing surfaces write them themselves.
 */
export function resizeEntity(world: World, entity: Entity, params: ResizeParams): void {
	if (entity.has(Group)) {
		entity.remove(Size);
		return;
	}

	let { width, height } = params;

	const ratio = lockedRatio(entity);
	if (ratio !== undefined) {
		if (width !== undefined && height === undefined) {
			height = Math.round(width / ratio);
		} else if (height !== undefined && width === undefined) {
			width = Math.round(height * ratio);
		} else if (width !== undefined && height !== undefined) {
			height = Math.round(width / ratio);
		}
	}

	entity.add(Size);
	entity.set(Size, {
		...(width !== undefined && { width: Math.round(width) }),
		...(height !== undefined && { height: Math.round(height) }),
	});

	const element = entity.get(Host)?.element;

	if (element instanceof HTMLCanvasElement) {
		element.width = width ?? element.width;
		element.height = height ?? element.height;
	}

	if (element instanceof HTMLElement) {
		element.style.width = `${width ?? element.style.width.replace('px', '')}px`;
		element.style.height = `${height ?? element.style.height.replace('px', '')}px`;
	}

	// The Size observer propagates Computed sizes; constraints resolve here.
	resolveConstraintOffsets(world, entity);
}

export function propagateSize(world: World, entity: Entity) {
	const size = entity.get(Size);
	if (!size) return;

	const computed = store(world, Computed);
	computed.width[entity.id()] = Math.round(size.width);
	computed.height[entity.id()] = Math.round(size.height);

	for (const child of world.query(ChildOf(entity), Size)) {
		propagateSize(world, child);
	}
}

/** Whose frame the children are placed in: a sequence isn't spatial, it mirrors its parent's. */
function frameOf(entity: Entity | null): Entity | null {
	let frame = entity;
	while (frame !== null && frame.has(Sequential)) frame = getParentNode(frame);
	return frame;
}

let heldWorld: World | null = null;

/** For a replay that restores the pinned layers itself: resizes in it move nothing. */
export function holdConstraints(world: World, run: () => void): void {
	const outer = heldWorld;
	heldWorld = world;
	try {
		run();
	} finally {
		heldWorld = outer;
	}
}

/** Takes the frame's current size as the one a pinned layer, or the layers of a sequence, were placed in. */
export function rememberConstraintFrame(world: World, entity: Entity): void {
	if (entity.has(Sequential)) {
		for (const child of world.query(ChildOf(entity))) rememberConstraintFrame(world, child);
		return;
	}
	if (!entity.has(Constraint)) return;

	const frame = frameOf(getParentNode(entity));
	if (frame === null) return;
	const computed = store(world, Computed);
	const cache = store(world, ConstraintCache);
	entity.add(ConstraintCache);
	cache.parentWidth[entity.id()] = computed.width[frame.id()]!;
	cache.parentHeight[entity.id()] = computed.height[frame.id()]!;
}

export function resolveConstraintOffsets(world: World, entity: Entity): void {
	const frame = frameOf(entity);
	if (frame === null) return;

	resolveConstraintOffsetsAgainst(world, entity, frame);
}

function resolveConstraintOffsetsAgainst(world: World, entity: Entity, dims: Entity): void {
	const computed = store(world, Computed);
	const cache = store(world, ConstraintCache);

	// Sequential children are transparent: resolve their children against the
	// same spatial parent.
	for (const child of world.query(ChildOf(entity), Sequential)) {
		resolveConstraintOffsetsAgainst(world, child, dims);
	}

	// Not attached yet, a frame is still being given the size its layers were placed in.
	const settling = heldWorld === world || getParentEntity(dims) === null;

	for (const child of world.query(ChildOf(entity), Constraint)) {
		if (child.has(Sequential)) continue;

		if (settling || !child.has(ConstraintCache)) {
			rememberConstraintFrame(world, child);
			continue;
		}

		const cid = child.id();
		const curParentW = computed.width[dims.id()]!;
		const curParentH = computed.height[dims.id()]!;
		const curChildW = computed.width[cid]!;
		const curChildH = computed.height[cid]!;
		const prevParentW = cache.parentWidth[cid]!;
		const prevParentH = cache.parentHeight[cid]!;

		cache.parentWidth[cid] = curParentW;
		cache.parentHeight[cid] = curParentH;

		if (prevParentW === curParentW && prevParentH === curParentH) continue;

		const constraint = child.get(Constraint)!;
		const dpW = curParentW - prevParentW;
		const dpH = curParentH - prevParentH;
		const positionX = computed.positionX[cid]!;
		const positionY = computed.positionY[cid]!;

		child.add(Position);

		// Resizing constraints (STRETCH/SCALE) record their new dimension here
		// rather than writing it straight away, so a locked aspect ratio can
		// couple the two axes before the Size is committed.
		let newChildW: number | undefined;
		let newChildH: number | undefined;

		if (constraint.horizontal === ConstraintType.MAX) {
			child.set(Position, { x: positionX + dpW });
		} else if (constraint.horizontal === ConstraintType.CENTER) {
			child.set(Position, { x: positionX + dpW / 2 });
		} else if (constraint.horizontal === ConstraintType.STRETCH) {
			// Hold the near edge and grow the child by the parent's delta so the far margin stays constant.
			newChildW = Math.max(1, curChildW + dpW);
		} else if (constraint.horizontal === ConstraintType.SCALE && prevParentW !== 0) {
			const scale = curParentW / prevParentW;
			newChildW = Math.round(curChildW * scale);
			child.set(Position, { x: positionX * scale });
		}

		if (constraint.vertical === ConstraintType.MAX) {
			child.set(Position, { y: positionY + dpH });
		} else if (constraint.vertical === ConstraintType.CENTER) {
			child.set(Position, { y: positionY + dpH / 2 });
		} else if (constraint.vertical === ConstraintType.STRETCH) {
			newChildH = Math.max(1, curChildH + dpH);
		} else if (constraint.vertical === ConstraintType.SCALE && prevParentH !== 0) {
			const scale = curParentH / prevParentH;
			newChildH = Math.round(curChildH * scale);
			child.set(Position, { y: positionY * scale });
		}

		// When the child's aspect ratio is locked, drive the other dimension from
		// whichever axis resized so the proportion is preserved. Width wins when
		// both axes resize, mirroring resizeEntity's precedence.
		const ratio = lockedRatio(child);
		if (ratio !== undefined && (newChildW !== undefined || newChildH !== undefined)) {
			if (newChildW !== undefined) {
				newChildH = Math.round(newChildW / ratio);
			} else if (newChildH !== undefined) {
				newChildW = Math.round(newChildH * ratio);
			}
		}

		if (newChildW !== undefined) {
			child.add(Size);
			child.set(Size, { width: newChildW });
			computed.width[cid] = newChildW;
		}
		if (newChildH !== undefined) {
			child.add(Size);
			child.set(Size, { height: newChildH });
			computed.height[cid] = newChildH;
		}

		resolveConstraintOffsets(world, child);
	}
}
