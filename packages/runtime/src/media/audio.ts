/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Input, ALL_FORMATS, BlobSource, AudioBufferSink, type WrappedAudioBuffer, type InputAudioTrack } from 'mediabunny';

import { AssetId, AudioDecoderHandle } from '../traits';
import { AsyncMutex } from '../utils/async';
import { assert } from '../utils/assert';
import { timelineOffsetAtSource } from '../utils/speed';
import { getAsset, getAssetFile } from '../actions/assets';
import { TimeStretcher } from './time-stretcher';
import { fadeEdges } from './edge-fade';

import type { Entity, World } from 'koota';
import type { AudioAsset, VideoAsset } from '@plan.video/assets';
import type { SpeedCurve } from '../utils/speed';
import type { AudioBus } from './audio-bus';

const audioTrackCache = new Map<string, Promise<InputAudioTrack | null>>();

export type SoundCleaning = { noise: boolean; loudness: boolean };

type SoundCleaner = (source: AudioAsset | VideoAsset, file: Blob, cleaning: SoundCleaning) => Promise<Blob>;

let soundCleaner: SoundCleaner | null = null;

/** The host does the cleaning, off the page's thread: given a file, it answers with the same sound cleaned, on the same clock. */
export function setSoundCleaner(cleaner: SoundCleaner): void {
	soundCleaner = cleaner;
}

const soundKey = (assetId: string, cleaning?: SoundCleaning) =>
	cleaning?.noise || cleaning?.loudness ? `${assetId}:${cleaning.noise ? 'noise' : ''}:${cleaning.loudness ? 'loudness' : ''}` : assetId;

export function clearAudioTrackCache() {
	audioTrackCache.clear();
}

/**
 * Keyed by asset ID so multiple decoders for the same source
 * audio reuse a single Input + InputAudioTrack.
 */
export function getAudioTrack(source: AudioAsset | VideoAsset, cleaning?: SoundCleaning) {
	const key = soundKey(source.id, cleaning);
	let promise = audioTrackCache.get(key);
	if (promise) return promise;

	promise = (async () => {
		try {
			const file = await getAssetFile(source);
			const blob = key !== source.id && soundCleaner
				? await soundCleaner(source, file, cleaning!).catch((error) => {
					// Heard as it was rather than not at all.
					console.warn('[audio] the sound could not be cleaned up', error);
					return file;
				})
				: file;
			const input = new Input({
				formats: ALL_FORMATS,
				source: new BlobSource(blob),
			});
			return await input.getPrimaryAudioTrack();
		} catch {
			audioTrackCache.delete(key);
			return null;
		}
	})();

	audioTrackCache.set(key, promise);
	return promise;
}

type PlayOptions = {
	relativeFrom: number;
	relativeTo: number;
	trimStart: number;
	trimEnd: number;
	/** Constant or keyed, over source frames at `fps`. */
	speed: SpeedCurve;
	fps: number;
	currentTime: number;
	relativeDelay: number;
	/** Seconds as heard, whatever the speed. */
	fade?: { in: number; out: number };
}

/** When a moment of the source is heard, in seconds after the clip's origin. */
const heardAt = ({ speed, fps }: PlayOptions, seconds: number) => timelineOffsetAtSource(speed, seconds * fps) / fps;

export class AudioDecoder {
	readonly assetId: string;
	/** The file and what is done to it: a decoder is only good for the pair. */
	readonly key: string;

	private readonly asset: AudioAsset | VideoAsset;
	private readonly cleaning: SoundCleaning | undefined;
	private readonly mutex = new AsyncMutex();
	private readonly audioNodes = new Set<AudioBufferSourceNode>();

	private iterator: AsyncGenerator<WrappedAudioBuffer, void, unknown> | null = null;
	private firstBuffer: WrappedAudioBuffer | null = null;
	private lastBuffer: WrappedAudioBuffer | null = null;
	private stretcher: TimeStretcher | null = null;
	private placedBy = '';
	/** Counts resets: what was asked for before one is no longer wanted after it. */
	private turn = 0;
	private nextTimestamp = 0;
	private audioTrack: InputAudioTrack | null = null;
	private sink!: AudioBufferSink;

	public ready = false;

	public constructor(asset: AudioAsset | VideoAsset, cleaning?: SoundCleaning) {
		this.asset = asset;
		this.assetId = asset.id;
		this.cleaning = cleaning;
		this.key = soundKey(asset.id, cleaning);
	}

	public async init() {
		this.audioTrack = await getAudioTrack(this.asset, this.cleaning);
		assert(this.audioTrack, 'Audio track not found');
		this.sink = new AudioBufferSink(this.audioTrack);
		this.ready = true;
	}

	private renderData(bus: AudioBus, options: PlayOptions, data: Float32Array[] | null, sampleRate: number) {
		if (!data) {
			return;
		}

		const { relativeDelay } = options;

		const trimStart = heardAt(options, options.trimStart);
		const trimEnd = heardAt(options, options.trimEnd);
		const context = bus.context;
		const input = bus.input;

		const newBuffer = new AudioBuffer({
			length: data[0]!.length,
			sampleRate,
			numberOfChannels: data.length,
		});
		for (let c = 0; c < data.length; c++) {
			newBuffer.copyToChannel(data[c] as Float32Array<ArrayBuffer>, c);
		}

		const newBufferTimestamp = this.nextTimestamp;
		this.nextTimestamp += newBuffer.duration;

		const channels = Array.from({ length: newBuffer.numberOfChannels }, (_, c) => newBuffer.getChannelData(c));
		fadeEdges(channels, newBufferTimestamp, sampleRate, trimStart, trimEnd, options.fade);

		let start = relativeDelay + newBufferTimestamp;
		let offset = 0;
		let duration = newBuffer.duration;

		if (newBufferTimestamp + duration > trimEnd) {
			duration = trimEnd - newBufferTimestamp;
		}

		if (newBufferTimestamp < trimStart) {
			start += trimStart - newBufferTimestamp;
			offset += trimStart - newBufferTimestamp;
		}

		// Starting before the context's current time is illegal.
		if (start < context.currentTime) {
			offset += context.currentTime - start;
			start = context.currentTime;
		}

		// Web Audio quirk: a click can be heard on the boundary between two clips; shifting every buffer by
		// half a sample typically avoids it.
		start += 0.5 / context.sampleRate;

		duration -= offset;
		duration = Math.max(0, duration);

		const bufferSource = context.createBufferSource();
		bufferSource.buffer = newBuffer;
		bufferSource.connect(input);
		bufferSource.start(start, offset, duration);

		this.audioNodes.add(bufferSource);
		bufferSource.onended = () => this.audioNodes.delete(bufferSource);
	}

