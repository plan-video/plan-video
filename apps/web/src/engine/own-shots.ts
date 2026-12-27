/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The two moments of the person's own video that the tiles in Effects, Transitions and Animate are drawn on.

import { createEffect, createSignal, onCleanup } from 'solid-js';
import { ALL_FORMATS, BlobSource, CanvasSink, EncodedPacketSink, Input } from 'mediabunny';
import { FrameRate, findGeometryAsset, getActiveEntity, getAssetFile, getEntityTree, getSourceWindow, isScene } from '@plan.video/runtime';
import { useWorld } from '@plan.video/koota-solid';

import { pickLooks, seamOf, type Look } from '@/lib/shot-looks';

import { autoZoomTarget } from './auto-zoom';
import { useSettled } from './hooks';
import { layoutParts } from './stream-layout';
import { clipAtPlayhead } from './transitions';

import type { ImageAsset, VideoAsset } from '@plan.video/assets';
import type { Entity, World } from 'koota';

type Area = { x: number; y: number; width: number; height: number };
/** `area` is the part of the picture worth showing. */
export type Shot = { picture: CanvasImageSource; area: Area };
/** `next` is the moment least like `first`, so a transition between them reads. */
type Pair = { first: Shot; next: Shot };
/** `face` and `game` are the parts of a split screen: the video's own when it is in one, else a sample's. */
export type Shots = Pair & { face: Shot; game: Shot };

const LOOKED_AT = 9;
/** Of the shorter side: a tile's, on a sharp screen. */
const SHOT_SIZE = 720;
const LOOK_WIDTH = 32;

const sizeOf = (picture: CanvasImageSource) => [(picture as ImageBitmap).width, (picture as ImageBitmap).height] as const;

function lookAt(picture: CanvasImageSource, { x, y, width, height }: Area): Look {
	const canvas = new OffscreenCanvas(LOOK_WIDTH, Math.max(1, Math.round((LOOK_WIDTH * height) / width)));
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(picture, x, y, width, height, 0, 0, canvas.width, canvas.height);
	const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	return { width: canvas.width, height: canvas.height, light: Float32Array.from({ length: data.length / 4 }, (_, i) => 0.3 * data[i * 4]! + 0.59 * data[i * 4 + 1]! + 0.11 * data[i * 4 + 2]!) };
}

async function videoShots(asset: VideoAsset, from: number, to: number): Promise<Pair | null> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(await getAssetFile(asset)) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) return null;
		const scale = Math.min(1, SHOT_SIZE / Math.min(track.displayWidth, track.displayHeight));
		const width = Math.round(track.displayWidth * scale);
		const height = Math.round(track.displayHeight * scale);
		const sink = new CanvasSink(track, { width, height, fit: 'fill' });
		const packets = new EncodedPacketSink(track);
		const start = await track.getFirstTimestamp();

		const times = Array.from({ length: LOOKED_AT }, (_, i) => start + from + ((to - from) * i) / LOOKED_AT);
		// A keyframe is one picture to decode; the frame asked for can be hundreds.
		const keys = new Set<number>();
		for (const time of times) {
			const key = (await packets.getKeyPacket(time, { metadataOnly: true }))?.timestamp ?? start;
			if (key >= start + from - 1) keys.add(key);
		}
		// Few keyframes means a short stretch, quick to decode through.
		const all: CanvasImageSource[] = [];
		for await (const wrapped of sink.canvasesAtTimestamps(keys.size < LOOKED_AT / 2 ? times : [...keys])) {
			if (wrapped) all.push(wrapped.canvas);
		}
		if (!all.length) return null;

		const seam = Math.round(seamOf(all.map((picture) => lookAt(picture, { x: 0, y: 0, width, height }))) * height);
		const area = { x: 0, y: seam, width, height: height - seam };
		const [first, next] = pickLooks(all.map((picture) => lookAt(picture, area)));
		return { first: { picture: all[first]!, area }, next: { picture: all[next]!, area } };
	} finally {
		input.dispose();
	}
}

async function pictureShot(file: Blob, area?: Area): Promise<Shot> {
	const whole = await createImageBitmap(file);
	const scale = Math.min(1, SHOT_SIZE / Math.min(whole.width, whole.height));
	const picture = await createImageBitmap(whole, { resizeWidth: Math.round(whole.width * scale), resizeHeight: Math.round(whole.height * scale), resizeQuality: 'high' });
	whole.close();
	const of = area ?? { x: 0, y: 0, width: 1, height: 1 };
	return { picture, area: { x: of.x * picture.width, y: of.y * picture.height, width: of.width * picture.width, height: of.height * picture.height } };
}

