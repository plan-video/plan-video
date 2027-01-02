/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How the video opens: a camera move while the hook's words are up, or a ready-made opening with its own
// light, shake and sounds. One adjustment layer under the words, known by its name.

import { AdjustmentLayer, Effect } from '@plan.video/reconciler';
import { Computed, FrameRate, Library, Name, Position, Size, findGeometryAsset, getEntityChildren, getEntityTree, isAdjustmentLayer, isText } from '@plan.video/runtime';

import { msg } from '@/lib/i18n';
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, getStreamLayout, toPixels } from '@/lib/stream-layouts';

import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { Track, type TrackKey } from './effects';
import { footageIn } from './footage';
import { DROP_SOUND, named, sceneHook } from './hook';
import { openScene } from './new-scene';
import { OPENINGS, openingFrames, openingLength, type Opening, type OpeningId } from './openings';
import { addOpeningSounds, addRewind, hasRewind, isOpeningLayer, openingFiles, removeOpeningSounds, removeRewind, rewindFiles, rewindLength, type OpeningFiles } from './opening-files';
import { sceneLayout } from './stream-layout';

import type { Entity, World } from 'koota';

export type HookCameraId = 'pushIn' | 'punchIn' | 'pullOut' | OpeningId;

export type HookCamera = {
	id: HookCameraId;
	label: string;
	layer: string;
} & (CameraMove | { opening: Opening });

type CameraMove = {
	opening?: undefined;
	/** How far in it is, over the `seconds` the words are up. Where it ends is a cut back to the whole picture. */
	scale(seconds: number): TrackKey[];
	/** Blurs along the movement, as a camera would. Not for cuts, which it would smear. */
	blurred?: boolean;
};

/** Two keys this close are a cut at any frame rate. */
const CUT = 0.001;
const GLIDE = 'cubicBezier(0.7,0,0.15,1)';

const CAMERA_MOVES: readonly (HookCamera & CameraMove)[] = [
	{ id: 'pushIn', label: msg('Push in'), layer: 'Push in camera', scale: (seconds) => [[0, 1], [seconds, 1.16]] },
	{
		id: 'punchIn', label: msg('Punch in'), layer: 'Punch in camera',
		// Each shot keeps creeping, or it looks frozen between the cuts.
		scale: (seconds) => {
			const first = Math.min(0.6, seconds / 4);
			return [[0, 1], [first - CUT, 1.01], [first, 1.2], [first * 2 - CUT, 1.21], [first * 2, 1.45], [seconds, 1.5]];
		},
	},
	{
		id: 'pullOut', label: msg('Pull out'), layer: 'Pull out camera', blurred: true,
		scale: (seconds) => {
			const held = Math.min(0.45, seconds / 4);
			return [[0, 1.6], [held, 1.57, GLIDE], [Math.min(held + 0.8, seconds), 1]];
		},
	},
];

export const HOOK_CAMERAS: readonly HookCamera[] = [
	...OPENINGS.map((opening): HookCamera => ({ id: opening.id, label: opening.label, layer: `${opening.label} opening`, opening })),
	...CAMERA_MOVES,
];

/** With no words to go by, and the longest one lasts. */
const DEFAULT_SECONDS = 3;
const MOST_SECONDS = 4;

const cameraOfLayer = (entity: Entity) => (isAdjustmentLayer(entity) ? HOOK_CAMERAS.find((camera) => camera.layer === entity.get(Name)?.value) : undefined);

const isHookWords = (entity: Entity) => (isText(entity) && named(entity, 'Hook')) || named(entity, DROP_SOUND) || !!cameraOfLayer(entity);

/** Everything the hook is made of: its words, their sounds, and how it opens. */
export const isHookLayer = (entity: Entity) => isHookWords(entity) || isOpeningLayer(entity);

const treeOf = (world: World) => {
	const scene = sceneOf(world);
	return scene ? getEntityTree(world, scene) : [];
};

export function sceneHookCamera(world: World): HookCamera | null {
	for (const entity of treeOf(world)) {
		const camera = cameraOfLayer(entity);
		if (camera) return camera;
	}
	return null;
}

export const hasFootage = (world: World) => {
	const scene = sceneOf(world);
	return !!scene && footageIn(world, scene).length > 0;
};

