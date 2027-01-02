/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { authoredElement, createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Computed, Library, Name, Root, Source, createRuntimeWorld, getEntityChildren } from '@plan.video/runtime';

import { SITE_SOUNDS, isSoundFxId } from '@/lib/sound-fx';

import { getDocumentEditor } from './editor';
import { getEditHistory } from './history';
import { HOOK_CAMERAS, sceneHookCamera, setHookCamera, type HookCameraId } from './hook-camera';
import { OPENINGS, coverOf, openingFrames, openingLength } from './openings';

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
		{ tag: 'solidPaint', props: { color: '#2060ff' }, children: [] },
		{ tag: 'video', props: { name: 'Clip', src: file.path, width: 1080, height: 1920, start: 0, end }, children: [] },
		{ tag: 'text', props: { name: 'Hook', start: 0.5, end: Math.min(3, end) }, children: [], text: 'Wait for it' },
	];
	const editor = getDocumentEditor(world);
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored({ tag: 'scene', props: { width: 1080, height: 1920 }, children } as AuthoredTree));
	getEntityChildren(world, scene!)[1]!.add(AssetId({ value: file.id }));
	editor.activate(scene!);
	const rows = () => getEntityChildren(world, scene!).slice(1).map((entity) => entity.get(Name)!.value);
	const background = () => authoredElement(getEntityChildren(world, scene!)[0]!)!.props;
	const seconds = (name: string) => {
		const { start, end: to } = getEntityChildren(world, scene!).find((entity) => entity.get(Name)?.value === name)!.get(Computed)!;
		return [start / 30, to / 30];
	};
	return { world, rows, seconds, background };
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

it.each(HOOK_CAMERAS.flatMap((option) => (option.opening ? [] : [[option.id, option] as const])))('keeps the moments of %s in order under a very short hook', (_, option) => {
	const times = option.scale(0.3).map(([time]) => time);
	expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
	expect(times.at(-1)).toBeLessThanOrEqual(0.3);
});

it.each(OPENINGS.map((opening) => [opening.id, opening] as const))('ends %s on the picture as it was, and never shows past its edges', (_, opening) => {
	const frames = openingFrames(opening, openingLength(opening), 30, 1080, 1920);
	for (const frame of frames) expect(frame.scale).toBeGreaterThanOrEqual(coverOf(frame, 1080, 1920) - 1e-9);
	expect(frames.at(-1)).toMatchObject({ scale: 1, light: 1, smear: 0, x: 0, y: 0, turn: 0 });
});

it('hits on the frame it says, with nothing of it before', () => {
	const riser = OPENINGS.find(({ id }) => id === 'riser')!;
	const frames = openingFrames(riser, openingLength(riser), 30, 1080, 1920);
	expect(frames[23]).toMatchObject({ light: 1, held: true });
	expect(frames[24]!.light).toBeCloseTo(8);
});

const filesOf = (...sounds: string[]) => ({ sounds: new Map(sounds.map((id) => [id, `${id}.wav`])), frames: new Map([['clip', 'backwards']]) });

it('opens with the words and their sound, and takes both off together', () => {
	const { world, rows, seconds } = project(10);
	setHookCamera(world, camera('riser'), filesOf('riser', 'boom', 'impact'));
	expect(rows()).toEqual(['Clip', 'Riser opening', 'Hook', 'Opening sound', 'Opening sound']);
	expect(seconds('Riser opening')).toEqual([0.5, 2]);
	expect(seconds('Opening sound')).toEqual([0.5, 1.3]);
	// As a changed layout puts it on again.
	setHookCamera(world, camera('riser'));
	expect(rows()).toEqual(['Clip', 'Riser opening', 'Hook', 'Opening sound', 'Opening sound']);
	setHookCamera(world, camera('silentPunch'), filesOf());
	expect(rows()).toEqual(['Clip', 'Silent punch opening', 'Hook']);
});

it('plays the video backwards before it, and puts everything back where it was', async () => {
	const { world, rows, seconds, background } = project(10);
	await Promise.resolve();
	getEditHistory(world).reset();
	setHookCamera(world, camera('rewind'), filesOf('scratch', 'whoosh'));
	expect(rows()).toEqual(['Rewind', 'Clip', 'Rewind opening', 'Hook', 'Opening sound']);
	expect(seconds('Rewind')[0]).toBe(0);
	expect(seconds('Clip')[0]).toBeCloseTo(seconds('Rewind')[1]!, 2);
	expect(seconds('Clip')[1]).toBeCloseTo(10 + 22 / 30, 2);
	expect(seconds('Hook')).toEqual([0.5, 3]);
	expect(background()).toEqual({ color: '#2060ff' });

	await Promise.resolve();
	setHookCamera(world, camera('flash'), filesOf('boom', 'shutter'));
	expect(rows()).not.toContain('Rewind');
	expect(seconds('Clip')).toEqual([0, 10]);

	await Promise.resolve();
	getEditHistory(world).undo();
	expect(seconds('Clip')[0]).toBeCloseTo(22 / 30, 2);
	getEditHistory(world).undo();
	expect(rows()).toEqual(['Clip', 'Hook']);
	expect(seconds('Clip')).toEqual([0, 10]);
});

it('has every sound an opening plays, with the site and without it', () => {
	const ids = OPENINGS.flatMap(({ sounds, freeSounds }) => [...(Object.keys(SITE_SOUNDS).length ? sounds : []), ...freeSounds]).map(({ id }) => id);
	expect(ids.filter((id) => !isSoundFxId(id))).toEqual([]);
});
