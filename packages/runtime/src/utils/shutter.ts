/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { store } from '../world/store';
import { Cache, Computed, KeyframeTrack, LocalTransform } from '../traits';
import { getParentNode } from '../queries/hierarchy';
import { adjustingLayers, computeLocalMatrix } from '../systems/transform';
import { animateEntity } from '../systems/motion';
import { multiply2D, type Mat2D } from '../math';

import type { Entity, World } from 'koota';

/** `[a, b, c, d, e, f]`, as canvas transforms take it. */
export type Affine = [number, number, number, number, number, number];

/** Where a frame pixel drawn now was drawn at the shutter's opening (`minus`) and closing (`plus`), in the frame's pixels. */
export type ShutterTransforms = { minus: Affine; plus: Affine };

/**
 * How `entity`'s own animation, the adjustment layers on it and every group around it move its media over
 * a shutter of `shutter` frames centred on now; null when nothing moves. `fit` maps the media's pixels into
 * the entity's box at a given box size. The world is put back exactly as it was.
 */
export function shutterTransforms(world: World, entity: Entity, shutter: number, fit: (width: number, height: number) => Mat2D): ShutterTransforms | null {
	if (!(shutter > 0)) return null;

	const chain: Entity[] = [];
	for (let node: Entity | null = entity; node !== null; node = getParentNode(node)) chain.push(node);
	chain.reverse();

	const posed = new Set<Entity>();
	for (const node of chain) {
		posed.add(node);
		for (const layer of adjustingLayers(world, node)) posed.add(layer);
	}

	const computed = store(world, Computed) as unknown as Record<string, unknown[]>;
	const local = store(world, LocalTransform) as unknown as Record<string, number[]>;
	const tracks = store(world, KeyframeTrack);
	const cache = store(world, Cache);
	const ids = new Set<number>();
	for (const node of posed) {
		ids.add(node.id());
		for (const track of cache.keyframeTracks[node.id()] ?? []) {
			const target = tracks.target[track.id()];
			if (target) ids.add(target.id());
		}
	}
	const saved = [...ids].map((id) => ({
		id,
		computed: Object.keys(computed).map((key) => computed[key]![id]),
		local: Object.keys(local).map((key) => local[key]![id]!),
	}));

	const times = store(world, Computed).localTime;
	const rates = store(world, Computed).playbackRate;
	const now = new Map([...posed].map((node) => [node, times[node.id()] ?? 0]));
	const width = store(world, Computed).width;
	const height = store(world, Computed).height;

	const pose = (delta: number): Mat2D => {
		for (const node of posed) {
			if (delta !== 0) animateEntity(world, node, now.get(node)! + delta * (rates[node.id()] || 1));
			computeLocalMatrix(world, node);
		}
		let matrix: Mat2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
		for (const node of chain) {
			let own = matrixOf(local, node.id());
			// Bottom first, each composing on the left, as the transform system stacks them.
			for (const layer of adjustingLayers(world, node)) own = multiply2D(matrixOf(local, layer.id()), own);
			matrix = multiply2D(matrix, own);
		}
		return multiply2D(matrix, fit(width[entity.id()] ?? 0, height[entity.id()] ?? 0));
	};

	let result: ShutterTransforms | null = null;
	try {
		const current = pose(0);
		const minus = multiply2D(invert(pose(-shutter / 2)), current);
		const plus = multiply2D(invert(pose(shutter / 2)), current);
		if (!isIdentity(minus) || !isIdentity(plus)) result = { minus: affine(minus), plus: affine(plus) };
	} finally {
		const keys = Object.keys(computed);
		const localKeys = Object.keys(local);
		for (const entry of saved) {
			keys.forEach((key, index) => (computed[key]![entry.id] = entry.computed[index]));
			localKeys.forEach((key, index) => (local[key]![entry.id] = entry.local[index]!));
		}
	}
	return result;
}

function matrixOf(local: Record<string, number[]>, id: number): Mat2D {
	return { a: local.a![id] ?? 1, b: local.b![id] ?? 0, c: local.c![id] ?? 0, d: local.d![id] ?? 1, e: local.e![id] ?? 0, f: local.f![id] ?? 0 };
}

function invert(m: Mat2D): Mat2D {
	const det = m.a * m.d - m.b * m.c;
	if (Math.abs(det) < 1e-12) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
	const a = m.d / det;
	const b = -m.b / det;
	const c = -m.c / det;
	const d = m.a / det;
	return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

/** Within a hundredth of a pixel across a 4K frame. */
function isIdentity(m: Mat2D): boolean {
	const linear = Math.max(Math.abs(m.a - 1), Math.abs(m.b), Math.abs(m.c), Math.abs(m.d - 1));
	return linear * 4096 < 0.01 && Math.abs(m.e) < 0.01 && Math.abs(m.f) < 0.01;
}

const affine = (m: Mat2D): Affine => [m.a, m.b, m.c, m.d, m.e, m.f];
