/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { BlobSource, ALL_FORMATS, Input, InputVideoTrack, EncodedPacketSink, EncodedPacket, CanvasSink, type WrappedCanvas } from 'mediabunny';

import { AssetId, VideoDecoderHandle, Mode } from '../traits';
import { assert } from '../utils/assert';
import { getAsset, getAssetFile, getSequenceFrameRate } from '../actions/assets';
import { getPreviewScale } from '../queries/camera';
import { FrameCache } from './frame-cache';
import { getKeyframeIndex } from './keyframe-index';
import { SequenceDecoder } from './sequence';

import type { MotionFrames, NeighbourFrame } from './motion-blur';

import type { Entity, World } from 'koota';
import type { KeyframeIndex } from './keyframe-index';
import type { VideoAsset } from '@plan.video/assets';


export type VideoBufferMode = 'discarded' | 'idle' | 'alive';

/**
 * Inactivity window after which an `alive` buffer automatically drops to
 * `idle`, freeing its decoder and frame cache while keeping the display canvas.
 */
const IDLE_TIMEOUT_MS = 10_000;

/**
 * Max extra frames we are willing to decode forward from the live cursor in
 * order to avoid a keyframe lookup + decoder reseed. Higher = stronger bias.
 */
const FORWARD_BIAS_FRAMES = 24;

/**
 * Frames used to drain the decoder in case of a backward seek to
 * ensure the target frame is surfaced.
 */
const DRAIN_FRAMES = 8;

/**
 * How far the preview may drift from the requested frame. A neighbour this close
 * beats holding the last drawn frame while the exact one is still decoding.
 */
const DISPLAY_TOLERANCE_FRAMES = 4;

const CACHE_PIXEL_BUDGET = 768 * 432 * 81; // 81 tiles at 768x432

/**
 * Per-tile pixel cap (~720p) — enough detail for a full-quality preview canvas.
 */
const MAX_TILE_PIXELS = 1280 * 720;

/**
 * Two seeks arriving closer together than this are treated as one continuous drag.
 */
const SCRUB_EVENT_WINDOW_MS = 250;

/**
 * Quiet period after the last scrub seek before the exact frame is resolved.
 */
const SCRUB_SETTLE_MS = 120;

/**
 * Frames a fill lets wait at the frame scaler's workers before it decodes
 * more, so a decoder outrunning them doesn't pile frames up in memory.
 */
const MAX_SCALING_FRAMES = 4;

const MIN_CACHE_COUNT = 30;
const MAX_CACHE_COUNT = 81;

const frameListeners = new Set<() => void>();

/** Fires whenever a decoded frame lands in a preview's cache, so an idling loop can draw it at once. */
export function onVideoFrame(listener: () => void): () => void {
	frameListeners.add(listener);
	return () => {
		frameListeners.delete(listener);
	};
}

function getCacheConfig(asset: VideoAsset, quality: number) {
	const pixels = Math.max(1, Math.round(Math.min(asset.width * asset.height, MAX_TILE_PIXELS * quality * quality)));
	const count = Math.min(MAX_CACHE_COUNT, Math.max(MIN_CACHE_COUNT, Math.floor(CACHE_PIXEL_BUDGET / pixels)));
	return { pixels, count };
}

export class VideoBuffer {
	public errored = false;
	public asset: VideoAsset;
	public firstPacketTimestamp = 0;
	public packetSink: EncodedPacketSink | null = null;
	public mode: VideoBufferMode = 'alive';
	public initialized: Promise<void>;

	public readonly cache: FrameCache;
	public readonly queue = new VideoDecoderQueue(this.frameCallback.bind(this));

	public readonly canvas = new OffscreenCanvas(0, 0);
	public readonly ctx = this.canvas.getContext('2d')!;

	private currentFrame: number = -1;
	/** Frame `canvas` holds. */
	private shownFrame: number = -1;
	private isDirty: boolean = true;
	private keyframes: KeyframeIndex | null = null;

	/**
	 * Frame the preview is aiming to show. Tracks `currentFrame` except while scrubbing,
	 * where it points at the covering keyframe instead of the requested frame.
	 */
	private displayFrame: number = -1;

