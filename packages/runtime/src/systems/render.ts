/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Runs identically against the editor and capture canvases; a no-op without a surface. Hit regions
// are pushed callback-less (see HitRegions); the app's input layer attaches its handlers.

import { Not, Or } from 'koota';

import { store } from '../world/store';
import {
	COMPOSITE_OPERATIONS, GeometryType, PaintType,
	TransitionDirection, TransitionEasing, TransitionType,
} from '../constants';
import {
	AdjustmentLayer, ChildOf, Hidden, Culled, Interactive, IsMask,
	ClipsContent, Geometry, Group, Paint, Color, Caption, ScaleMode, Sequential, Shader, Spill,
	BlendMode, Transition, TransitionIn, MixedCornerRadius,
	LocalTransform, WorldTransform, Computed, Cache,
	Host,
	Mode, FrameRate, Playback, Camera, Background, DefaultBackground, DEFAULT_BACKGROUND, RenderSurface,
	HitRegions,
	Root, TextPreset,
} from '../traits';
import { getEntityTree, getParentNode, getSceneAncestor } from '../queries/hierarchy';
import { isScene } from '../queries/predicates';
import { getPreviewScale, getViewMatrix } from '../queries/camera';
import { colorToHex } from '../utils/color';
import { sortByItemIndex } from '../utils/sort';
import { FAILED_COLOR, getGeneratingColor, getSourceFailure, isGenerating } from '../utils/generating';
import { applyStrokeStyle } from '../utils/stroke';
import { renderText } from '../utils/text';
import { renderTextPreset } from '../media/caption/text-preset';
import { getEdgeTransition, getTransitionPartner, getTransitionWindow } from '../utils/transition';
import { drawTransitionCut, drawTransitionEdge, posedDraw, transitionLook, type TransitionBox, type TransitionLook } from '../utils/transition-draw';
import { buildEffects, motionBlurAmount } from '../utils/effects';
import { adjustingLayers, restingTransform } from './transform';
import { gradeFilter } from '../utils/grade';
import { getIntrinsicPaint } from '../utils/time';
import { createLinearGradient, createRadialGradient } from './gradients';
import { getScaledImageProps, mediaCropPixels } from '../utils/media-fit';
import {
	resolveImageDecoder, resolveVideoDecoder,
	resolveCaptionDecoder, resolveShaderHost, resolveWaveformPeaks,
	type VideoBuffer, type VideoExporter,
} from '../media';
import { blurMotion, type MotionBlurred, type Rect } from '../media/motion-blur';
import { shutterTransforms } from '../utils/shutter';
import { invert2D, multiply2D, rectToQuad, scale2D, translate2D, type Mat2D } from '../math';

import type { Entity, World } from 'koota';
import type { Quad } from '../math/aabb';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const MISSING_ASSET_COLOR = '#5C2828';

function getCtx(world: World): Ctx2D {
	return world.get(RenderSurface)!.ctx!;
}

export function drawRectPath(world: World, entity: Entity): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);
	const eid = entity.id();
	const w = computed.width[eid]!;
	const h = computed.height[eid]!;

	const hasMixed = entity.has(MixedCornerRadius);
	let tl = hasMixed ? computed.cornerRadiusTopLeft[eid]! : computed.cornerRadius[eid]!;
	let tr = hasMixed ? computed.cornerRadiusTopRight[eid]! : tl;
	let br = hasMixed ? computed.cornerRadiusBottomRight[eid]! : tl;
	let bl = hasMixed ? computed.cornerRadiusBottomLeft[eid]! : tl;

	ctx.beginPath();

	if (tl === 0 && tr === 0 && br === 0 && bl === 0) {
		ctx.rect(0, 0, w, h);
	} else if (tl === tr && tr === br && br === bl) {
		ctx.roundRect(0, 0, w, h, tl);
	} else {
		// Clamp radii so adjacent corners don't exceed the edge length (CSS spec algorithm)
		const scale = Math.min(
			w / (tl + tr || 1),
			h / (tr + br || 1),
			w / (br + bl || 1),
			h / (bl + tl || 1),
			1,
		);
		if (scale < 1) {
			tl *= scale;
			tr *= scale;
			br *= scale;
			bl *= scale;
		}

		ctx.moveTo(tl, 0);
		ctx.lineTo(w - tr, 0);
		if (tr > 0) ctx.arcTo(w, 0, w, tr, tr);
		else ctx.lineTo(w, 0);
		ctx.lineTo(w, h - br);
		if (br > 0) ctx.arcTo(w, h, w - br, h, br);
		else ctx.lineTo(w, h);
		ctx.lineTo(bl, h);
		if (bl > 0) ctx.arcTo(0, h, 0, h - bl, bl);
		else ctx.lineTo(0, h);
		ctx.lineTo(0, tl);
		if (tl > 0) ctx.arcTo(0, 0, tl, 0, tl);
		else ctx.lineTo(0, 0);
	}

	ctx.closePath();
}

