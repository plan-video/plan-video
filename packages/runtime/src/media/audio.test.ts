/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, it, vi } from 'vitest';

import { sourceFrameAtOffset, timelineOffsetAtSource } from '../utils/speed';
import { AudioDecoder } from './audio';

import type { SpeedCurve } from '../utils/speed';
import type { AudioBus } from './audio-bus';

const RATE = 8000;
const FPS = 30;
const LENGTH = 6;

class FakeBuffer {
	readonly channels: Float32Array[];
	readonly duration: number;
	constructor(readonly options: { length: number; sampleRate: number; numberOfChannels: number }) {
		this.channels = Array.from({ length: options.numberOfChannels }, () => new Float32Array(options.length));
		this.duration = options.length / options.sampleRate;
	}
	get length() { return this.options.length; }
	get sampleRate() { return this.options.sampleRate; }
	get numberOfChannels() { return this.options.numberOfChannels; }
	getChannelData(channel: number) { return this.channels[channel]!; }
	copyToChannel(data: Float32Array, channel: number) { this.channels[channel]!.set(data); }
}
vi.stubGlobal('AudioBuffer', FakeBuffer);

function openDecoder() {
	const decoder = new AudioDecoder({ id: 'sound', channels: 1, sampleRate: RATE } as ConstructorParameters<typeof AudioDecoder>[0]);
	Object.assign(decoder, {
		sink: {
			async *buffers(start: number) {
				for (let at = Math.floor(start * 10) / 10; at < LENGTH; at += 0.1) {
					const buffer = new FakeBuffer({ length: RATE / 10, sampleRate: RATE, numberOfChannels: 1 });
					buffer.getChannelData(0).forEach((_, i, data) => { data[i] = 1 + at + i / RATE; });
					yield { buffer, timestamp: at, duration: 0.1 };
				}
			},
		},
	});
	return decoder;
}

/** Plays a source whose level is its own time, and answers what is heard when. `movedAt`: a second later on the timeline from then on. */
async function play(speed: SpeedCurve, from = 0, movedAt = Infinity) {
	const heard = new Float32Array(RATE * 20);
	const context = {
		currentTime: 0,
		sampleRate: RATE,
		createBufferSource: () => ({
			buffer: null as FakeBuffer | null,
			until: 0,
			connect() {},
			stop() {
				if (this.until > context.currentTime) heard.fill(0, Math.round(context.currentTime * RATE), Math.round(this.until * RATE));
			},
			start(at: number, offset: number, duration: number) {
				this.until = at + duration;
				const data = this.buffer!.getChannelData(0);
				for (let i = 0; i < Math.round(duration * RATE); i++) heard[Math.floor(at * RATE) + i] = data[Math.floor(offset * RATE) + i] ?? 0;
			},
		}),
	};
	const decoder = openDecoder();

	const end = timelineOffsetAtSource(speed, LENGTH * FPS);
	for (let frame = from; frame < end; frame++) {
		context.currentTime = frame / FPS;
		const relativeDelay = frame >= movedAt ? 1 : 0;
		const local = sourceFrameAtOffset(speed, frame - relativeDelay * FPS) / FPS;
		await decoder.playTo({ context, input: {} } as unknown as AudioBus, {
			relativeFrom: local,
			relativeTo: local + 0.5,
			trimStart: 0,
			trimEnd: LENGTH,
			speed,
			fps: FPS,
			currentTime: frame / FPS,
			relativeDelay,
		});
	}
	return { end, at: (frame: number) => heard[Math.round((frame / FPS) * RATE)]! - 1 };
}

const slowed: SpeedCurve = {
	base: 1,
	keys: [[60, 1], [66, 0.5], [120, 0.5], [126, 1]].map(([time, value]) => ({ time: time!, value: value!, easing: '' })),
};

it.each([
	['its own speed', { base: 1, keys: [] }, 0],
	['a constant speed', { base: 1.5, keys: [] }, 0],
	['a speed that changes on the way', slowed, 0],
	['a speed that changed before play was pressed', slowed, 190],
] as [string, SpeedCurve, number][])('sound stays with the picture at %s', async (_, speed, from) => {
	const { end, at } = await play(speed, from);
	for (let frame = from + 5; frame < end - 5; frame += 5) {
		expect(Math.abs(at(frame) - sourceFrameAtOffset(speed, frame) / FPS), `frame ${frame}`).toBeLessThan(0.06);
	}
});

it('follows a clip that is moved, or a playhead that jumps, while it plays', async () => {
	const { end, at } = await play({ base: 1, keys: [] }, 0, 60);
	for (let frame = 62; frame < end - 5; frame += 3) expect(Math.abs(at(frame) - (frame - FPS) / FPS), `frame ${frame}`).toBeLessThan(0.06);
});

it('schedules nothing more once it is paused, even in the middle of loading', async () => {
	const start = vi.fn();
	const context = { currentTime: 0, sampleRate: RATE, createBufferSource: () => ({ connect() {}, stop() {}, start }) };
	const decoder = openDecoder();
	const playing = decoder.playTo({ context, input: {} } as unknown as AudioBus, {
		relativeFrom: 0, relativeTo: 3, trimStart: 0, trimEnd: LENGTH, speed: { base: 1, keys: [] }, fps: FPS, currentTime: 0, relativeDelay: 0,
	});
	while (start.mock.calls.length < 3) await Promise.resolve();
	decoder.reset();
	await playing;
	expect(start).toHaveBeenCalledTimes(3);
});
