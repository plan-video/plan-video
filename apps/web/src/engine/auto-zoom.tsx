/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AdjustmentLayer, Keyframe, KeyframeTrack, authoredElement } from '@plan.video/reconciler';
import {
	AdjustmentLayer as AdjustmentLayerTrait,
	AdjustsAll,
	AssetId,
	Audio,
	Cache,
	Computed,
	FrameRate,
	Geometry,
	Group,
	Hidden,
	Muted,
	Paint,
	PaintType,
	Selected,
	Spill,
	getActiveEntity,
	getAsset,
	getAssetFile,
	getEntityTree,
	getParentNode,
	getSourceWindow,
	isAdjustmentLayer,
	isPaintEntity,
	isScene,
	readSpeedCurve,
	store,
	timelineOffsetAtSource,
	Sequential,
} from '@plan.video/runtime';

import { Or } from 'koota';

import { extractSpeechWav } from '@/lib/clip-audio';
import { evenPunchIns, findPunchIns, mergePunchIns, type PunchIn } from '@/lib/punch-ins';

import { getDocumentEditor } from './editor';
import { clipsInStep } from './clips-in-step';
import { clipAtPlayhead } from './transitions';

import type { Easing } from '@plan.video/jsx';
import type { Entity, World } from 'koota';

export const AUTO_ZOOM_NAME = 'Auto zoom';

export type ZoomStrength = 'subtle' | 'medium' | 'strong';
export type ZoomFrequency = 'fewer' | 'normal' | 'more';
export type ZoomMotion = 'snap' | 'smooth';

export interface AutoZoomOptions {
	strength: ZoomStrength;
	frequency: ZoomFrequency;
	motion: ZoomMotion;
	/** What it zooms, where a layout has both; the face when left out. */
	on?: AimAt;
}

export type AimAt = 'face' | 'game' | 'all';

/** What an effect acts on, and the points of the frame it closes in on and turns about. */
export type Aim = {
	at: AimAt;
	slot: Entity;
	scope: 'clip' | 'all';
	spill?: 'front' | 'clip';
	/** Where it shows, and how round its corners are. */
	box: { x: number; y: number; width: number; height: number };
	radius?: number;
	point: { x: number; y: number };
	middle: { x: number; y: number };
};

export const DEFAULT_AUTO_ZOOM: AutoZoomOptions = { strength: 'medium', frequency: 'normal', motion: 'snap' };

export const AUTO_ZOOM_SCALES: Record<ZoomStrength, number> = { subtle: 1.1, medium: 1.2, strong: 1.35 };
/** Seconds. */
const GAPS: Record<ZoomFrequency, number> = { fewer: 6, normal: 3.5, more: 2 };
const SMOOTH_RAMP = 0.2;

export type AutoZoomResult =
	| { ok: true; layer: Entity; count: number; followedVoice: boolean }
	| { ok: false; reason: 'no-clip' | 'nothing-found' };

export function autoZoomTarget(world: World): Entity | null {
	for (const entity of world.query(Selected)) {
		if (isScene(entity)) continue;
		if (isAdjustmentLayer(entity)) {
			// One on a part of a layout was for that part alone: the next may be for another.
			const below = entity.has(Spill) ? null : siblingBefore(entity);
			if (below) return below;
			continue;
		}
		if (entity.has(Geometry) || entity.has(Group)) return entity;
	}

	return clipAtPlayhead(world);
}

/**
 * Whether an effect on `target` is for the whole picture: nothing is picked and more pictures show beneath it,
 * like a facecam and its gameplay, or all of those are picked, or a layer over them all is.
 */
