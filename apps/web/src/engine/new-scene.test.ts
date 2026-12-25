/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeDocument } from '@plan.video/reconciler';
import { Computed, createRuntimeWorld, Root, Source, store } from '@plan.video/runtime';

import { getDocumentEditor } from './editor';
import { addEffect } from './effects';
import { FIRST_FORMAT, insertTarget, openScene, setEmptyFormat } from './new-scene';
import { projectScenes } from './scene-list';

import type { World } from 'koota';

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

function project(open = true) {
	const world = createRuntimeWorld('new-scene');
	createRuntimeDocument(world);
	if (open) world.get(Root)!.add(Source({ value: 'root' }));
	return world;
}

const sizeOf = (world: World, id: number) => {
	const computed = store(world, Computed);
	return [computed.width[id], computed.height[id]];
};

beforeEach(() => setEmptyFormat(FIRST_FORMAT));

describe('adding to an empty project', () => {
	it('makes one scene in the picked format, then keeps using it', () => {
		const world = project();
		setEmptyFormat({ label: FIRST_FORMAT.label, width: 1920, height: 1080 });

		const target = insertTarget(world);
		expect(target.size).toMatchObject({ width: 1920, height: 1080 });
		expect(projectScenes(world)).toHaveLength(0);

		const scene = target.scene()!;
		expect(sizeOf(world, scene.id())).toEqual([1920, 1080]);
		expect(openScene(world)).toBe(scene);
		expect(insertTarget(world).scene()).toBe(scene);
		expect(projectScenes(world)).toEqual([scene]);
	});

	it('uses the scene that is there when none is open', () => {
		const world = project();
		const scene = openScene(world)!;
		getDocumentEditor(world).activate(null);
		expect(openScene(world)).toBe(scene);
		expect(projectScenes(world)).toEqual([scene]);
	});

	it('does not add to another scene when the one it was asked for is gone', () => {
		const world = project();
		const scene = openScene(world)!;
		const target = insertTarget(world);
		scene.destroy();
		expect(target.scene()).toBeNull();
	});

	it('has nowhere to add with no project open', () => {
		expect(openScene(project(false))).toBeNull();
	});
});

describe('effects that are layers of their own', () => {
	it('start an empty project\'s video', () => {
		const world = project();
		expect(addEffect(world, 'flash')).toMatchObject({ ok: true });
		expect(projectScenes(world)).toHaveLength(1);
	});

	it('leave the project empty when there is no clip to change', () => {
		const world = project();
		expect(addEffect(world, 'glitch')).toEqual({ ok: false, reason: 'no-clip' });
		expect(projectScenes(world)).toHaveLength(0);
	});
});
