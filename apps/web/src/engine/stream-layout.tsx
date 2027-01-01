/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Crops are stored as fractions of the source so they survive a frame the decoder has scaled.

import { createSignal } from 'solid-js';
import { Effect as EffectElement, Rect } from '@plan.video/reconciler';
import {
	Computed,
	Constraint,
	CornerRadius,
	Effect,
	EffectType,
	FrameRate,
	Hidden,
	MediaCrop,
	Muted,
	Name,
	Offset,
	Position,
	Rotation,
	Scale,
	Size,
	UniformScale,
	VideoDecoderHandle,
	findGeometryAsset,
	findGeometryAssetSource,
	getActiveEntity,
	getEntityChildren,
	getEntityTree,
	getNextName,
	getParentEntity,
	getSceneAncestor,
	getSelection,
	getSourceFrameAt,
	getSourceWindow,
	isGroup,
	isMask,
	isRect,
	isScene,
	isPointerInEntity,
	isSequence,
} from '@plan.video/runtime';
import { toast } from 'somoto';

import { findStreamLook } from '@/lib/facecam-find';
import { t } from '@/lib/i18n';
import { matchLayout } from '@/lib/layout-match';
import { postLayout } from '@/lib/post-builder';
import {
	CROP_LABELS,
	CROP_SHAPES,
	LAYOUT_HEIGHT,
	LAYOUT_WIDTH,
	cropStyle,
	getStreamLayout,
	layoutLines,
	placeCams,
	reshapeCrop,
	slotRounding,
	slotView,
	styleSlots,
	toPixels,
} from '@/lib/stream-layouts';

import { zoomToFitWhenSettled } from './camera';
import { getDocumentEditor } from './editor';
import { sceneHookCamera, setHookCamera } from './hook-camera';
import { resizeScene } from './scene-size';
import { ProjectConfig } from './traits';

import type { StreamLook } from '@/lib/facecam-find';
import type { LaidPiece } from '@/lib/layout-match';
import type { Box, CamSpots, CropId, CropShape, CropStyles, Crops, Slot } from '@/lib/stream-layouts';
import type { WorkflowLayout } from '@/lib/workflows';
import type { Point } from '@plan.video/runtime';
import type { Entity, World } from 'koota';

export type PreviewPlatform = 'tiktok' | 'shorts' | 'reels' | 'none';

type LayoutTarget = {
	scene: Entity;
	video: Entity;
	sequence: Entity | null;
	assetId: string;
	source: { width: number; height: number };
	/** Where the layout it's already in puts its layers. */
	drawn: { id: string; crops: Crops; spots: CamSpots; slots: Slot[] } | null;
};

const [target, setTarget] = createSignal<LayoutTarget | null>(null);
const [layoutId, setLayoutId] = createSignal('split');
const [crops, setCrops] = createSignal<Crops>({});
const [styles, setStyles] = createSignal<CropStyles>({});
/** Where floating cams were dragged to in the layout being adjusted. */
const [spots, setSpots] = createSignal<CamSpots>({});
const [platform, setPlatform] = createSignal<PreviewPlatform>('tiktok');
const [lookingIn, setLookingIn] = createSignal<LayoutTarget | null>(null);
/** The boxes have the room beside the preview, and the preview shows the result; else they take its place. */
const [cropsBeside, setCropsBeside] = createSignal(false);

const remembered = new Map<string, { crops: Crops; styles: CropStyles }>();
/** The person picked, moved or looked for something since the boxes opened. */
const [changed, setChanged] = createSignal(false);
/** What was last found in each video, by its asset. */
const looks = new Map<string, StreamLook>();
/** Boxes put there for the person: until they move one, a better guess replaces it. */
const guessed = new WeakSet<Box>();

/** Lets whoever opened the setup tell an applied layout from a cancelled one. */
const [lastApplied, setLastApplied] = createSignal<{ scene: Entity; layout: WorkflowLayout } | null>(null);
export { lastApplied as lastAppliedLayout };

export {
	cropsBeside,
	setCropsBeside,
	crops as layoutCrops,
	styles as layoutCropStyles,
	layoutId as activeLayoutId,
	changed as layoutChanged,
	platform as previewPlatform,
	setPlatform as setPreviewPlatform,
	target as layoutTarget,
};

export const activeLayout = () => getStreamLayout(layoutId());

export const layoutCropsPx = (): Crops => {
	const current = target();
	return current ? toPixels(crops(), current.source.width, current.source.height) : {};
};

const slotsWith = (placed: CamSpots, boxes: Crops = layoutCropsPx()): Slot[] => styleSlots(placeCams(activeLayout().slots(boxes), placed), styles());

export const layoutSlots = (): Slot[] => slotsWith(spots());

/** The part of each box that ends up in the video: a slot of another shape cuts the rest off. */
export function shownCrops(boxes: Crops = crops()): Crops {
	const current = target();
	if (!current) return {};
	const { width, height } = current.source;
	const px = toPixels(boxes, width, height);
	const shown: Crops = {};
	for (const slot of slotsWith(spots(), px)) {
		const box = px[slot.crop];
		if (!box || slot.blur || shown[slot.crop]) continue;
		const part = slotView(slot, box);
		shown[slot.crop] = { x: part.x / width, y: part.y / height, width: part.width / width, height: part.height / height };
	}
	return shown;
}

