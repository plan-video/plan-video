/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { beginPlaces, clipBehind, createClipPlaces, viewBetween } from './glide';

import type { Entity } from 'koota';

const CLIP = 1 as unknown as Entity;

describe('the view on its way somewhere', () => {
	it('keeps the playhead still on screen while zooming around it', () => {
		const from = { resolution: 1, scrollX: 100 };
		const to = { resolution: 8, scrollX: 100 + 300 - 300 / 8 };
		const playhead = 400;
		for (const share of [0, 0.25, 0.5, 0.9, 1]) {
			const view = viewBetween(from, to, share);
			expect((playhead - view.scrollX) * view.resolution).toBeCloseTo(300);
		}
	});

	it('scrolls evenly when only the scroll changes', () => {
		expect(viewBetween({ resolution: 2, scrollX: 0 }, { resolution: 2, scrollX: 50 }, 0.5)).toEqual({ resolution: 2, scrollX: 25 });
	});
});

describe('a clip an edit moved', () => {
	const passes = (steps: { start: number; now: number; held?: boolean }[]) => {
		const places = createClipPlaces();
		return steps.map(({ start, now, held = false }) => {
			beginPlaces(places, held, now);
			return start + clipBehind(places, CLIP, start);
		});
	};

	it('slides to its new place from where it was, also when it moves again on the way', () => {
		const [opened, moved, halfway, back, , arrived] = passes([{ start: 100, now: 0 }, { start: 0, now: 0 }, { start: 0, now: 80 }, { start: 100, now: 80 }, { start: 100, now: 300 }, { start: 100, now: 700 }]);
		expect(opened).toBe(100);
		expect(moved).toBe(100);
		expect(halfway).toBeGreaterThan(30);
		expect(halfway).toBeLessThan(70);
		expect(back).toBeCloseTo(halfway!);
		expect(arrived).toBeCloseTo(100, 1);
	});

	it('is exactly under the pointer while dragged', () => {
		expect(passes([{ start: 100, now: 0 }, { start: 140, now: 16, held: true }, { start: 200, now: 32, held: true }])).toEqual([100, 140, 200]);
	});
});