	/**
	 * Keyframes a scrub is waiting on. The preview keeps showing the last one that landed
	 * until the next arrives, so a drag never blanks out for the length of a decode.
	 * Holds several at once: decoder output trails submission by a handful of packets.
	 */
	private readonly pendingScrub = new Set<number>();

	private lastFrameIndex: number = 0;
	private seekGeneration = 0;
	private seekLock: Promise<void> = Promise.resolve();
	private iterator: AsyncGenerator<EncodedPacket, void, unknown> | null = null;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	private settleTimer: ReturnType<typeof setTimeout> | null = null;
	private lastSeekAt: number = -Infinity;

	private quality: number;

	public constructor(asset: VideoAsset, quality = 1) {
		this.asset = asset;
		this.quality = quality;
		this.cache = new FrameCache(getCacheConfig(asset, quality));

		this.initialized = this.initialize();
	}

	/** Smaller frames also leave room to hold more; the frame on screen stays up until the first new one lands. */
	public setQuality(quality: number) {
		if (quality === this.quality) return;
		this.quality = quality;
		if (!this.cache.configure(getCacheConfig(this.asset, quality))) return;

		this.pendingScrub.clear();
		this.currentFrame = -1;
		this.isDirty = true;
	}

	private async initialize() {
		try {
			const videoTrack = await getVideoTrack(this.asset);

			assert(videoTrack, 'Video track not found');

			this.keyframes = getKeyframeIndex(this.asset.id, videoTrack);

			await this.queue.init(videoTrack);

			this.cache.rotation = videoTrack.rotation;
			this.packetSink = new EncodedPacketSink(videoTrack);
			this.firstPacketTimestamp = Math.max(0, await videoTrack.getFirstTimestamp() ?? 0);
			this.lastFrameIndex = Math.max(0, Math.round(this.asset.duration * this.asset.frameRate) - 1);
			this.isDirty = true;
		} catch (e) {
			console.error('Error initializing video decoder', e);
			this.errored = true;
		}
	}

	private frameCallback(frame: VideoFrame) {
		const timestampSeconds = frame.timestamp / 1e6;
		const frameIndex = this.secondsToFrames(timestampSeconds);

		// A frame the window already left behind is only scaled when the workers are free; without
		// hardware acceleration those are still the frames that keep a late preview moving.
		const stale = frameIndex < this.cache.leftFrameIndex && !this.pendingScrub.has(frameIndex);
		if (stale && this.cache.scalingCount > 0) return;

		this.cache.insert(frame, frameIndex, () => {
			this.isDirty = true;
			for (const listener of frameListeners) listener();

			// A scrub keyframe takes over the preview the moment it lands, and only then:
			// matching on the index keeps frames from an abandoned fill out of the display.
			if (this.pendingScrub.delete(frameIndex)) {
				this.displayFrame = frameIndex;
			}
		});
	}

	public seekTo(frame: number, frameRate: number): undefined {
		const targetFrame = Math.round((frame / frameRate) * this.asset.frameRate);

		const isEmpty = !this.packetSink;
		const isCurrentFrame = targetFrame === this.currentFrame;
		const isCached = this.cache.has(targetFrame) && isCurrentFrame;
		const isIdle = this.mode === 'idle' && isCurrentFrame;
		const errored = this.errored;

		if (isEmpty || isCurrentFrame || isCached || isIdle || errored) {
			return;
		}

		const previousFrame = this.currentFrame;
		const consecutive = performance.now() - this.lastSeekAt < SCRUB_EVENT_WINDOW_MS;
		this.lastSeekAt = performance.now();

		this.currentFrame = targetFrame;
		this.isDirty = true;

		this.touch();

		// A run of large jumps is a drag, not a playback step. Walking each GOP to the
		// exact frame costs more than the gap between pointer events, so every walk gets
		// cancelled by the next one and nothing ever paints.
		const jumped = Math.abs(targetFrame - previousFrame) > FORWARD_BIAS_FRAMES;

		if (consecutive && jumped && this.scrubTo(targetFrame)) {
			return;
		}

		this.exactSeekTo(targetFrame, previousFrame);
	}

