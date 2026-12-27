/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Computed, FrameRate, Keyframe, KeyframeTrack, Library, Name, Root, Source, Trim, createRuntimeWorld, getEntityTree } from '@plan.video/runtime';

import { deleteLayers } from './close-gaps';
import { getDocumentEditor } from './editor';
import { getEditHistory } from './history';
import { setClosesGaps } from './timeline/simple-clips';

import type { AuthoredTree } from '@plan.video/reconciler';
import type { World } from 'koota';

// Read as the timeline's modules load.
vi.hoisted(() => {
	vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
	vi.stubGlobal('document', { fonts: { addEventListener: () => {} }, createTextNode: (data: string) => new Text(data) });
});

// The drawn timeline needs a canvas.
vi.mock('./timeline', () => ({ clipName: () => 'Clip', cloneFramesForSplit: () => {}, clonePeaksForSplit: () => {} }));
vi.mock('somoto', () => ({ toast: () => {} }));

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});
class Text {
	constructor(public data: string) {}
	remove() {}
}
vi.stubGlobal('Text', Text);
vi.stubGlobal('requestAnimationFrame', () => 0);

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

const FILES = [
	{ id: 'clip', path: 'clip.mp4', type: 'VIDEO', width: 1920, height: 1080, duration: 60, channels: 2 },
	{ id: 'gif', path: 'gif.webm', type: 'VIDEO', width: 200, height: 200, duration: 5 },
	{ id: 'song', path: 'song.mp3', type: 'AUDIO', duration: 60, channels: 2 },
];

const node = (tag: string, name: string, props: object, text?: string): Child => ({ tag, props: { name, ...props }, children: [], ...(text ? { text } : {}) });
const clip = (name: string, start: number, end: number, props: object = {}) => node('video', name, { src: 'clip.mp4', width: 1080, height: 1920, start, end, sourceIn: start, ...props });
const text = (name: string, start: number, end: number) => node('text', name, { start, end, width: 400, height: 80 }, name);
const audio = (name: string, src: string, start: number, end: number) => node('audio', name, { src, start, end });

const row = (name: string, ...children: Child[]): Child => ({ tag: 'sequence', props: { name }, children });

type Child = { tag: string; props: { name: string; src?: string }; children: Child[]; text?: string };

function project(...children: Child[]) {
	const world = createRuntimeWorld('close-gaps');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	world.add(Library);
	const find = (key: string) => FILES.find((file) => file.id === key || file.path === key);
	world.set(Library, { get: find, list: () => FILES } as never);
	const editor = getDocumentEditor(world);
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored({ tag: 'scene', props: { width: 1080, height: 1920 }, children } as unknown as AuthoredTree));
	// What the runtime does once a layer's file has loaded.
	const files = new Map(children.flatMap((child) => [child, ...child.children]).flatMap(({ props }) => (props.src ? [[props.name, find(props.src)!.id]] : [])));
	for (const entity of getEntityTree(world, scene!)) {
		const value = files.get(entity.get(Name)?.value ?? '');
		if (value && !entity.has(AssetId)) entity.add(AssetId({ value }));
	}
	editor.activate(scene!);
	const fps = world.get(FrameRate)?.value ?? 30;
	const layer = (name: string) => getEntityTree(world, scene!).find((entity) => entity.get(Name)?.value === name)!;
	const spans = () =>
		Object.fromEntries(
			getEntityTree(world, scene!).flatMap((entity) => {
				const name = entity.get(Name)?.value;
				const at = entity.get(Computed);
				return name && at && entity !== scene ? [[name, [at.start / fps, at.end / fps]]] : [];
			}),
		);
	return { world, layer, spans };
}

async function deleting(world: World, layers: ReturnType<typeof project>['layer'], ...names: string[]) {
	await Promise.resolve();
	getEditHistory(world).reset();
	await deleteLayers(world, names.map(layers));
}

beforeEach(() => void setClosesGaps(true));
afterEach(() => void setClosesGaps(true));

