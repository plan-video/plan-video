/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { TRANSITION_TYPES, createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { AdjustmentLayer, AdjustsAll, AssetId, Computed, Library, Playback, Root, Selected, Silent, Size, Source, Spill, createRuntimeWorld, getEntityChildren, getEntityTree, getSelection, setPlayhead } from '@plan.video/runtime';

import { postLayout } from '@/lib/post-builder';
import { slotView } from '@/lib/stream-layouts';
import { browserCompositionText } from '@/projects/composition';
import { getDocumentEditor } from './editor';
import { DEFAULT_EFFECTS, addAdjustmentLayer, addEffect, effectOf, removeEffect, updateEffect } from './effects';
import { getEditHistory } from './history';
import { timelineRows } from './timeline/rows';
import { tryEffect, tryTransition } from './try-effects';
import { endTryOut, isTryingOut } from './try-out';

import type { AuthoredTree } from '@plan.video/reconciler';
import type { TransitionType } from '@plan.video/jsx';
import type { Entity } from 'koota';
import type { EffectKind } from './effects';

vi.mock('@/projects/browser-store', () => ({}));

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement', 'AudioContext']) vi.stubGlobal(name, class {});
class Text {
	constructor(public data: string) {}
	remove() {}
}
vi.stubGlobal('Text', Text);
vi.stubGlobal('document', { createTextNode: (data: string) => new Text(data) });
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('cancelAnimationFrame', () => undefined);

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

const file = { id: 'clip', path: 'clip.mp4', type: 'VIDEO', width: 1920, height: 1080, duration: 20, channels: 2 };
const KINDS = Object.keys(DEFAULT_EFFECTS) as EffectKind[];

function project(facecam = false) {
	const world = createRuntimeWorld('try-out');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	world.add(Library);
	world.set(Library, { get: () => file, list: () => [] } as never);
	const clip = (name: string, start: number, end: number) => ({ tag: 'video', props: { name, src: file.path, width: 1080, height: 1920, start, end }, children: [] });
	const editor = getDocumentEditor(world);
	const [scene] = editor.insertElement(world.get(Root)!, () => renderAuthored({
		tag: 'scene',
		props: { width: 1080, height: 1920 },
		children: [
			...(facecam ? [clip('Facecam', 0, 12)] : []),
			{ tag: 'sequence', props: {}, children: [clip('One', 0, 6), clip('Two', 6, 12)] },
		],
	} as AuthoredTree));
	const cam = facecam ? getEntityChildren(world, scene!)[0]! : null;
	const clips = getEntityChildren(world, getEntityChildren(world, scene!).at(-1)!);
	for (const entity of cam ? [cam, ...clips] : clips) entity.add(AssetId({ value: file.id }));
	editor.activate(scene!);
	setPlayhead(world, scene!, 60);
	const state = () => ({
		saved: browserCompositionText(world),
		sources: getEntityTree(world, scene!).map((entity) => entity.get(Source)?.value),
		selection: getSelection(world),
		playhead: scene!.get(Computed)!.localTime,
		playing: scene!.get(Playback)!.playing,
		silent: world.has(Silent),
		rows: timelineRows(world, scene!).length,
	});
	return { world, editor, scene: scene!, clips, cam, state };
}

const settled = async (world: ReturnType<typeof project>['world']) => {
	await Promise.resolve();
	getEditHistory(world).reset();
};

it('shows an effect or a transition on the video and leaves no trace of it', async () => {
	const { world, editor, scene, clips, state } = project();
	const heard = vi.fn();
	editor.select(clips[0]!);
	// A speed track of its own, which slow motion replaces.
	addEffect(world, 'slowMotion');
	setPlayhead(world, scene, 100);
	await settled(world);
	editor.onEdit(heard);
	const before = state();
	const tree = getEntityTree(world, scene).length;

	const tries = [
		...KINDS.map((kind) => [kind, () => tryEffect(world, kind)] as const),
		...(Object.keys(TRANSITION_TYPES) as TransitionType[]).map((name) => [name, () => tryTransition(world, name)] as const),
	];
	for (const [name, start] of tries) {
		const end = start();
		// There is no facecam here to fill the screen with.
		if (name === 'fullFace') {
			expect(end).toBeNull();
			continue;
		}
		expect(end, name).not.toBeNull();
		expect(scene.get(Playback)!.playing, name).toBe(true);
		expect(world.has(Silent), name).toBe(true);
		expect(timelineRows(world, scene).length, name).toBe(before.rows);
		end!();
		expect(state(), name).toEqual(before);
		expect(getEntityTree(world, scene).length, name).toBe(tree);
	}
	await Promise.resolve();
	expect(heard).not.toHaveBeenCalled();
	expect(getEditHistory(world).canUndo()).toBe(false);
});

it('tries a look on the selected adjustment layer', async () => {
	const { world, state } = project();
	addAdjustmentLayer(world);
	await settled(world);
	const before = state();
	for (const kind of KINDS) {
		tryEffect(world, kind)?.();
		expect(state(), kind).toEqual(before);
	}
});

it('is taken back before a save or a real edit', async () => {
	const { world, editor, clips, state } = project();
	await settled(world);
	const before = state();

	tryEffect(world, 'glow');
	expect(isTryingOut(world)).toBe(true);
	expect(browserCompositionText(world)).toBe(before.saved);
	expect(isTryingOut(world)).toBe(false);

	tryTransition(world, 'dissolve');
	editor.editProperty(clips[0]!, 'opacity', 0.5);
	expect(isTryingOut(world)).toBe(false);
	await Promise.resolve();
	getEditHistory(world).undo();
	expect(browserCompositionText(world)).toBe(before.saved!.replace('"end":6}', '"end":6,"opacity":false}'));
});

it('leaves a video already playing alone, and does nothing with no clip there', () => {
	const { world, scene } = project();
	scene.set(Playback, { playing: true });
	tryEffect(world, 'shake');
	expect(world.has(Silent)).toBe(false);
	endTryOut(world);
	expect(scene.get(Playback)!.playing).toBe(true);

	setPlayhead(world, scene, 900);
	expect(tryEffect(world, 'flash')).toBeNull();
	expect(tryTransition(world, 'dissolve')).toBeNull();
});

it('covers a facecam and its gameplay with nothing selected, and only the clip picked with one', async () => {
	const { world, editor, clips, cam } = project(true);
	const layer = () => world.queryFirst(Selected, AdjustmentLayer)!;
	const covers = () => layer().has(AdjustsAll);
	expect(addEffect(world, 'blurHit')).toMatchObject({ ok: true });
	expect(covers()).toBe(true);
	updateEffect(world, effectOf(world, layer()) as never, { ...DEFAULT_EFFECTS.blurHit, strength: 'strong' } as never);
	expect(effectOf(world, layer())?.options).toMatchObject({ strength: 'strong' });
	expect(covers()).toBe(true);
	addEffect(world, 'glow');
	expect(covers()).toBe(true);

	editor.select(cam!);
	addEffect(world, 'glow');
	expect(covers()).toBe(false);
	addEffect(world, 'shake');
	expect(covers()).toBe(false);
	editor.select([cam!, ...clips]);
	addEffect(world, 'glow');
	expect(covers()).toBe(true);
});

it('slows a facecam with its gameplay, and gives both their length back', () => {
	const { world, editor, cam, clips } = project(true);
	editor.editProperty(cam!, 'end', 6);
	const ends = () => [cam!, clips[0]!].map((clip) => clip.get(Computed)!.end);
	const before = ends();
	addEffect(world, 'slowMotion');
	const slowed = ends();
	expect(slowed[0]).toBeGreaterThan(before[0]!);
	expect(slowed[1]).toBe(slowed[0]);
	removeEffect(world, effectOf(world, getSelection(world)[0])!);
	expect(ends()).toEqual(before);
});

/** A facecam over its gameplay, as the Split layout puts them, with words on top. */
function layout() {
	const made = project();
	const { world, editor, scene } = made;
	editor.remove(getEntityChildren(world, scene));
	const piece = (name: string, muted: boolean, y: number, height: number, crop: { x: number; y: number; width: number; height: number }) => ({
		tag: 'video',
		props: { name, src: file.path, muted, x: 0, y, width: 1080, height, start: 0, end: 12, objectFit: 'fill', cropX: crop.x, cropY: crop.y, cropWidth: crop.width, cropHeight: crop.height },
		children: [],
	});
	const slots = postLayout('split', file, { facecam: { x: 0, y: 0, width: 0.3, height: 0.36 } });
	const fractions = (id: 'facecam' | 'gameplay') => {
		const slot = slots.slots.find((entry) => entry.crop === id)!;
		const part = slotView(slot, slots.crops[id]!);
		return { box: slot.box, crop: { x: part.x / file.width, y: part.y / file.height, width: part.width / file.width, height: part.height / file.height } };
	};
	const [face, game] = (['facecam', 'gameplay'] as const).map((id) => {
		const { box, crop } = fractions(id);
		const [entity] = editor.insertElement(scene, () => renderAuthored(piece(id, id === 'facecam', box.y, box.height, crop) as AuthoredTree));
		entity!.add(AssetId({ value: file.id }));
		return entity!;
	});
	const [words] = editor.insertElement(scene, () => renderAuthored({ tag: 'text', props: { start: 0, end: 12 }, children: [], text: 'Words' } as AuthoredTree));
	editor.clearSelection();
	setPlayhead(world, scene, 60);
	const row = (entity: Entity) => getEntityChildren(world, scene).indexOf(entity);
	return { ...made, face: face!, game: game!, words: words!, row };
}

const added = (result: ReturnType<typeof addEffect>) => {
	if (!result.ok) throw new Error(result.reason);
	return result.entity;
};

it('zooms the face over the game, and the game inside its part, of a layout with nothing selected', () => {
	const { world, editor, face, game, row } = layout();
	const zoom = (on: 'face' | 'game' | 'all') => added(addEffect(world, 'zoomIn', { ...DEFAULT_EFFECTS.zoomIn, on }));

	const onFace = zoom('face');
	expect([onFace.get(Spill)?.value, row(onFace) - row(face)]).toEqual(['front', 1]);
	// From the top of the frame, so it only grows down.
	expect(onFace.get(Size)).toMatchObject({ width: 1080, height: 1 });

	// The one just added is still selected; the next is for the part it names all the same.
	const onGame = zoom('game');
	expect([onGame.get(Spill)?.value, row(onGame) - row(game)]).toEqual(['clip', 1]);
	const onAll = zoom('all');
	expect([onAll.has(Spill), onAll.has(AdjustsAll)]).toEqual([false, true]);

	for (const [layer, on] of [[onFace, 'face'], [onGame, 'game'], [onAll, 'all']] as const) expect(effectOf(world, layer)).toMatchObject({ kind: 'zoomIn', options: { ...DEFAULT_EFFECTS.zoomIn, on } });

	editor.select(face);
	expect(zoom('all').get(Spill)?.value).toBe('front');
});

it('keeps what an effect was given, and moves it to another part when asked', () => {
	const { world, face, game, row } = layout();
	const kinds = {
		zoomIn: { motion: 'smooth', strength: 'strong', length: 1 },
		zoomOut: { strength: 'subtle', length: 1 },
		slowZoom: { direction: 'out', strength: 'strong', length: 5 },
		shake: { strength: 'strong', length: 0.5 },
		brightHit: { strength: 'strong' },
		blurHit: { strength: 'subtle' },
	} as const;
	for (const kind of Object.keys(kinds) as (keyof typeof kinds)[]) {
		let layer = added(addEffect(world, kind));
		for (const on of ['game', 'face', 'all', 'game'] as const) {
			const options = { ...kinds[kind], on };
			layer = added(updateEffect(world, effectOf(world, layer) as never, options as never));
			expect(effectOf(world, layer), `${kind} on ${on}`).toMatchObject({ kind, options });
			expect(layer.get(Computed)!.start, kind).toBe(60);
			if (on !== 'all') expect(row(layer), kind).toBeGreaterThan(row(on === 'face' ? face : game));
		}
	}
});

it('fills the screen with the face, and covers it with nothing but the words', () => {
	const { world, face, words, row } = layout();
	const full = added(addEffect(world, 'fullFace'));
	const { scaleX, positionX, positionY } = full.get(Computed)!;
	const box = face.get(Size)!;
	expect(box.height * scaleX).toBeCloseTo(1920, -1);
	expect(positionX).toBe(0);
	expect(positionY + box.height / 2).toBeCloseTo(960, 0);
	expect(full.get(Spill)?.value).toBe('front');

	const flash = added(addEffect(world, 'flash'));
	expect(row(flash)).toBeLessThan(row(words));
	expect(row(flash)).toBeGreaterThan(row(full));
});
