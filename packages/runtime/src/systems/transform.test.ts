/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createWorld } from 'koota';
import { describe, expect, it } from 'vitest';

import { AdjustmentLayer, ChildOf, Sequential } from '../traits';
import { adjustSlot, adjustTargets } from './transform';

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
