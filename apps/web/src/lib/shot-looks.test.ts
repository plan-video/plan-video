/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { pickLooks, seamOf, type Look } from './shot-looks';

const look = (light: (x: number, y: number) => number, width = 16, height = 28): Look => ({
	width,
	height,
	light: Float32Array.from({ length: width * height }, (_, i) => light(i % width, Math.floor(i / width))),
});

describe('the pictures effects are shown on', () => {
	it('passes over black frames and flashes', () => {
		const black = look(() => 0);
		const flash = look((x) => (x < 8 ? 110 : 250));
		const clear = look((x, y) => 100 + ((x + y) % 3) * 20);
		const other = look((x, y) => 140 - ((x * y) % 3) * 18);
		// The flash is the least like the clear one, but not worth showing.
		expect(pickLooks([black, flash, clear, other, clear, other, clear])).toEqual([2, 3]);
		expect(pickLooks([clear])).toEqual([0, 0]);
	});

	it('finds where the gameplay starts under a facecam, and leaves other videos whole', () => {
		const stacked = [0, 20].map((moved) => look((x, y) => (y < 9 ? 200 - y : 60 + ((x + moved) % 5) * 4 + y)));
		expect(seamOf(stacked)).toBeCloseTo(9 / 28);
		expect(seamOf([look((_, y) => 60 + y * 3)])).toBe(0);
		// The horizon in the footage moves between frames, so it's no seam.
		expect(seamOf([look((_, y) => (y < 9 ? 200 : 60)), look((_, y) => (y < 13 ? 200 : 60))])).toBe(0);
		expect(seamOf([look((_, y) => (y < 5 ? 200 : 60), 28, 16)])).toBe(0);
	});
});
