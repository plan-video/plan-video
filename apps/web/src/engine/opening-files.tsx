/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What a ready-made opening brings to the timeline beside its movement: its sounds, and for Rewind the video played backwards.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { Audio, authoredElement, renderAuthored } from '@plan.video/reconciler';
import { Computed, FrameRate, findGeometryAsset, getAssetFile, getEntityChildren, getEntityTree, getSourceFrameAt } from '@plan.video/runtime';

import { t } from '@/lib/i18n';
import { isSiteSound, soundFx, soundFxFile } from '@/lib/sound-fx';

import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { footageIn, REWIND_NAME, type Footage } from './footage';
import { keptAsset } from './generated-asset';
import { named } from './hook';
import { keptFrames } from './moving-asset';
import { authoredTime, editTime } from './timing';

import type { AssetLibrary, VideoAsset } from '@plan.video/assets';
import type { AuthoredTree } from '@plan.video/reconciler';
import type { Entity, World } from 'koota';
import type { Opening, OpeningSound } from './openings';

export const OPENING_SOUND = 'Opening sound';
const FADE = 0.25;
/** An image sequence plays thirty a second. */
const REWIND_FPS = 30;
const REWIND_SIDE = 1080;

/** `frames` are image sequences of the footage backwards, by the file each was made from. */
export type OpeningFiles = { sounds: Map<string, string>; frames: Map<string, string> };

const fpsOf = (world: World) => world.get(FrameRate)?.value ?? 30;
const seconds = (value: number) => Math.round(value * 1000) / 1000;

const rowsOf = (world: World): Entity[] => {
	const scene = sceneOf(world);
	return scene ? getEntityChildren(world, scene) : [];
};

export const openingSounds = ({ sounds, freeSounds }: Opening): OpeningSound[] =>
	sounds.every(({ id }) => isSiteSound(id)) ? sounds : freeSounds;

export const isOpeningLayer = (entity: Entity) => named(entity, OPENING_SOUND) || named(entity, REWIND_NAME);

const rewound = (world: World) => rowsOf(world).filter((row) => named(row, REWIND_NAME));

async function framesAt(asset: VideoAsset, times: number[]): Promise<File[] | null> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(await getAssetFile(asset)) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) return null;
		const scale = Math.min(1, REWIND_SIDE / Math.min(track.displayWidth, track.displayHeight));
		const sink = new CanvasSink(track, { width: Math.round(track.displayWidth * scale), height: Math.round(track.displayHeight * scale), fit: 'fill' });
		const first = await track.getFirstTimestamp();
		const order = times.map((time, index) => ({ time: first + time, index })).sort((a, b) => a.time - b.time);
		const files: File[] = [];
		let at = 0;
		for await (const wrapped of sink.canvasesAtTimestamps(order.map(({ time }) => time))) {
			const { index } = order[at++]!;
			if (!wrapped) return null;
			const canvas = new OffscreenCanvas(wrapped.canvas.width, wrapped.canvas.height);
			canvas.getContext('2d')!.drawImage(wrapped.canvas, 0, 0);
			const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
			files[index] = new File([blob], `frame-${String(index + 1).padStart(3, '0')}.jpg`, { type: 'image/jpeg' });
		}
		return files.length === times.length ? files : null;
	} finally {
		input.dispose();
	}
}

/** Footage that is on as the video starts: one for each part of a layout. */
function openers(world: World, scene: Entity): Footage[] {
	const all = footageIn(world, scene);
	const start = Math.min(...all.map((item) => item.start));
	return all.filter((item) => item.start === start && item.type === 'VIDEO');
}

/** The source times a file shows from the video's last moment back to its first. */
function backwards(world: World, scene: Entity, opener: Footage, count: number): number[] {
	const fps = fpsOf(world);
	const shown = footageIn(world, scene).filter((item) => item.file === opener.file);
	const from = opener.start;
	const to = Math.max(...shown.map((item) => item.end)) - 1;
	return Array.from({ length: count }, (_, index) => {
		const frame = Math.round(to - ((to - from) * index) / (count - 1));
		const on = shown.find((item) => item.start <= frame && frame < item.end) ?? opener;
		return seconds(Math.max(0, getSourceFrameAt(on.entity, Math.max(on.start, Math.min(frame, on.end - 1)))) / fps);
	});
}

/** Slow: fetches the recordings, and reads the video for a rewind. Made before the edit, so that is one step to undo. */
export async function openingFiles(world: World, library: AssetLibrary, opening: Opening): Promise<OpeningFiles> {
	const files: OpeningFiles = { sounds: new Map(), frames: new Map() };
	for (const { id } of openingSounds(opening)) {
		if (files.sounds.has(id)) continue;
		const { label } = soundFx(id);
		const asset = await keptAsset(library, JSON.stringify({ type: 'sound-effect', recording: id }), async () => new File([await soundFxFile(id)], `${t(label)}.wav`, { type: 'audio/wav' }));
		files.sounds.set(id, asset.path);
	}
	const scene = sceneOf(world);
	if (!opening.rewind || !scene || rewound(world).length > 0) return files;
	for (const opener of openers(world, scene)) {
		const asset = findGeometryAsset(world, opener.entity);
		if (files.frames.has(opener.file) || asset?.type !== 'VIDEO') continue;
		const times = backwards(world, scene, opener, Math.round(opening.rewind * REWIND_FPS));
		const key = JSON.stringify({ type: 'rewind', of: opener.file, times });
		const id = `rewind-${opener.file.replace(/[^\w-]/g, '')}-${Math.round(times[0]! * 1000)}-${Math.round(times.at(-1)! * 1000)}`;
		const made = await keptFrames(library, key, { id, name: t(REWIND_NAME) }, () => framesAt(asset, times));
		if (made) files.frames.set(opener.file, made.path);
	}
	return files;
}

