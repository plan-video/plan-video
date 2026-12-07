/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { ScaleModeType } from '../constants';
import { Token, inkBox, placeMediaInText, textBoxes } from './text';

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

describe('a picture inside text', () => {
	const flag = { x: 0, y: 0, width: 600, height: 360 };

	it('spans the ink of every line, not the line boxes, and skips blank words', () => {
		const words = [word('GER', 20, 300, 100), word(' ', 600, 50, 100), word('MANY', 0, 400, 230, 20)];
		expect(inkBox(words)).toEqual({ x: 0, y: 30, width: 400, height: 220 });
	});

	it('stretched, puts the top of the picture on the tallest letter and its foot on the lowest', () => {
		const place = placeMediaInText({ x: 10, y: 30, width: 400, height: 200 }, ScaleModeType.FILL, flag);
		expect(place.x).toBe(10);
		expect(place.y).toBe(30);
		expect(place.y + flag.height * place.scaleY).toBeCloseTo(230);
		expect(place.x + flag.width * place.scaleX).toBeCloseTo(410);
	});

	it('covered, keeps its shape and centres it on the letters', () => {
		const place = placeMediaInText({ x: 0, y: 30, width: 400, height: 200 }, ScaleModeType.COVER, { x: 0, y: 0, width: 100, height: 100 });
		expect(place.scaleX).toBe(4);
		expect(place.scaleY).toBe(4);
		expect(place.y + 50 * place.scaleY).toBeCloseTo(130);
	});

	it('fits only the cropped part of the picture to the letters', () => {
		const place = placeMediaInText({ x: 0, y: 0, width: 100, height: 100 }, ScaleModeType.FILL, { x: 50, y: 0, width: 50, height: 100 });
		expect(place.x + 50 * place.scaleX).toBe(0);
		expect(place.x + 100 * place.scaleX).toBe(100);
	});
});
