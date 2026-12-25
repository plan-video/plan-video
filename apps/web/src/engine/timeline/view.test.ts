import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Cache, ClipDragOrigin, Computed, Timeline, createRuntimeWorld, store } from '@plan.video/runtime';

import type { Entity } from 'koota';

type Span = [start: number, end: number];

let getEditHistory: typeof import('../history').getEditHistory;
let view: typeof import('./view');
let surface: typeof import('./surface');

beforeAll(async () => {
	vi.stubGlobal('DOMMatrix', class {});
	vi.stubGlobal('DOMRect', class {});
	({ getEditHistory } = await import('../history'));
	view = await import('./view');
	surface = await import('./surface');
});

/** One pixel a frame in a view 1000 wide, so there is room for 150 frames past the end. */
function timelineOf(scene: Span, clips: Span[]) {
	const world = createRuntimeWorld('test');
	if (!world.has(surface.TimelineSurface)) world.add(surface.TimelineSurface);
	world.get(surface.TimelineSurface)!.layout = { width: 1000 } as DOMRect;

	const place = (entity: Entity, [start, end]: Span) => {
		const computed = store(world, Computed);
		computed.start[entity.id()] = start;
		computed.end[entity.id()] = end;
		computed.duration[entity.id()] = end - start;
	};

	const children = clips.map((span) => {
		const clip = world.spawn(Computed);
		place(clip, span);
		return clip;
	});
	const root = world.spawn(Computed, Cache, Timeline);
	place(root, scene);
	root.set(Cache, { ...root.get(Cache)!, children });
	view.setResolution(world, root, 1);
	store(world, Timeline).scrollX[root.id()] = -8;
	world.get(surface.TimelineSurface)!.views.clear();

	return {
		place: (index: number, span: Span) => place(children[index]!, span),
		playhead: (frame: number) => { store(world, Computed).localTime[root.id()] = frame; },
		scrollTo: (frames: number) => {
			view.setScrollX(world, root, frames);
			return view.getScrollX(world, root);
		},
		edited: () => vi.spyOn(getEditHistory(world), 'canUndo').mockReturnValue(true),
		drag: (index: number) => children[index]!.add(ClipDragOrigin),
		widen: (width: number) => { world.get(surface.TimelineSurface)!.layout = { width } as DOMRect; },
		zoomTo: (resolution: number) => view.setResolution(world, root, Math.max(view.getMinResolution(world, root), resolution)),
		draw: () => {
			view.keepTimelineFitted(world, root);
			return { resolution: view.getResolution(world, root), scrollX: view.getScrollX(world, root) };
		},
	};
}

describe('timeline scroll limit', () => {
	it('stops a little past the last clip, and moves out as clips are added', () => {
		const timeline = timelineOf([0, 100], [[0, 3000]]);
		expect(timeline.scrollTo(99999)).toBe(2150);

		timeline.place(0, [0, 4000]);
		expect(timeline.scrollTo(99999)).toBe(3150);
	});

	it('does not scroll when everything fits', () => {
		expect(timelineOf([0, 500], [[0, 500]]).scrollTo(99999)).toBe(-8);
	});

	it('reaches the last clip when the first one starts late', () => {
		expect(timelineOf([2000, 3000], [[2000, 3000]]).scrollTo(99999)).toBe(2150);
	});

	it('reaches a playhead past the last clip, without adding room after it', () => {
		const timeline = timelineOf([0, 500], [[0, 500]]);
		timeline.playhead(5000);
		expect(timeline.scrollTo(99999)).toBe(4008);
	});

	it('leaves the view where it is when the last clip goes, but only lets it go back', () => {
		const timeline = timelineOf([0, 100], [[0, 3000]]);
		timeline.scrollTo(2000);
		timeline.place(0, [0, 500]);
		expect(timeline.scrollTo(2500)).toBe(2000);
		expect(timeline.scrollTo(1900)).toBe(1900);
	});
});

describe('timeline fit', () => {
	// The clip ends 85% across: 850 of the 1000 pixels, 8 of them before frame 0.
	const fitted = (end: number) => 842 / end;

	it('opens with the whole video in view, and grows with what is added', () => {
		const timeline = timelineOf([0, 842], [[0, 842]]);
		expect(timeline.draw()).toEqual({ resolution: 1, scrollX: -8 });

		timeline.place(0, [0, 8420]);
		expect(timeline.draw().resolution).toBeCloseTo(fitted(8420));
	});

	it('fits again when a video turns out shorter once its file is read', () => {
		const timeline = timelineOf([0, 842], [[0, 8420]]);
		timeline.draw();
		timeline.place(0, [0, 842]);
		expect(timeline.draw().resolution).toBeCloseTo(1);
	});

	it('leaves the view alone after an edit, while what is there still fits', () => {
		const timeline = timelineOf([0, 842], [[0, 842]]);
		timeline.draw();
		timeline.edited();
		timeline.place(0, [0, 300]);
		expect(timeline.draw().resolution).toBe(1);
	});

	it('stays fitted as its panel changes width, until the person zooms', () => {
		const timeline = timelineOf([0, 600], [[0, 600]]);
		timeline.edited();
		const { resolution } = timeline.draw();
		timeline.widen(700);
		expect(timeline.draw().resolution).toBeLessThan(resolution);
		timeline.widen(1000);
		expect(timeline.draw().resolution).toBeCloseTo(resolution);
		timeline.zoomTo(3);
		timeline.widen(700);
		expect(timeline.draw().resolution).toBe(3);
	});

	it('leaves a view the person zoomed alone', () => {
		const timeline = timelineOf([0, 842], [[0, 842]]);
		timeline.draw();
		timeline.zoomTo(3);
		timeline.place(0, [0, 8420]);
		expect(timeline.draw().resolution).toBe(3);
	});

	it('never rescales under a clip being dragged', () => {
		const timeline = timelineOf([0, 842], [[0, 842]]);
		timeline.draw();
		timeline.drag(0);
		timeline.place(0, [4000, 4842]);
		expect(timeline.draw().resolution).toBe(1);
	});

	it('zooms out no further than half the fitted width, or half a minute of a short video', () => {
		const long = timelineOf([0, 84200], [[0, 84200]]);
		long.draw();
		long.zoomTo(0);
		expect(long.draw().resolution).toBeCloseTo(fitted(84200) / 2);

		const short = timelineOf([0, 120], [[0, 120]]);
		short.draw();
		short.zoomTo(0);
		expect(short.draw().resolution).toBeCloseTo(1000 / 900);
	});
});
