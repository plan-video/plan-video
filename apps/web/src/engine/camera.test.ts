/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from 'vitest';
import {
	Active, ChildOf, Computed, Culled, Geometry, Position, RenderSurface, Root, Scene, Selected, Size,
	createRuntimeWorld, getCamera, setActive, transformSystem,
} from '@plan.video/runtime';

import { keepFitting, panBy, pointInScene, setEmptyFrame, zoomBy, zoomToFit, zoomToFitWhenSettled } from './camera';

const VIEW = { width: 600, height: 1000 };

function project() {
	const world = createRuntimeWorld('test');
	world.set(RenderSurface, { canvas: { ...VIEW } as OffscreenCanvas });
	const scene = (x: number) => world.spawn(Geometry, Scene, Position({ x, y: 0 }), Size({ width: 1080, height: 1920 }), ChildOf(world.get(Root)!));
	const first = scene(0);
	const second = scene(1280);
	setActive(world, first);
	zoomToFit(world);
	const box = () => {
		const { a, d, e, f } = getCamera(world);
		const { x, y } = world.queryFirst(Active)!.get(Position)!;
		return { left: a * x + e, top: d * y + f, right: a * (x + 1080) + e, bottom: d * (y + 1920) + f };
	};
	return { world, first, second, box };
}

describe('the preview', () => {
	it('stays put when the whole video shows', () => {
		const { world, box } = project();
		const before = box();
		panBy(world, 5000, -5000);
		expect(box()).toEqual(before);
		expect(before.left).toBeCloseTo(VIEW.width - before.right);
		expect(before.top).toBeCloseTo(VIEW.height - before.bottom);
	});

	it('frames an empty project where its video will be', () => {
		const { world, box } = project();
		const filled = box();
		setEmptyFrame({ x: 0, y: 0, width: 1080, height: 1920 });
		zoomToFit(world);
		setEmptyFrame(null);
		expect(box()).toEqual(filled);
	});

	it('fits its video at every width a panel slides through, and leaves it alone once the panel holds still', () => {
		const frames: FrameRequestCallback[] = [];
		vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
		const { world, box } = project();
		const resize = (width: number) => {
			world.set(RenderSurface, { canvas: { ...VIEW, width } as OffscreenCanvas });
			keepFitting(world);
		};
		zoomToFitWhenSettled(world);
		for (const width of [500, 400]) {
			resize(width);
			expect(box().left).toBeCloseTo(12);
			expect(box().right).toBeCloseTo(width - 12);
			frames.shift()?.(0);
		}
		while (frames.length) frames.shift()!(0);
		const settled = box();
		resize(300);
		expect(box()).toEqual(settled);
		vi.unstubAllGlobals();
	});

	it('moves around a zoomed-in video, but never past its edges', () => {
		const { world, box } = project();
		zoomBy(world, 4, { x: 0, y: 0 });
		panBy(world, 50, 0);
		const moved = box().left;
		panBy(world, 50, 0);
		expect(box().left).toBeCloseTo(moved - 50);

		panBy(world, 1e6, 1e6);
		expect(box().right).toBeGreaterThan(VIEW.width - 40);
		expect(box().bottom).toBeGreaterThan(VIEW.height - 40);
		panBy(world, -1e6, -1e6);
		expect(box().left).toBeLessThan(40);
		expect(box().top).toBeLessThan(40);
	});

	it('never zooms out past the whole video', () => {
		const { world, box } = project();
		const fitted = box();
		zoomBy(world, 3, { x: 0, y: 0 });
		for (let i = 0; i < 50; i++) zoomBy(world, 0.8, { x: 0, y: 0 });
		for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(box()[side]).toBeCloseTo(fitted[side]);
	});

	it('zooms out further to reach the handles of a layer wider than the video', () => {
		const { world, first, box } = project();
		first.add(Computed({ width: 1080, height: 1920 }));
		const wide = world.spawn(Geometry, Computed({ positionX: -1000, width: 3080, height: 1920 }), ChildOf(first));
		transformSystem(world);
		wide.add(Selected);
		for (let i = 0; i < 50; i++) {
			zoomBy(world, 0.8);
			transformSystem(world);
		}
		const { a, e } = getCamera(world);
		expect(a * -1000 + e).toBeCloseTo(12);
		expect(a * 2080 + e).toBeCloseTo(VIEW.width - 12);

		wide.remove(Selected);
		const before = box();
		zoomBy(world, 0.8);
		expect(box()).toEqual(before);
	});

	it('keeps an empty project at one size', () => {
		const { world, box } = project();
		setEmptyFrame({ x: 0, y: 0, width: 1080, height: 1920 });
		zoomToFit(world);
		const before = box();
		zoomBy(world, 0.5);
		zoomBy(world, 4);
		setEmptyFrame(null);
		expect(box()).toEqual(before);
	});

	it('shows the open scene alone', () => {
		const { world, first, second } = project();
		for (let i = 0; i < 5; i++) zoomBy(world, 0.5);
		transformSystem(world);
		expect([first.has(Culled), second.has(Culled)]).toEqual([false, true]);
		setActive(world, second);
		transformSystem(world);
		expect([first.has(Culled), second.has(Culled)]).toEqual([true, false]);
	});

	it('puts what lands beside the video on its edge', () => {
		const { world } = project();
		expect(pointInScene(world, { x: 3000, y: -50 })).toEqual({ x: 1080, y: 0 });
		expect(pointInScene(world, { x: 500, y: 700 })).toEqual({ x: 500, y: 700 });
	});
});