it('slides what comes after a deleted clip back over the hole, in one step to undo', async () => {
	const { world, layer, spans } = project(clip('A', 0, 4), clip('B', 4, 10), clip('C', 10, 15), text('Late', 11, 13), text('On B', 5, 7), audio('Song', 'song.mp3', 0, 15), audio('Clip sound', 'clip.mp4', 0, 15));
	const before = spans();
	await deleting(world, layer, 'B');
	const after = spans();
	expect(after).toMatchObject({ A: [0, 4], C: [4, 9], Late: [5, 7], Song: [0, 9] });
	expect(after).not.toHaveProperty('On B');
	// The clip's own sound is cut where its picture was.
	expect(getEntityTree(world, world.get(Root)!).filter((entity) => entity.get(Name)?.value === 'Clip sound' && entity.has(AssetId) && entity.has(Trim)).length).toBe(2);

	getEditHistory(world).undo();
	expect(spans()).toEqual(before);
});

it('keeps the hook when the opening clip goes', async () => {
	const { world, layer, spans } = project(clip('A', 0, 4), clip('B', 4, 10), text('Hook', 0, 3));
	await deleting(world, layer, 'A');
	expect(spans()).toEqual({ B: [0, 6], Hook: [0, 3] });
});

it('moves nothing while other footage still plays there, or after the last clip', async () => {
	const stacked = project(clip('Game', 0, 4), clip('Cam', 0, 4, { width: 300, height: 300 }), clip('B', 4, 10), node('video', 'Sticker', { src: 'gif.webm', width: 200, height: 200, start: 1, end: 3 }));
	await deleting(stacked.world, stacked.layer, 'Game');
	expect(stacked.spans()).toEqual({ Cam: [0, 4], B: [4, 10], Sticker: [1, 3] });
	await deleting(stacked.world, stacked.layer, 'Sticker');
	expect(stacked.spans()).toEqual({ Cam: [0, 4], B: [4, 10] });
	await deleting(stacked.world, stacked.layer, 'B');
	expect(stacked.spans()).toEqual({ Cam: [0, 4] });
});

it('closes nothing with the switch off', async () => {
	setClosesGaps(false);
	const { world, layer, spans } = project(clip('A', 0, 4), clip('B', 4, 10));
	await deleting(world, layer, 'A');
	expect(spans()).toEqual({ B: [4, 10] });
});

it('takes a row away with its last clip, in one step to undo', async () => {
	const { world, layer } = project(clip('Whole', 0, 10), row('Facecam 1', clip('Cam A', 0, 4), clip('Cam B', 4, 10)), row('Added empty'));
	const rows = () => ['Facecam 1', 'Cam A', 'Cam B', 'Added empty'].filter((name) => layer(name));
	await deleting(world, layer, 'Cam A');
	expect(rows()).toEqual(['Facecam 1', 'Cam B', 'Added empty']);
	await deleting(world, layer, 'Cam B');
	expect(rows()).toEqual(['Added empty']);

	getEditHistory(world).undo();
	expect(rows()).toEqual(['Facecam 1', 'Cam B', 'Added empty']);
	getEditHistory(world).redo();
	expect(rows()).toEqual(['Added empty']);
});

it('takes a row away when closing the gap cuts what was left in it', async () => {
	const { world, layer } = project(clip('A', 0, 4), row('Extras', clip('B', 4, 8), text('On B', 8, 10)), clip('B2', 8, 10), clip('C', 10, 15));
	await deleting(world, layer, 'B', 'B2');
	expect(layer('On B')).toBeUndefined();
	expect(layer('Extras')).toBeUndefined();
	expect(layer('C')).toBeDefined();
});

it('takes a keyframe row away with its last keyframe, in one step to undo', async () => {
	const key = (time: number) => ({ tag: 'keyframe', props: { time, value: time }, children: [] });
	const track = { tag: 'keyframeTrack', props: { property: 'y' }, children: [key(1), key(2)] };
	const { world, layer } = project({ ...clip('A', 0, 4), children: [track as unknown as Child] });
	const left = () => [world.query(KeyframeTrack).length, world.query(Keyframe).length];
	await Promise.resolve();
	getEditHistory(world).reset();

	await deleteLayers(world, [world.query(Keyframe)[0]!]);
	expect(left()).toEqual([1, 1]);
	await deleteLayers(world, [...world.query(Keyframe)]);
	expect(left()).toEqual([0, 0]);
	expect(layer('A')).toBeDefined();

	getEditHistory(world).undo();
	expect(left()).toEqual([1, 1]);
	await deleteLayers(world, [...world.query(KeyframeTrack)]);
	expect(left()).toEqual([0, 0]);
});