/**
 * Own Color (from Computed, so it animates), then own Paint, drawn before the Paint sub-entities so
 * it sits at the bottom of the stack. A shader paint first in the stack takes intrinsic media as its
 * input instead (see `renderShaderFill`), so the media isn't drawn here.
 */
export function renderIntrinsicFill(world: World, entity: Entity): void {
	if (entity.has(Color)) {
		const ctx = getCtx(world);
		const computed = store(world, Computed);
		const eid = entity.id();
		ctx.fillStyle = colorToHex(computed.color[eid] ?? 0);
		ctx.fill();
	}

	const intrinsic = getIntrinsicPaint(entity);
	if (intrinsic === PaintType.SURFACE) {
		const canvas = entity.get(Host)?.element;
		if (canvas instanceof HTMLCanvasElement) {
			const ctx = getCtx(world);
			const computed = store(world, Computed);
			const eid = entity.id();
			ctx.save();
			ctx.clip();
			ctx.drawImage(canvas, 0, 0, computed.width[eid]!, computed.height[eid]!);
			ctx.restore();
		}
		return;
	}
	if (intrinsic === PaintType.HTML) {
		renderHtmlFill(world, entity, entity);
		return;
	}

	const kind = mediaKind(intrinsic);
	if (kind === null) return;
	if (shaderInput(world, entity, store(world, Cache).fills[entity.id()] ?? [], 0) === entity) return;
	renderMedia(world, entity, entity, kind);
}

type MediaKind = 'IMAGE' | 'VIDEO';

function mediaKind(paint: PaintType | undefined): MediaKind | null {
	if (paint === PaintType.IMAGE) return 'IMAGE';
	if (paint === PaintType.VIDEO) return 'VIDEO';
	return null;
}

type MediaFrame = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;

// html-in-canvas (https://github.com/WICG/html-in-canvas). Chromium only,
// behind chrome://flags/#canvas-draw-element; the API surface is still
// moving, so every touchpoint is typed and isolated here.
type DrawElementContext = Ctx2D & {
	drawElementImage(source: Element | unknown, dx: number, dy: number, dw: number, dh: number): DOMMatrix;
};


// Roots whose last drawElementImage threw, so a persistent failure logs once
// rather than flooding the console; drawing again clears the entry.
const failedHtmlRoots = new WeakSet<HTMLElement>();

function renderHtmlFill(world: World, entity: Entity, source: Entity): void {
	const root = source.get(Host)?.element;
	const surface = world.get(RenderSurface);
	const ctx = surface?.ctx;
	if (!(ctx instanceof CanvasRenderingContext2D)) return;
	if (!(root instanceof HTMLElement)) return;

	const computed = store(world, Computed);
	const eid = entity.id();

	ctx.save();
	ctx.clip();

	const width = computed.width[eid]!;
	const height = computed.height[eid]!;
	root.style.width = `${width}px`;
	root.style.height = `${height}px`;

	try {
		(ctx as DrawElementContext).drawElementImage(root, 0, 0, width, height);
	} catch (error) {
		if (!failedHtmlRoots.has(root)) {
			failedHtmlRoots.add(root);
			console.error(`Error drawing <HtmlPaint> content: ${error instanceof Error ? `${error.name}: ${error.message}` : error}`);
		}
	}

	ctx.restore();
}

/** A failed decoder paints the missing-asset color. */
function renderMedia(world: World, entity: Entity, source: Entity, kind: MediaKind): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);
	const eid = entity.id();
	const w = computed.width[eid]!;
	const h = computed.height[eid]!;

	let frame: MediaFrame | null | undefined;
	let failed = false;
	let decoder: object | null = null;
	let video: VideoBuffer | VideoExporter | null = null;
	if (kind === 'IMAGE') {
		const image = resolveImageDecoder(world, source)?.decoder;
		frame = image?.getBitmap(w, h);
		failed = image?.failed ?? false;
		decoder = image ?? null;
	} else {
		const buffer = resolveVideoDecoder(world, source);
		frame = buffer?.toBitmap();
		failed = buffer?.errored ?? false;
		// An image sequence can't say which frame its canvas holds yet, so its blur would lag behind it.
		if (buffer && 'motionFrames' in buffer) decoder = video = buffer;
	}

	if (frame) {
		const mode = store(world, ScaleMode).value[source.id()] ?? 0;
		const crop = mediaCropPixels(world, source, frame.width, frame.height);
		const [dx, dy, sw, sh] = getScaledImageProps(mode, crop.width, crop.height, w, h);
		const blurred = decoder ? motionBlurred(world, entity, decoder, frame, video, crop, mode) : null;

		ctx.save();
		// Blur spilling past the box is already cut to it, so only a rounded box still clips.
		const square = store(world, Geometry).value[eid] === GeometryType.RECT && !entity.has(MixedCornerRadius) && !(computed.cornerRadius[eid]! > 0);
		if (!blurred?.pad || !square) ctx.clip();
		if (blurred) {
			const sx = sw / crop.width;
			const sy = sh / crop.height;
			const { image, pad } = blurred;
			ctx.drawImage(image, dx - (crop.x + pad) * sx, dy - (crop.y + pad) * sy, image.width * sx, image.height * sy);
		} else if (crop.x === 0 && crop.y === 0 && crop.width === frame.width && crop.height === frame.height) {
			ctx.drawImage(frame, dx, dy, sw, sh);
		} else {
			ctx.drawImage(frame, crop.x, crop.y, crop.width, crop.height, dx, dy, sw, sh);
		}

		ctx.restore();
	} else if (failed) {
		ctx.fillStyle = MISSING_ASSET_COLOR;
		ctx.fill();
	}
}