/** `before` is the layer it goes under; `x` and `y` what it closes in on, from the middle of the frame. */
type Aim = { x: number; y: number; before: Entity | undefined; alone: boolean };

/**
 * The face, where the layout gives it a band of its own. With the game drawn over the band's edge only the
 * camera moves, and the layout and the game stay put. Otherwise the whole picture does, words excepted.
 */
function aimIn(world: World, scene: Entity, width: number, height: number, start: number, end: number): Aim {
	const footage = footageIn(world, scene);
	const rows = getEntityChildren(world, scene);
	const drawn = new Set(footage.map(({ entity }) => entity));
	const top = rows.findLastIndex((row) => getEntityTree(world, row).some((entity) => drawn.has(entity)));
	const whole: Aim = { x: 0, y: 0, before: rows[top + 1], alone: false };

	const layout = sceneLayout(world, scene);
	const source = footage.map(({ entity }) => findGeometryAsset(world, entity)).find((asset) => asset?.type === 'VIDEO');
	if (!layout?.crops?.facecam || source?.type !== 'VIDEO') return whole;
	const slots = getStreamLayout(layout.id).slots(toPixels(layout.crops, source.width, source.height));
	const box = slots.find((slot) => slot.crop === 'facecam' && !slot.float)?.box;
	if (!box) return whole;

	const across = width / LAYOUT_WIDTH;
	const down = height / LAYOUT_HEIGHT;
	const aim = { x: (box.x + box.width / 2) * across - width / 2, y: (box.y + box.height / 2) * down - height / 2 };
	const near = (a: number, b: number) => Math.abs(a - b) < 3;
	const shown = footage.filter((item) => item.start < end && item.end > start);
	const cameras = shown.filter(({ entity }) => {
		const at = entity.get(Position);
		return !!at && near(at.x, box.x * across) && near(at.y, box.y * down) && near(entity.get(Size)?.height ?? 0, box.height * down);
	});
	const row = cameras.length === 1 ? rows.indexOf(cameras[0]!.entity) : -1;
	if (row < 0 || shown.some(({ entity }) => entity !== cameras[0]!.entity && rows.indexOf(entity) < row)) return { ...whole, ...aim };
	return { ...aim, before: rows[row + 1], alone: true };
}

/** Takes the place of the one there is; null only takes it off. Without `files` it makes no sound, and a rewind only its landing. One undo step. */
export function setHookCamera(world: World, camera: HookCamera | null, files?: OpeningFiles): Entity | null {
	const scene = camera ? openScene(world) : sceneOf(world);
	if (!scene) return null;
	const editor = getDocumentEditor(world);
	const again = !!camera && sceneHookCamera(world)?.id === camera.id;
	// A layout that changed moves the footage, so its pictures backwards are laid out anew.
	const frames = again && hasRewind(world) ? rewindFiles(world) : files?.frames;
	editor.remove(treeOf(world).filter(cameraOfLayer));
	removeRewind(world, isHookWords);
	if (!again || files) removeOpeningSounds(world);
	if (!camera) return null;

	const { opening } = camera;
	if (opening?.rewind && frames?.size) addRewind(world, opening.rewind, { sounds: new Map(), frames }, isHookWords);
	const { layer, start, total } = drawCamera(world, scene, camera);
	if (opening && files) addOpeningSounds(world, opening, files, start, total);
	return layer;
}

/** For a look at one: the one there is only hides, so nothing on the timeline moves. */
export function tryHookCamera(world: World, camera: HookCamera): Entity | null {
	const scene = sceneOf(world);
	if (!scene) return null;
	for (const worn of treeOf(world).filter(cameraOfLayer)) getDocumentEditor(world).editProperty(worn, 'hidden', true);
	return drawCamera(world, scene, camera).layer;
}