	public async playTo(bus: AudioBus | null, options: PlayOptions) {
		if (!this.asset.channels || !this.asset.sampleRate || !bus) {
			return;
		}

		const { relativeFrom, relativeTo } = options;
		const keyed = options.speed.keys.length > 0;
		const placedBy = JSON.stringify([options.speed, options.relativeDelay]);

		let { turn } = this;
		const release = await this.mutex.acquire();
		if (turn !== this.turn) {
			release();
			return;
		}

		// What is scheduled already would play where the clip or the playhead was before.
		if (placedBy !== this.placedBy) this.reset();
		this.placedBy = placedBy;
		turn = this.turn;

		const firstTs = this.firstBuffer?.timestamp ?? Number.POSITIVE_INFINITY;
		const lastTs = this.lastBuffer?.timestamp ?? Number.NEGATIVE_INFINITY;
		const isBufferOutOfRange = relativeFrom < firstTs || lastTs < relativeFrom - 1;

		try {
			if (this.iterator == null || this.stretcher == null || isBufferOutOfRange) {
				// Close the previous iterator so its pre-decoded AudioSamples get released.
				await this.iterator?.return();
				if (turn !== this.turn) return;
				this.iterator = this.sink.buffers(relativeFrom);
				this.firstBuffer = null;
				this.lastBuffer = null;
				this.stretcher = null;
			}

			const { iterator } = this;
			while (true) {
				const nextBuffer = (await iterator.next()).value;
				if (turn !== this.turn) return;
				const sampleRate = nextBuffer?.buffer.sampleRate ?? this.asset.sampleRate;
				const numberOfChannels = nextBuffer?.buffer.numberOfChannels ?? this.asset.channels;
				this.stretcher ??= new TimeStretcher(numberOfChannels, sampleRate, 1 / options.speed.base, keyed);

				if (!nextBuffer) {
					this.renderData(bus, options, this.stretcher.finalize(), sampleRate);
					break;
				}

				if (!this.firstBuffer) {
					this.nextTimestamp = heardAt(options, nextBuffer.timestamp);
				}

				if (keyed) {
					// Aimed at where this buffer has to end, so a changing speed never drifts from the picture.
					const { length } = nextBuffer.buffer;
					const end = heardAt(options, nextBuffer.timestamp + length / sampleRate);
					this.stretcher.factor = Math.max(0.01, (end - this.nextTimestamp) * sampleRate / (this.stretcher.pending + length));
				}

				if (this.lastBuffer) {
					const sampleGap = Math.round(
						nextBuffer.timestamp - (this.lastBuffer.timestamp + this.lastBuffer.duration)
					);

					if (sampleGap > 0) {
						this.renderData(
							bus,
							options,
							Array(numberOfChannels).fill(new Float32Array(sampleGap)),
							sampleRate
						);
					}
				}

				this.firstBuffer ??= nextBuffer;
				this.lastBuffer = nextBuffer;

				const buffers: Float32Array[] = [];
				for (let c = 0; c < nextBuffer.buffer.numberOfChannels; c++) {
					const channelData = nextBuffer.buffer.getChannelData(c);
					buffers.push(channelData);
				}

				// TODO: Handle gap in timestamps case

				this.renderData(bus, options, this.stretcher.append(buffers), sampleRate);

				if (nextBuffer.timestamp >= relativeTo) {
					break;
				}
			}
		} finally {
			release();
		}
	}

	public reset() {
		this.turn++;
		if (!this.iterator) return;

		this.iterator?.return();
		this.iterator = null;
		this.firstBuffer = null;
		this.lastBuffer = null;
		this.stretcher = null;

		for (const node of this.audioNodes) {
			node.stop();
		}
		this.audioNodes.clear();
	}
}


type ResolvedAudioDecoder = {
	decoder: AudioDecoder;
	initPromise: Promise<void> | null;
};

export function resolveAudioDecoder(world: World, entity: Entity, cleaning?: SoundCleaning): ResolvedAudioDecoder | null {
	const assetId = entity.get(AssetId)?.value;
	if (!assetId) return null;

	const existing = entity.get(AudioDecoderHandle);
	if (existing && existing.key === soundKey(assetId, cleaning)) {
		return {
			decoder: existing,
			initPromise: null,
		};
	}

	if (existing) existing.reset();

	const asset = getAsset(world, assetId);
	if (!asset || (asset.type !== 'AUDIO' && asset.type !== 'VIDEO')) return null;
	if (asset.type === 'VIDEO' && !asset.channels) return null;

	const decoder = new AudioDecoder(asset, cleaning);
	entity.add(AudioDecoderHandle);
	entity.set(AudioDecoderHandle, decoder);
	return {
		decoder,
		initPromise: decoder.init(),
	};
}