export function coversPicture(world: World, target: Entity): boolean {
	const picked = [...world.query(Selected, Or(Geometry, Group, AdjustmentLayerTrait))].filter((entity) => !isScene(entity) && !entity.has(Spill));
	if (picked.length === 1) return isAdjustmentLayer(picked[0]!) && picked[0]!.has(AdjustsAll);

	const slot = slotOf(target);
	const computed = store(world, Computed);
	const scene = getActiveEntity(world);
	const frame = scene ? (computed.localTime[scene.id()] ?? 0) : 0;
	const siblings = getParentNode(slot)?.get(Cache)?.children ?? [];
	const beneath = siblings.slice(0, siblings.indexOf(slot)).filter((entity) =>
		(entity.has(Geometry) || entity.has(Group))
		&& !entity.has(Hidden)
		&& frame >= (computed.start[entity.id()] ?? 0)
		&& frame < (computed.end[entity.id()] ?? 0)
		&& hasPicture(world, entity));
	const slots = picked.map(slotOf);
	return beneath.length > 0 && (!slots.length || beneath.every((entity) => slots.includes(entity)));
}

/** With no voice to follow, the zooms keep a steady beat instead. */
export async function addAutoZoom(world: World, target: Entity, options: AutoZoomOptions, aim = clipAim(world, target), replacing?: Entity): Promise<AutoZoomResult> {
	const { slot } = aim;
	const computed = store(world, Computed);
	const start = computed.start[slot.id()] ?? 0;
	const end = computed.end[slot.id()] ?? 0;
	if (end <= start) return { ok: false, reason: 'no-clip' };
	return drawAutoZoom(world, aim, options, await voicePunchIns(world, slot, start, end, GAPS[options.frequency]), replacing);
}

/** `heard`: where the voice lands, or null to zoom on a steady beat. */
export function drawAutoZoom(world: World, { slot, scope, spill, point }: Aim, options: AutoZoomOptions, heard: PunchIn[] | null, replacing?: Entity): AutoZoomResult {
	const parent = getParentNode(slot);
	if (!parent) return { ok: false, reason: 'no-clip' };

	// Adding again replaces an existing auto zoom layer over the clip.
	replacing ??= layersOver(slot).find((layer) => authoredElement(layer)?.props.name === AUTO_ZOOM_NAME);

	const fps = world.get(FrameRate)?.value || 30;
	const computed = store(world, Computed);
	const start = computed.start[slot.id()] ?? 0;
	const end = computed.end[slot.id()] ?? 0;
	const duration = (end - start) / fps;
	if (duration <= 0) return { ok: false, reason: 'no-clip' };

	const gap = GAPS[options.frequency];
	const ramp = options.motion === 'snap' ? 1 / fps : SMOOTH_RAMP;
	const punches = mergePunchIns(heard ?? evenPunchIns(duration, gap), gap, ramp + 1 / fps)
		.filter((punch) => punch.end + ramp <= duration);
	if (punches.length === 0) return { ok: false, reason: 'nothing-found' };

	const keys = zoomKeyframes(punches, AUTO_ZOOM_SCALES[options.strength], options.motion, ramp, fps);
	const parentOrigin = computed.origin[parent.id()] ?? 0;

	const editor = getDocumentEditor(world);
	if (replacing) editor.remove(replacing);
	const above = (parent.get(Cache)?.children ?? []);
	const anchor = above[above.indexOf(slot) + layersOver(slot).length + 1];
	const [layer] = editor.insertElement(
		parent,
		() => (
			<AdjustmentLayer
				name={AUTO_ZOOM_NAME}
				{...(scope === 'all' ? { scope } : {})}
				{...(spill ? { spill } : {})}
				start={round((start - parentOrigin) / fps)}
				end={round((end - parentOrigin) / fps)}
				{...pivotOn(point)}
			>
				<KeyframeTrack property="scale">
					{keys.map((key) => <Keyframe time={key.time} value={key.value} easing={key.easing} />)}
				</KeyframeTrack>
			</AdjustmentLayer>
		),
		anchor,
	);
	if (!layer) return { ok: false, reason: 'no-clip' };

	editor.editProperty(layer, 'expanded', true);
	editor.select(layer);
	return { ok: true, layer, count: punches.length, followedVoice: heard !== null };
}