	/**
	 * Paints the keyframe covering `targetFrame` rather than the frame itself: one packet,
	 * no walk through the GOP. Returns false when the keyframe index cannot place the
	 * target yet, leaving the caller to fall back to an exact seek.
	 */
	private scrubTo(targetFrame: number): boolean {
		const keyTimestamp = this.keyframes?.floor(this.framesToSeconds(targetFrame)) ?? null;

		if (keyTimestamp === null) {
			return false;
		}

		const keyFrame = this.secondsToFrames(keyTimestamp);
		this.scheduleSettle();

		// Supersedes any fill still running for a position we have already left.
		const generation = ++this.seekGeneration;

		// Consecutive positions inside one GOP resolve to a keyframe we already hold.
		if (this.cache.has(keyFrame)) {
			this.displayFrame = keyFrame;
			return true;
		}

		this.pendingScrub.add(keyFrame);

		this.seekLock = this.seekLock
			.then(() => this.decodeKeyframe(keyTimestamp, generation))
			.catch(() => { });

		return true;
	}

	private async decodeKeyframe(keyTimestamp: number, generation: number): Promise<void> {
		if (generation !== this.seekGeneration) return;

		const keyPacket = await this.packetSink?.getKeyPacket(keyTimestamp);
		if (!keyPacket || generation !== this.seekGeneration) return;

		// Seed the iterator here as well, so the settle pass continues forward from this
		// keyframe instead of reseeding the decoder a second time.
		await this.iterator?.return();
		const iterator = this.packetSink?.packets(keyPacket) ?? null;
		this.iterator = iterator;
		if (!iterator) return;

		this.queue.reseed();

		const { value: packet } = await iterator.next();
		if (packet) {
			await this.queue.decode(packet);
		}
	}

	private scheduleSettle() {
		if (this.settleTimer !== null) {
			clearTimeout(this.settleTimer);
		}

		this.settleTimer = setTimeout(() => {
			this.settleTimer = null;
			if (this.mode !== 'alive' || this.errored) return;
			this.exactSeekTo(this.currentFrame, this.currentFrame);
		}, SCRUB_SETTLE_MS);
	}

	private exactSeekTo(targetFrame: number, previousFrame: number) {
		this.displayFrame = targetFrame;
		this.pendingScrub.clear();

		const forward = this.isBlockedFrame(targetFrame)
			? targetFrame >= previousFrame
			: true;

		const generation = ++this.seekGeneration;

		const [left, right] = this.computeWindow(targetFrame, forward);
		this.cache.leftFrameIndex = left;
		this.cache.rightFrameIndex = right;

		let seed = targetFrame;
		let run: Promise<void>
		if (forward) {
			while (this.isBlockedFrame(seed) && seed <= this.cache.rightFrameIndex) {
				seed++;
			}

			run = this.seekLock.then(() => this.fillCache([seed, this.cache.rightFrameIndex], generation));
		} else {
			while (this.cache.has(seed) && seed >= this.cache.leftFrameIndex) {
				seed--;
			}

			// TODO: Find a better solution for DRAIN_FRAMES
			run = this.seekLock.then(() => this.fillCache([this.cache.leftFrameIndex, seed + DRAIN_FRAMES], generation));
		}

		// Run after the previous seek finishes — never concurrently.
		this.seekLock = run.catch(() => { });
	}

	private framesToSeconds(frames: number) {
		return Math.max(this.firstPacketTimestamp, (frames / this.asset.frameRate) + this.firstPacketTimestamp);
	}

	private secondsToFrames(seconds: number) {
		return Math.max(0, Math.round((seconds - this.firstPacketTimestamp) * this.asset.frameRate));
	}

	private isBlockedFrame(frame: number) {
		if (this.cache.has(frame) || this.cache.isScaling(frame)) return true;

		for (const micros of this.queue.inFlight) {
			if (this.secondsToFrames(micros / 1e6) === frame) {
				return true;
			}
		}

		return false;
	}

