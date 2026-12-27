/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, it } from 'vitest';

import { createEntity } from '../actions/entities';
import { appendChild } from '../actions/hierarchy';
import { GeometryType, PaintType } from '../constants';
import { AdjustmentLayer, Anchor, Cache, ChildOf, Computed, Geometry, Group, Paint, Root, Scene, Size, Spill } from '../traits';
import { createRuntimeWorld } from '../world/create-world';
import { store } from '../world/store';
import { animateEntity } from './motion';
import { drawOrder, pictureIn } from './render';
import { restingTransform, transformSystem } from './transform';

const VIDEO = Paint({ value: PaintType.VIDEO });
const IMAGE = Paint({ value: PaintType.IMAGE });
const TEXT = Geometry({ value: GeometryType.TEXT });

function setup() {
	const world = createRuntimeWorld('render');
	const scene = createEntity(world);
	scene.add(Geometry({ value: GeometryType.RECT }), Scene, Size({ width: 100, height: 200 }), ChildOf(world.get(Root)!));
	animateEntity(world, scene, 0);
	const computed = store(world, Computed);
	const add = (y: number, height: number, ...traits: Parameters<ReturnType<typeof createEntity>['add']>) => {
		const entity = createEntity(world);
		const ofLayer = traits.includes(AdjustmentLayer);
		entity.add(...(ofLayer || traits.includes(TEXT) ? [] : [Geometry({ value: GeometryType.RECT })]), Size({ width: 100, height }), ...traits);
		appendChild(world, entity, scene);
		animateEntity(world, entity, 0);
		computed.positionY[entity.id()] = y;
		computed.visibility[entity.id()] = 1;
		return entity;
	};
	const drawn = () => {
		transformSystem(world);
		return drawOrder(world, scene, scene.get(Cache)!.children!).filter((entity) => !entity.has(AdjustmentLayer));
	};
	return { world, scene, computed, add, drawn };
}

it('brings a spilling clip over the videos and lines beside it, and under all that lies on them', () => {
	const { add, drawn } = setup();
	const face = add(0, 80, VIDEO);
	const zoom = add(0, 1, AdjustmentLayer);
	const game = add(80, 120, VIDEO);
	const line = add(78, 4);
	const flash = add(0, 200);
	const title = add(20, 20, IMAGE);
	expect(drawn()).toEqual([face, game, line, flash, title]);
	zoom.add(Spill({ value: 'front' }));
	expect(drawn()).toEqual([game, line, face, flash, title]);
	zoom.set(Spill, { value: 'clip' });
	expect(drawn()).toEqual([face, game, line, flash, title]);
});

it('leaves it in its place once the layer is over', () => {
	const { computed, add, drawn } = setup();
	const face = add(0, 80, VIDEO);
	const zoom = add(0, 1, AdjustmentLayer, Spill({ value: 'front' }));
	const game = add(80, 120, VIDEO);
	computed.visibility[zoom.id()] = 0;
	expect(drawn()).toEqual([face, game]);
});

it('knows where a clip is without its layers, however many move it', () => {
	const { world, computed, add, drawn } = setup();
	const game = add(80, 120, VIDEO);
	for (let index = 0; index < 2; index++) computed.scaleX[add(0, 200, AdjustmentLayer).id()] = 3;
	drawn();
	expect(restingTransform(world, game)).toMatchObject({ a: 1, d: 1, e: 0, f: 80 });
});

it('finds the whole picture from inside a moved and scaled group, so one light falls over every part of it', () => {
	const { world, scene, computed, add, drawn } = setup();
	const group = add(80, 120, Group, Anchor({ x: 0, y: 0 }));
	computed.scaleX[group.id()] = 2;
	computed.scaleY[group.id()] = 2;
	drawn();
	const seenFrom = (parent: typeof scene) => {
		const { x, y, width, height } = pictureIn(world, parent)!;
		return [x, y, width, height].map((value) => Math.round(value * 1000) / 1000 + 0);
	};
	expect(seenFrom(group)).toEqual([0, -40, 50, 100]);
	expect(seenFrom(scene)).toEqual([0, 0, 100, 200]);
	computed.scaleX[group.id()] = 0;
	drawn();
	expect(pictureIn(world, group)).toBeUndefined();
});
