/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How the camera moves while the hook's words are up. One adjustment layer under them, known by its name.

import { AdjustmentLayer, Effect } from '@plan.video/reconciler';
import { Computed, FrameRate, Name, Position, Size, findGeometryAsset, getEntityChildren, getEntityTree, isAdjustmentLayer, isText } from '@plan.video/runtime';

import { msg } from '@/lib/i18n';
import { LAYOUT_HEIGHT, LAYOUT_WIDTH, getStreamLayout, toPixels } from '@/lib/stream-layouts';

import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { Track, type TrackKey } from './effects';
import { footageIn } from './footage';
import { DROP_SOUND, named, sceneHook } from './hook';
import { openScene } from './new-scene';
import { sceneLayout } from './stream-layout';

import type { Entity, World } from 'koota';

export type HookCameraId = 'pushIn' | 'punchIn' | 'pullOut';

export type HookCamera = {
	id: HookCameraId;
	label: string;
	layer: string;
	/** How far in it is, over the `seconds` the words are up. Where it ends is a cut back to the whole picture. */
	scale(seconds: number): TrackKey[];
	/** Blurs along the movement, as a camera would. Not for cuts, which it would smear. */
	blurred?: boolean;
};

/** Two keys this close are a cut at any frame rate. */
const CUT = 0.001;
const GLIDE = 'cubicBezier(0.7,0,0.15,1)';

export const HOOK_CAMERAS: readonly HookCamera[] = [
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

/** With no words to go by, and the longest one lasts. */
const DEFAULT_SECONDS = 3;
const MOST_SECONDS = 4;

const cameraOfLayer = (entity: Entity) => (isAdjustmentLayer(entity) ? HOOK_CAMERAS.find((camera) => camera.layer === entity.get(Name)?.value) : undefined);

/** Everything the hook is made of: its words, their sounds and its camera. */
export const isHookLayer = (entity: Entity) => (isText(entity) && named(entity, 'Hook')) || named(entity, DROP_SOUND) || !!cameraOfLayer(entity);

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

/** Takes the place of the one there is; null only takes it off. One undo step. */
export function setHookCamera(world: World, camera: HookCamera | null): Entity | null {
	const scene = camera ? openScene(world) : sceneOf(world);
	if (!scene) return null;
	const editor = getDocumentEditor(world);
	editor.remove(treeOf(world).filter(cameraOfLayer));
	if (!camera) return null;

	const fps = world.get(FrameRate)?.value ?? 30;
	const { origin = 0, width = 1080, height = 1920, duration = 0 } = scene.get(Computed) ?? {};
	const hook = sceneHook(world)?.get(Computed);
	const start = hook ? (hook.start - origin) / fps : 0;
	const seconds = Math.min(hook ? (hook.end - hook.start) / fps : DEFAULT_SECONDS, MOST_SECONDS, duration > 0 ? duration / fps - start : MOST_SECONDS);
	const scale = camera.scale(seconds);
	const aim = aimIn(world, scene, width, height, origin + start * fps, origin + (start + seconds) * fps);
	const towards = (at: number) => scale.map(([time, value, easing]): TrackKey => [time, at * (1 - value), easing]);
	const [layer] = editor.insertElement(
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
	return layer ?? null;
}