/** An image blurs only for the layer's own movement; footage also for what moves inside it. */
function motionBlurred(
	world: World, entity: Entity, owner: object, frame: MediaFrame,
	video: VideoBuffer | VideoExporter | null, crop: Rect, mode: number,
): MotionBlurred | null {
	const amount = motionBlurAmount(world, entity);
	if (amount <= 0) return null;

	const computed = store(world, Computed);
	const fit = (width: number, height: number): Mat2D => {
		const [dx, dy, sw, sh] = getScaledImageProps(mode, crop.width, crop.height, width, height);
		return multiply2D(multiply2D(translate2D(dx, dy), scale2D(sw / crop.width, sh / crop.height)), translate2D(-crop.x, -crop.y));
	};
	const transform = shutterTransforms(world, entity, amount, fit);

	// The box, in the frame's pixels, cut to the crop.
	const w = computed.width[entity.id()]!;
	const h = computed.height[entity.id()]!;
	const [dx, dy, sw, sh] = getScaledImageProps(mode, crop.width, crop.height, w, h);
	const left = Math.max(crop.x, crop.x - (dx * crop.width) / sw);
	const top = Math.max(crop.y, crop.y - (dy * crop.height) / sh);
	const right = Math.min(crop.x + crop.width, crop.x + ((w - dx) * crop.width) / sw);
	const bottom = Math.min(crop.y + crop.height, crop.y + ((h - dy) * crop.height) / sh);
	const visible = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };

	// The shutter is `amount` of one project frame; the footage's flow is per source frame.
	const fps = world.get(FrameRate)?.value ?? 30;
	const rate = Math.abs(computed.playbackRate[entity.id()] || 1);
	const footage = video ? amount * (video.asset.frameRate / fps) * rate : 0;
	const realtime = world.get(Mode)?.value === 'realtime';
	const playing = getSceneAncestor(entity)?.get(Playback)?.playing ?? false;
	return blurMotion({ owner, current: frame, frames: video?.motionFrames() ?? null, footage, transform, visible, realtime, playing });
}

export function renderFills(world: World, entity: Entity): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);
	const paintStore = store(world, Paint);
	const blendMode = store(world, BlendMode);
	const eid = entity.id();
	const fills = store(world, Cache).fills[eid] ?? [];

	for (let index = 0; index < fills.length; index++) {
		const fill = fills[index]!;
		if (fill.has(Hidden) || shaderConsumesFill(world, entity, fills, index)) continue;
		const fid = fill.id();
		const savedAlpha = ctx.globalAlpha;
		const savedCO = ctx.globalCompositeOperation;
		const bi = blendMode.value[fid] ?? 0;

		if (bi !== 0) {
			ctx.globalCompositeOperation = COMPOSITE_OPERATIONS[bi]!;
		}

		ctx.globalAlpha = savedAlpha * computed.opacity[fid]!;

		const paint = paintStore.value[fid];
		if (paint === PaintType.IMAGE) {
			renderMedia(world, entity, fill, 'IMAGE');
		} else if (paint === PaintType.VIDEO) {
			renderMedia(world, entity, fill, 'VIDEO');
		} else if (paint === PaintType.HTML) {
			renderHtmlFill(world, entity, fill);
		} else if (paint === PaintType.SURFACE) {
			const canvas = fill.get(Host)?.element;
			if (canvas instanceof HTMLCanvasElement) {
				ctx.save();
				ctx.clip();
				ctx.drawImage(canvas, 0, 0, computed.width[eid]!, computed.height[eid]!);
				ctx.restore();
			}
		} else if (paint === PaintType.SOLID) {
			ctx.fillStyle = colorToHex(computed.color[fid]!);
			ctx.fill();
		} else if (paint === PaintType.LINEAR_GRADIENT) {
			const w = computed.width[eid]!;
			const h = computed.height[eid]!;
			ctx.fillStyle = createLinearGradient(world, fill, ctx, w, h);
			ctx.fill();
		} else if (paint === PaintType.RADIAL_GRADIENT) {
			const w = computed.width[eid]!;
			const h = computed.height[eid]!;
			ctx.fillStyle = createRadialGradient(world, fill, ctx, w, h);
			ctx.fill();
		} else if (paint === PaintType.WAVEFORM) {
			renderWaveform(world, entity, fill);
		} else if (paint === PaintType.SHADER) {
			renderShaderFill(world, entity, fills, index);
		}

		ctx.globalCompositeOperation = savedCO;
		ctx.globalAlpha = savedAlpha;
	}
}

