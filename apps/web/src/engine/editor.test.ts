/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { Computed, Constraint, createRuntimeWorld, getEntityChildren, getParentEntity, getSourceFrameAt, Position, Root, setPlayhead, Size, Source } from '@plan.video/runtime';
import { Animation, authoredElement, createRuntimeDocument, Keyframe, KeyframeTrack, Rect, renderAuthored } from '@plan.video/reconciler';

import { getDocumentEditor, type EntityEdit } from './editor';
import { addEffect, effectOf, removeEffect, updateEffect } from './effects';
import { getEditHistory } from './history';
import { openScene } from './new-scene';
import { makeRoomInSequences, resolveSequentialOverlaps } from './overlap';
import { splitAtPlayhead } from './split';
import { updateDragGestures } from './timeline/drag';
import { moveEntityTo, trimOut } from './timing';

import type { AuthoredTree } from '@plan.video/reconciler';
import type { Entity } from 'koota';
import type { TimelineSurfaceState } from './timeline/surface';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} }));

// The drawn timeline needs a page.
vi.mock('./timeline/render/caption', () => ({ settleCaptionWordEdits() {} }));
vi.mock('./timeline', () => ({ clipName: () => 'Clip', cloneFramesForSplit() {}, clonePeaksForSplit() {} }));

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

describe('DocumentEditor on a removed layer', () => {
	// A number field commits on blur, which can land after its layer was deleted or undone away.
	it('drops the edit instead of throwing', () => {
		const world = createRuntimeWorld('test');
		createRuntimeDocument(world);
		const editor = getDocumentEditor(world);
		const edits: EntityEdit[] = [];
		editor.onEdit((edit) => edits.push(edit));

		const layer = world.spawn(Source({ value: 'layer-1' }));
		layer.destroy();

		expect(() => editor.editProperty(layer, 'opacity', 0.5)).not.toThrow();
		expect(() => editor.editText(layer, 'hello')).not.toThrow();
		expect(edits).toEqual([]);
	});
});

async function project(name: string) {
	const world = createRuntimeWorld(name);
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	const editor = getDocumentEditor(world);
	const history = getEditHistory(world);
	const scene = openScene(world)!;
	await Promise.resolve();
	history.reset();
	return { world, editor, history, scene };
}

describe('undo', () => {
	it('has no step for a click that changed nothing, and keeps what can be redone', async () => {
		const { editor, history, scene } = await project('undo');

		editor.editProperty(scene, 'width', 500);
		await Promise.resolve();
		history.undo();
		editor.editProperty(scene, 'opacity', false);
		editor.editProperty(scene, 'width', scene.get(Computed)!.width);
		await Promise.resolve();
		expect(history.canUndo()).toBe(false);
		history.redo();
		expect(scene.get(Computed)!.width).toBe(500);
	});
});

describe('a timeline drag', () => {
	it('is one step of its own, however long it takes and whoever else hears the release', async () => {
		const { world, editor, history, scene } = await project('drag');
		const surface = { pointer: { position: { state: 'idle' } } };
		const frame = (state: string) => {
			surface.pointer.position.state = state;
			updateDragGestures(world, surface as unknown as TimelineSurfaceState);
			return Promise.resolve();
		};

		// The press takes the focus from a field, which commits what was typed in it.
		editor.editProperty(scene, 'opacity', 0.5);
		await frame('pressed');
		editor.editProperty(scene, 'end', 9);
		await frame('pressing');
		history.endGesture();
		editor.editProperty(scene, 'start', 2);
		await frame('lifted');
		await frame('idle');

		history.undo();
		const { props } = authoredElement(scene)!;
		expect([props.end || 0, props.start || 0, props.opacity]).toEqual([0, 0, 0.5]);
	});
});

