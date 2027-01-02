/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reads what Valorant's screen says out of a video's frames. On the page it held the main thread for seconds a clip.

import { ALL_FORMATS, BlobSource, Input, VideoSampleSink, type InputVideoTrack } from 'mediabunny';

import { placeKills, placeLength, prepareArt, scanLength, watchFeed, whoAmI, type FrameSource, type KillArt, type Rgba, type Sighting, type Watched } from '@/lib/kill-read';
import { prepareVoiceArt, readTalks, VOICE_RATE, VOICE_STRIP, VOICE_WIDTH, type VoiceRead } from '@/lib/voice-read';

import { WATCH_SHARE, type ClipsKill, type ScanAnswer, type ScanClip, type ScanRequest } from './scan-protocol';

/** The killfeed is in the frame's top right: a square across, under half way down. */
const FEED_HEIGHT = 0.45;
/** Valorant's interface is laid out for a 1080 tall screen. */
const BASE_HEIGHT = 1080;

const answer = (message: ScanAnswer) => self.postMessage(message);

/** At most one a percent: the page only draws with it. */
function progress() {
	let told = 0;
	return (share: number) => {
		if (share < told + 0.01 && share < 1) return;
		told = share;
		answer({ progress: share });
	};
}

type Box = { x: number; y: number; width: number; height: number };

async function openVideo(file: Blob): Promise<{ track: InputVideoTrack; dispose(): void } | null> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (track && (await track.canDecode())) return { track, dispose: () => input.dispose() };
	} catch (error) {
		input.dispose();
		throw error;
	}
	input.dispose();
	return null;
}

/** Part of the video's frames at `times`, as pixels `width` by `height`. `only` leaves the rest of them blank, and is read much faster. */
async function* framesOf(track: InputVideoTrack, times: number[], from: Box, width: number, height: number, only?: Box): AsyncGenerator<{ time: number; frame: Rgba } | null> {
	const part = only ?? { x: 0, y: 0, width, height };
	// Left to guess, Chrome moves a canvas that's read a lot off the graphics card, where drawing video on it is slow.
	const ctx = new OffscreenCanvas(part.width, part.height).getContext('2d', { alpha: false, willReadFrequently: false })!;
	const across = from.width / width;
	const down = from.height / height;
	ctx.imageSmoothingQuality = across > 1 ? 'high' : 'low';
	const whole = only && new Uint8ClampedArray(width * height * 4);
	for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
		if (!sample) {
			yield null;
			continue;
		}
		const time = sample.timestamp;
		sample.draw(ctx, from.x + part.x * across, from.y + part.y * down, part.width * across, part.height * down, 0, 0, part.width, part.height);
		sample.close();
		const { data } = ctx.getImageData(0, 0, part.width, part.height);
		if (whole) for (let row = 0; row < part.height; row++) whole.set(data.subarray(row * part.width * 4, (row + 1) * part.width * 4), ((part.y + row) * width + part.x) * 4);
		yield { time, frame: { data: whole ?? data, width, height } };
	}
}

type Reader = FrameSource & { only?: Box; size: { width: number; height: number }; dispose(): void };

async function openFeed(file: Blob): Promise<Reader | null> {
	const video = await openVideo(file);
	if (!video) return null;
	const { track, dispose } = video;
	const { displayWidth: width, displayHeight: height } = track;
	const side = Math.min(width, height);
	const crop = { x: width - side, y: 0, width: side, height: Math.round(FEED_HEIGHT * height) };
	// Bigger than 1080 tall is read at 1080, where the thresholds are set; smaller as it is.
	const scale = Math.min(1, BASE_HEIGHT / height);
	const size = { width: Math.round(crop.width * scale), height: Math.round(crop.height * scale) };
	const [stats, duration] = await Promise.all([track.computePacketStats(100).catch(() => null), track.computeDuration()]);
	const reader: Reader = {
		unit: (height * scale) / BASE_HEIGHT,
		frameRate: stats?.averagePacketRate || 60,
		duration,
		size,
		dispose,
		frames: (times) => framesOf(track, times, crop, size.width, size.height, reader.only),
	};
	return reader;
}