	private computeWindow(targetFrame: number, forward: boolean): [number, number] {
		const span = this.cache.config.count - 2;

		if (this.lastFrameIndex <= span) {
			return [0, this.lastFrameIndex];
		}

		const ahead = Math.round((span * 2) / 3);
		const behind = span - ahead;

		let left = targetFrame - (forward ? behind : ahead);
		let right = targetFrame + (forward ? ahead : behind);

		if (left < 0) {
			right -= left;
			left = 0;
		}
		if (right > this.lastFrameIndex) {
			left -= right - this.lastFrameIndex;
			right = this.lastFrameIndex;
		}

		return [Math.max(0, left), Math.min(this.lastFrameIndex, right)];
	}

	private async fillCache(range: [number, number], generation: number): Promise<void> {
		if (generation !== this.seekGeneration || Math.abs(range[1] - range[0]) <= 3) return;
		// Note: only decode for three or more frames at a time to avoid unnecessary reseeding

		const fromSecs = this.framesToSeconds(range[0]);
		const untilSecs = this.framesToSeconds(range[1]);
		const cursor = this.queue.lastSubmitted;
		const live = !!(this.iterator && this.queue.isAlive && cursor);

		// Where the decoder is has to be read in decode order. With B-frames a stream
		// sends a frame well past the ones still to come (HEVC from TikTok runs 16
		// ahead), so a cursor timestamp past the range does not mean the range is behind it.
		let reuse = false;
		if (live) {
			const from = await this.packetSink?.getPacket(fromSecs + 0.5 / this.asset.frameRate, { metadataOnly: true });
			reuse = from && from.sequenceNumber >= 0 && cursor!.sequenceNumber >= 0
				? from.sequenceNumber > cursor!.sequenceNumber
				: cursor!.timestamp < untilSecs;
		}
		let keyTimestamp = this.keyframes?.floor(fromSecs) ?? null;

		// If the cursor lags far behind the range start, skip forward to the nearest
		// keyframe rather than decoding through the whole gap.
		const biasSecs = FORWARD_BIAS_FRAMES / this.asset.frameRate;
		if (reuse && cursor!.timestamp < fromSecs - biasSecs) {
			keyTimestamp ??= (await this.packetSink?.getKeyPacket(fromSecs))?.timestamp ?? null;
			if (keyTimestamp !== null && keyTimestamp - cursor!.timestamp > biasSecs) {
				reuse = false;
			}
		}

		// A decoder handed a keyframe out of its stream's order has to be reset first.
		// HEVC decoders fail on it ("Decoding error") and close, where H.264 ones cope.
		if (!reuse) {
			const keyPacket = (await this.packetSink?.getKeyPacket(keyTimestamp ?? fromSecs)) ?? null;
			if (!keyPacket) return;
			await this.iterator?.return();
			this.iterator = this.packetSink?.packets(keyPacket) ?? null;
			this.queue.reseed();
		}

		if (generation !== this.seekGeneration || !this.iterator) return;

		while (true) {
			const { value: packet, done } = await this.iterator.next();
			if (done || !packet) break;

			await this.queue.decode(packet);

			while (this.cache.scalingCount >= MAX_SCALING_FRAMES && generation === this.seekGeneration) {
				await this.cache.nextScaled();
			}

			if (generation !== this.seekGeneration || packet.timestamp >= untilSecs) break;
		}
	}

	public toBitmap() {
		if (this.isDirty && this.displayFrame >= 0) {

			// A machine too slow to decode up to the playhead in time plays the newest
			// frame it has from the last second, rather than holding one frame until
			// it catches up.
			const nearest = this.cache.findNearest(this.displayFrame, DISPLAY_TOLERANCE_FRAMES)
				?? this.cache.findLatest(this.displayFrame, this.displayFrame - Math.ceil(this.asset.frameRate));
			const tile = nearest === undefined ? undefined : this.cache.findTile(nearest);
			const ctx = this.ctx;

			if (tile && (this.canvas.width !== tile.width || this.canvas.height !== tile.height)) {
				this.canvas.width = tile.width;
				this.canvas.height = tile.height;
				this.ctx.imageSmoothingEnabled = false;
			}

			if (tile) {
				ctx.drawImage(
					tile.image,
					tile.x,
					tile.y,
					tile.width,
					tile.height,
					0,
					0,
					tile.width,
					tile.height,
				);
				this.shownFrame = nearest!;
				this.isDirty = false;
			}
		}

		if (this.canvas.width === 0 || this.canvas.height === 0) {
			return null;
		}

		return this.canvas;
	}

