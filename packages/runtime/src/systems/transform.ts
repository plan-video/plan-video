/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Not, Or } from 'koota';

import { store } from '../world/store';
import {
	Active, ChildOf, Geometry, Group, Hidden, IsMask, Scene, Sequential, AdjustmentLayer, AdjustsAll,
	Culled, Flip, Anchor, Computed, Cache, LocalTransform, WorldTransform,
	WorldBounds, RenderSurface,
	Root, TextPreset,
} from '../traits';
import { getParentNode } from '../queries/hierarchy';
import { isText } from '../queries/predicates';
import { measureText } from '../utils/text';
import { measureTextPreset } from '../media/caption/text-preset';
import { getViewMatrix } from '../queries/camera';

import {
	multiply2D,
	aabbFromTransformedRect,
	aabbsIntersect,
	translate2D,
	rotate2D,
	skew2D,
	scale2D,
	type Mat2D,
} from '../math';

import type { Entity, World } from 'koota';

// Writes derived per-frame data straight into trait stores: no snapshots, no change events.

export function computeLocalMatrix(world: World, entity: Entity): void {
	const flip = store(world, Flip);
	const anchor = store(world, Anchor);
	const computed = store(world, Computed);
	const local = store(world, LocalTransform);
	const eid = entity.id();

	const positionX = computed.positionX[eid] + computed.offsetX[eid];
	const positionY = computed.positionY[eid] + computed.offsetY[eid];
	const pivotX = (anchor.x[eid] ?? 0.5) * computed.width[eid];
	const pivotY = (anchor.y[eid] ?? 0.5) * computed.height[eid];
	const scaleX = (flip.x[eid] ?? 1) * computed.scaleX[eid];
	const scaleY = (flip.y[eid] ?? 1) * computed.scaleY[eid];
	const rotation = computed.rotation[eid];
	const skewX = computed.skewX[eid];
	const skewY = computed.skewY[eid];

	let mat = translate2D(positionX, positionY);
	mat = multiply2D(mat, translate2D(pivotX, pivotY));
	mat = multiply2D(mat, rotate2D(rotation));
	mat = multiply2D(mat, skew2D(skewX, skewY));
	mat = multiply2D(mat, scale2D(scaleX, scaleY));
	mat = multiply2D(mat, translate2D(-pivotX, -pivotY));

	local.a[eid] = mat.a;
	local.b[eid] = mat.b;
	local.c[eid] = mat.c;
	local.d[eid] = mat.d;
	local.e[eid] = mat.e;
	local.f[eid] = mat.f;
}

/** For top-level entities the camera × DPR matrix stands in for the parent's. */
export function computeWorldTransform(world: World, entity: Entity, parentEntity: Entity | null): void {
	const worldStore = store(world, WorldTransform);
	const localStore = store(world, LocalTransform);
	const eid = entity.id();

	if (localStore.a[eid] === undefined) {
		localStore.a[eid] = 1;
		localStore.b[eid] = 0;
		localStore.c[eid] = 0;
		localStore.d[eid] = 1;
		localStore.e[eid] = 0;
		localStore.f[eid] = 0;
	}

	let parent: Mat2D;
	if (parentEntity !== null) {
		const pid = parentEntity.id();
		parent = {
			a: worldStore.a[pid], b: worldStore.b[pid],
			c: worldStore.c[pid], d: worldStore.d[pid],
			e: worldStore.e[pid], f: worldStore.f[pid],
		};
	} else {
		parent = getViewMatrix(world);
	}

	const local: Mat2D = {
		a: localStore.a[eid], b: localStore.b[eid],
		c: localStore.c[eid], d: localStore.d[eid],
		e: localStore.e[eid], f: localStore.f[eid],
	};

	const m = multiply2D(parent, local);

	worldStore.a[eid] = m.a;
	worldStore.b[eid] = m.b;
	worldStore.c[eid] = m.c;
	worldStore.d[eid] = m.d;
	worldStore.e[eid] = m.e;
	worldStore.f[eid] = m.f;
}

export function computeWorldBounds(world: World, entity: Entity): void {
	const boundsStore = store(world, WorldBounds);
	const worldStore = store(world, WorldTransform);
	const computed = store(world, Computed);
	const eid = entity.id();

	const worldMat: Mat2D = {
		a: worldStore.a[eid], b: worldStore.b[eid],
		c: worldStore.c[eid], d: worldStore.d[eid],
		e: worldStore.e[eid], f: worldStore.f[eid],
	};
	const mat = multiply2D(worldMat, translate2D(computed.originX[eid], computed.originY[eid]));
	const bounds = aabbFromTransformedRect(mat, computed.width[eid], computed.height[eid]);

	boundsStore.minX[eid] = bounds.minX;
	boundsStore.minY[eid] = bounds.minY;
	boundsStore.maxX[eid] = bounds.maxX;
	boundsStore.maxY[eid] = bounds.maxY;
}