/** All `placeKills` looks at: the slots the entries came into, and a little over three times their height either side. */
function slotsOf({ sightings }: Watched, { width, height }: Reader['size']): Box | undefined {
	if (!sightings.length) return undefined;
	const rows = sightings.map((sighting) => sighting.row);
	const tall = Math.max(...rows.map((row) => row.bottom - row.top));
	const x = Math.max(0, Math.floor(Math.min(...rows.map((row) => row.notch)) - 3.2 * tall));
	const y = Math.max(0, Math.floor(Math.min(...rows.map((row) => row.top)) - 2));
	const right = Math.min(width, Math.ceil(Math.max(...rows.map((row) => row.notch)) + 3.2 * tall));
	const bottom = Math.min(height, Math.ceil(Math.max(...rows.map((row) => row.bottom)) + 2));
	return { x, y, width: right - x, height: bottom - y };
}

async function killsOf(clips: ScanClip[], art: KillArt): Promise<ClipsKill[]> {
	const prepared = prepareArt(art);
	const tell = progress();
	const readers: (Reader | null)[] = [];
	for (const clip of clips) readers.push(await openFeed(clip.file));
	const total = clips.reduce((sum, clip, index) => sum + (readers[index] ? scanLength(readers[index], clip.from, clip.to) : 0), 0);
	let done = 0;
	const watched: (Watched | null)[] = [];
	for (const [index, clip] of clips.entries()) {
		const reader = readers[index];
		watched.push(reader ? await watchFeed(reader, clip.from, clip.to, prepared, () => tell((++done / total) * WATCH_SHARE)) : null);
	}

	// Clips cut from one video show one player, who a short clip on its own may show too few entries to tell.
	const sightings = new Map<string, Sighting[]>();
	clips.forEach((clip, index) => sightings.set(clip.asset, [...(sightings.get(clip.asset) ?? []), ...(watched[index]?.sightings ?? [])]));
	const me = clips.map((clip) => whoAmI(sightings.get(clip.asset)!));
	const placing = clips.reduce((sum, _, index) => sum + (readers[index] && watched[index] ? placeLength(readers[index], watched[index], me[index]) : 0), 0);
	let placed = 0;
	const kills: ClipsKill[] = [];
	for (const clip of clips.keys()) {
		const reader = readers[clip];
		const seen = watched[clip];
		if (!reader || !seen) continue;
		reader.only = slotsOf(seen, reader.size);
		for (const kill of await placeKills(reader, seen, me[clip], () => tell(WATCH_SHARE + (++placed / placing) * (1 - WATCH_SHARE)))) kills.push({ clip, kill });
	}
	for (const reader of readers) reader?.dispose();
	return kills;
}

async function talksOf({ file, from, to }: ScanClip, art: { name: string; picture: Rgba }[]): Promise<VoiceRead> {
	const nothing: VoiceRead = { talks: [], me: null };
	const video = await openVideo(file);
	if (!video) return nothing;
	const unit = video.track.displayHeight / BASE_HEIGHT;
	const crop = { x: Math.round(VOICE_STRIP.x * unit), y: Math.round(VOICE_STRIP.y * unit), width: Math.round(VOICE_WIDTH * unit), height: Math.round(VOICE_STRIP.height * unit) };
	if (crop.x + crop.width > video.track.displayWidth) return nothing;
	const times = Array.from({ length: Math.max(0, Math.floor((to - from) * VOICE_RATE)) }, (_, index) => from + index / VOICE_RATE);
	const tell = progress();
	const strips = async function* () {
		let done = 0;
		for await (const read of framesOf(video.track, times, crop, VOICE_WIDTH, VOICE_STRIP.height)) {
			const time = times[done++]!;
			tell(done / times.length);
			if (read) yield { time, frame: read.frame };
		}
	};
	const read = await readTalks(strips(), prepareVoiceArt(art));
	video.dispose();
	return read;
}

self.onmessage = async ({ data }: MessageEvent<ScanRequest>) => {
	try {
		answer({ result: data.kind === 'kills' ? await killsOf(data.clips, data.art) : await talksOf(data.clip, data.art) });
	} catch (error) {
		answer({ error: (error as Error).message });
	}
};