function zoomKeyframes(punches: PunchIn[], scale: number, motion: ZoomMotion, ramp: number, fps: number) {
	const easing: Easing = motion === 'snap' ? 'linear' : 'cubicBezier(0.51,0,0.49,1)';
	const keys: { time: number; value: number; easing: Easing }[] = [];
	const at = (time: number, value: number) => keys.push({ time: round(Math.round(time * fps) / fps), value, easing });

	for (const { start, end } of punches) {
		if (motion === 'snap') {
			at(Math.max(0, start - ramp), 1);
			at(start, scale);
			at(end, scale);
			at(end + ramp, 1);
		} else {
			at(start, 1);
			at(start + ramp, scale);
			at(end, scale);
			at(end + ramp, 1);
		}
	}

	// Two keys rounded onto one frame would make a jump of their own.
	return keys.filter((key, index) => index === 0 || key.time > keys[index - 1]!.time);
}

/**
 * Seconds from `start`. A slot with no sound of its own (b-roll over a
 * voiceover) follows the audio clips playing alongside it.
 */
async function voicePunchIns(world: World, slot: Entity, start: number, end: number, gap: number): Promise<PunchIn[] | null> {
	const scene = sceneOf(slot);
	let clips = audibleClips(world, slot);
	// A facecam cut from its gameplay is silent: the gameplay has the voice.
	if (clips.length === 0) {
		const pieces = getEntityTree(world, slot).filter((entity) => entity.has(Geometry));
		clips = [...new Set(pieces.flatMap((piece) => clipsInStep(world, piece)).flatMap((clip) => audibleClips(world, clip)))];
	}
	if (clips.length === 0 && scene) {
		const computed = store(world, Computed);
		clips = audibleClips(world, scene).filter((clip) => clip.has(Audio)
			&& (computed.start[clip.id()] ?? 0) < end && (computed.end[clip.id()] ?? 0) > start);
	}
	if (clips.length === 0) return null;

	const fps = world.get(FrameRate)?.value || 30;
	const computed = store(world, Computed);
	const found: PunchIn[] = [];
	let heardAny = false;

	await Promise.all(clips.map(async (clip) => {
		const assetId = assetOf(clip)?.get(AssetId)?.value;
		const asset = assetId ? getAsset(world, assetId) : undefined;
		if (!asset || (asset.type !== 'AUDIO' && asset.type !== 'VIDEO')) return;

		const source = getSourceWindow(clip);
		try {
			const speech = await extractSpeechWav(await getAssetFile(asset), source.in / fps, Math.max(source.in, source.out) / fps);
			if (!speech) return;
			const punches = findPunchIns(speech.envelope, gap);
			if (!punches) return;
			heardAny = true;

			const origin = computed.origin[clip.id()] ?? 0;
			const rate = computed.playbackRate[clip.id()] || 1;
			const curve = readSpeedCurve(clip);
			const local = (seconds: number) => {
				const media = (speech.mediaStart + seconds) * fps;
				const frame = origin + (curve.keys.length > 0 ? timelineOffsetAtSource(curve, media) : media / rate);
				return (frame - start) / fps;
			};
			const clipStart = ((computed.start[clip.id()] ?? start) - start) / fps;
			const clipEnd = ((computed.end[clip.id()] ?? end) - start) / fps;
			for (const punch of punches) {
				const from = local(punch.start);
				const to = Math.min(local(punch.end), clipEnd);
				if (from >= clipStart && to > from) found.push({ start: from, end: to });
			}
		} catch (error) {
			console.warn('[auto-zoom] could not read the clip audio', error);
		}
	}));

	return heardAny ? found : null;
}

function audibleClips(world: World, root: Entity): Entity[] {
	const clips = new Set<Entity>();
	for (const entity of getEntityTree(world, root)) {
		if (entity.has(Hidden) || entity.has(Muted) || !entity.has(AssetId)) continue;
		if (!entity.has(Audio) && entity.get(Paint)?.value !== PaintType.VIDEO) continue;
		// A video paint keeps the 16s a new entity starts with; the clip it fills
		// is what sits on the timeline.
		const clip = isPaintEntity(entity) ? getParentNode(entity) ?? entity : entity;
		if (!clip.has(Hidden) && !clip.has(Muted)) clips.add(clip);
	}
	return [...clips];
}