function drawCamera(world: World, scene: Entity, camera: HookCamera): { layer: Entity | null; start: number; total: number } {
	const { opening } = camera;
	const fps = world.get(FrameRate)?.value ?? 30;
	const { origin = 0, width = 1080, height = 1920, duration = 0 } = scene.get(Computed) ?? {};
	const hook = sceneHook(world)?.get(Computed);
	const total = duration > 0 ? duration / fps : Infinity;
	// A rewind is the video's very start, and so is what lands after it.
	const rewound = opening?.rewind ? 0 : rewindLength(world);
	const start = opening?.rewind ? 0 : Math.max(rewound, hook ? (hook.start - origin) / fps : 0);
	if (opening) return { layer: drawOpening(world, scene, camera.layer, opening, { start, fps, width, height, total }), start, total };

	const seconds = Math.min(hook ? (hook.end - hook.start) / fps : DEFAULT_SECONDS, MOST_SECONDS, duration > 0 ? duration / fps - start : MOST_SECONDS);
	const scale = camera.scale(seconds);
	const aim = aimIn(world, scene, width, height, origin + start * fps, origin + (start + seconds) * fps);
	const towards = (at: number) => scale.map(([time, value, easing]): TrackKey => [time, at * (1 - value), easing]);
	const [layer] = getDocumentEditor(world).insertElement(
		scene,
		() => (
			<AdjustmentLayer name={camera.layer} scope={aim.alone ? undefined : 'all'} start={start} end={start + seconds} width={width} height={height}>
				<Track property="scale" keys={scale} />
				{aim.x !== 0 && <Track property="x" keys={towards(aim.x)} />}
				{aim.y !== 0 && <Track property="y" keys={towards(aim.y)} />}
				{camera.blurred && <Effect type="motionBlur" value={0.5} />}
			</AdjustmentLayer>
		),
		aim.before,
	);
	return { layer: layer ?? null, start, total };
}

/** `setHookCamera` with all a ready-made opening brings, read first so that it's still one undo step. */
export async function putHookCamera(world: World, camera: HookCamera | null): Promise<Entity | null> {
	const library = world.get(Library);
	const scene = sceneOf(world);
	const files = camera?.opening && library ? await openingFiles(world, library, camera.opening) : undefined;
	if (scene && !scene.isAlive()) return null;
	return setHookCamera(world, camera, files);
}

const thousandths = (value: number) => Math.round(value * 1000) / 1000;

function drawOpening(world: World, scene: Entity, name: string, opening: Opening, { start, fps, width, height, total }: { start: number; fps: number; width: number; height: number; total: number }): Entity | null {
	// With no pictures to play backwards, only what follows them is left.
	const skipped = opening.rewind && !hasRewind(world) ? opening.rewind : 0;
	const shown = skipped ? { ...opening, parts: opening.parts.filter((part) => part.at >= skipped).map((part) => ({ ...part, at: part.at - skipped })) } : opening;
	const seconds = Math.min(openingLength(shown), total - start);
	if (seconds <= 0) return null;
	const frames = openingFrames(shown, seconds, fps, width, height);
	const keys = (value: (frame: (typeof frames)[number]) => number) => frames.map((frame): TrackKey => [thousandths(frame.time), thousandths(value(frame)), frame.held ? 'steps(1)' : 'linear']);
	const onFrame = Math.min(width, height) / 1080;
	const does = (what: string) => shown.parts.some((part) => part.does === what);
	const footage = new Set(footageIn(world, scene).map(({ entity }) => entity));
	const rows = getEntityChildren(world, scene);
	const top = rows.findLastIndex((row) => getEntityTree(world, row).some((entity) => footage.has(entity)));
	const [layer] = getDocumentEditor(world).insertElement(
		scene,
		() => (
			<AdjustmentLayer name={name} scope="all" start={start} end={thousandths(start + seconds)} width={width} height={height}>
				<Track property="scale" keys={keys((frame) => frame.scale)} />
				{does('shake') && <Track property="x" keys={keys((frame) => frame.x * width)} />}
				{does('shake') && <Track property="y" keys={keys((frame) => frame.y * height)} />}
				{does('shake') && <Track property="rotation" keys={keys((frame) => frame.turn)} />}
				{(does('light') || does('focus')) && (
					<Effect type="brightness" value={frames[0]!.light}>
						<Track property="value" keys={keys((frame) => frame.light)} />
					</Effect>
				)}
				{does('focus') && (
					<Effect type="sideBlur" value={thousandths(frames[0]!.smear * onFrame)}>
						<Track property="value" keys={keys((frame) => frame.smear * onFrame)} />
					</Effect>
				)}
			</AdjustmentLayer>
		),
		rows[top + 1],
	);
	return layer ?? null;
}
