/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AssetId, Computed, Library, Name, Position, Root, Size, Source, createRuntimeWorld, getEntityChildren, getEntityTree, isMask, store, syncInteractiveState, Interactive, WorldBounds, WorldTransform } from '@plan.video/runtime';

import { buildPost } from '@/lib/post-builder';

import { getDocumentEditor } from './editor';
import { getEditHistory } from './history';
import { activeLayout, applyStreamLayout, cropTakesShape, holdCam, layoutCrops, openStreamLayout, setLayoutCrop, setLayoutCropShape, shownCrops } from './stream-layout';

import type { Asset } from '@plan.video/assets';
import type { AuthoredTree } from '@plan.video/reconciler';
import type { Entity, World } from 'koota';
import type { PostNode } from '@/lib/post-builder';

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

vi.stubGlobal('requestAnimationFrame', () => 0);

const file = { id: 'clip', path: 'clip.mp4', type: 'VIDEO', width: 1920, height: 1080, duration: 20 } as unknown as Asset;

/** What the runtime does once a layer's file has loaded. */
const loaded = (world: World) => {
	for (const entity of world.query(Source)) if (entity.get(Source)?.value === file.path && !entity.has(AssetId)) entity.add(AssetId({ value: file.id }));
};

/** A Clip Studio clip in Circle facecam, cut in two, with lines on. */
function clip(grade?: { contrast: number }) {
	const world = createRuntimeWorld('stream-layout');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	world.add(Library);
	world.set(Library, { get: () => file, list: () => [file] } as never);
	const part = { src: file.path, width: 1920, height: 1080, duration: 4 };
	const post = buildPost({
		layoutId: 'circle-facecam',
		clips: [part, { ...part, sourceIn: 6 }],
		crops: { facecam: { x: 0.02, y: 0.6, width: 0.22, height: 0.3 } },
		lines: { width: 6, color: '#ffffff' },
		captions: null,
		...(grade ? { grade } : {}),
	} as never);
	const tree = ({ tag, props, children }: PostNode): AuthoredTree => ({ tag, props, children: children.map(tree) }) as AuthoredTree;
	const editor = getDocumentEditor(world);
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored(tree(post)));
	loaded(world);
	return { world, editor, scene: scene! };
}

const named = (world: World, scene: Entity, name: string) => getEntityTree(world, scene).filter((entity) => entity.get(Name)?.value === name);
const at = (entity: Entity) => ({ ...entity.get(Position)! });

/** Puts the pointer on `cam`, as the transform system would find it. */
function under(world: World, cam: Entity) {
	const mask = getEntityChildren(world, cam).find(isMask)!;
	const id = mask.id();
	const { width, height } = mask.get(Size)!;
	const bounds = store(world, WorldBounds);
	const mat = store(world, WorldTransform);
	Object.assign(store(world, Computed).width, { [id]: width });
	Object.assign(store(world, Computed).height, { [id]: height });
	[bounds.minX[id], bounds.minY[id], bounds.maxX[id], bounds.maxY[id]] = [0, 0, width, height];
	[mat.a[id], mat.b[id], mat.c[id], mat.d[id], mat.e[id], mat.f[id]] = [1, 0, 0, 1, 0, 0];
	return { x: width / 2, y: height / 2 };
}

for (const grade of [undefined, { contrast: 20 }]) {
	it(`moves a floating cam with its other pieces and lines${grade ? ' in a graded clip' : ''}`, async () => {
		const { world, editor, scene } = clip(grade);
		const [first] = named(world, scene, 'Facecam 1') as [Entity];
		const [second] = named(world, scene, 'Facecam 2') as [Entity];
		const [ring] = named(world, scene, 'Outline') as [Entity];
		const [game] = named(world, scene, 'Gameplay 1') as [Entity];
		const spans = () => named(world, scene, 'Line').map((line) => `${at(line).x} ${at(line).y} ${line.get(Size)!.width}`);
		const point = under(world, first);
		await Promise.resolve();
		const history = getEditHistory(world);
		history.reset();

		syncInteractiveState(world);
		expect(first.has(Interactive)).toBe(true);

		// Pressed over the selected game or the ring, it's still the cam that is meant.
		for (const pressed of [first, ring, game]) expect(holdCam(world, pressed, point)?.cam).toBe(first);
		expect(holdCam(world, game, { x: -50, y: -50 })).toBeNull();

		const before = [first, second, ring, game].map(at);
		const lines = spans();
		history.beginGesture();
		const held = holdCam(world, first, point)!;
		editor.editProperty(first, 'x', before[0]!.x - 100);
		editor.editProperty(first, 'y', before[0]!.y + 900);
		held.follow();
		held.drop();
		history.endGesture();

		const moved = ({ x, y }: { x: number; y: number }) => ({ x: x - 100, y: y + 900 });
		expect([first, second, ring].map(at)).toEqual(before.slice(0, 3).map(moved));
		expect(at(game)).toEqual(before[3]);
		expect(spans()).not.toEqual(lines);

		history.undo();
		expect([first, second, ring, game].map(at)).toEqual(before);
		expect(spans().sort()).toEqual(lines.sort());
	});
}

it('keeps the whole camera and names each part when layouts follow each other', () => {
	const { world, editor, scene } = clip();
	const named = (part: string) => getEntityTree(world, scene).filter((entity) => entity.get(Name)?.value.startsWith(part)).length;
	editor.activate(scene);
	const wide = { x: 0.02, y: 0.6, width: 0.22, height: 0.3 };
	openStreamLayout(world, 'facecam-only');
	setLayoutCrop('facecam', wide);
	applyStreamLayout(world);
	loaded(world);
	expect([named('Facecam') > 0, named('Gameplay')]).toEqual([true, 0]);

	openStreamLayout(world);
	expect(activeLayout().id).toBe('facecam-only');
	openStreamLayout(world, 'split');
	expect(layoutCrops().facecam).toEqual(wide);
	expect(layoutCrops().gameplay!.height).toBeGreaterThan(0.6);
	applyStreamLayout(world);
	expect([named('Facecam') > 0, named('Gameplay') > 0]).toEqual([true, true]);
});

it('shows of a box only what the layout has room for, and reshapes that part', () => {
	const { world } = clip();
	const ratio = (box = { width: 0, height: 1 }) => (box.width * 1920) / (box.height * 1080);
	openStreamLayout(world, 'corner-circle');
	setLayoutCrop('facecam', { x: 0, y: 0.1, width: 0.3, height: 0.2 });
	const circle = shownCrops().facecam!;
	expect(ratio(circle)).toBeCloseTo(1);
	expect(circle.height).toBeCloseTo(0.2);

	setLayoutCropShape('facecam', 'square');
	expect(shownCrops().facecam).toEqual({ x: expect.closeTo(circle.x), y: expect.closeTo(circle.y), width: expect.closeTo(circle.width), height: expect.closeTo(circle.height) });
	expect([cropTakesShape('facecam'), cropTakesShape('gameplay')]).toEqual([true, false]);

	openStreamLayout(world, 'split');
	setLayoutCrop('facecam', { x: 0, y: 0.1, width: 0.3, height: 0.2 });
	expect(shownCrops().facecam!.width).toBeCloseTo(0.3);
	expect(cropTakesShape('facecam')).toBe(true);
});