function shaderMediaKind(world: World, source: Entity): 'IMAGE' | 'VIDEO' | null {
	if (!source.has(Paint)) return null;
	const paint = store(world, Paint).value[source.id()];
	if (paint === PaintType.IMAGE) return 'IMAGE';
	if (paint === PaintType.VIDEO) return 'VIDEO';
	return null;
}

function shaderSourceBitmap(
	world: World,
	source: Entity,
	w: number,
	h: number,
): { source: GPUCopyExternalImageSource; width: number; height: number } | null {
	const kind = shaderMediaKind(world, source);

	if (kind === 'IMAGE') {
		const bitmap = resolveImageDecoder(world, source)?.decoder?.getBitmap(w, h);
		return bitmap ? { source: bitmap, width: bitmap.width, height: bitmap.height } : null;
	}
	if (kind === 'VIDEO') {
		const frame = resolveVideoDecoder(world, source)?.toBitmap();
		return frame ? { source: frame, width: frame.width, height: frame.height } : null;
	}
	return null;
}

/** Only the immediate neighbor counts: a hidden paint in between decouples the pair. */
function mediaBelow(world: World, entity: Entity, fills: Entity[], index: number): Entity | null {
	const source = index === 0 ? entity : fills[index - 1]!;
	if (source.has(Hidden)) return null;
	return shaderMediaKind(world, source) === null ? null : source;
}

/** Media this returns is drawn by the shader, not on its own, so it checks pipeline readiness and frame availability: a consumed media the shader then fails to draw would blank the element. */
function shaderInput(world: World, entity: Entity, fills: Entity[], index: number): Entity | null {
	const shader = fills[index];
	if (shader === undefined || store(world, Paint).value[shader.id()] !== PaintType.SHADER) return null;
	if (shader.has(Hidden)) return null;
	if (!resolveShaderHost(world, shader)?.ready) return null;

	const media = mediaBelow(world, entity, fills, index);
	if (media === null) return null;

	const computed = store(world, Computed);
	const w = computed.width[entity.id()]!;
	const h = computed.height[entity.id()]!;
	return shaderSourceBitmap(world, media, w, h) === null ? null : media;
}

function shaderConsumesFill(world: World, entity: Entity, fills: Entity[], index: number): boolean {
	return shaderInput(world, entity, fills, index + 1) === fills[index];
}

/** Samples the media below as the `source` texture; without media it runs procedurally over a transparent source. Before the pipeline is ready it draws nothing and the media draws normally. */
function renderShaderFill(world: World, entity: Entity, fills: Entity[], index: number): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);

	const host = resolveShaderHost(world, fills[index]!);
	if (!host?.ready) return;

	const eid = entity.id();
	const w = computed.width[eid]!;
	const h = computed.height[eid]!;

	// Anything but samplable media below runs the shader procedurally over a transparent source,
	// stacking like a normal paint.
	const media = mediaBelow(world, entity, fills, index);
	let input: ReturnType<typeof shaderSourceBitmap> = null;
	if (media !== null) {
		input = shaderSourceBitmap(world, media, w, h);
		if (!input) return;
	}

	const fit = input
		? getScaledImageProps(store(world, ScaleMode).value[media!.id()] ?? 0, input.width, input.height, w, h)
		: [0, 0, w, h] as [number, number, number, number];
	const fps = world.get(FrameRate)?.value ?? 30;
	const time = (computed.localTime[eid] ?? 0) / fps;

	ctx.save();
	ctx.clip();
	host.draw(ctx, w, h, input?.source ?? null, input?.width ?? 1, input?.height ?? 1, fit, time, store(world, Shader).uniforms[fills[index]!.id()] ?? null);
	ctx.restore();
}

function renderShadows(world: World, entity: Entity): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);

	const shadows = store(world, Cache).shadows[entity.id()];
	if (!shadows) return;

	ctx.save();
	const savedAlpha = ctx.globalAlpha;

	// ctx.shadowBlur/OffsetX/OffsetY are in device-pixel space and are not
	// affected by the current transform, so scale them up to match the
	// content transform (camera * resolution).
	const camera = world.get(Root)!.get(Camera);
	const resolution = (world.get(RenderSurface)?.resolution ?? 1) * getPreviewScale(world);
	const shadowScale = (camera?.a ?? 1) * resolution;

	for (const shadow of shadows) {
		if (shadow.has(Hidden)) continue;
		const sid = shadow.id();
		const color = colorToHex(computed.color[sid]!);
		ctx.shadowColor = color;
		ctx.fillStyle = color;
		ctx.globalAlpha = savedAlpha * computed.opacity[sid]!;
		ctx.shadowBlur = computed.blur[sid]! * shadowScale;
		ctx.shadowOffsetX = computed.offsetX[sid]! * shadowScale;
		ctx.shadowOffsetY = computed.offsetY[sid]! * shadowScale;
		ctx.fill();
	}

	ctx.restore();
}

