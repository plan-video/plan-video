/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What a template takes from a project, and putting it on another: everything but the footage and what's said in it.

import { authoredElement, renderAuthored } from '@plan.video/reconciler';
import { Caption, Computed, FrameRate, Library, Position, Size, findGeometryAsset, getEntityTree, isPaintEntity } from '@plan.video/runtime';

import { applyCaptionLook, readCaptionLook } from '@/lib/caption-look';
import { SOCIAL_STICKERS, STICKER_NETWORKS } from '@/lib/social-stickers';
import { getStreamLayout } from '@/lib/stream-layouts';

import { zoomToFitWhenSettled } from './camera';
import { sceneOf } from './clip-sound';
import { getDocumentEditor } from './editor';
import { footageIn } from './footage';
import { addHookSounds, hasHookSounds, hookMotion, removeHookSounds, sceneHook, setHookMotion } from './hook';
import { HOOK_CAMERAS, sceneHookCamera, setHookCamera } from './hook-camera';
import { openingFiles } from './opening-files';
import { insertAsset } from './insert-asset';
import { resizeScene } from './scene-size';
import { stickerAsset, stickerMade, stickerTiming } from './social-sticker';
import { lookAtVideo, putStreamLayout, sceneLayout } from './stream-layout';

import type { Entity, World } from 'koota';
import type { CaptionLook } from '@/lib/caption-brand';
import type { HookSounds } from '@/lib/post-builder';
import type { ProjectLook, StickerLook } from '@/lib/project-look';

const captionsOf = (world: World, scene: Entity) => getEntityTree(world, scene).find((entity) => entity.has(Caption)) ?? null;

const framesIn = (world: World) => world.get(FrameRate)?.value ?? 30;

/** The footage a layout can cut a camera and a game out of. */
const wideFootage = (world: World, scene: Entity) =>
	footageIn(world, scene).find(({ entity }) => {
		const asset = findGeometryAsset(world, entity);
		return asset?.type === 'VIDEO' && asset.width > asset.height;
	})?.entity;

const LENGTHS = new Set(['x', 'y', 'width', 'height', 'fontSize', 'letterSpacing', 'blur', 'offsetX', 'offsetY']);
const FILTERS = new Set(['blur', 'sideBlur', 'glow', 'rgbSplit']);

/** The same look on a frame `by` times the size. */
function scaled<T extends CaptionLook>(look: T, by: number): T {
	if (by === 1) return look;
	const times = (value: unknown) => (typeof value === 'number' ? Math.round(value * by * 100) / 100 : value);
	const props = <P extends object>(all: P, tag = ''): P =>
		Object.fromEntries(Object.entries(all).map(([name, value]) => [name, LENGTHS.has(name) || (tag === 'effect' && name === 'value' && FILTERS.has((all as { type?: string }).type ?? '')) ? times(value) : value])) as P;
	const child = (node: CaptionLook['children'][number]): CaptionLook['children'][number] => ({ ...node, props: props(node.props, node.tag), children: node.children.map(child) });
	return { ...look, props: props(look.props), children: look.children.map(child) };
}

/** The template's frame, or the video's own when it has that shape already. */
function frameFor(look: ProjectLook, now: { width: number; height: number } | undefined): { width: number; height: number } {
	const { width, height } = look.size;
	if (!now?.width || !now.height) return look.size;
	if (Math.abs(now.width / now.height - width / height) < 0.01) return now;
	// One saved on a small frame doesn't make a sharp video small.
	const grow = Math.max(1, Math.min(now.width, now.height, 1080) / Math.min(width, height));
	return { width: Math.round(width * grow), height: Math.round(height * grow) };
}

/** The first of the stickers with a name on them. */
function readSticker(world: World, scene: Entity): StickerLook | null {
	for (const entity of getEntityTree(world, scene)) {
		const made = isPaintEntity(entity) ? null : stickerMade(findGeometryAsset(world, entity));
		const at = entity.get(Position);
		const size = entity.get(Size);
		if (!made || !at || !size?.width || !size.height) continue;
		const start = ((entity.get(Computed)?.start ?? 0) - (scene.get(Computed)?.origin ?? 0)) / framesIn(world);
		return { ...made, start, x: at.x, y: at.y, width: size.width, height: size.height };
	}
	return null;
}

