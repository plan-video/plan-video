import { describe, expect, it } from 'vitest';

import { isBlankPixels } from './blank-picture';

const pixels = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());

describe('isBlankPixels', () => {
	it('calls a fully transparent frame blank', () => {
		expect(isBlankPixels(pixels([0, 0, 0, 0], [255, 255, 255, 0], [12, 40, 90, 3]))).toBe(true);
	});

	it('calls one flat colour blank', () => {
		expect(isBlankPixels(pixels([14, 15, 17, 255], [15, 15, 18, 255], [14, 16, 17, 255]))).toBe(true);
	});

	it('keeps a frame with something in it', () => {
		expect(isBlankPixels(pixels([14, 15, 17, 255], [200, 80, 40, 255], [14, 16, 17, 255]))).toBe(false);
	});

	it('keeps a dark frame with a little detail', () => {
		expect(isBlankPixels(pixels([4, 4, 6, 255], [30, 26, 22, 255], [8, 9, 12, 255]))).toBe(false);
	});

	it('ignores the colour of transparent pixels', () => {
		expect(isBlankPixels(pixels([20, 20, 20, 255], [255, 0, 0, 0], [21, 20, 20, 255]))).toBe(true);
	});
});
