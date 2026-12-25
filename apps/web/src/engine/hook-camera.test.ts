/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Computed, Library, Name, Root, Source, createRuntimeWorld, getEntityChildren } from '@plan.video/runtime';

import { getDocumentEditor } from './editor';
import { getEditHistory } from './history';
import { HOOK_CAMERAS, sceneHookCamera, setHookCamera, type HookCameraId } from './hook-camera';

import type { AuthoredTree } from '@plan.video/reconciler';

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});
class Text {
	constructor(public data: string) {}
	remove() {}
}
vi.stubGlobal('Text', Text);
vi.stubGlobal('document', { createTextNode: (data: string) => new Text(data) });
vi.stubGlobal('requestAnimationFrame', () => 0);

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

const file = { id: 'clip', path: 'clip.mp4', type: 'VIDEO', width: 1080, height: 1920, duration: 20, channels: 2 };
const camera = (id: HookCameraId) => HOOK_CAMERAS.find((option) => option.id === id)!;

function project(end: number) {
	const world = createRuntimeWorld('hook-camera');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	world.add(Library);
	world.set(Library, { get: () => file, list: () => [] } as never);
	const children = [
		{ tag: 'video', props: { name: 'Clip', src: file.path, width: 1080, height: 1920, start: 0, end }, children: [] },
		{ tag: 'text', props: { name: 'Hook', start: 0.5, end: Math.min(3, end) }, children: [], text: 'Wait for it' },
	];
	const editor = getDocumentEditor(world);
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored({ tag: 'scene', props: { width: 1080, height: 1920 }, children } as AuthoredTree));
	getEntityChildren(world, scene!)[0]!.add(AssetId({ value: file.id }));
	editor.activate(scene!);
	const rows = () => getEntityChildren(world, scene!).map((entity) => entity.get(Name)!.value);
	const seconds = (name: string) => {
		const { start, end: to } = getEntityChildren(world, scene!).find((entity) => entity.get(Name)?.value === name)!.get(Computed)!;
		return [start / 30, to / 30];
	};
	return { world, rows, seconds };
}

it('moves the footage under the words for as long as they are up, and swaps in one step', async () => {
	const { world, rows, seconds } = project(10);
	setHookCamera(world, camera('pushIn'));
	expect(rows()).toEqual(['Clip', 'Push in camera', 'Hook']);
	expect(seconds('Push in camera')).toEqual([0.5, 3]);

	await Promise.resolve();
	getEditHistory(world).reset();
	setHookCamera(world, camera('pullOut'));
	expect(rows()).toEqual(['Clip', 'Pull out camera', 'Hook']);

	getEditHistory(world).undo();
	expect(sceneHookCamera(world)?.id).toBe('pushIn');
	setHookCamera(world, null);
	expect(rows()).toEqual(['Clip', 'Hook']);
});

it('never makes a short video longer', () => {
	const { world, seconds } = project(2);
	setHookCamera(world, camera('punchIn'));
	expect(seconds('Punch in camera')).toEqual([0.5, 2]);
});

it.each(HOOK_CAMERAS.map((option) => [option.id, option] as const))('keeps the moments of %s in order under a very short hook', (_, option) => {
	const times = option.scale(0.3).map(([time]) => time);
	expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
	expect(times.at(-1)).toBeLessThanOrEqual(0.3);
});
