import { describe, expect, it } from 'vitest';

import { audioTracksOf, packTracks, unpackTracks } from './audio-tracks';

describe('the audio tracks captions hear', () => {
	it('reads one track or a list, in order, once each', () => {
		expect(audioTracksOf(2)).toEqual([2]);
		expect(audioTracksOf([3, 2, 3])).toEqual([2, 3]);
		expect(audioTracksOf([0, -1, 2.5, 'x', 4])).toEqual([4]);
	});

	it('writes the main track alone as none, so it finds the transcripts made before tracks could be picked', () => {
		expect(audioTracksOf(1)).toEqual([]);
		expect(audioTracksOf([1])).toEqual([]);
		expect(audioTracksOf(undefined)).toEqual([]);
		expect(audioTracksOf(false)).toEqual([]);
		expect(audioTracksOf([1, 3])).toEqual([1, 3]);
	});

	it('packs for a trait and back', () => {
		expect(unpackTracks(packTracks([2, 3]))).toEqual([2, 3]);
		expect(unpackTracks(packTracks([]))).toEqual([]);
	});
});
