/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { GeometryType } from '../constants';
import { AdjustmentLayer, ChildOf, Computed, Geometry, Group, Keyframe, KeyframeTrack, LocalTransform, Root, Scene, Size } from '../traits';
import { createRuntimeWorld } from '../world/create-world';
import { store } from '../world/store';
import { createEntity } from '../actions/entities';
import { appendChild } from '../actions/hierarchy';
import { animateEntity } from '../systems/motion';
import { transformSystem } from '../systems/transform';
import { shutterTransforms, type Affine } from './shutter';

import type { Entity, World } from 'koota';

const unit = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

function setup() {
	const world = createRuntimeWorld('shutter');
	const scene = createEntity(world);
	scene.add(Geometry({ value: GeometryType.RECT }));
	scene.add(Scene);
	scene.add(ChildOf(world.get(Root)!));
	const node = (parent: Entity, ...traits: Parameters<Entity['add']>) => {
		const entity = createEntity(world);
		entity.add(...traits);
		appendChild(world, entity, parent);
		return entity;
	};
	const clip = (parent: Entity) => node(parent, Geometry({ value: GeometryType.RECT }), Size({ width: 100, height: 100 }));
	const keyframes = (target: Entity, property: string, ...frames: [time: number, value: number][]) => {
		const track = createEntity(world);
		track.add(KeyframeTrack({ property }));
		for (const [time, value] of frames) {
			const keyframe = createEntity(world);
			keyframe.add(Keyframe({ time, value }));
			appendChild(world, keyframe, track);
		}
		appendChild(world, track, target);
	};
	return { world, scene, node, clip, keyframes };
}

/** Poses everything at `frame`, as the frame loop does before drawing. */
function at(world: World, frame: number, ...entities: Entity[]) {
	for (const entity of entities) {
		store(world, Computed).localTime[entity.id()] = frame;
		animateEntity(world, entity, frame);
	}
	transformSystem(world);
}

const apply = (m: Affine, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function snapshot(world: World, entities: Entity[]) {
	const computed = store(world, Computed);
	const local = store(world, LocalTransform);
	return entities.map((entity) => [computed.positionX[entity.id()], computed.scaleX[entity.id()], local.a[entity.id()], local.e[entity.id()]]);
}

describe('shutterTransforms', () => {
	it('maps each pixel to the one that was under it as the shutter opens and closes', () => {
		const { world, scene, clip, keyframes } = setup();
		const slide = clip(scene);
		keyframes(slide, 'position.x', [0, 0], [10, 100]);
		at(world, 5, slide);

		const moved = shutterTransforms(world, slide, 1, unit)!;
		expect(apply(moved.minus, 20, 30)).toEqual([25, 30]);
		expect(apply(moved.plus, 20, 30)).toEqual([15, 30]);
	});

	it('is null for a clip that stands still', () => {
		const { world, scene, clip } = setup();
		const still = clip(scene);
		at(world, 5, still);
		expect(shutterTransforms(world, still, 1, unit)).toBeNull();
	});

	it('counts an adjustment layer zooming the clip and a group moving it', () => {
		const { world, scene, node, clip, keyframes } = setup();
		const group = node(scene, Group);
		const zoomed = clip(group);
		const zoom = node(group, AdjustmentLayer);
		keyframes(zoom, 'scale', [0, 1], [10, 2]);
		keyframes(group, 'position.y', [0, 0], [10, 50]);
		at(world, 5, group, zoomed, zoom);

		const moved = shutterTransforms(world, zoomed, 1, unit)!;
		// The zoom centres on the layer's 300 px box, so its middle (150, 150) stays put.
		const [x, y] = apply(moved.minus, 150, 150);
		expect(x).toBeCloseTo(150, 6);
		expect(y).toBeCloseTo(150 + 2.5 / 1.45, 6);
		const [cornerX] = apply(moved.minus, 0, 150);
		expect(cornerX).toBeCloseTo(150 - (150 * 1.5) / 1.45, 6);
	});

	it('puts every animated value back as it was', () => {
		const { world, scene, node, clip, keyframes } = setup();
		const zoomed = clip(scene);
		const zoom = node(scene, AdjustmentLayer);
		keyframes(zoomed, 'position.x', [0, 0], [10, 100]);
		keyframes(zoom, 'scale', [0, 1], [10, 2]);
		at(world, 5, zoomed, zoom);
		const before = snapshot(world, [zoomed, zoom]);

		expect(shutterTransforms(world, zoomed, 1, unit)).not.toBeNull();
		expect(snapshot(world, [zoomed, zoom])).toEqual(before);
	});

	it('follows the media fit at each moment, so a clip growing over the shutter blurs outwards', () => {
		const { world, scene, clip, keyframes } = setup();
		const growing = clip(scene);
		keyframes(growing, 'width', [0, 100], [10, 200]);
		at(world, 5, growing);

		const moved = shutterTransforms(world, growing, 1, (width) => ({ a: width / 100, b: 0, c: 0, d: 1, e: 0, f: 0 }))!;
		expect(apply(moved.minus, 100, 0)[0]).toBeCloseTo(150 / 1.45, 6);
		expect(apply(moved.plus, 100, 0)[0]).toBeCloseTo(150 / 1.55, 6);
	});
});