function renderStrokes(world: World, entity: Entity): void {
	const ctx = getCtx(world);
	const eid = entity.id();
	const strokes = store(world, Cache).strokes[eid];
	if (!strokes) return;

	const computed = store(world, Computed);
	const blendMode = store(world, BlendMode);
	const paintStore = store(world, Paint);

	for (const stroke of strokes) {
		if (stroke.has(Hidden)) continue;
		const sid = stroke.id();
		const savedAlpha = ctx.globalAlpha;
		const savedCO = ctx.globalCompositeOperation;
		const bi = blendMode.value[sid] ?? 0;

		if (bi !== 0) {
			ctx.globalCompositeOperation = COMPOSITE_OPERATIONS[bi]!;
		}

		applyStrokeStyle(ctx, world, stroke);
		ctx.globalAlpha = savedAlpha * computed.opacity[sid]!;

		const paintType = paintStore.value[sid];
		if (paintType === PaintType.LINEAR_GRADIENT) {
			const w = computed.width[eid]!;
			const h = computed.height[eid]!;
			ctx.strokeStyle = createLinearGradient(world, stroke, ctx, w, h);
		} else if (paintType === PaintType.RADIAL_GRADIENT) {
			const w = computed.width[eid]!;
			const h = computed.height[eid]!;
			ctx.strokeStyle = createRadialGradient(world, stroke, ctx, w, h);
		} else {
			ctx.strokeStyle = colorToHex(computed.color[sid]!);
		}
		ctx.stroke();

		ctx.globalCompositeOperation = savedCO;
		ctx.globalAlpha = savedAlpha;
	}
}

function renderGenerating(world: World, entity: Entity): void {
	const errored = getSourceFailure(entity) !== undefined;
	if (!errored && !isGenerating(entity)) return;

	const ctx = getCtx(world);
	ctx.fillStyle = errored ? FAILED_COLOR : getGeneratingColor(world);
	ctx.fill();
}

const WAVEFORM_BAR_WIDTH = 6;
const WAVEFORM_BAR_GAP = 6;
const WAVEFORM_BAR_RADIUS = WAVEFORM_BAR_WIDTH / 2;
const WAVEFORM_MIN_BAR_HEIGHT = 4;
const WAVEFORM_PADDING = 12;
const WAVEFORM_BG_COLOR = '#202020';
const WAVEFORM_BG_RADIUS = 12;

function renderWaveform(world: World, entity: Entity, fill: Entity): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);

	const peaks = resolveWaveformPeaks(world, fill);
	if (!peaks || peaks.length === 0) return;

	const w = computed.width[entity.id()]!;
	const h = computed.height[entity.id()]!;

	ctx.save();
	ctx.clip();

	ctx.fillStyle = WAVEFORM_BG_COLOR;
	ctx.beginPath();
	ctx.roundRect(0, 0, w, h, WAVEFORM_BG_RADIUS);
	ctx.fill();

	const step = WAVEFORM_BAR_WIDTH + WAVEFORM_BAR_GAP;
	const availableWidth = w - WAVEFORM_PADDING * 2;
	const barCount = Math.floor(availableWidth / step);
	const maxBarHeight = h - WAVEFORM_PADDING * 2;
	if (barCount <= 0 || maxBarHeight <= 0) {
		ctx.restore();
		return;
	}

	const startX = WAVEFORM_PADDING + (availableWidth - barCount * step + WAVEFORM_BAR_GAP) / 2;

	ctx.fillStyle = '#ffffff';

	for (let i = 0; i < barCount; i++) {
		const peakIndex = Math.floor((i / barCount) * peaks.length);
		const value = (peaks[peakIndex] ?? 0) / 255;
		const barHeight = Math.max(value * maxBarHeight, WAVEFORM_MIN_BAR_HEIGHT);
		const x = startX + i * step;
		const y = (h - barHeight) / 2;

		ctx.beginPath();
		ctx.roundRect(x, y, WAVEFORM_BAR_WIDTH, barHeight, WAVEFORM_BAR_RADIUS);
		ctx.fill();
	}

	ctx.restore();
}

function renderShapeNode(world: World, entity: Entity): void {
	drawRectPath(world, entity);
	renderShadows(world, entity);
	renderIntrinsicFill(world, entity);
	renderFills(world, entity);
	renderGenerating(world, entity);
	renderStrokes(world, entity);
}

function renderTextNode(world: World, entity: Entity): void {
	if (entity.has(TextPreset)) renderTextPreset(world, entity);
	else renderText(world, entity);
}

function renderCaptionNode(world: World, entity: Entity): void {
	resolveCaptionDecoder(world, entity)?.draw(world, entity);
}