/** Whether giving the box another shape changes the video: most slots are one shape whatever goes in them. */
export function cropTakesShape(id: CropId): boolean {
	const current = target();
	const box = crops()[id];
	const slot = layoutSlots().find((entry) => entry.crop === id && !entry.blur);
	if (!current || !box || !slot) return false;
	if (slot.float) return true;
	const ratioAs = (aspect: number) => {
		const part = shownCrops({ ...crops(), [id]: reshapeCrop(box, aspect, current.source.width / current.source.height) })[id]!;
		return part.width / part.height;
	};
	return Math.abs(ratioAs(1) - ratioAs(4 / 3)) > 0.01;
}

type CamId = keyof CamSpots;

/** The floating cam at a point of the layout's frame, and the middle the layout itself gives it. */
export function layoutCamAt(point: Point): { id: CamId; box: Box; home: Point } | null {
	const isCam = (slot: Slot) => !!slot.float && !slot.blur && !!crops()[slot.crop] && (slot.crop === 'facecam' || slot.crop === 'facecam2');
	const holds = ({ box }: Slot) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
	const slot = layoutSlots().findLast((entry) => isCam(entry) && holds(entry));
	if (!slot) return null;
	const { box } = slotsWith({}).find((entry) => isCam(entry) && entry.crop === slot.crop)!;
	return { id: slot.crop as CamId, box: slot.box, home: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
}

/** `middle` on the layout's frame; null puts the cam back where the layout has it. */
export function setLayoutCamSpot(id: CamId, middle: Point | null): void {
	setChanged(true);
	setSpots(({ [id]: _, ...rest }) => (middle ? { ...rest, [id]: { x: middle.x / LAYOUT_WIDTH, y: middle.y / LAYOUT_HEIGHT } } : rest));
}

export const lookingForFacecam = () => !!target() && lookingIn() === target();

/** Without an `id`, the layout the video is already in, as it is. */
export function openStreamLayout(world: World, id?: string): void {
	let current = target();
	if (!current || !current.scene.isAlive() || !current.video.isAlive()) {
		const found = findTarget(world);
		if (!found) return;
		current = found;
		setTarget(found);
		const last = remembered.get(found.assetId);
		// Only what's saved knows a cam's own shape, which its layer's box can't be told apart by.
		const saved = isCut(world, found.video) ? world.get(ProjectConfig)?.layoutOf(found.scene) : null;
		const same = saved && (!found.drawn || found.drawn.id === saved.id) ? saved : null;
		setCrops({ ...last?.crops, ...(found.drawn ?? same)?.crops, ...wholeCams(found, same?.crops, last?.crops) });
		setStyles((same ?? last)?.styles ?? {});
		setChanged(!!id && id !== found.drawn?.id);
		id ??= found.drawn?.id ?? same?.id;
	} else if (id && id !== layoutId()) setChanged(true);

	const layout = getStreamLayout(id ?? 'split');
	setLayoutId(layout.id);
	setSpots((layout.id === current.drawn?.id && current.drawn.spots) || {});
	const game = crops().gameplay;
	// Cut for the shape of another layout's slot, it would come zoomed in; one the person placed stays.
	if (game && layout.id !== current.drawn?.id && game === current.drawn?.crops.gameplay && isUntouched(current.drawn, current.source)) guessed.add(game);
	setCrops(framed(current, layout.crops.map((spec) => spec.id)));

	const opened = current;
	const camera = crops().facecam;
	if (!looks.has(current.assetId) && camera && guessed.has(camera) && layout.crops.some((spec) => spec.id === 'facecam')) {
		// Not at once: a workflow sets its own boxes and applies them straight after opening.
		queueMicrotask(() => target() === opened && void lookForFacecam(world, false));
	}
}

/** The layout the scene's video is in; null when it's in none. */
export function sceneLayout(world: World, scene: Entity): WorkflowLayout | null {
	const saved = world.get(ProjectConfig)?.layoutOf(scene) ?? null;
	const video = largest(videoClips(world, scene).filter((clip) => !clip.has(Muted)));
	const drawn = video && drawnIn(world, scene, video)?.drawn;
	return drawn && drawn.id !== saved?.id ? { id: drawn.id, crops: drawn.crops } : saved;
}

/** The scene's main video, and the layout it's in, if any. */
export const mainVideo = (world: World): Pick<LayoutTarget, 'video' | 'source' | 'drawn'> | null => findTarget(world);

/** `box` is where it shows on the scene's frame, its corners rounded by `radius`; `crop` the part of the video in it. */
export type LayoutPart = { clip: Entity; box: Box; radius: number; crop: Box };

/** The face and the game of the layout on screen at `frame`, the playhead by default; null without both. */
export function layoutParts(world: World, frame?: number): { face: LayoutPart; game: LayoutPart } | null {
	const scene = getActiveEntity(world);
	if (!scene || !isScene(scene)) return null;
	const now = frame ?? scene.get(Computed)?.localTime ?? 0;
	const clips = videoClips(world, scene).filter((clip) => {
		const computed = clip.get(Computed);
		return !clip.has(Hidden) && !!computed && now >= computed.start && now < computed.end;
	});
	const video = largest(clips.filter((clip) => !clip.has(Muted))) ?? largest(clips);
	const laid = video && drawnIn(world, scene, video, now);
	const { face, game } = laid?.parts ?? {};
	return face && game ? { face, game } : null;
}

/** Puts the scene's video in a saved layout, its camera and game framed for this video. False when there's none to lay out. */
export function putStreamLayout(world: World, layout: WorkflowLayout): boolean {
	closeStreamLayout();
	openStreamLayout(world, layout.id);
	const current = target();
	if (!current) return false;
	setLayoutSetup(layout);
	setCrops(framed(current, activeLayout().crops.map((spec) => spec.id)));
	applyStreamLayout(world);
	return true;
}

/** The camera boxes a layout trimmed to its slots, as they were before: a layout with other slots shows more of them. */
function wholeCams({ drawn, source }: LayoutTarget, ...boxes: (Crops | undefined)[]): Crops {
	const whole: Crops = {};
	for (const id of ['facecam', 'facecam2'] as const) {
		const shown = drawn?.crops[id];
		const slot = drawn?.slots.find((entry) => entry.crop === id && !entry.blur);
		if (!shown || !slot) continue;
		const shows = (box: Box) => {
			const part = slotView(slot, toPixels({ [id]: box }, source.width, source.height)[id]!);
			return near(part, toPixels({ [id]: shown }, source.width, source.height)[id]!);
		};
		const box = boxes.map((crops) => crops?.[id]).find((entry) => entry && shows(entry));
		if (box) whole[id] = box;
	}
	return whole;
}

/** Whether the gameplay is cut where the layout itself would cut it. */
function isUntouched(drawn: { id: string; crops: Crops }, source: { width: number; height: number }): boolean {
	const { gameplay, ...others } = drawn.crops;
	const { slots, crops } = postLayout(drawn.id, source, others);
	const slot = slots.find((entry) => entry.crop === 'gameplay' && !entry.blur);
	if (!gameplay || !slot || !crops.gameplay) return false;
	const own = slotView(slot, crops.gameplay);
	return Math.abs(own.x / source.width - gameplay.x) < 0.01 && Math.abs(own.width / source.width - gameplay.width) < 0.01 && Math.abs(own.y / source.height - gameplay.y) < 0.01;
}

/** The boxes with `ids` placed where the video calls for them, unless the person put them somewhere. */
function framed(current: LayoutTarget, ids: CropId[]): Crops {
	const kept = Object.fromEntries(Object.entries(crops()).filter(([, box]) => !guessed.has(box))) as Crops;
	const look = looks.get(current.assetId);
	const { width, height } = current.source;
	const placed = postLayout(layoutId(), current.source, { ...(look?.crops.facecam ? { facecam: look.crops.facecam } : {}), ...kept }, look?.picture).crops;
	const next = { ...crops() };
	for (const id of ids) {
		const box = placed[id];
		if (kept[id] || !box) continue;
		next[id] = { x: box.x / width, y: box.y / height, width: box.width / width, height: box.height / height };
		guessed.add(next[id]);
	}
	return next;
}

const LOOK_SECONDS = 60;

/** The facecam and picture of the stretch of `video` around the playhead: streamers move their camera mid-stream. */
export async function lookAtVideo(world: World, video: Entity): Promise<StreamLook | null> {
	const asset = findGeometryAsset(world, video);
	const scene = getSceneAncestor(video);
	if (asset?.type !== 'VIDEO' || !scene) return null;
	const fps = world.get(FrameRate)?.value ?? 30;
	const shown = getSourceWindow(video);
	const from = Math.min(getSourceFrameAt(video, scene.get(Computed)?.localTime ?? 0) / fps - LOOK_SECONDS / 2, shown.out / fps - LOOK_SECONDS);
	const start = Math.max(shown.in / fps, from);
	const look = await findStreamLook(await asset.handle.getFile(), start, Math.min(shown.out / fps, start + LOOK_SECONDS));
	looks.set(asset.id, look);
	return look;
}

/** Puts the facecam's box on the face. `asked`: by the person, so it moves a box they placed and says when no one's there. */
export async function lookForFacecam(world: World, asked = true): Promise<void> {
	const current = target();
	if (!current || lookingForFacecam()) return;
	setLookingIn(current);
	try {
		const facecam = (await lookAtVideo(world, current.video))?.crops.facecam;
		if (target() !== current) return;
		if (facecam && asked) {
			const box = { ...facecam };
			guessed.add(box);
			setCrops((all) => ({ ...all, facecam: box }));
			setChanged(true);
		}
		// One deleted in the meantime stays deleted.
		if (facecam) setCrops(framed(current, activeLayout().crops.map((spec) => spec.id).filter((id) => crops()[id])));
		else if (asked) toast(t('No facecam found'), { description: t('Drag the Facecam box onto it instead.') });
	} catch (error) {
		console.warn('[layout] facecam not found', error);
		if (asked && target() === current) toast.error(t("The facecam couldn't be looked for"), { description: (error as Error).message });
	} finally {
		if (lookingIn() === current) setLookingIn(null);
	}
}

export function setLayoutSetup(saved: { crops?: Crops; styles?: CropStyles }): void {
	setCrops((current) => ({ ...current, ...saved.crops }));
	setStyles((current) => ({ ...current, ...saved.styles }));
}

export function setLayoutCrop(id: CropId, box: Box): void {
	setChanged(true);
	setCrops((current) => ({ ...current, [id]: box }));
}

export function setLayoutCropShape(id: CropId, shape: CropShape): void {
	setChanged(true);
	const current = target();
	const crop = shownCrops()[id];
	const aspect = CROP_SHAPES.find((item) => item.id === shape)?.aspect ?? null;
	if (current && crop && aspect) {
		setLayoutCrop(id, reshapeCrop(crop, aspect, current.source.width / current.source.height));
	}
	const round = layoutSlots().find((slot) => slot.crop === id && !slot.blur);
	const wasCircle = !!round && slotRounding(round) >= 99.5;
	setStyles((all) => {
		const style = cropStyle(all, id);
		const rounding = wasCircle && shape !== 'circle' ? 0 : style.rounding;
		return { ...all, [id]: { shape, rounding } };
	});
}

/** 0–100%. A circle given less becomes a square. */
export function setLayoutCropRounding(id: CropId, rounding: number): void {
	setChanged(true);
	setStyles((all) => {
		const style = cropStyle(all, id);
		const shape = style.shape === 'circle' && rounding < 100 ? 'square' : style.shape;
		return { ...all, [id]: { shape, rounding } };
	});
}

export function deleteLayoutCrop(id: CropId): void {
	setChanged(true);
	setCrops(({ [id]: _, ...rest }) => rest);
	setStyles(({ [id]: _, ...rest }) => rest);
}

export function closeStreamLayout(): void {
	const current = target();
	if (current) remembered.set(current.assetId, { crops: crops(), styles: styles() });
	setTarget(null);
}

/** For going on to something else: the preview already shows what was changed, so that stays. */
export function keepStreamLayout(world: World): void {
	if (!target()) return;
	if (changed()) applyStreamLayout(world);
	else closeStreamLayout();
}

export function getLayoutFrame(world: World): (HTMLCanvasElement | OffscreenCanvas) | null {
	const current = target();
	if (!current || !current.video.isAlive()) return null;
	const sequence = current.sequence?.isAlive() ? current.sequence : null;
	const clip = (sequence && atPlayhead(current.scene, unitClips(world, sequence))[0]) || current.video;
	const paint = findGeometryAssetSource(world, clip);
	const frame = paint?.get(VideoDecoderHandle)?.toBitmap() ?? null;
	if (!frame || frame.width === 0 || frame.height === 0) return null;
	return frame;
}

export function applyStreamLayout(world: World): void {
	const current = target();
	if (!current) return;
	const { scene, video, sequence, drawn } = current;
	if (!scene.isAlive() || !video.isAlive()) {
		closeStreamLayout();
		return;
	}

	const editor = getDocumentEditor(world);
	const slots = layoutSlots().filter((slot) => crops()[slot.crop]);
	if (!slots.length) return;

	const unit = sequence?.isAlive() && getParentEntity(video) === sequence ? sequence : video;
	const parent = getParentEntity(unit);
	// Clip Studio groups a clip's layers to grade and zoom them as one: out of the group they'd lose both.
	const home = parent && isGroup(parent) && inPlace(parent) ? parent : scene;
	if (parent !== home && !editor.reparent(unit, home)) {
		toast(t('Add a video first'));
		return;
	}

	const old = layoutCopies(world, scene, unit);
	if (old.length) editor.remove(old);

	// The original keeps the sound, so it takes the main gameplay slot.
	const mainIndex = Math.max(0, slots.findIndex((slot) => slot.crop === 'gameplay' && !slot.blur));
	const units: Entity[] = [];
	for (let i = 0; i < slots.length; i++) {
		if (i === mainIndex) {
			units.push(unit);
			continue;
		}
		const copy = editor.duplicateInPlace(unit)[0]?.copy;
		if (!copy) {
			toast(t('Could not copy the video'));
			return;
		}
		// A sequence's copy keeps only its footage: its pictures, text and sound would show twice.
		if (isSequence(copy)) {
			const kept = new Set(unitClips(world, copy));
			const rest = getEntityChildren(world, copy).filter((child) => !kept.has(child));
			if (rest.length) editor.remove(rest);
		}
		units.push(copy);
	}

	resizeScene(world, scene, LAYOUT_WIDTH, LAYOUT_HEIGHT);

	slots.forEach((slot, i) => {
		const placed = units[i]!;
		const label = slot.blur ? t('Background') : t(CROP_LABELS[slot.crop]);
		for (const clip of unitClips(world, placed)) {
			const asset = findGeometryAsset(world, clip);
			const source = asset && 'width' in asset ? { width: asset.width, height: asset.height } : { width: 0, height: 0 };
			const crop = toPixels(crops(), source.width, source.height)[slot.crop];
			if (crop) placeSlot(world, clip, slot, crop, source);
			if (placed !== unit) {
				editor.editProperty(clip, 'muted', true);
				editor.editProperty(clip, 'name', label);
			}
		}
		if (placed === unit) {
			for (const layer of new Set([unit, ...unitClips(world, unit)])) renamePart(world, layer, label);
			return;
		}
		editor.editProperty(placed, 'name', getNextName(world, label));
	});

	// Slots are listed back to front and the scene draws children in order, so they go where the original stood.
	const placedSet = new Set(units);
	const siblings = getEntityChildren(world, home);
	const anchor = siblings.slice(siblings.indexOf(unit) + 1).find((sibling) => !placedSet.has(sibling));
	for (const placed of units) editor.reparent(placed, home, anchor);
	if (drawn) moveLines(world, home, unit, drawn.slots, slots);

	// Saved with the project so a workflow saved from it takes the same crops.
	const used = new Set(activeLayout().crops.map((spec) => spec.id));
	const kept = <T,>(all: Partial<Record<CropId, T>>) =>
		Object.fromEntries(Object.entries(all).filter(([id]) => used.has(id as CropId))) as Partial<Record<CropId, T>>;
	const layout: WorkflowLayout = { id: layoutId(), crops: kept(crops()), styles: kept(styles()) };
	void world.get(ProjectConfig)?.setLayout(scene, layout);
	setLastApplied({ scene, layout });

	const camera = sceneHookCamera(world);
	if (camera) setHookCamera(world, camera);

	closeStreamLayout();
	editor.select(scene);
	zoomToFitWhenSettled(world);
}

/** A layer named after another part, such as "Gameplay 2", takes the name of the one it now shows. */
function renamePart(world: World, layer: Entity, label: string): void {
	const [, part, number = ''] = /^(.*?)( \d+)?$/.exec(layer.get(Name)?.value ?? '') ?? [];
	if (!part || part === label || !Object.values(CROP_LABELS).some((name) => t(name) === part)) return;
	getDocumentEditor(world).editProperty(layer, 'name', label + number);
}

/** The lines Clip Studio draws between and around the cams go where the layout now has them. */
function moveLines(world: World, home: Entity, unit: Entity, before: Slot[], after: Slot[]): void {
	const editor = getDocumentEditor(world);
	const boxOf = (entity: Entity) => ({ ...(entity.get(Position) ?? { x: 0, y: 0 }), ...(entity.get(Size) ?? { width: 0, height: 0 }) });
	const pools = { true: [] as Entity[], false: [] as Entity[] };
	for (const entity of getEntityChildren(world, home)) {
		if (!isRect(entity) || isMask(entity) || findGeometryAsset(world, entity) || !overlaps(entity, unit)) continue;
		const box = boxOf(entity);
		const line = layoutLines(before, Math.min(box.width, box.height)).find((drawn) => near(drawn.box, box));
		if (line) pools[`${line.outline}`].push(entity);
	}
	for (const outline of [true, false]) {
		const pool = pools[`${outline}`];
		if (!pool.length) continue;
		const { width, height } = boxOf(pool[0]!);
		const lines = layoutLines(after, Math.min(width, height)).filter((line) => line.outline === outline);
		lines.forEach((line, i) => {
			const entity = pool[i] ?? editor.duplicateInPlace(pool[0]!)[0]?.copy;
			if (!entity) return;
			for (const side of ['x', 'y', 'width', 'height'] as const) editor.editProperty(entity, side, Math.round(line.box[side]));
			if (outline) editor.editProperty(entity, 'cornerRadius', Math.round(line.radius));
		});
		if (pool.length > lines.length) editor.remove(pool.slice(lines.length));
	}
}

export type HeldCam = {
	cam: Entity;
	/** Takes the cam's other pieces and the line round it along to where it now is. */
	follow(): void;
	/** Closes the gap it left in the lines it stood on, and opens one where it is now. */
	drop(): void;
};

/** The cam standing on the picture under `point`, when `pressed` is the cam, the line round it or the video it stands on. */
export function holdCam(world: World, pressed: Entity, point: Point): HeldCam | null {
	const scene = getSceneAncestor(pressed);
	if (!scene) return null;
	const insets = videoClips(world, scene).filter((clip) => isInset(world, scene, clip));
	const under = atPlayhead(scene, insets).filter((clip) => isPointerInEntity(world, clip, point));
	const cam = under.includes(pressed) ? pressed : under.at(-1);
	if (!cam) return null;

	const box = shownBox(world, cam);
	const lines = [scene, ...getEntityChildren(world, scene).filter((child) => isGroup(child) && inPlace(child))]
		.flatMap((holder) => getEntityChildren(world, holder))
		.filter((entity) => isRect(entity) && !isMask(entity) && !findGeometryAsset(world, entity));
	const rings = lines.filter((entity) => near(shownBox(world, entity), box));
	if (pressed !== cam && !isVideoClip(world, pressed) && !rings.includes(pressed)) return null;

	const editor = getDocumentEditor(world);
	const placeOf = (entity: Entity): Point => ({ ...(entity.get(Position) ?? { x: 0, y: 0 }) });
	const from = placeOf(cam);
	const along = [...insets.filter((clip) => clip !== cam && near(shownBox(world, clip), box)), ...rings].map((entity) => ({ entity, at: placeOf(entity) }));
	const before = lines.length ? drawnIn(world, scene, cam) : null;
	return {
		cam,
		follow() {
			const now = placeOf(cam);
			for (const { entity, at } of along) {
				if (!entity.isAlive()) continue;
				editor.editProperty(entity, 'x', Math.round(at.x + now.x - from.x));
				editor.editProperty(entity, 'y', Math.round(at.y + now.y - from.y));
			}
		},
		drop() {
			if (!before?.drawn || !cam.isAlive()) return;
			const now = placeOf(cam);
			const after = now.x === from.x && now.y === from.y ? null : drawnIn(world, scene, cam);
			if (!after?.drawn) return;
			const parent = getParentEntity(after.game);
			const home = parent && isSequence(parent) ? getParentEntity(parent) : parent;
			if (home) moveLines(world, home, after.game, before.drawn.slots, after.drawn.slots);
		},
	};
}

/** A cut-out a layout put over the picture, as against a band as wide as the frame. */
function isInset(world: World, scene: Entity, clip: Entity): boolean {
	return isLayoutCopy(world, clip)
		&& !getEntityChildren(world, clip).some(isBlur)
		&& shownBox(world, clip).width < (scene.get(Size)?.width ?? 0) - 2;
}

const near = (a: Box, b: Box) => (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(a[side] - b[side]) <= 2);

/** The part of a layer its mask leaves, in the layer's own pixels. */
function cutOf(world: World, layer: Entity): Box {
	const mask = getEntityChildren(world, layer).find((child) => isMask(child) && isRect(child));
	return { ...(mask?.get(Position) ?? { x: 0, y: 0 }), ...((mask ?? layer).get(Size) ?? { width: 0, height: 0 }) };
}

function shownBox(world: World, layer: Entity): Box {
	const cut = cutOf(world, layer);
	const at = layer.get(Position) ?? { x: 0, y: 0 };
	return { ...cut, x: at.x + cut.x, y: at.y + cut.y };
}

/** Lays `videos` out as facecam over gameplay, by what was found in them. */
export function splitScreen(world: World, videos: Entity[]): void {
	const editor = getDocumentEditor(world);
	closeStreamLayout();
	for (const video of videos) {
		const scene = video.isAlive() ? getSceneAncestor(video) : null;
		if (!scene) continue;
		editor.activate(scene);
		editor.select(video);
		openStreamLayout(world, 'split');
		applyStreamLayout(world);
	}
}

/** A landscape video standing uncut in an upright scene: only its middle would show. */
function isAcross(world: World, video: Entity): boolean {
	return canAdjustFraming(world, video) && !isCut(world, video);
}

/** Offers the facecam its own part of the screen, when the video just added has one. `videos`: the pieces it was added in. */
export async function offerSplit(world: World, videos: (Entity | null)[]): Promise<void> {
	const added = videos.filter((video) => video !== null);
	const first = added[0];
	if (!first || !isAcross(world, first)) return;
	const look = await lookAtVideo(world, first).catch((error: unknown) => void console.warn('[layout] facecam not found', error));
	const still = () => added.filter((video) => video.isAlive() && isAcross(world, video));
	if (!look?.crops.facecam || target() || !still().length) return;
	toast(t('Facecam found'), {
		description: t('Split the screen between it and the game?'),
		duration: OFFER_MS,
		action: { label: t('Split screen'), onClick: () => splitScreen(world, still()) },
	});
}

const OFFER_MS = 12_000;

/** Whether `layer` is, or holds, a landscape video in an upright scene. */
export function canAdjustFraming(world: World, layer: Entity): boolean {
	const frame = (isScene(layer) ? layer : getSceneAncestor(layer))?.get(Size);
	if (!frame || frame.height <= frame.width) return false;
	const videos = isVideoClip(world, layer) ? [layer] : videoClips(world, layer);
	return videos.some((video) => {
		const asset = findGeometryAsset(world, video);
		return asset?.type === 'VIDEO' && asset.width > asset.height;
	});
}

/** The clip is the slot and the crop fills it, so layer, selection box and picture match; a mask only rounds corners. */
function placeSlot(world: World, clip: Entity, slot: Slot, crop: Box, source: { width: number; height: number }): void {
	const editor = getDocumentEditor(world);
	const { box } = slot;
	const shown = slotView(slot, crop);

	editor.editProperty(clip, 'keepAspectRatio', false);
	if ((clip.get(Rotation)?.value ?? 0) !== 0) editor.editProperty(clip, 'rotation', 0);
	if ((clip.get(UniformScale)?.value ?? 1) !== 1) editor.editProperty(clip, 'scale', 1);
	const flip = clip.get(Scale);
	if (flip && (flip.x !== 1 || flip.y !== 1)) {
		editor.editProperty(clip, 'scaleX', 1);
		editor.editProperty(clip, 'scaleY', 1);
	}
	const offset = clip.get(Offset);
	if (offset && (offset.x !== 0 || offset.y !== 0)) {
		editor.editProperty(clip, 'offsetX', 0);
		editor.editProperty(clip, 'offsetY', 0);
	}
	if (clip.has(Constraint)) {
		editor.editProperty(clip, 'constrainX', false);
		editor.editProperty(clip, 'constrainY', false);
	}
	editor.editProperty(clip, 'x', Math.round(box.x));
	editor.editProperty(clip, 'y', Math.round(box.y));
	editor.editProperty(clip, 'width', Math.round(box.width));
	editor.editProperty(clip, 'height', Math.round(box.height));

	const paint = findGeometryAssetSource(world, clip);
	if (paint && source.width > 0 && source.height > 0) {
		editor.editProperty(paint, 'objectFit', 'fill');
		editor.editProperty(paint, 'cropX', shown.x / source.width);
		editor.editProperty(paint, 'cropY', shown.y / source.height);
		editor.editProperty(paint, 'cropWidth', shown.width / source.width);
		editor.editProperty(paint, 'cropHeight', shown.height / source.height);
	}

	const children = getEntityChildren(world, clip);
	const stale = children.filter((child) => isMask(child) || isBlur(child));
	if (stale.length) editor.remove(stale);

	const radius = slot.radius ?? 0;
	if (radius > 0) {
		const name = getNextName(world, t({ message: 'Crop', context: 'noun' }));
		const width = Math.round(box.width);
		const height = Math.round(box.height);
		editor.insertElement(clip, () => (
			<Rect mask name={name} x={0} y={0} width={width} height={height} cornerRadius={radius} />
		));
	}
	if (slot.blur) {
		const blur = slot.blur;
		editor.insertElement(clip, () => <EffectElement type="blur" value={blur} />);
	}
}

function isBlur(entity: Entity): boolean {
	return entity.has(Effect) && entity.get(Effect)?.type === EffectType.LAYER_BLUR;
}

function isLayoutCopy(world: World, entity: Entity): boolean {
	return entity.has(Muted) && isCut(world, entity);
}

function isCut(world: World, entity: Entity): boolean {
	if (getEntityChildren(world, entity).some((child) => isMask(child))) return true;
	const paint = findGeometryAssetSource(world, entity);
	return paint?.has(MediaCrop) ?? false;
}

function unitClips(world: World, unit: Entity): Entity[] {
	if (!isSequence(unit)) return [unit];
	return getEntityChildren(world, unit).filter((child) => isVideoClip(world, child));
}

function layoutCopies(world: World, scene: Entity, unit: Entity): Entity[] {
	const own = new Set(unitClips(world, unit));
	const assets = new Set([...own].map((clip) => findGeometryAsset(world, clip)?.id).filter(Boolean));
	const copies = new Set<Entity>();
	for (const clip of videoClips(world, scene)) {
		if (own.has(clip) || !assets.has(findGeometryAsset(world, clip)?.id) || !isLayoutCopy(world, clip)) continue;
		const parent = getParentEntity(clip);
		// The same video later on is laid out on its own.
		if (!overlaps(clip, unit)) continue;
		const wholeSequence =
			parent !== null && parent !== unit && isSequence(parent) && unitClips(world, parent).every((other) => isLayoutCopy(world, other));
		copies.add(wholeSequence ? parent : clip);
	}
	return [...copies];
}

function overlaps(a: Entity, b: Entity): boolean {
	const [one, other] = [a.get(Computed), b.get(Computed)];
	return !!one && !!other && one.start < other.end && other.start < one.end;
}

/** A group that moves nothing in it, so a layout's own coordinates still hold inside. */
function inPlace(group: Entity): boolean {
	const at = group.get(Position);
	return (at?.x ?? 0) === 0 && (at?.y ?? 0) === 0 && (group.get(Rotation)?.value ?? 0) === 0 && (group.get(UniformScale)?.value ?? 1) === 1;
}

/** The layout `video` is in with the copies made of it, and the clip that's its gameplay, or its first person when there's none. */
function drawnIn(world: World, scene: Entity, video: Entity, now = scene.get(Computed)?.localTime ?? 0): { drawn: LayoutTarget['drawn']; game: Entity; parts: { face?: LayoutPart; game?: LayoutPart } } | null {
	const asset = findGeometryAsset(world, video);
	const frame = scene.get(Size);
	if (!asset || !('width' in asset) || !frame?.width || Math.abs(frame.width / frame.height - LAYOUT_WIDTH / LAYOUT_HEIGHT) > 0.01) return null;
	const span = video.get(Computed);
	const at = span && (now < span.start || now >= span.end) ? span.start : now;
	const clips = videoClips(world, scene).filter((clip) => {
		const computed = clip.get(Computed);
		return !!computed && at >= computed.start && at < computed.end && findGeometryAsset(world, clip)?.id === asset.id;
	});
	const pieces = clips.map((clip) => pieceOf(world, clip, LAYOUT_WIDTH / frame.width));
	if (pieces.some((piece) => !piece)) return null;
	const match = matchLayout(pieces as LaidPiece[], asset, world.get(ProjectConfig)?.layoutOf(scene)?.id);
	const main = match && (match.crops.gameplay ?? match.crops.facecam);
	const part = (crop: Box | undefined): LayoutPart | undefined => {
		const clip = crop && clips[pieces.findIndex((piece) => piece!.crop === crop)];
		if (!clip) return undefined;
		const rounded = getEntityChildren(world, clip).find((child) => isMask(child) && isRect(child)) ?? clip;
		return { clip, box: shownBox(world, clip), radius: rounded.get(CornerRadius)?.value ?? 0, crop };
	};
	return match && { drawn: match, game: clips[pieces.findIndex((piece) => piece!.crop === main)]!, parts: { face: part(match.crops.facecam), game: part(match.crops.gameplay) } };
}

/** A layer cut to its part by a crop, or by a mask as Clip Studio does; null when it's turned, scaled or in a group that is. */
function pieceOf(world: World, clip: Entity, scale: number): LaidPiece | null {
	const position = clip.get(Position);
	const size = clip.get(Size);
	if (!position || !size?.width || !size.height || !inPlaceUp(clip)) return null;
	const cut = cutOf(world, clip);
	const crop = findGeometryAssetSource(world, clip)?.get(MediaCrop) ?? { x: 0, y: 0, width: 1, height: 1 };
	return {
		crop: {
			x: crop.x + (cut.x / size.width) * crop.width,
			y: crop.y + (cut.y / size.height) * crop.height,
			width: (cut.width / size.width) * crop.width,
			height: (cut.height / size.height) * crop.height,
		},
		box: { x: (position.x + cut.x) * scale, y: (position.y + cut.y) * scale, width: cut.width * scale, height: cut.height * scale },
		blur: getEntityChildren(world, clip).some(isBlur),
		sound: !clip.has(Muted),
	};
}

function inPlaceUp(clip: Entity): boolean {
	if ((clip.get(Rotation)?.value ?? 0) !== 0 || (clip.get(UniformScale)?.value ?? 1) !== 1) return false;
	for (let parent = getParentEntity(clip); parent && !isScene(parent); parent = getParentEntity(parent)) {
		if (isGroup(parent) && !inPlace(parent)) return false;
	}
	return true;
}

function atPlayhead(scene: Entity, clips: Entity[]): Entity[] {
	const frame = scene.get(Computed)?.localTime ?? 0;
	return clips.filter((clip) => {
		const computed = clip.get(Computed);
		return !!computed && frame >= computed.start && frame < computed.end;
	});
}

function findTarget(world: World): LayoutTarget | null {
	const scene = getActiveEntity(world);
	if (!scene || !isScene(scene)) {
		toast(t('Add a video first'));
		return null;
	}

	const clips = videoClips(world, scene);
	const selection = getSelection(world);
	const holder = selection.find((entity) => (isSequence(entity) || isGroup(entity)) && getEntityTree(world, scene).includes(entity));
	const held = holder ? videoClips(world, holder) : [];
	const pool = held.length ? held : clips;
	// A muted clip is most likely a copy an earlier layout made; the one at the playhead shows a frame to crop on.
	const sound = pool.filter((clip) => !clip.has(Muted));
	const picked =
		selection.find((entity) => clips.includes(entity)) ??
		largest(atPlayhead(scene, sound)) ??
		largest(sound) ??
		largest(pool);
	if (!picked) {
		toast(t('Add a video first'));
		return null;
	}

	const laid = drawnIn(world, scene, picked);
	const own = findGeometryAsset(world, picked)?.id;
	// A copy a layout made has no sound: the clip it was copied from is the one to lay out.
	const original = isLayoutCopy(world, picked) && clips.find((clip) => !clip.has(Muted) && overlaps(clip, picked) && findGeometryAsset(world, clip)?.id === own);
	const video = laid?.game ?? (original || picked);

	const asset = findGeometryAsset(world, video);
	if (!asset || (asset.type !== 'VIDEO' && asset.type !== 'SEQUENCE') || asset.width <= 0 || asset.height <= 0) {
		toast(t('This video has no size yet'));
		return null;
	}

	const parent = getParentEntity(video);
	const sequence = parent && isSequence(parent) ? parent : null;
	return { scene, video, sequence, assetId: asset.id, source: { width: asset.width, height: asset.height }, drawn: laid?.drawn ?? null };
}

function largest(clips: Entity[]): Entity | null {
	let best: Entity | null = null;
	let bestArea = 0;
	for (const clip of clips) {
		const computed = clip.get(Computed);
		const area = (computed?.width ?? 0) * (computed?.height ?? 0);
		if (area > bestArea) {
			best = clip;
			bestArea = area;
		}
	}
	return best;
}

function videoClips(world: World, holder: Entity): Entity[] {
	const found: Entity[] = [];
	const visit = (parent: Entity) => {
		for (const child of getEntityChildren(world, parent)) {
			if (isMask(child) || isScene(child)) continue;
			if (isSequence(child)) {
				visit(child);
				continue;
			}
			if (isVideoClip(world, child)) found.push(child);
			if (isGroup(child)) visit(child);
		}
	};
	visit(holder);
	return found;
}

function isVideoClip(world: World, entity: Entity): boolean {
	if (!isRect(entity) || isMask(entity)) return false;
	const type = findGeometryAsset(world, entity)?.type;
	return type === 'VIDEO' || type === 'SEQUENCE';
}
