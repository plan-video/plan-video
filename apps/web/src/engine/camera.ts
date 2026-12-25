/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** The preview holds the open scene: it can be looked at closer, never scrolled away from. */

import {
	Position,
	Root,
	Size,
	focusEntities,
	focusRect,
	getActiveEntity,
	getCamera,
	getCameraScale,
	getEntityBounds,
	getEntityChildren,
	getSelection,
	getViewport,
	panCamera,
	setCamera,
	zoomCameraAt,
} from '@plan.video/runtime';

import { clamp } from '@/utils';

import { hasSeveralScenes } from './scene-list';
import { SceneNames } from './traits';

import type { Point, Rect } from '@plan.video/runtime';
import type { Entity, World } from 'koota';

/** Zoom to fit frames this rect until a scene exists. */
let emptyFrame: Rect | null = null;

export function setEmptyFrame(rect: Rect | null): void {
	emptyFrame = rect;
}

/** Drawn around the scene but not part of it, like a network preview's phone screen: zoom to fit frames it too. */
let fitAround: ((world: World) => Rect | null) | null = null;

export function setFitAround(frame: ((world: World) => Rect | null) | null): void {
	fitAround = frame;
}

function union(a: Rect | null, b: Rect | null): Rect | null {
	if (!a || !b) return a ?? b;
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return {
		x,
		y,
		width: Math.max(a.x + a.width, b.x + b.width) - x,
		height: Math.max(a.y + a.height, b.y + b.height) - y,
	};
}

/** What the preview shows: the open scene, with what is drawn around it. */
function shownRect(world: World): Rect | null {
	return emptyFrame ?? union(coverRect(world), fitAround?.(world) ?? null);
}

/** Where the scene starts along one side of the view: in the middle while it fits, otherwise with no gap at either end. */
export function holdAxis(start: number, length: number, view: number, padding: number): number {
	if (length <= view - padding * 2) return (view - length) / 2;
	return clamp(start, view - padding - length, padding);
}

function holdView(world: World): void {
	const rect = shownRect(world);
	const viewport = getViewport(world);
	if (!rect || !viewport) return;
	const { a, d, e, f } = getCamera(world);
	const padding = fitPadding(world);
	const left = a * rect.x;
	const top = d * rect.y;
	setCamera(world, {
		e: holdAxis(left + e, a * rect.width, viewport.width, padding) - left,
		f: holdAxis(top + f, d * rect.height, viewport.height, padding) - top,
	});
}

/** The furthest out it goes past the whole video, as a share of the fitted size. */
const ZOOM_OUT_LIMIT = 0.25;

/** The whole video, or further out while a selected layer's handles are past its edges. */
function leastScale(world: World, rect: Rect, viewport: { width: number; height: number }): number {
	const padding = fitPadding(world);
	const fit = (width: number, height: number) => Math.min(1, (viewport.width - padding * 2) / width, (viewport.height - padding * 2) / height);
	const whole = fit(rect.width, rect.height);
	const layers = getEntityBounds(world, getSelection(world));
	if (!layers) return whole;
	// The video stays in the middle, so what sticks out on one side takes the same room on the other.
	const past = (start: number, end: number, from: number, to: number) => Math.max(0, start - from, to - end) * 2;
	const width = rect.width + past(rect.x, rect.x + rect.width, layers.x, layers.x + layers.width);
	const height = rect.height + past(rect.y, rect.y + rect.height, layers.y, layers.y + layers.height);
	return Math.max(whole * ZOOM_OUT_LIMIT, fit(width, height));
}

/** At a point of the canvas, in CSS pixels; its middle by default. */
export function zoomBy(world: World, factor: number, at?: Point): void {
	// Nothing to look at closer yet.
	if (emptyFrame) return;
	const rect = shownRect(world);
	const viewport = getViewport(world);
	const scale = getCameraScale(world);
	if (!rect || !viewport || scale <= 0) return;
	// Already further out than allowed, after a deselect: it stays there rather than jump in.
	const least = Math.min(1, leastScale(world, rect, viewport) / scale);
	zoomCameraAt(world, at?.x ?? viewport.width / 2, at?.y ?? viewport.height / 2, Math.max(factor, least));
	holdView(world);
}

/** 1 is 100%. */
export function zoomTo(world: World, scale: number): void {
	zoomBy(world, scale / getCameraScale(world));
}

/** Only does something zoomed in. */
export function panBy(world: World, dx: number, dy: number): void {
	panCamera(world, dx, dy);
	holdView(world);
}

/** Room left around a fitted scene, in CSS pixels: the video fills its panel, unless its name is shown over it. */
export function fitPadding(world: World): number {
	if (world.get(SceneNames)?.always && hasSeveralScenes(world)) return 36;
	return 12;
}