	/** A neighbour is null while it isn't cached, as when scrubbing shows only keyframes. */
	public motionFrames(): MotionFrames | null {
		const shown = this.shownFrame;
		if (shown < 0) return null;
		const neighbour = (frame: number | undefined): NeighbourFrame | null => {
			const tile = frame === undefined ? undefined : this.cache.findTile(frame);
			return tile ? { ...tile, frame: frame! } : null;
		};
		const next = [shown + 1, shown + 2].find((frame) => this.cache.has(frame));
		return { frame: shown, previous: neighbour(this.cache.findLatest(shown - 1, shown - 2)), next: neighbour(next) };
	}

	private touch() {
		this.mode = 'alive';
		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
		}
		this.idleTimer = setTimeout(() => this.idle(), IDLE_TIMEOUT_MS);
	}

	public idle() {
		if (this.mode !== 'alive') return;
		this.mode = 'idle';

		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}

		if (this.settleTimer !== null) {
			clearTimeout(this.settleTimer);
			this.settleTimer = null;
		}

		this.pendingScrub.clear();
		this.cache.dispose();
		this.queue.dispose();
		this.iterator?.return();
		this.iterator = null;
	}

	public dispose() {
		if (this.mode === 'discarded') return;
		this.mode = 'discarded';

		if (this.idleTimer !== null) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}

		if (this.settleTimer !== null) {
			clearTimeout(this.settleTimer);
			this.settleTimer = null;
		}

		this.pendingScrub.clear();
		this.cache.dispose();
		this.queue.dispose();
		this.iterator?.return();
		this.iterator = null;

		// Release the display canvas backing store.
		this.canvas.width = 0;
		this.canvas.height = 0;
	}
}

class VideoDecoderQueue {
	private config: VideoDecoderConfig | null = null;
	private decoder: VideoDecoder | null = null;
	private resolver: ReturnType<typeof Promise.withResolvers> | null = null;
	private callback: (frame: VideoFrame) => void;
	public lastSubmitted: EncodedPacket | null = null;
	public readonly inFlight = new Set<number>();

	public constructor(callback: (frame: VideoFrame) => void) {
		this.callback = callback;
	}

	public get isAlive() {
		return this.decoder?.state === 'configured';
	}

	/** Synchronously discards in-flight work and re-arms the decoder for a fresh keyframe. */
	public reseed() {
		if (!this.decoder) return;
		this.decoder.reset();
		assert(this.config, 'Decoder config not available');
		this.decoder.configure(this.config);
		this.resolver?.resolve(null);
		this.resolver = null;
		this.lastSubmitted = null;
		this.inFlight.clear();
	}

	private handleOutput(frame: VideoFrame) {
		this.resolver?.resolve(null);
		this.inFlight.delete(frame.timestamp);

		for (const micros of this.inFlight) {
			if (micros < frame.timestamp) {
				this.inFlight.delete(micros);
			}
		}

		this.callback(frame);
		frame.close();
	}

	private handleDequeue() {
		this.resolver?.resolve(null);
		this.resolver = null;
	};

	private handleError(e?: DOMException) {
		console.error(e?.message);
		this.dispose();
	}

	public async init(track: InputVideoTrack) {
		this.config = await track.getDecoderConfig();
		assert(this.config, 'Failed to get decoder config from track');
		const support = await VideoDecoder.isConfigSupported(this.config);
		assert(support.supported, 'Decoder config not supported');
	}

