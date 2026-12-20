/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';

import { getTextLook, TEXT_LOOKS } from './looks';

describe('getTextLook', () => {
	const own = { font: 'Inter', weight: 700, size: 1, fill: '#FFFFFF', strokes: [{ color: '#000000', width: 0.12 }], shadows: [{ color: '#FF00AA', blur: 0.5 }], box: '#111111' };

	it('reads a look written out as JSON', () => {
		expect(getTextLook(JSON.stringify(own))).toEqual(own);
		expect(getTextLook('hook')).toBe(TEXT_LOOKS.hook);
	});

	it('reads a look in a face someone uploaded', () => {
		const uploaded = { ...own, font: 'Gilroy ExtraBold-2' };
		expect(getTextLook(JSON.stringify(uploaded))).toEqual(uploaded);
	});

	it('refuses a written look with anything a look cannot have', () => {
		const bad = [
			{ ...own, font: '"Inter", 900 40px serif' },
			{ ...own, font: 'Font (1)' },
			{ ...own, font: '' },
			{ ...own, weight: 2000 },
			{ ...own, fill: 'url(https://example.com/x.png)' },
			{ ...own, strokes: [{ color: '#000000', width: 50 }] },
			{ ...own, shadows: Array.from({ length: 9 }, () => ({ color: '#000000', blur: 0.1 })) },
			{ ...own, box: 'red' },
		];
		for (const look of bad) expect(getTextLook(JSON.stringify(look))).toBeNull();
		expect(getTextLook('{not json')).toBeNull();
		expect(getTextLook('constructor')).toBeNull();
	});
});
