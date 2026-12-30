/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { authoredElement, createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Cache, Caption, Computed, Keyframe, Library, Name, Root, Size, Source, createRuntimeWorld, getEntityChildren, getEntityTree } from '@plan.video/runtime';

import { hookText } from '@/lib/post-builder';
import { isProjectLook } from '@/lib/project-look';

import { getDocumentEditor } from './editor';
import { getEditHistory } from './history';
import { hookMotion, sceneHook } from './hook';
import { HOOK_CAMERAS, sceneHookCamera, setHookCamera } from './hook-camera';
import { findKeyframeTrack } from './keyframes';
import { applyProjectLook, readProjectLook } from './project-look';
import { putStreamLayout, sceneLayout } from './stream-layout';

import type { AuthoredTree } from '@plan.video/reconciler';

const find = vi.hoisted(() => ({ facecam: null as object | null }));
vi.mock('@/lib/facecam-find', () => ({ findStreamLook: async () => ({ crops: find.facecam ? { facecam: find.facecam } : {} }) }));
// Which layers a look may hold is checked beside the code that keeps them on the account.
vi.mock('idb', () => ({ openDB: () => new Promise(() => {}) }));
vi.mock('@/lib/guest', () => ({ ownerOf: () => undefined }));
vi.mock('@/lib/account-sync-bus', () => ({ queueAccountSync: () => {} }));
vi.mock('@/lib/workspaces', () => ({ workspaceKey: (key: string) => key }));
vi.mock('somoto', () => ({ toast: () => {} }));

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

const file = { id: 'clip', path: 'clip.mp4', type: 'VIDEO', width: 1920, height: 1080, duration: 20, channels: 2, handle: { getFile: async () => null } };
const captions = (color: string) => ({ tag: 'captions', props: { src: 'words.json', look: 'commentary', color }, children: [] });

/** A stream's clip, 10 seconds long, with these layers over it. */
function project(size: { width: number; height: number }, ...over: object[]) {
	const world = createRuntimeWorld(crypto.randomUUID());
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	world.add(Library);
	world.set(Library, { get: (key: string) => (key.startsWith('clip') ? file : undefined), list: () => [] } as never);
	const editor = getDocumentEditor(world);
	const children = [{ tag: 'video', props: { name: 'Clip', src: file.path, width: size.width, height: Math.round((size.width * 9) / 16), start: 0, end: 10 }, children: [] }, ...over];
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored({ tag: 'scene', props: size, children } as AuthoredTree));
	for (const entity of getEntityTree(world, scene!)) if (entity.get(Name)?.value === 'Clip' && !entity.has(AssetId)) entity.add(AssetId({ value: file.id }));
	editor.activate(scene!);
	const colorOfCaptions = () => authoredElement(getEntityTree(world, scene!).find((entity) => entity.has(Caption))!)?.props.color;
	return { world, scene: scene!, colorOfCaptions };
}

const TALL = { width: 1080, height: 1920 };
const noSounds = async () => undefined;

function template() {
	const { world } = project(TALL, captions('#00ff00'), hookText({ text: 'Wait for it', motion: 'slide', seconds: 3, look: 'yellow-box' }));
	setHookCamera(world, HOOK_CAMERAS.find(({ id }) => id === 'pushIn')!);
	const look = JSON.parse(JSON.stringify(readProjectLook(world)));
	expect(isProjectLook(look)).toBe(true);
	return { ...look, layout: { id: 'split', crops: {} } };
}

it('puts the look on another video, keeps its words, and comes off in one step', async () => {
	find.facecam = { x: 0.02, y: 0.6, width: 0.22, height: 0.3 };
	const { world, scene, colorOfCaptions } = project({ width: 1920, height: 1080 }, captions('#ff0000'), hookText({ text: 'My own words', motion: 'pop', seconds: 2, look: 'italic' }));
	await Promise.resolve();
	getEditHistory(world).reset();

	expect(await applyProjectLook(world, template(), noSounds)).toEqual({ captions: null, noFacecam: false });
	expect(scene.get(Size)).toMatchObject(TALL);
	expect(sceneLayout(world, scene)?.id).toBe('split');
	expect(colorOfCaptions()).toBe('#00ff00');
	const hook = sceneHook(world)!;
	expect(authoredElement(hook)?.text).toBe('My own words');
	expect(hookMotion(world, hook)).toBe('slide');
	expect(sceneHookCamera(world)?.id).toBe('pushIn');
	// Only the camera's band moves: it lies right over the facecam, with the game drawn after it.
	const rows = () => getEntityChildren(world, scene).map((entity) => entity.get(Name)?.value ?? '');
	expect(rows().slice(0, 2)).toEqual(['Facecam 1', 'Push in camera']);
	// The camera closes in on the face: the middle of its band stays where it is as everything else grows away from it.
	const face = getEntityTree(world, scene).find((entity) => entity.get(Name)?.value.startsWith('Facecam'))!.get(Computed)!;
	const layer = getEntityTree(world, scene).find((entity) => entity.get(Name)?.value === 'Push in camera')!;
	const down = Math.max(...findKeyframeTrack(world, layer, 'y')!.get(Cache)!.keyframes!.map((key) => key.get(Keyframe)!.value));
	expect(960 + (face.positionY + face.height / 2 - 960) * 1.16 + down).toBeCloseTo(face.positionY + face.height / 2, 0);

	await Promise.resolve();
	putStreamLayout(world, { id: 'fullscreen', crops: {} });
	expect(rows().indexOf('Push in camera')).toBeGreaterThan(0);
	expect(rows().some((name) => name.startsWith('Facecam'))).toBe(false);
	await Promise.resolve();
	getEditHistory(world).undo();

	getEditHistory(world).undo();
	expect(scene.get(Size)).toMatchObject({ width: 1920, height: 1080 });
	expect(colorOfCaptions()).toBe('#ff0000');
	expect(sceneHookCamera(world)).toBeNull();
	expect(getEditHistory(world).canUndo()).toBe(false);
});

it('fits a look saved on a small frame to a sharper one, without making that smaller', async () => {
	const { world } = project({ width: 540, height: 960 }, hookText({ text: 'Small', motion: 'pop', seconds: 3, look: 'italic', size: 40 }));
	const small = readProjectLook(world)!;
	const sharp = project(TALL);
	await applyProjectLook(sharp.world, small, noSounds);
	expect(sharp.scene.get(Size)).toMatchObject(TALL);
	expect(authoredElement(sceneHook(sharp.world)!)!.props.fontSize).toBe((small.hook!.props.fontSize as number) * 2);
	const wide = project({ width: 1920, height: 1080 });
	await applyProjectLook(wide.world, small, noSounds);
	expect(wide.scene.get(Size)).toMatchObject(TALL);
});

it("leaves the layout alone without a facecam, and hands back the captions' look for later", async () => {
	find.facecam = null;
	const { world, scene } = project(TALL);
	const look = template();
	expect(await applyProjectLook(world, look, noSounds)).toEqual({ captions: look.captions, noFacecam: true });
	expect(sceneLayout(world, scene)).toBeNull();
	expect(authoredElement(sceneHook(world)!)?.text).toBe('Wait for it');
});
