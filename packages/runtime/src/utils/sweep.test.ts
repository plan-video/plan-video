/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { compose, inverse, moveAbout, partOf, type Move, type Similarity } from './sweep';

const at = (m: Similarity, x: number, y: number) => [m.ar * x - m.ai * y + m.br, m.ai * x + m.ar * y + m.bi];

const MOVES: [string, Move][] = [
	['a shift', { dx: 120, dy: -40 }],
	['a zoom', { scale: 1.8 }],
	['a zoom out', { scale: 0.6, dx: 30 }],
	['a turn', { rotate: 0.4 }],
	['all of them', { scale: 1.3, rotate: -0.2, dx: 15, dy: 60 }],
];

describe('partOf', () => {
	// The blur lays the picture over itself by halves, so its copies only line up if halves make the whole.
	it.each(MOVES)('halves %s into two that make it again', (_, move) => {
		const whole = moveAbout(540, 960, move);
		const twice = compose(partOf(whole, 0.5), partOf(whole, 0.5));
		for (const [x, y] of [[0, 0], [1080, 0], [300, 1500]] as const) {
			const [ax, ay] = at(whole, x, y);
			const [bx, by] = at(twice, x, y);
			expect(bx).toBeCloseTo(ax!, 6);
			expect(by).toBeCloseTo(ay!, 6);
		}
	});
});

it('undoes a move', () => {
	const move = moveAbout(540, 960, { scale: 1.3, rotate: -0.2, dx: 15, dy: 60 });
	const [x, y] = at(compose(inverse(move), move), 123, 456);
	expect(x).toBeCloseTo(123, 6);
	expect(y).toBeCloseTo(456, 6);
});