/** The gameplay in the sample clip, clear of its counters. */
const SAMPLE_AREA = { x: 0, y: 0.36, width: 1, height: 0.56 };

let sample: Promise<Pair> | undefined;
const sampleShots = () => (sample ??= Promise.all(['/site/stream.webp', '/site/stream-clip.webp'].map(async (url) => pictureShot(await (await fetch(url)).blob(), SAMPLE_AREA)))
	.then(([first, next]) => ({ first: first!, next: next! })));

const FACE_AREA = { x: 0.1, y: 0, width: 0.8, height: 0.84 };
const GAME_AREA = { x: 0, y: 0.16, width: 1, height: 0.7 };

let sampleParts: Promise<{ face: Shot; game: Shot }> | undefined;
const standIns = () => (sampleParts ??= Promise.all(([['/site/layout-cam.webp', FACE_AREA], ['/site/layout-game.webp', GAME_AREA]] as const).map(async ([url, area]) => pictureShot(await (await fetch(url)).blob(), area)))
	.then(([face, game]) => ({ face: face!, game: game! })));

type Found = { clip: Entity; asset: ImageAsset | VideoAsset };

const KEPT = 6;
const made = new Map<string, Promise<Pair | null>>();

function shotsOf(world: World, { clip, asset }: Found): Promise<Pair | null> {
	const kept = made.get(asset.id);
	if (kept) return kept;
	const load = async () => {
		if (asset.type === 'IMAGE') return { first: await pictureShot(await getAssetFile(asset)), next: (await sampleShots()).next };
		const fps = world.get(FrameRate)?.value || 30;
		const window = getSourceWindow(clip);
		return videoShots(asset, window.in / fps, window.out / fps);
	};
	const shots = load().catch(() => null);
	made.set(asset.id, shots);
	if (made.size > KEPT) made.delete(made.keys().next().value!);
	return shots;
}

function pictureIn(world: World, clip: Entity | null): Found | null {
	if (!clip?.isAlive()) return null;
	for (const node of getEntityTree(world, clip)) {
		const asset = findGeometryAsset(world, node);
		if (asset?.type === 'VIDEO' || asset?.type === 'IMAGE') return { clip: node, asset: asset as ImageAsset | VideoAsset };
	}
	return null;
}

/** Of the clip an effect would go on, or of a sample while the project has none. Null until they're ready. */
export function useOwnShots(): () => Shots | null {
	const world = useWorld();
	let last: Found | null = null;
	const found = useSettled(
		() => {
			const scene = getActiveEntity(world);
			last = pictureIn(world, autoZoomTarget(world)) ?? pictureIn(world, clipAtPlayhead(world)) ?? pictureIn(world, last?.clip ?? (scene && isScene(scene) ? scene : null));
			return last;
		},
		(a, b) => a?.asset.id === b?.asset.id,
	);

	/** Where the face and the game are in the video itself. */
	const crops = useSettled(
		() => {
			const parts = layoutParts(world);
			return parts && findGeometryAsset(world, parts.face.clip)?.id === found()?.asset.id ? { face: parts.face.crop, game: parts.game.crop } : null;
		},
		(a, b) => JSON.stringify(a) === JSON.stringify(b),
	);

	const [shots, setShots] = createSignal<Shots | null>(null);
	createEffect(() => {
		const of = found();
		const own = crops();
		let gone = false;
		onCleanup(() => (gone = true));
		void (async () => {
			const mine = of && (await shotsOf(world, of));
			const pair = mine ?? (await sampleShots().catch(() => null));
			if (gone || !pair) return;
			const cut = ({ x, y, width, height }: Area): Shot => {
				const { picture } = pair.first;
				const [w, h] = sizeOf(picture);
				return { picture, area: { x: x * w, y: y * h, width: width * w, height: height * h } };
			};
			const parts = mine && own ? { face: cut(own.face), game: cut(own.game) } : await standIns().catch(() => ({ face: pair.first, game: pair.next }));
			if (!gone) setShots({ ...pair, ...parts });
		})();
	});
	return shots;
}
