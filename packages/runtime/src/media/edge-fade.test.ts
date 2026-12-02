/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { EDGE_FADE_SECONDS, fadeEdges } from './edge-fade';

const ones = (length: number) => [new Float32Array(length).fill(1), new Float32Array(length).fill(1)];

describe('fadeEdges', () => {
	it('rises from silence where the clip starts and falls to silence where it ends', () => {
		const rate = 10_000;
		const fade = EDGE_FADE_SECONDS * rate;
		const data = ones(rate);
		fadeEdges(data, 0, rate, 0.2, 0.8);
		for (const channel of data) {
			expect(channel[2000]).toBeCloseTo(0);
			expect(channel[2000 + fade / 2]).toBeCloseTo(0.5);
			expect(channel[2000 + fade]).toBeCloseTo(1);
			expect(channel[5000]).toBe(1);
			expect(channel[8000 - fade]).toBeCloseTo(1);
			expect(channel[8000 - fade / 2]).toBeCloseTo(0.5);
			expect(channel[8000]).toBeCloseTo(0);
		}
	});

	it('fades by where each sample falls in the clip, whichever piece of sound carries it', () => {
		const rate = 1000;
		const head = ones(100);
		const tail = ones(100);
		fadeEdges(head, 0.1, rate, 0.198, 0.4);
		fadeEdges(tail, 0.2, rate, 0.198, 0.4);
		expect(head[0]![97]).toBe(0);
		expect(head[0]![99]).toBeCloseTo(0.2);
		expect(tail[0]![0]).toBeCloseTo(0.4);
		expect(tail[0]![3]).toBeCloseTo(1);
	});

	it('leaves sound clear of both edges as it was', () => {
		const data = ones(100);
		fadeEdges(data, 0.3, 1000, 0, 1);
		expect(data.every((channel) => channel.every((sample) => sample === 1))).toBe(true);
	});

	it('never lets a clip shorter than both fades get louder than it was', () => {
		const data = ones(6);
		fadeEdges(data, 0, 1000, 0, 0.006);
		expect(Math.max(...data[0]!)).toBeLessThan(0.61);
	});
});
