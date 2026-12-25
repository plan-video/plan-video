/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createWorld } from 'koota';
import { describe, expect, it, vi } from 'vitest';

import { createEntity } from '../actions/entities';
import { appendChild } from '../actions/hierarchy';
import { GeometryType } from '../constants';
import { AdjustmentLayer, Chars, ChildOf, Computed, Geometry, Group, LocalTransform, RenderSurface, Root, Scene, Sequential, Size, TextStyle } from '../traits';
import { createRuntimeWorld } from '../world/create-world';
import { store } from '../world/store';
import { animateEntity } from './motion';
import { adjustSlot, adjustTargets, transformSystem } from './transform';

import type { Entity } from 'koota';

describe('adjustTargets', () => {
	const world = createWorld();
	const background = world.spawn();
	const video = world.spawn();
	const zoom = world.spawn(AdjustmentLayer);
	const title = world.spawn();
	const layer = world.spawn(AdjustmentLayer);
	const siblings = [background, video, zoom, title, layer];

	it('acts on the nearest clip beneath, skipping layers stacked under it', () => {
		expect(adjustTargets(siblings, layer, false)).toEqual([title]);
		expect(adjustTargets([background, video, zoom, layer], layer, false)).toEqual([video]);
	});

	it('acts on every clip beneath when it adjusts all, and none above', () => {
		expect(adjustTargets(siblings, layer, true)).toEqual([title, video, background]);
		expect(adjustTargets(siblings, zoom, true)).toEqual([video, background]);
	});

	it('acts on nothing at the bottom of the stack', () => {
		expect(adjustTargets(siblings, background, true)).toEqual([]);
		expect(adjustTargets([zoom, video], zoom, true)).toEqual([]);
	});
});

describe('adjustSlot', () => {
	const world = createWorld();
	const scene = world.spawn();
	const host = world.spawn(AdjustmentLayer, ChildOf(scene));
	const shake = world.spawn(AdjustmentLayer, ChildOf(host));
	const row = world.spawn(Sequential, ChildOf(scene));
	const inRow = world.spawn(AdjustmentLayer, ChildOf(row));
	const inRowHost = world.spawn(AdjustmentLayer, ChildOf(inRow));

	it('puts a layer inside an adjustment layer in that layer\'s place, so it reaches what that one does', () => {
		expect(adjustSlot(shake)).toEqual({ slot: host, parent: scene, hosts: [host] });
	});

	it('stands a layer in a row of clips in for the row', () => {
		expect(adjustSlot(inRow)).toEqual({ slot: row, parent: scene, hosts: [] });
		expect(adjustSlot(inRowHost)).toEqual({ slot: row, parent: scene, hosts: [inRow] });
	});

	it('leaves a layer straight in the scene where it is', () => {
		expect(adjustSlot(host)).toEqual({ slot: host, parent: scene, hosts: [] });
	});
});

describe('the first frame', () => {
	function setup() {
		const world = createRuntimeWorld('first-frame');
		const scene = createEntity(world);
		scene.add(Geometry({ value: GeometryType.RECT }), Scene, ChildOf(world.get(Root)!));
		const node = (parent: Entity, ...traits: Parameters<Entity['add']>) => {
			const entity = createEntity(world);
			entity.add(...traits);
			appendChild(world, entity, parent);
			return entity;
		};
		const place = (entity: Entity, x: number, rotation: number) => {
			animateEntity(world, entity, 0);
			const computed = store(world, Computed);
			computed.positionX[entity.id()] = x;
			computed.rotation[entity.id()] = rotation;
		};
		const local = (entity: Entity) => {
			const { a, b, c, d, e, f } = store(world, LocalTransform);
			return [a, b, c, d, e, f].map((values) => Number(values[entity.id()]!.toFixed(6)) + 0);
		};
		return { world, scene, node, place, local };
	}

	it('turns a group around what is in it, as every frame after does', () => {
		const { world, scene, node, place, local } = setup();
		const group = node(scene, Group);
		const inner = node(group, Group);
		const clip = node(inner, Geometry({ value: GeometryType.RECT }), Size({ width: 100, height: 50 }));
		place(clip, 200, 0);
		place(inner, 40, 45);
		place(group, 0, 90);

		transformSystem(world);
		const first = [group, inner].map(local);
		transformSystem(world);
		expect(first).toEqual([group, inner].map(local));
	});

	it('turns a text around its letters, measured before it is placed', () => {
		vi.stubGlobal('OffscreenCanvas', class {
			getContext() {
				return { measureText: (chars: string) => ({ width: chars.length * 10, fontBoundingBoxAscent: 15, fontBoundingBoxDescent: 5 }) };
			}
		});
		const { world, scene, node, place, local } = setup();
		world.set(RenderSurface, { canvas: { width: 100, height: 100 } as OffscreenCanvas, ctx: {} as OffscreenCanvasRenderingContext2D });
		const text = node(scene, Geometry({ value: GeometryType.TEXT }), Chars({ value: 'Text' }), TextStyle);
		place(text, 0, 180);

		transformSystem(world);
		expect(text.get(Computed)).toMatchObject({ width: 40, height: 20 });
		// Half a turn around its middle puts the far corner where the near one was.
		expect(local(text)).toEqual([-1, 0, 0, -1, 40, 20]);
		vi.unstubAllGlobals();
	});
});