function renderTransition(world: World, scene: Entity, left: Entity): void {
	const computed = store(world, Computed);

	const currentTime = computed.localTime[scene.id()]!;

	const right = getTransitionPartner(world, left);
	if (!right) return;

	const win = getTransitionWindow(world, left, right);

	if (currentTime < win.start || currentTime >= win.end) return;

	const parent = getParentNode(left);
	if (parent === null) return;

	const ctx = getCtx(world);
	const box = transitionBox(world, left, right);
	const frame = { x: 0, y: 0, width: computed.width[parent.id()]!, height: computed.height[parent.id()]! };
	const draw = posedDraw(ctx, box, (side, to) => renderOnto(world, to, side === 0 ? left : right), !holdsHtml(world, left) && !holdsHtml(world, right));
	const completion = (currentTime - win.start) / (win.end - win.start);
	drawTransitionCut({ ctx, box, frame, picture: pictureIn(world, parent), draw, step: thirtieth(world, win.end - win.start) }, transitionSettings(world, Transition, left), completion);

	// Mark both partners as already drawn this frame so the parent's
	// children loop skips its plain renderNode pass for them.
	computed.visibility[left.id()] = 0;
	computed.visibility[right.id()] = 0;
}

/** On another canvas of the same size: masks are placed by their own transform, which is the surface's. */
function renderOnto(world: World, ctx: Ctx2D, clip: Entity): void {
	const surface = world.get(RenderSurface)!;
	if (surface.ctx === ctx) return renderNode(world, clip);
	world.set(RenderSurface, { ...surface, ctx });
	try {
		renderNode(world, clip);
	} finally {
		world.set(RenderSurface, surface);
	}
}

const holdsHtml = (world: World, clip: Entity) => getEntityTree(world, clip).some((entity) => entity.get(Paint)?.value === PaintType.HTML);

const thirtieth = (world: World, frames: number) => (world.get(FrameRate)?.value ?? 30) / 30 / Math.max(1, frames);

/** The union of both boxes through each local transform, so a clip away from the parent's origin still turns about its own middle. */
/** The whole scene's frame, in the units of what lies inside `parent`; nothing when `parent` is scaled away. */
export function pictureIn(world: World, parent: Entity): TransitionBox | undefined {
	const scene = isScene(parent) ? parent : getSceneAncestor(parent);
	if (!scene) return undefined;
	const { a, b, c, d, e, f } = store(world, WorldTransform);
	const placed = (entity: Entity): Mat2D => {
		const id = entity.id();
		return { a: a[id]!, b: b[id]!, c: c[id]!, d: d[id]!, e: e[id]!, f: f[id]! };
	};
	const computed = store(world, Computed);
	const [from, , to] = rectToQuad(multiply2D(invert2D(placed(parent)), placed(scene)), computed.width[scene.id()]!, computed.height[scene.id()]!);
	if (!Number.isFinite(from.x + from.y + to.x + to.y)) return undefined;
	return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
}

function transitionBox(world: World, ...clips: Entity[]): TransitionBox {
	const computed = store(world, Computed);
	const local = store(world, LocalTransform);
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const clip of clips) {
		const id = clip.id();
		const w = computed.width[id] ?? 0;
		const h = computed.height[id] ?? 0;
		const a = local.a[id] ?? 1, b = local.b[id] ?? 0, c = local.c[id] ?? 0;
		const d = local.d[id] ?? 1, e = local.e[id] ?? 0, f = local.f[id] ?? 0;
		for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
			const x = a * px + c * py + e;
			const y = b * px + d * py + f;
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
	}
	if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function transitionSettings(world: World, trait: typeof Transition | typeof TransitionIn, clip: Entity): TransitionLook {
	const traits = store(world, trait);
	const id = clip.id();
	return transitionLook(
		traits.type[id] ?? TransitionType.DISSOLVE,
		traits.direction[id] ?? TransitionDirection.AUTO,
		(traits.easing[id] ?? TransitionEasing.AUTO) as TransitionEasing,
		traits.color[id] ?? -1,
	);
}

function renderEdgeTransition(world: World, parent: Entity, clip: Entity): void {
	const computed = store(world, Computed);
	if (computed.visibility[clip.id()] === 0 || clip.has(Culled) || clip.has(Hidden) || clip.has(IsMask)) return;

	const playing = getEdgeTransition(world, clip, computed.localTime[parent.id()] ?? 0);
	if (!playing) return;

	const ctx = getCtx(world);
	const box = transitionBox(world, clip);
	const draw = posedDraw(ctx, box, (_, to) => renderOnto(world, to, clip), !holdsHtml(world, clip));
	const trait = playing.edge === 'in' ? TransitionIn : Transition;
	const look = transitionSettings(world, trait, clip);
	const step = thirtieth(world, store(world, trait).duration[clip.id()] ?? 1);
	drawTransitionEdge({ ctx, box, frame: box, picture: pictureIn(world, parent), draw, step }, look, playing.edge, playing.shown);

	computed.visibility[clip.id()] = 0;
}