export function zoomToFit(world: World): void {
	const rect = shownRect(world);
	if (rect) focusRect(world, rect, fitPadding(world));
}

const SETTLED_FRAMES = 6;
const SETTLE_TIMEOUT_MS = 1000;

/** The latest fit of each world whose canvas may still be changing size. */
const fitting = new WeakMap<World, object>();

/** Called as the canvas changes size, before it's drawn: a frame later, the video would trail its panel. */
export function keepFitting(world: World): void {
	if (fitting.has(world)) zoomToFit(world);
}

/** Refits until the canvas holds still: a panel opening next to it animates its width. */
export function zoomToFitWhenSettled(world: World): void {
	zoomToFit(world);
	const fit = {};
	fitting.set(world, fit);
	let last = getViewport(world);
	let still = 0;
	const started = performance.now();
	const tick = () => {
		if (fitting.get(world) !== fit) return;
		const viewport = getViewport(world);
		if (viewport && (viewport.width !== last?.width || viewport.height !== last?.height)) {
			last = viewport;
			still = 0;
		} else {
			still++;
		}
		if (still < SETTLED_FRAMES && performance.now() - started < SETTLE_TIMEOUT_MS) requestAnimationFrame(tick);
		else fitting.delete(world);
	};
	requestAnimationFrame(tick);
}

export function zoomToSelection(world: World): void {
	const selected = getSelection(world);
	if (!selected.length) return;

	focusEntities(world, selected);
	holdView(world);
}

/** The nearest point of the open scene, so what lands beside it goes in it. */
export function pointInScene(world: World, point: Point): Point {
	const rect = coverRect(world);
	if (!rect) return point;
	return { x: clamp(point.x, rect.x, rect.x + rect.width), y: clamp(point.y, rect.y, rect.y + rect.height) };
}

function entityRect(entity: Entity): Rect | null {
	const position = entity.get(Position);
	const size = entity.get(Size);
	if (!position || !size || size.width <= 0 || size.height <= 0) return null;
	return { x: position.x, y: position.y, width: size.width, height: size.height };
}

export function stageContentRect(world: World): Rect | null {
	const root = world.get(Root);
	if (!root) return null;

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const child of getEntityChildren(world, root)) {
		const rect = entityRect(child);
		if (!rect) continue;
		minX = Math.min(minX, rect.x);
		minY = Math.min(minY, rect.y);
		maxX = Math.max(maxX, rect.x + rect.width);
		maxY = Math.max(maxY, rect.y + rect.height);
	}
	if (!(maxX > minX) || !(maxY > minY)) return null;
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function coverRect(world: World): Rect | null {
	const active = getActiveEntity(world);
	if (active) {
		const rect = entityRect(active);
		if (rect) return rect;
	}
	return stageContentRect(world);
}

/** Where the video, or the empty project's frame for one, is seen in the preview, in the canvas's CSS pixels. */
export function videoInView(world: World): Rect | null {
	const rect = emptyFrame ?? coverRect(world);
	const viewport = getViewport(world);
	if (!rect || !viewport) return null;
	const { a, d, e, f } = getCamera(world);
	const x = Math.max(0, a * rect.x + e);
	const y = Math.max(0, d * rect.y + f);
	const width = Math.min(viewport.width, a * (rect.x + rect.width) + e) - x;
	const height = Math.min(viewport.height, d * (rect.y + rect.height) + f) - y;
	return width > 0 && height > 0 ? { x, y, width, height } : null;
}

let openingRun = 0;

/**
 * A saved camera is an offset for the window it was taken in, and a new world's
 * camera frames a scene cornered at the origin, so neither is reused.
 */
export function settleOpeningView(world: World, alive: () => boolean = () => true): void {
	const run = ++openingRun;
	let last = getViewport(world);
	let still = 0;
	const started = performance.now();
	const step = () => {
		if (run !== openingRun || !alive()) return;

		const viewport = getViewport(world);
		if (!viewport || viewport.width <= 0 || viewport.height <= 0) {
			if (performance.now() - started < SETTLE_TIMEOUT_MS) requestAnimationFrame(step);
			return;
		}
		const rect = coverRect(world);
		if (!rect) {
			// A scene can land a frame after the mount. An empty project never does:
			// its placeholder frames itself.
			const root = world.get(Root);
			const hasScene = !!root && getEntityChildren(world, root).length > 0;
			if (hasScene && performance.now() - started < SETTLE_TIMEOUT_MS) requestAnimationFrame(step);
			return;
		}

		focusRect(world, rect, fitPadding(world));
		if (!last || viewport.width !== last.width || viewport.height !== last.height) {
			last = viewport;
			still = 0;
		} else {
			still++;
		}
		if (still < SETTLED_FRAMES && performance.now() - started < SETTLE_TIMEOUT_MS) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}