/** Null when the open video has no look of its own to keep yet. */
export function readProjectLook(world: World): ProjectLook | null {
	const scene = sceneOf(world);
	const size = scene?.get(Size);
	if (!scene || !size?.width || !size.height) return null;
	const layout = wideFootage(world, scene) ? sceneLayout(world, scene) : null;
	const captions = captionsOf(world, scene);
	const captionLook = captions && readCaptionLook(world, captions);
	const hook = sceneHook(world);
	const hookLook = hook && readCaptionLook(world, hook);
	const camera = sceneHookCamera(world);
	const sticker = readSticker(world, scene);
	if (!layout && !captionLook && !hookLook && !camera && !sticker) return null;

	const { facecam: _camera, facecam2: _second, gameplay: _game, ...crops } = layout?.crops ?? {};
	return {
		size: { width: Math.round(size.width), height: Math.round(size.height) },
		...(layout ? { layout: { id: layout.id, crops, ...(layout.styles ? { styles: layout.styles } : {}) } } : {}),
		...(captionLook ? { captions: captionLook } : {}),
		...(hookLook
			? { hook: { ...hookLook, text: authoredElement(hook)?.text ?? '', seconds: (hook.get(Computed)?.duration ?? 90) / framesIn(world), motion: hookMotion(world, hook), sounds: hasHookSounds(world) } }
			: {}),
		...(camera ? { camera: camera.id } : {}),
		...(sticker ? { sticker } : {}),
	};
}

export type LookApplied = {
	/** For captions made later, as the video has none yet. */
	captions: CaptionLook | null;
	/** No facecam was found for the template's layout, so the video kept its own. */
	noFacecam: boolean;
};

/** Words, footage and times stay. Files are made and the facecam is found first, so the change is one step to undo. */
export async function applyProjectLook(world: World, look: ProjectLook, dropSounds: () => Promise<HookSounds | undefined>): Promise<LookApplied | null> {
	const library = world.get(Library);
	const scene = sceneOf(world);
	if (!library || !scene) return null;

	const wide = wideFootage(world, scene);
	const before = sceneLayout(world, scene);
	const layout = wide && look.layout && look.layout.id !== before?.id ? look.layout : null;
	const needsCamera = !!layout && getStreamLayout(layout.id).crops.some((crop) => crop.id === 'facecam');
	const camera = needsCamera && (before?.crops?.facecam ?? (await lookAtVideo(world, wide!).catch(() => null))?.crops.facecam);
	const noFacecam = needsCamera && !camera;

	const move = HOOK_CAMERAS.find((option) => option.id === look.camera);
	const opening = move?.opening && (await openingFiles(world, library, move.opening).catch(() => undefined));
	const drop = look.hook?.motion === 'drop' && look.hook.sounds && !hasHookSounds(world) ? await dropSounds() : undefined;

	const wanted = look.sticker;
	const sticker = wanted && !readSticker(world, scene) ? SOCIAL_STICKERS.find((entry) => entry.id === wanted.id) : undefined;
	const { duration = 0 } = scene.get(Computed) ?? {};
	const start = wanted && wanted.start < duration / framesIn(world) ? wanted.start : 0;
	const { seconds, room } = stickerTiming(world, start);
	const networks = STICKER_NETWORKS.map((network) => network.id).filter((id) => wanted?.networks.includes(id));
	const stickerFile = sticker ? await stickerAsset(library, sticker, { name: wanted!.name, networks }, { still: wanted!.still, seconds }) : null;
	if (!scene.isAlive()) return null;

	// Synchronous from here: one step of the history.
	const editor = getDocumentEditor(world);
	editor.activate(scene);
	editor.clearSelection();
	const size = scene.get(Size);
	const frame = frameFor(look, size);
	if (size?.width !== frame.width || size.height !== frame.height) {
		resizeScene(world, scene, frame.width, frame.height);
		zoomToFitWhenSettled(world);
	}
	if (layout && !noFacecam) putStreamLayout(world, layout);
	// A layout has a size of its own.
	const now = scene.get(Size) ?? frame;
	const by = Math.min(now.width, now.height) / Math.min(look.size.width, look.size.height);

	const captions = captionsOf(world, scene);
	if (captions && look.captions) applyCaptionLook(world, editor, captions, scaled(look.captions, by));

	if (look.hook) {
		const { text, seconds: length, motion, sounds, ...style } = scaled(look.hook, by);
		let hook = sceneHook(world);
		if (hook) applyCaptionLook(world, editor, hook, style);
		else {
			const end = Math.min(length, duration > 0 ? duration / framesIn(world) : length);
			const node = { tag: 'text', props: { ...style.props, name: 'Hook', start: 0, end }, children: style.children, text } as Parameters<typeof renderAuthored>[0];
			hook = editor.insertElement(scene, () => renderAuthored(node))[0] ?? null;
		}
		// A drop moves by keyframes, which a look leaves out.
		if (hook && motion && hookMotion(world, hook) !== motion) setHookMotion(world, hook, motion);
		if (hook && drop) addHookSounds(world, hook, drop);
		else if (!sounds) removeHookSounds(world);
	}
	if (move) setHookCamera(world, move, opening);
	if (stickerFile && wanted) {
		const part = !wanted.still && room < seconds ? { part: { from: 0, seconds: room } } : {};
		insertAsset(world, stickerFile, { parent: scene, start, x: wanted.x * by, y: wanted.y * by, width: wanted.width * by, height: wanted.height * by, ...part });
	}
	editor.clearSelection();
	return { captions: !captions && look.captions ? scaled(look.captions, by) : null, noFacecam };
}