describe('a pinned layer', () => {
	const box = (entity: Entity) => {
		const { x, y } = entity.get(Position)!;
		const { width, height } = entity.get(Size)!;
		return [x, y, width, height];
	};

	it('follows its frame from the first resize, in the file and through undo', async () => {
		const { world, editor, history, scene } = await project('pinned');
		editor.editProperty(scene, 'width', 1000);
		editor.editProperty(scene, 'height', 1000);
		const [corner] = editor.insertElement(scene, () => createComponent(Rect, { x: 800, y: 700, width: 100, height: 200 }));
		const [across] = editor.insertElement(scene, () => createComponent(Rect, { x: 100, y: 100, width: 800, height: 100, constrainX: 'stretch' }));
		editor.editProperty(corner!, 'constrainX', 'right');
		editor.editProperty(corner!, 'constrainY', 'bottom');
		await Promise.resolve();
		history.reset();

		editor.editProperty(scene, 'width', 1200);
		editor.editProperty(scene, 'height', 900);
		await Promise.resolve();
		expect(box(corner!)).toEqual([1000, 600, 100, 200]);
		expect(box(across!)).toEqual([100, 100, 1000, 100]);

		const copy = createRuntimeWorld('pinned-copy');
		createRuntimeDocument(copy);
		copy.get(Root)!.add(Source({ value: 'root' }));
		const [saved] = getDocumentEditor(copy).insertElement(copy.get(Root)!, () => renderAuthored(authored(scene)));
		const layers = getEntityChildren(copy, saved!).filter((entity) => entity.has(Constraint));
		expect(layers.map(box)).toEqual([box(corner!), box(across!)]);

		history.undo();
		expect(box(corner!)).toEqual([800, 700, 100, 200]);
		expect(box(across!)).toEqual([100, 100, 800, 100]);
		history.redo();
		expect(box(corner!)).toEqual([1000, 600, 100, 200]);

		// Resized by hand, it keeps its new distance to the edge.
		editor.editProperty(corner!, 'width', 150);
		editor.editProperty(scene, 'width', 1300);
		expect(box(corner!)).toEqual([1100, 600, 150, 200]);

		function authored(entity: Entity): AuthoredTree {
			const { tag, props } = authoredElement(entity)!;
			return { tag, props, children: getEntityChildren(world, entity).filter((child) => authoredElement(child)).map(authored) };
		}
	});
});

describe('a cut that changes nothing on screen', () => {
	it('plays an animation on through the cut, once', async () => {
		const { world, editor, scene } = await project('split-animations');
		const [layer] = editor.insertElement(scene, () =>
			createComponent(Rect, {
				start: 0,
				end: 6,
				get children() {
					return [
						createComponent(Animation, { type: 'fade', duration: 1 }),
						createComponent(Animation, { type: 'spin', phase: 'loop', duration: 0.7 }),
						createComponent(Animation, { type: 'pop', phase: 'out', duration: 4 }),
					];
				},
			}),
		);
		editor.select(layer!);
		setPlayhead(world, scene, 90);
		splitAtPlayhead(world);

		const halves = getEntityChildren(world, getEntityChildren(world, scene).at(-1)!).map((half) =>
			getEntityChildren(world, half).map((animation) => {
				const { type, phase = 'in', delay = 0 } = authoredElement(animation)!.props;
				return `${type} ${phase} ${delay || 0}`;
			}),
		);
		// The way out runs from 2s to 6s; the loop is 0.2s into a turn at 3s.
		expect(halves).toEqual([
			['fade in 0', 'spin loop 0', 'pop out -3'],
			['spin loop -0.2', 'pop out 0'],
		]);
	});

	it('keeps the footage where it was under a keyed speed', async () => {
		const { world, editor, scene } = await project('split-speed');
		const [layer] = editor.insertElement(scene, () =>
			createComponent(Rect, {
				start: 1,
				end: 8,
				sourceIn: 0.5,
				get children() {
					return createComponent(KeyframeTrack, {
						property: 'playbackRate',
						get children() {
							return [
								createComponent(Keyframe, { time: 1, value: 1 }),
								createComponent(Keyframe, { time: 3, value: 2 }),
							];
						},
					});
				},
			}),
		);
		const span = (entity: Entity) => [entity.get(Computed)!.start, entity.get(Computed)!.end];
		expect(span(layer!)).toEqual([30, 240]);
		const before = [40, 119, 120, 200].map((frame) => getSourceFrameAt(layer!, frame));

		editor.select(layer!);
		setPlayhead(world, scene, 120);
		splitAtPlayhead(world);
		const [first, second] = getEntityChildren(world, getEntityChildren(world, scene).at(-1)!) as [Entity, Entity];
		expect([span(first), span(second)]).toEqual([[30, 120], [120, 240]]);
		const after = [getSourceFrameAt(first, 40), getSourceFrameAt(first, 119), getSourceFrameAt(second, 120), getSourceFrameAt(second, 200)];
		after.forEach((frame, index) => expect(Math.abs(frame - before[index]!)).toBeLessThanOrEqual(1));

		editor.remove(getEntityChildren(world, second)[0]!);
		expect(span(second)).toEqual([120, 240]);
	});
});

