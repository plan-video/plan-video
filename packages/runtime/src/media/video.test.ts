/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from 'vitest';

import { VideoExporter } from './video';

import type { VideoAsset } from '@plan.video/assets';

const SOURCE_FPS = 60;

/** Decodes every source frame from the one holding `start`, as mediabunny's CanvasSink does. */
function fakeSink() {
	return {
		async *canvases(start: number) {
			for (let index = Math.floor(start * SOURCE_FPS + 1e-6); index < 600; index++) {
				yield { canvas: { width: 16, height: 9, index }, timestamp: index / SOURCE_FPS, duration: 1 / SOURCE_FPS };
			}
		},
	};
}

async function exporter(): Promise<VideoExporter> {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	const asset = { id: 'clip', frameRate: SOURCE_FPS, handle: { getFile: () => Promise.reject(new Error('no file')) } } as unknown as VideoAsset;
	const made = new VideoExporter(asset);
	await made.initialized;
	Object.assign(made, { errored: false, canvasSink: fakeSink(), firstTimestamp: 0 });
	return made;
}

const index = (image: CanvasImageSource) => (image as unknown as { index: number }).index;

const shown = (made: VideoExporter) => {
	const frames = made.motionFrames();
	return frames && {
		frame: frames.frame,
		drawn: index(made.toBitmap()!),
		previous: frames.previous && [frames.previous.frame, index(frames.previous.image)],
		next: frames.next && [frames.next.frame, index(frames.next.image)],
	};
};

describe('VideoExporter.motionFrames', () => {
	it('has the frames either side of the first one drawn, so an export blurs from its first frame', async () => {
		const made = await exporter();
		await made.seekTo(5, 30);
		expect(shown(made)).toEqual({ frame: 10, drawn: 10, previous: [9, 9], next: [11, 11] });
	});

	it('gives each frame its source neighbours, even when the project skips frames', async () => {
		const made = await exporter();
		await made.seekTo(5, 30);
		await made.seekTo(6, 30);
		expect(shown(made)).toEqual({ frame: 12, drawn: 12, previous: [11, 11], next: [13, 13] });
	});

	it('draws the next frame it read ahead when the project moves on by one source frame', async () => {
		const made = await exporter();
		await made.seekTo(10, 60);
		await made.seekTo(11, 60);
		expect(shown(made)).toEqual({ frame: 11, drawn: 11, previous: [10, 10], next: [12, 12] });
	});

	it('starts over after a seek back instead of pairing with a later frame', async () => {
		const made = await exporter();
		await made.seekTo(20, 30);
		await made.seekTo(2, 30);
		expect(shown(made)).toEqual({ frame: 4, drawn: 4, previous: [3, 3], next: [5, 5] });
	});

	it('has nothing before the very first frame or after the last', async () => {
		const made = await exporter();
		await made.seekTo(0, 30);
		expect(shown(made)).toEqual({ frame: 0, drawn: 0, previous: null, next: [1, 1] });
		await made.seekTo(599, 60);
		expect(shown(made)).toEqual({ frame: 599, drawn: 599, previous: [598, 598], next: null });
	});
});
