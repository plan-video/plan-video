/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Scene as SceneElement, SolidPaint } from '@plan.video/reconciler';
import { Computed, focusRect, getNextName, Root, Source, store } from '@plan.video/runtime';
import { createSignal } from 'solid-js';

import { msg, t } from '@/lib/i18n';

import { fitPadding } from './camera';
import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { AUDIO_SIZE, insertAsset } from './insert-asset';
import { projectScenes } from './scene-list';

import type { Asset } from '@plan.video/assets';
import type { Rect } from '@plan.video/runtime';
import type { Entity, World } from 'koota';
import type { LayoutPreset } from '@/lib/layout-presets';

export interface Size {
	width: number;
	height: number;
}

export const DEFAULT_SCENE_FORMAT: Size = { width: 1920, height: 1080 };

export const FIRST_FORMAT: LayoutPreset = { label: msg('Short-form 9:16'), width: 1080, height: 1920 };

/** The size an empty project's video gets once something is added to it. */
export const [emptyFormat, setEmptyFormat] = createSignal<LayoutPreset>(FIRST_FORMAT);

export function sceneFrame(format: Size): Rect {
	return {
		x: Math.round(-format.width / 2),
		y: Math.round(-format.height / 2),
		width: format.width,
		height: format.height,
	};
}

export interface NewSceneOptions {
	name?: string;
	format?: Size;
	focus?: (rect: Rect) => void;
	/** Seconds; the playhead by default. */
	start?: number;
}

export function createScene(world: World, format: Size, options: NewSceneOptions = {}): Entity | null {
	const root = world.get(Root)!;
	if (!root.get(Source)?.value) return null;

	const editor = getDocumentEditor(world);
	const rect = sceneFrame(format);
	const name = options.name ?? getNextName(world, t('Scene'));

	// The camera moves first, so the scene is in view the moment it exists.
	(options.focus ?? ((target: Rect) => focusRect(world, target, fitPadding(world))))(rect);

	const [scene] = editor.insertElement(root, () => (
		<SceneElement name={name} x={rect.x} y={rect.y} width={rect.width} height={rect.height}>
			<SolidPaint color="#000000" />
		</SceneElement>
	));
	if (!scene) return null;

	editor.activate(scene);
	return scene;
}

/** The open scene, or a new one in an empty project. Null only with no project open. */
export function openScene(world: World): Entity | null {
	const open = sceneOf(world);
	if (open) return open;
	const [first] = projectScenes(world);
	if (!first) return createScene(world, emptyFormat());
	getDocumentEditor(world).activate(first);
	return first;
}

/**
 * Where something still being made goes: the scene and playhead of when it was asked for.
 * Call `scene` right before inserting, so a scene it has to make is undone in the same step.
 */
export function insertTarget(world: World, into?: Entity): { start: number; size: Size; scene(): Entity | null } {
	const open = into ?? sceneOf(world);
	const computed = store(world, Computed);
	return {
		start: Math.max(0, open ? (computed.localTimeInSeconds[open.id()] ?? 0) : 0),
		size: open ? { width: computed.width[open.id()] || 1080, height: computed.height[open.id()] || 1920 } : emptyFormat(),
		scene: () => (open ? (open.isAlive() ? open : null) : openScene(world)),
	};
}

export function insertAssetsInNewScene(
	world: World,
	assets: ReadonlyArray<Asset>,
	options: NewSceneOptions = {},
): Entity | null {
	const sized = assets.findLast(hasSize);
	const format = sized ? sizeOf(sized) : options.format ?? emptyFormat();

	const scene = createScene(world, format, options);
	if (!scene) return null;

	const inserted: Entity[] = [];
	for (const asset of assets) {
		const size = hasSize(asset) ? sizeOf(asset) : AUDIO_SIZE;
		const entity = insertAsset(world, asset, {
			parent: scene,
			// The scene is new, so its computed bounds are not there to center
			// against yet: the format is what it will measure.
			x: (format.width - size.width) / 2,
			y: (format.height - size.height) / 2,
			start: options.start,
		});
		if (entity) inserted.push(entity);
	}

	getDocumentEditor(world).select(inserted.length ? inserted : scene);
	return scene;
}

export const hasSize = (asset: Asset): asset is Extract<Asset, Size> => 'width' in asset && 'height' in asset;

export const sizeOf = (asset: Extract<Asset, Size>): Size => ({
	width: Math.round(asset.width),
	height: Math.round(asset.height),
});