export function renderNode(world: World, entity: Entity): void {
	const ctx = getCtx(world);
	const computed = store(world, Computed);
	const eid = entity.id();

	if (computed.visibility[eid] === 0 || entity.has(Culled)) return;

	if (entity.has(Interactive)) {
		world.get(HitRegions)?.list.push({
			target: { kind: 'entity', id: entity },
		});
	}

	if (entity.has(IsMask) || entity.has(Hidden)) return;
	if (entity.has(AdjustmentLayer)) return renderHeld(world, entity);

	ctx.save();
	if (spillOf(world, entity) === 'clip') keepToBox(world, entity);

	const local = store(world, LocalTransform);
	ctx.transform(
		local.a[eid]!,
		local.b[eid]!,
		local.c[eid]!,
		local.d[eid]!,
		local.e[eid]!,
		local.f[eid]!,
	);

	// WorldTransform is in full-surface device pixels; a reduced preview draws
	// everything else through a view already scaled down to match.
	const worldTransform = store(world, WorldTransform);
	const scale = getPreviewScale(world);
	for (const mask of store(world, Cache).masks[eid] ?? []) {
		if (mask.has(Hidden) || computed.visibility[mask.id()] === 0) continue;
		ctx.save();
		ctx.setTransform(
			worldTransform.a[mask.id()]! * scale,
			worldTransform.b[mask.id()]! * scale,
			worldTransform.c[mask.id()]! * scale,
			worldTransform.d[mask.id()]! * scale,
			worldTransform.e[mask.id()]! * scale,
			worldTransform.f[mask.id()]! * scale,
		);
		drawRectPath(world, mask);
		ctx.restore();
		ctx.clip();
	}

	// Opacity and blend mode. The store slot may hold a destroyed entity's
	// value (ids are recycled), so it is only readable behind has().
	ctx.globalAlpha *= computed.opacity[eid]!;
	const bi = entity.has(BlendMode) ? store(world, BlendMode).value[eid] ?? 0 : 0;
	if (bi !== 0) ctx.globalCompositeOperation = COMPOSITE_OPERATIONS[bi]!;

	// The node's own grade and effects go under whatever a scene or group around it set; the restore
	// below puts the filter back with the rest of the state.
	const grade = gradeFilter(world, entity);
	const effects = buildEffects(world, entity);

	if (grade !== null || effects !== null) {
		const inherited = ctx.filter;
		ctx.filter = [grade, effects, inherited === 'none' ? null : inherited].filter(Boolean).join(' ');
	}


	// A group has no Geometry, and the slot a recycled id left behind would
	// otherwise draw it as the text or rect that last had its id (and size it
	// to that text's empty glyphs).
	const geometry = entity.has(Geometry) ? store(world, Geometry).value[eid] : undefined;
	if (entity.has(Caption)) {
		renderCaptionNode(world, entity);
	} else if (geometry === GeometryType.TEXT) {
		renderTextNode(world, entity);
	} else if (geometry === GeometryType.RECT) {
		renderShapeNode(world, entity);
	}

	const children = store(world, Cache).children[eid] ?? [];
	if (children.length) {
		if (entity.has(ClipsContent)) {
			ctx.save();
			ctx.clip();
		}

		for (const child of drawOrder(world, entity, children)) {
			// A child playing a transition is drawn by its handler, which hides
			// it (and a partner) from the plain pass below for this frame.
			if (child.has(Transition)) renderTransition(world, entity, child);
			if (child.has(Transition) || child.has(TransitionIn)) renderEdgeTransition(world, entity, child);

			renderNode(world, child);
		}

		if (entity.has(ClipsContent)) {
			ctx.restore();
		}
	}

	ctx.restore();
}

/** Of the layers acting on `entity`; over the others wins. */
function spillOf(world: World, entity: Entity): 'front' | 'clip' | null {
	let spill: 'front' | 'clip' | null = null;
	for (const layer of adjustingLayers(world, entity)) spill = spill === 'front' ? spill : layer.get(Spill)?.value ?? spill;
	return spill;
}

/** Cuts to the box and masks `entity` has when no adjustment layer moves it; a sequence, to those of the clip now playing. */
function keepToBox(world: World, entity: Entity): void {
	const rest = restingTransform(world, entity);
	if (!rest) return;
	const ctx = getCtx(world);
	const local = store(world, LocalTransform);
	const visibility = store(world, Computed).visibility;
	const playing = entity.has(Sequential) ? (store(world, Cache).children[entity.id()] ?? []).find((child) => visibility[child.id()] !== 0 && !child.has(Hidden)) : entity;
	if (!playing) return;

	const cut = (shape: Entity, ...within: Entity[]) => {
		const before = ctx.getTransform();
		ctx.transform(rest.a, rest.b, rest.c, rest.d, rest.e, rest.f);
		for (const each of [...within, shape]) {
			if (each === entity) continue;
			const id = each.id();
			ctx.transform(local.a[id]!, local.b[id]!, local.c[id]!, local.d[id]!, local.e[id]!, local.f[id]!);
		}
		drawRectPath(world, shape);
		ctx.setTransform(before);
		ctx.clip();
	};
	cut(playing);
	for (const mask of store(world, Cache).masks[playing.id()] ?? []) {
		if (!mask.has(Hidden) && visibility[mask.id()] !== 0) cut(mask, playing);
	}
}

