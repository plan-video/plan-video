/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { Token, textBoxes } from './text';

const SIZE = 100;

/** A word `width` wide at `x` on a line whose baseline sits at `baseline`, caps 70 tall. */
function word(chars: string, x: number, width: number, baseline: number, descent = 0): Token {
	const metrics = {
		width,
		actualBoundingBoxLeft: 0,
		actualBoundingBoxRight: width,
		actualBoundingBoxAscent: 70,
		actualBoundingBoxDescent: descent,
		fontBoundingBoxAscent: 90,
		fontBoundingBoxDescent: 30,
	} as TextMetrics;
	const token = new Token({ chars, offset: 0, metrics, ranges: [] });
	token.setLine({ offsetX: x, offsetY: baseline, baseline: 0, height: 120 });
	return token;
}

describe('textBoxes', () => {
	it('pads each line around its ink, every line as tall as the tallest letters', () => {
		const [first, second] = textBoxes([[word('IS', 0, 200, 100)], [word('gym', 0, 300, 230, 20)]], SIZE);
		expect(first).toMatchObject({ x: -30, width: 260 });
		expect(second).toMatchObject({ x: -30, width: 360 });
		expect(first!.height).toBeCloseTo(second!.height);
	});

	it('joins close lines into one shape, squaring corners that meet a wider line', () => {
		const [narrow, wide] = textBoxes([[word('IS', 50, 200, 100)], [word('CHEATING', 0, 300, 230)]], SIZE);
		expect(narrow!.y + narrow!.height).toBeCloseTo(wide!.y);
		// The narrow line's foot sits on the wide one, so only its top stays round.
		expect(narrow!.radii).toEqual([22, 22, 0, 0]);
		// The wide line's top reaches past the narrow one either side: those corners stay round.
		expect(wide!.radii).toEqual([22, 22, 22, 22]);
	});

	it('leaves lines far apart as boxes of their own, and skips blank lines', () => {
		const boxes = textBoxes([[word('ONE', 0, 200, 100)], [word(' ', 0, 10, 230)], [word('TWO', 0, 200, 500)]], SIZE);
		expect(boxes).toHaveLength(2);
		expect(boxes[0]!.y + boxes[0]!.height).toBeLessThan(boxes[1]!.y);
		expect(boxes.every(box => box.radii.every(radius => radius === 22))).toBe(true);
	});
});