const PAINTS = new Set(['videoPaint', 'stroke', 'shadow']);
const TIMING = ['start', 'end', 'sourceIn', 'sourceOut', 'playbackRate', 'transition', 'transitionIn', 'volume', 'expanded', 'active'];

/** The layer as it stands, showing `src` for the rewind instead of its video. */
function backwardsCopy(world: World, layer: Entity, src: string, length: number): AuthoredTree | null {
	const element = authoredElement(layer);
	if (!element) return null;
	const props: Record<string, unknown> = { ...element.props, name: REWIND_NAME, end: seconds(length) };
	for (const name of TIMING) if (name !== 'end') delete props[name];
	const at = layer.get(Computed);
	if (at) Object.assign(props, { width: element.props.width ?? at.width, height: element.props.height ?? at.height });
	if (props.src !== undefined) props.src = src;
	const children = getEntityChildren(world, layer).flatMap((child): AuthoredTree[] => {
		const part = authoredElement(child);
		if (!part || !PAINTS.has(part.tag)) return [];
		return [{ tag: part.tag, props: part.tag === 'videoPaint' ? { ...part.props, src } : { ...part.props }, children: [] }];
	});
	return { tag: element.tag, props, children } as AuthoredTree;
}

/** What the frame itself is drawn with, there from start to end. */
const isBackground = (tag: string) => tag.endsWith('Paint') || tag === 'stroke' || tag === 'shadow' || tag === 'effect';

/** Everything but the background, the hook's own words and what the opening put there. */
function shift(world: World, by: number, stays: (row: Entity) => boolean): void {
	for (const row of rowsOf(world)) {
		const element = authoredElement(row);
		if (!element || isBackground(element.tag) || stays(row) || isOpeningLayer(row)) continue;
		const start = authoredTime(world, row, 'start') ?? 0;
		const end = authoredTime(world, row, 'end');
		if (end !== undefined && by > 0) editTime(world, row, 'end', end + by);
		editTime(world, row, 'start', Math.max(0, start + by));
		if (end !== undefined && by < 0) editTime(world, row, 'end', end + by);
	}
}

export const hasRewind = (world: World) => rewound(world).length > 0;

/** In seconds, 0 without one. */
export const rewindLength = (world: World) => (rewound(world)[0]?.get(Computed)?.duration ?? 0) / fpsOf(world);

/** The pictures a rewind that is on is made of, to draw it again on a layout that changed. */
export function rewindFiles(world: World): OpeningFiles['frames'] {
	const scene = sceneOf(world);
	const src = rewound(world).flatMap((row) => [authoredElement(row)?.props.src, ...getEntityChildren(world, row).map((child) => authoredElement(child)?.props.src)]).find((value) => typeof value === 'string');
	return new Map(scene && src ? openers(world, scene).map(({ file }) => [file, src as string]) : []);
}

/** Puts the video backwards in front of it, and all that was there after it. */
export function addRewind(world: World, length: number, files: OpeningFiles, stays: (row: Entity) => boolean): void {
	const scene = sceneOf(world);
	if (!scene) return;
	const copies = openers(world, scene).flatMap(({ entity, file }) => {
		const src = files.frames.get(file);
		const copy = src && backwardsCopy(world, entity, src, length);
		const row = rowsOf(world).find((each) => getEntityTree(world, each).includes(entity));
		return copy && row ? [{ copy, row }] : [];
	});
	if (!copies.length) return;
	shift(world, Math.round(length * fpsOf(world)), stays);
	const editor = getDocumentEditor(world);
	for (const { copy, row } of copies) editor.insertElement(scene, () => renderAuthored(copy), row);
}

/** Takes it off again, and moves the video back to where it was. */
export function removeRewind(world: World, stays: (row: Entity) => boolean): void {
	const layers = rewound(world);
	if (!layers.length) return;
	const { duration = 0 } = layers[0]!.get(Computed) ?? {};
	getDocumentEditor(world).remove(layers);
	shift(world, -Math.round(duration), stays);
}

/** The layers that play them: none for a silent opening, two for one with two hits. */
export const openingSoundLayers = (world: World): Entity[] => rowsOf(world).filter((row) => named(row, OPENING_SOUND));

export function removeOpeningSounds(world: World): void {
	getDocumentEditor(world).remove(openingSoundLayers(world));
}

export function addOpeningSounds(world: World, opening: Opening, files: OpeningFiles, start: number, most: number): void {
	const scene = sceneOf(world);
	if (!scene) return;
	const editor = getDocumentEditor(world);
	for (const { id, at, end, builds, volume } of openingSounds(opening)) {
		const src = files.sounds.get(id);
		const whole = soundFx(id).seconds;
		const length = Math.min(end === undefined ? whole : end - at, whole, most - start - at);
		if (!src || length <= 0) continue;
		editor.insertElement(scene, () => (
			<Audio
				name={OPENING_SOUND}
				src={src}
				start={seconds(start + at)}
				end={seconds(start + at + length)}
				volume={volume}
				{...(builds ? { sourceIn: seconds(whole - length) } : {})}
				{...(end !== undefined && !builds ? { fadeOut: Math.min(FADE, length / 5) } : {})}
			/>
		));
	}
}