function cullEntity(world: World, entity: Entity, parentEntity: Entity | null): void {
	// The renderer skips culled parents' whole subtrees, so propagating the tag lets descendants free
	// their decoders too. Pre-order DFS settles the parent's tag before the child.

	let intersect = true;

	if (parentEntity === null) {
		// Without a render surface (headless world) nothing is culled.
		const canvas = world.get(RenderSurface)?.canvas;
		if (canvas) {
			const boundsStore = store(world, WorldBounds);
			const eid = entity.id();
			// The preview shows the open scene alone. An export's world holds only the scene it renders.
			const closed = entity.has(Scene) && !entity.has(Active) && world.queryFirst(Active) !== undefined;
			intersect = !closed && aabbsIntersect({
				minX: boundsStore.minX[eid],
				minY: boundsStore.minY[eid],
				maxX: boundsStore.maxX[eid],
				maxY: boundsStore.maxY[eid],
			}, {
				minX: 0,
				minY: 0,
				maxX: canvas.width,
				maxY: canvas.height,
			});
		}
	} else {
		intersect = !parentEntity.has(Culled);
	}

	const wasCulled = entity.has(Culled);

	if (!intersect) {
		if (!wasCulled) {
			entity.add(Culled);
		}
	} else if (wasCulled) {
		entity.remove(Culled);
	}
}

/** Sequences aren't spatial: they mirror the parent's frame (already settled, the walk is parent-first). */
export function computeGroupBounds(world: World, entity: Entity): void {
	const computed = store(world, Computed);
	const localStore = store(world, LocalTransform);
	const eid = entity.id();

	if (entity.has(Sequential)) {
		const parent = getParentNode(entity);
		if (parent !== null) {
			const pid = parent.id();
			computed.width[eid] = computed.width[pid];
			computed.height[eid] = computed.height[pid];
			computed.originX[eid] = computed.originX[pid] ?? 0;
			computed.originY[eid] = computed.originY[pid] ?? 0;
			return;
		}
	}

	if (entity.has(Group)) {
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		let any = false;

		for (const child of world.query(Or(Geometry, Group), ChildOf(entity), Not(Hidden), Not(IsMask))) {
			const cid = child.id();
			const mat: Mat2D = {
				a: localStore.a[cid] ?? 1, b: localStore.b[cid] ?? 0,
				c: localStore.c[cid] ?? 0, d: localStore.d[cid] ?? 1,
				e: localStore.e[cid] ?? 0, f: localStore.f[cid] ?? 0,
			};
			const bounds = aabbFromTransformedRect(mat, computed.width[cid], computed.height[cid]);
			if (bounds.minX < minX) minX = bounds.minX;
			if (bounds.minY < minY) minY = bounds.minY;
			if (bounds.maxX > maxX) maxX = bounds.maxX;
			if (bounds.maxY > maxY) maxY = bounds.maxY;
			any = true;
		}

		if (!any) {
			computed.width[eid] = 0;
			computed.height[eid] = 0;
			return;
		}

		computed.width[eid] = Math.max(0, maxX - minX);
		computed.height[eid] = Math.max(0, maxY - minY);
		computed.originX[eid] = minX;
		computed.originY[eid] = minY;
	}
}

const adjusting = new WeakMap<World, Map<number, Entity[]>>();
const resting = new WeakMap<World, Map<number, Mat2D>>();

/** Bottom first, as the transform system last found them. */
export function adjustingLayers(world: World, entity: Entity): readonly Entity[] {
	return adjusting.get(world)?.get(entity.id()) ?? [];
}

/** `entity`'s own transform, before any adjustment layer moved it. */
export function restingTransform(world: World, entity: Entity): Mat2D | null {
	return resting.get(world)?.get(entity.id()) ?? null;
}

function adjustLayers(world: World, adjust: Entity): void {
	const computed = store(world, Computed);
	const localStore = store(world, LocalTransform);
	const aid = adjust.id();

	const { slot, parent, hosts } = adjustSlot(adjust);
	// Inside another adjustment layer, it acts only while that one does.
	for (const layer of [adjust, ...hosts]) {
		if (computed.visibility[layer.id()] === 0 || layer.has(Hidden)) return;
	}
	if (parent === null) return;

	const siblings = parent.get(Cache)?.children;
	if (!siblings) return;
	const targets = adjustTargets(siblings, slot, (hosts.at(-1) ?? adjust).has(AdjustsAll));
	if (targets.length === 0) return;

	// adjust's own local matrix must be current; it is not visited by the walk
	// (adjustment layers are neither Geometry nor Group) and reads only
	// motion-resolved Computed values.
	computeLocalMatrix(world, adjust);
	const adjustLocal: Mat2D = {
		a: localStore.a[aid], b: localStore.b[aid], c: localStore.c[aid],
		d: localStore.d[aid], e: localStore.e[aid], f: localStore.f[aid],
	};

	const layers = adjusting.get(world);
	const reworld = (entity: Entity, parentEntity: Entity | null) => {
		computeWorldTransform(world, entity, parentEntity);
		computeWorldBounds(world, entity);
		cullEntity(world, entity, parentEntity);

		for (const child of world.query(Or(Geometry, Group), ChildOf(entity))) {
			reworld(child, entity);
		}
	};

	for (const target of targets) {
		const acting = layers?.get(target.id());
		if (acting) acting.push(adjust);
		else layers?.set(target.id(), [adjust]);

		const tid = target.id();
		const clipLocal: Mat2D = {
			a: localStore.a[tid], b: localStore.b[tid], c: localStore.c[tid],
			d: localStore.d[tid], e: localStore.e[tid], f: localStore.f[tid],
		};

		if (!acting) resting.get(world)?.set(tid, clipLocal);
		const composed = multiply2D(adjustLocal, clipLocal);
		localStore.a[tid] = composed.a;
		localStore.b[tid] = composed.b;
		localStore.c[tid] = composed.c;
		localStore.d[tid] = composed.d;
		localStore.e[tid] = composed.e;
		localStore.f[tid] = composed.f;

		reworld(target, parent);
	}
}