	private ensureDecoder(packet: EncodedPacket) {
		if (this.decoder || packet.type === 'delta') return;

		assert(this.config, 'Decoder config not available');

		this.decoder = new VideoDecoder({
			error: this.handleError.bind(this),
			output: this.handleOutput.bind(this),
		});

		this.decoder.addEventListener('dequeue', this.handleDequeue.bind(this));
		this.decoder.configure(this.config);
	}

	public async decode(packet: EncodedPacket) {
		this.ensureDecoder(packet);

		if (this.decoder?.state !== 'configured') {
			this.lastSubmitted = null;
			this.resolver?.resolve(null);
			this.resolver = null;
			this.inFlight.clear();
			return;
		}

		this.decoder.decode(packet.toEncodedVideoChunk());
		this.lastSubmitted = packet;
		this.inFlight.add(packet.microsecondTimestamp);

		// Wait for the queue itself to drain, not for one event: an output and a
		// dequeue both wake this, and letting each through fed the decoder two
		// packets for every one it took. Behind on a slow machine, the queue then
		// grew without end and the decoder never caught up with the playhead.
		while (this.decoder?.state === 'configured' && this.decoder.decodeQueueSize > 2) {
			this.resolver = Promise.withResolvers();
			await this.resolver.promise;
		}
	}

	public dispose() {
		try {
			this.decoder?.close();
		} catch { /* ignore */ }
		this.resolver?.resolve(null);
		this.decoder = null;
		this.lastSubmitted = null;
		this.resolver = null;
		this.inFlight.clear();
	}
}

/** Full resolution, for export. */
export class VideoExporter {
	public errored = false;
	public asset: VideoAsset;
	public initialized: Promise<void>;

	private input: Input | null = null;
	private canvasSink: CanvasSink | null = null;
	private iterator: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
	private currentCanvas: WrappedCanvas | null = null;
	private previousCanvas: WrappedCanvas | null = null;
	private nextCanvas: WrappedCanvas | null = null;
	private firstTimestamp: number = 0;

	public constructor(asset: VideoAsset) {
		this.asset = asset;
		this.initialized = this.initialize();
	}

	private async initialize() {
		try {
			const blob = await getAssetFile(this.asset);
			this.input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
			const track = await this.input.getPrimaryVideoTrack();
			assert(track, 'Video track not found');
			// See VideoBuffer.initialize: clamp so an edit-list head trim (negative first
			// timestamp) doesn't offset every exported frame relative to the audio.
			this.firstTimestamp = Math.max(0, await track.getFirstTimestamp() ?? 0);
			// Motion blur holds the frames either side of the one drawn, so they mustn't be reused under it.
			this.canvasSink = new CanvasSink(track, { poolSize: 4 });
		} catch (e) {
			console.error('Error initializing video exporter', e);
			this.errored = true;
		}
	}

	public async seekTo(frame: number, frameRate: number): Promise<void> {
		await this.initialized;

		if (this.errored || !this.canvasSink) return;

		const targetFrame = Math.round((frame / frameRate) * this.asset.frameRate);
		const lastFrame = this.currentCanvas
			? this.secondsToFrames(this.currentCanvas.timestamp)
			: -1;

		if (targetFrame === lastFrame) return;

		if (!this.iterator || targetFrame < lastFrame) {
			// A frame early, so the first one drawn has its previous frame for motion blur.
			this.iterator = this.canvasSink?.canvases(this.framesToSeconds(Math.max(0, targetFrame - 1))) ?? null;
			this.currentCanvas = null;
			this.previousCanvas = null;
			this.nextCanvas = null;
		}
		const iterator = this.iterator;
		if (!iterator) return;
		const read = async () => {
			const { value, done } = await iterator.next();
			return done || !value ? null : value;
		};

		while (true) {
			const value = this.nextCanvas ?? (await read());
			this.nextCanvas = null;
			if (!value) break;

			this.previousCanvas = this.currentCanvas;
			this.currentCanvas = value;

			if (this.secondsToFrames(value.timestamp) >= targetFrame) {
				// One ahead, so motion blur sees where things go next.
				this.nextCanvas = await read();
				break;
			}
		}
	}

