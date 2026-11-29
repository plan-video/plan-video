import { describe, expect, it } from 'vitest';

import { makeRoom } from './sequence-room';

const clip = (start: number, end: number) => ({ start, end, dropped: false });
const dropped = (start: number, end: number) => ({ start, end, dropped: true });

describe('makeRoom', () => {
	it('puts a split-off piece dragged to the front ahead of the piece it came from, whole', () => {
		// Was [0, 6) + [6, 9); the second piece is dropped at 0.
		expect(makeRoom([clip(0, 6), dropped(0, 3)])).toEqual([3, 0]);
	});

	it('takes the place of the clip whose first half it lands in', () => {
		expect(makeRoom([clip(0, 60), dropped(10, 13)])).toEqual([3, 0]);
	});

	it('goes after a clip whose second half it lands in', () => {
		expect(makeRoom([clip(0, 6), dropped(5, 8)])).toEqual([0, 6]);
	});

	it('slides later clips only as far as they must, keeping gaps past that', () => {
		expect(makeRoom([clip(0, 3), clip(3, 6), clip(20, 23), dropped(0, 6)])).toEqual([6, 9, 20, 0]);
	});

	it('leaves everything in place when the drop lands in free space', () => {
		expect(makeRoom([clip(0, 3), clip(10, 13), dropped(4, 8)])).toEqual([0, 10, 4]);
	});

	it('keeps clips dropped together in their order', () => {
		expect(makeRoom([clip(0, 6), dropped(0, 3), dropped(3, 5)])).toEqual([5, 0, 3]);
		expect(makeRoom([clip(0, 10), dropped(1, 4), dropped(4, 6)])).toEqual([5, 0, 3]);
	});
});