describe('slow motion', () => {
	it('keeps the last frame through every change, and gives the length back', async () => {
		const { world, editor, scene } = await project('slow-motion');
		const [clip] = editor.insertElement(scene, () => createComponent(Rect, { start: 1, end: 8 }));
		editor.select(clip!);
		setPlayhead(world, scene, 90);
		const lastFrame = () => getSourceFrameAt(clip!, clip!.get(Computed)!.end);

		expect(addEffect(world, 'slowMotion', { speed: 0.5, length: 2, ramp: 'smooth' }).ok).toBe(true);
		for (const speed of [0.25, 0.75, 0.5]) {
			expect(lastFrame()).toBe(210);
			const found = effectOf(world, clip)!;
			if (found.kind !== 'slowMotion') throw new Error(found.kind);
			updateEffect(world, found, { speed, length: 2, ramp: 'smooth' });
		}
		removeEffect(world, effectOf(world, clip)!);
		expect([clip!.get(Computed)!.end, lastFrame()]).toEqual([240, 210]);
	});
});

describe('paste', () => {
	it('puts a copy above a sequence, never over the clips in it', async () => {
		const { world, editor, scene } = await project('paste');
		const [clip] = editor.insertElement(scene, () => createComponent(Rect, { start: 0, end: 6 }));
		const [other] = editor.insertElement(scene, () => createComponent(Rect, { start: 1, end: 4 }));
		editor.select(clip!);
		setPlayhead(world, scene, 90);
		splitAtPlayhead(world);
		const sequence = getParentEntity(clip!)!;

		editor.copy(other!);
		const [copy] = editor.paste(sequence);
		expect(getParentEntity(copy!)).toBe(scene);
		expect(getEntityChildren(world, sequence)).toHaveLength(2);
	});
});

describe('adjustment layers in one row', () => {
	it('make room for each other like clips do', async () => {
		const { world, editor, scene } = await project('adjustment-row');
		const [layer] = editor.insertElement(scene, () => renderAuthored({ tag: 'adjustmentLayer', props: { start: 0, end: 4 }, children: [] }));
		setPlayhead(world, scene, 60);
		const [second] = splitAtPlayhead(world);
		const spans = () => [layer!, second!].map((entity) => [entity.get(Computed)!.start, entity.get(Computed)!.end]);
		expect(spans()).toEqual([[0, 60], [60, 120]]);

		moveEntityTo(world, second!, 45);
		makeRoomInSequences(world, [second!]);
		expect(spans()).toEqual([[0, 60], [60, 120]]);

		trimOut(world, layer!, 80);
		resolveSequentialOverlaps(world, [layer!]);
		expect(spans()).toEqual([[0, 80], [80, 120]]);
	});
});
