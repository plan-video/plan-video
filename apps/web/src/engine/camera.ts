/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** The camera is the project's, so every move is reported to the document, as a pan is. */

import {
	Position,
	Root,
	Size,
	focusEntities,
	focusRect,
	getActiveEntity,
	getCamera,
	getCameraMatrix,
	getContentBounds,
	getEntityChildren,
	getSelection,
	getViewport,
	setCameraZoom,
	zoomCameraBy,
} from '@plan.video/runtime';

import { getDocumentEditor } from './editor';
import { SceneNames } from './traits';

import type { Rect } from '@plan.video/runtime';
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

function reportCamera(world: World): void {
	getDocumentEditor(world).reportEdit(world.get(Root)!, 'camera', getCameraMatrix(world));
}

export function zoomBy(world: World, factor: number): void {
	zoomCameraBy(world, factor);
	reportCamera(world);
}

/** 1 is 100%. */
export function zoomTo(world: World, scale: number): void {
	setCameraZoom(world, scale);
	reportCamera(world);
}

/** Room left around a fitted scene, in CSS pixels. 56 still clears the action bar under it. */
export function fitPadding(world: World): number {
	return world.get(SceneNames)?.always ? 80 : 56;
}

export function zoomToFit(world: World): void {
	const padding = fitPadding(world);
	const bounds = emptyFrame ?? union(getContentBounds(world), fitAround?.(world) ?? null);
	if (bounds) focusRect(world, bounds, padding);
	reportCamera(world);
}

const SETTLED_FRAMES = 6;
const SETTLE_TIMEOUT_MS = 1000;
/** Content bounds are drawn on-screen boxes, so a resize reaches them a frame or two later. */
const BOUNDS_LAG_FRAMES = 3;

/** Refits until the canvas holds still: a panel opening next to it animates its width. */
export function zoomToFitWhenSettled(world: World): void {
	zoomToFit(world);
	let last = getViewport(world);
	let still = 0;
	let ticks = 0;
	const started = performance.now();
	const tick = () => {
		const viewport = getViewport(world);
		if (++ticks === BOUNDS_LAG_FRAMES) zoomToFit(world);
		if (viewport && (viewport.width !== last?.width || viewport.height !== last?.height)) {
			last = viewport;
			still = 0;
			zoomToFit(world);
		} else {
			still++;
		}
		if (still < SETTLED_FRAMES && performance.now() - started < SETTLE_TIMEOUT_MS) requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}

/** A box already in view is left where it is. The box may not be laid out yet. */
export function bringRectIntoView(world: World, rect: Rect): void {
	const viewport = getViewport(world);
	const { a, d, e, f } = getCamera(world);
	const left = a * rect.x + e;
	const top = d * rect.y + f;
	const inView = viewport
		&& left >= 0 && top >= 0
		&& left + a * rect.width <= viewport.width
		&& top + d * rect.height <= viewport.height;
	if (inView) return;
	focusRect(world, rect);
	reportCamera(world);
}

export function zoomToSelection(world: World): void {
	const selected = getSelection(world);
	if (!selected.length) return;

	focusEntities(world, selected);
	reportCamera(world);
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

let openingRun = 0;

/**
 * A saved camera is an offset for the window it was taken in, and a new world's
 * camera frames a scene cornered at the origin, so neither is reused. Not
 * reported: opening a project should not rewrite its file.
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
		const rect = stageContentRect(world);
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