/** Back to front, with what an adjustment layer brings to the front over the videos and shapes that stand beside it. */
export function drawOrder(world: World, parent: Entity, children: readonly Entity[]): readonly Entity[] {
	const raised = children.filter((child) => !child.has(AdjustmentLayer) && spillOf(world, child) === 'front');
	if (!raised.length) return children;

	const order = [...children];
	for (const child of raised) {
		const from = order.indexOf(child);
		let to = from;
		for (let index = from + 1; index < order.length; index++) {
			const above = order[index]!;
			if (above.has(AdjustmentLayer) || above.has(Hidden) || store(world, Computed).visibility[above.id()] === 0) continue;
			if (!standsBeside(world, parent, above)) break;
			to = index;
		}
		order.splice(from, 1);
		order.splice(to, 0, child);
	}
	return order;
}

/** A video or a plain shape, such as the line between two of them, that leaves some of the frame free. */
function standsBeside(world: World, parent: Entity, entity: Entity): boolean {
	const computed = store(world, Computed);
	const box = transitionBox(world, entity);
	const frame = { width: computed.width[parent.id()]!, height: computed.height[parent.id()]! };
	if (box.x < 2 && box.y < 2 && box.x + box.width > frame.width - 2 && box.y + box.height > frame.height - 2) return false;
	const paints = getEntityTree(world, entity).map((node) => node.get(Paint)?.value);
	if (paints.includes(PaintType.VIDEO)) return true;
	return entity.get(Geometry)?.value === GeometryType.RECT && !entity.has(Caption) && !paints.includes(PaintType.IMAGE);
}

/** Its grade and effects belong to the clips beneath, so what is drawn inside it (a flash, a vignette) goes over those unfiltered. */
function renderHeld(world: World, layer: Entity): void {
	const ctx = getCtx(world);
	const local = store(world, LocalTransform);
	const id = layer.id();
	ctx.save();
	ctx.transform(local.a[id]!, local.b[id]!, local.c[id]!, local.d[id]!, local.e[id]!, local.f[id]!);
	for (const child of store(world, Cache).children[id] ?? []) renderNode(world, child);
	ctx.restore();
}

/** Call after transformSystem. A no-op without a render surface (headless world). */
export function renderSystem(world: World): void {
	const surface = world.get(RenderSurface);
	const ctx = surface?.ctx;
	const canvas = surface?.canvas;
	if (!ctx || !canvas) return;

	const cw = canvas.width;
	const ch = canvas.height;

	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, cw, ch);

	// The stage background is a preview-only affordance; offline encoding
	// renders just the scene onto a transparent canvas (the scene paints its
	// own fill if it has one).
	if (world.get(Mode)?.value === 'realtime') {
		const background = world.get(Root)!.get(Background)?.value ?? 0;
		ctx.fillStyle = colorToHex(background === DEFAULT_BACKGROUND ? world.get(DefaultBackground)?.value ?? background : background);
		ctx.fillRect(0, 0, cw, ch);
		world.get(HitRegions)?.list.push({
			target: { kind: 'hud', id: 'canvas', quad: getCanvasQuad(cw, ch) },
		});
	}

	// A reduced preview draws the scene into the top-left corner at its share
	// of the size, then stretches that corner over the whole canvas. The same
	// canvas rather than a buffer, so HTML paints (which only draw onto the
	// canvas that holds them) still draw.
	const scale = getPreviewScale(world);
	const width = scale < 1 ? Math.min(cw, Math.ceil(cw * scale)) : cw;
	const height = scale < 1 ? Math.min(ch, Math.ceil(ch * scale)) : ch;

	if (scale < 1) {
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, width, height);
		ctx.clip();
	}

	const view = getViewMatrix(world);
	ctx.setTransform(view.a * scale, view.b * scale, view.c * scale, view.d * scale, view.e * scale, view.f * scale);

	// Render top-level nodes, back to front by their place in the document.
	// The query alone is no order: a node coming back into view (Culled
	// removed) rejoins it at the end, which would paint it over the rest.
	const stage = world.get(Root)!;
	for (const entity of [...world.query(Or(Geometry, Group), ChildOf(stage), Not(Culled))].sort(sortByItemIndex)) {
		renderNode(world, entity);
	}

	if (scale < 1) {
		ctx.restore();
		ctx.save();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalCompositeOperation = 'copy';
		ctx.imageSmoothingEnabled = true;
		ctx.drawImage(canvas, 0, 0, width, height, 0, 0, width / scale, height / scale);
		ctx.restore();
	}
}

function getCanvasQuad(width: number, height: number): Quad {
	return [
		{ x: 0, y: 0 },
		{ x: width, y: 0 },
		{ x: width, y: height },
		{ x: 0, y: height },
	];
}