	private framesToSeconds(frames: number) {
		return Math.max(this.firstTimestamp, (frames / this.asset.frameRate) + this.firstTimestamp);
	}

	private secondsToFrames(seconds: number) {
		return Math.max(0, Math.round((seconds - this.firstTimestamp) * this.asset.frameRate));
	}

	public toBitmap(): HTMLCanvasElement | OffscreenCanvas | null {
		if (!this.currentCanvas) {
			return null;
		}

		return this.currentCanvas.canvas;
	}

	public motionFrames(): MotionFrames | null {
		const current = this.currentCanvas;
		if (!current) return null;
		const frame = this.secondsToFrames(current.timestamp);
		const neighbour = (wrapped: WrappedCanvas | null, before: boolean): NeighbourFrame | null => {
			if (!wrapped) return null;
			const at = this.secondsToFrames(wrapped.timestamp);
			if (before ? at >= frame : at <= frame) return null;
			const { canvas } = wrapped;
			return { image: canvas, x: 0, y: 0, width: canvas.width, height: canvas.height, frame: at };
		};
		return { frame, previous: neighbour(this.previousCanvas, true), next: neighbour(this.nextCanvas, false) };
	}

	public idle(): void { }

	public dispose(): void {
		this.iterator?.return();
		this.iterator = null;
		this.input?.dispose();
	}
}

/** A demuxed buffer for playing a file, an exact-seeking reader for encoding, or a frames directory; nothing downstream of `resolveVideoDecoder` asks which. */
export type VideoDecoderInstance = VideoBuffer | VideoExporter | SequenceDecoder;

const videoTrackCache = new Map<string, Promise<InputVideoTrack | null>>();

export function clearVideoTrackCache() {
	videoTrackCache.clear();
}

export function getVideoTrack(source: VideoAsset) {
	let promise = videoTrackCache.get(source.id);
	if (promise) {
		return promise;
	}

	promise = (async () => {
		try {
			const blob = await getAssetFile(source);
			const input = new Input({
				formats: ALL_FORMATS,
				source: new BlobSource(blob)
			});
			return await input.getPrimaryVideoTrack();
		} catch {
			videoTrackCache.delete(source.id);
			return null;
		}
	})();

	videoTrackCache.set(source.id, promise);
	return promise;
}

/** A sequence's rate is pushed on every call rather than fixed at construction, so playing it slower isn't a rebuild. */
export function resolveVideoDecoder(world: World, entity: Entity): VideoDecoderInstance | null {
	const assetId = entity.get(AssetId)?.value;
	if (!assetId) return null;

	// Only a live preview keeps frames around it; an export reads each frame
	// once, in order, and a cache would be a window it never looks back into.
	const hasCache = world.get(Mode)?.value === 'realtime';
	const quality = getPreviewScale(world);

	// The id is the only thing that can go stale: a library edit assigns onto
	// the asset in place, so the object a live decoder holds is the library's.
	const existing = entity.get(VideoDecoderHandle);
	if (existing && existing.asset.id === assetId) {
		if (existing instanceof SequenceDecoder) {
			existing.hasCache = hasCache;
			existing.frameRate = getSequenceFrameRate(entity, existing.asset);
		} else if (existing instanceof VideoBuffer && hasCache) {
			// Not on a one-off offline draw (a snapshot): it would drop every
			// cached frame only for the preview to decode them again.
			existing.setQuality(quality);
		}
		return existing;
	}

	existing?.dispose();

	const asset = getAsset(world, assetId);
	if (!asset) return null;

	let decoder: VideoDecoderInstance;
	if (asset.type === 'SEQUENCE') {
		decoder = new SequenceDecoder(asset, hasCache);
		decoder.frameRate = getSequenceFrameRate(entity, asset);
	} else if (asset.type === 'VIDEO') {
		decoder = hasCache ? new VideoBuffer(asset, quality) : new VideoExporter(asset);
	} else {
		return null;
	}

	entity.add(VideoDecoderHandle);
	entity.set(VideoDecoderHandle, decoder);
	return decoder;
}