/**
 * Where a layer sits in its parent's stack: a sequence is a row of clips over time, and a layer inside
 * another adjustment layer is one of that layer's effects, so both stand in for it. `hosts` are the
 * adjustment layers around it, innermost first; the outermost one's scope decides what it reaches.
 */
export function adjustSlot(adjust: Entity): { slot: Entity; parent: Entity | null; hosts: Entity[] } {
	const hosts: Entity[] = [];
	let slot = adjust;
	let parent = getParentNode(slot);
	while (parent !== null && (parent.has(Sequential) || parent.has(AdjustmentLayer))) {
		if (parent.has(AdjustmentLayer)) hosts.push(parent);
		slot = parent;
		parent = getParentNode(slot);
	}
	return { slot, parent, hosts };
}

/**
 * The siblings a layer in `slot` acts on. Layers stack: one over another skips past it, so a zoom and a
 * shake can each keep a row of their own. Without `all` it is only the nearest clip beneath.
 */
export function adjustTargets(siblings: readonly Entity[], slot: Entity, all: boolean): Entity[] {
	const targets: Entity[] = [];
	for (let index = siblings.indexOf(slot) - 1; index >= 0; index--) {
		const sibling = siblings[index]!;
		if (sibling.has(AdjustmentLayer)) continue;
		targets.push(sibling);
		if (!all) break;
	}
	return targets;
}

/** Call once per frame before the render system. */
export function transformSystem(world: World): void {
	const placed: { entity: Entity; parent: Entity | null }[] = [];
	const collect = (entity: Entity, parent: Entity | null) => {
		placed.push({ entity, parent });
		for (const child of world.query(Or(Geometry, Group), ChildOf(entity))) {
			collect(child, entity);
		}
		for (const layer of world.query(AdjustmentLayer, ChildOf(entity))) {
			collect(layer, entity);
		}
	};
	for (const entity of world.query(Or(Geometry, Group), ChildOf(world.get(Root)!))) {
		collect(entity, null);
	}

	// Children first: a group turns and scales around the box they make.
	for (let index = placed.length - 1; index >= 0; index--) {
		const { entity } = placed[index]!;
		if (entity.has(Sequential)) continue;
		if (entity.has(TextPreset)) measureTextPreset(world, entity);
		else if (isText(entity)) measureText(world, entity);
		computeGroupBounds(world, entity);
		computeLocalMatrix(world, entity);
	}

	for (const { entity, parent } of placed) {
		if (entity.has(Sequential)) {
			computeGroupBounds(world, entity);
			computeLocalMatrix(world, entity);
		}
		computeWorldTransform(world, entity, parent);
		// An adjustment layer draws nothing itself, but what is drawn inside it (a flash, a vignette) is placed through it.
		if (entity.has(AdjustmentLayer)) continue;
		computeWorldBounds(world, entity);
		cullEntity(world, entity, parent);
	}

	adjusting.set(world, new Map());
	resting.set(world, new Map());
	// Bottom first, so stacked layers compose and filter in the order they sit.
	const layers = [...world.query(AdjustmentLayer)].map((adjust) => ({ adjust, key: stackKey(adjust) }));
	layers.sort((a, b) => a.key[0]! - b.key[0]! || a.key[1]! - b.key[1]! || a.key[2]! - b.key[2]!);
	for (const { adjust } of layers) {
		adjustLayers(world, adjust);
	}
}

/** A layer's place in its parent's stack, then how deep inside other adjustment layers it is, then its place among them. */
function stackKey(adjust: Entity): [number, number, number] {
	const { slot, parent, hosts } = adjustSlot(adjust);
	return [
		parent?.get(Cache)?.children?.indexOf(slot) ?? 0,
		hosts.length,
		hosts[0]?.get(Cache)?.children?.indexOf(adjust) ?? 0,
	];
}