function assetOf(clip: Entity): Entity | undefined {
	if (clip.has(AssetId)) return clip;
	return (clip.get(Cache)?.fills ?? []).find((fill) => fill.has(AssetId));
}

function hasPicture(world: World, entity: Entity): boolean {
	return getEntityTree(world, entity).some((child) => {
		const paint = child.get(Paint)?.value;
		return paint === PaintType.VIDEO || paint === PaintType.IMAGE;
	});
}

/** An adjustment layer acts on everything below the whole row, so a clip in a sequence places it over the sequence. */
export function slotOf(entity: Entity): Entity {
	let slot = entity;
	let parent = getParentNode(slot);
	while (parent && parent.has(Sequential)) {
		slot = parent;
		parent = getParentNode(slot);
	}
	return slot;
}

export function siblingBefore(entity: Entity): Entity | null {
	const slot = slotOf(entity);
	const siblings = getParentNode(slot)?.get(Cache)?.children ?? [];
	let index = siblings.indexOf(slot) - 1;
	while (index >= 0 && isAdjustmentLayer(siblings[index]!)) index--;
	const below = index >= 0 ? siblings[index] : undefined;
	return below && (below.has(Geometry) || below.has(Group)) ? below : null;
}

export function layersOver(slot: Entity): Entity[] {
	const siblings = getParentNode(slot)?.get(Cache)?.children ?? [];
	const layers: Entity[] = [];
	for (let index = siblings.indexOf(slot) + 1; index < siblings.length && isAdjustmentLayer(siblings[index]!); index++) {
		layers.push(siblings[index]!);
	}
	return layers;
}

function sceneOf(entity: Entity): Entity | null {
	let current: Entity | null = entity;
	while (current && !isScene(current)) current = getParentNode(current);
	return current;
}

/** The size of a layer that turns and scales about `point`: its box is never drawn, only its middle counts. */
export const pivotOn = (point: { x: number; y: number }) => ({ width: Math.max(1, Math.round(point.x * 2)), height: Math.max(1, Math.round(point.y * 2)) });

function pivotOf(world: World, slot: Entity, parent: Entity): { width: number; height: number } {
	const computed = store(world, Computed);
	const id = slot.id();
	const width = computed.width[id] ?? 0;
	const height = computed.height[id] ?? 0;
	const centerX = (computed.positionX[id] ?? 0) + (computed.originX[id] ?? 0) + width / 2;
	const centerY = (computed.positionY[id] ?? 0) + (computed.originY[id] ?? 0) + height / 2;
	if (width > 0 && height > 0 && centerX > 0 && centerY > 0) {
		return { width: Math.round(centerX * 2), height: Math.round(centerY * 2) };
	}
	return frameOf(world, parent);
}

export function clipAim(world: World, target: Entity): Aim {
	const slot = slotOf(target);
	return aimOver(slot, 'clip', pivotOf(world, slot, getParentNode(slot) ?? slot));
}

/** Everything up to and with `slot`. */
export const wholeAim = (world: World, slot: Entity): Aim => aimOver(slot, 'all', frameOf(world, getParentNode(slot) ?? slot));

function aimOver(slot: Entity, scope: Aim['scope'], { width, height }: { width: number; height: number }): Aim {
	const middle = { x: width / 2, y: height / 2 };
	return { at: 'all', slot, scope, box: { x: 0, y: 0, width, height }, point: middle, middle };
}

export function frameOf(world: World, parent: Entity): { width: number; height: number } {
	const computed = store(world, Computed);
	return {
		width: Math.round(computed.width[parent.id()] || 1920),
		height: Math.round(computed.height[parent.id()] || 1080),
	};
}

const round = (value: number) => Math.round(value * 1000) / 1000;
