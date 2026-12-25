/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// View state lives on the shown scene's `Timeline` trait and is written through the store,
// not `entity.set`: a scroll is not a project edit, so nothing should observe it. It reaches
// the file as `<scene timeline>`, reported by the controller (see `./controller`).

import { Cache, ClipDragOrigin, Computed, FrameRate, Timeline, TrimDragOrigin, getActiveEntity, store } from '@plan.video/runtime';

import { prefersLessMotion } from '@/lib/motion';

import { getEditHistory } from '../history';
import {
	DEFAULT_TIMELINE_RESOLUTION,
	MAX_TIMELINE_RESOLUTION,
	MIN_FIT_SECONDS,
	MIN_ZOOMED_OUT_SECONDS,
	RULER_HEIGHT,
	TIMELINE_END_ROOM,
	TIMELINE_PADDING_LEFT,
} from './config';
import { glideAt, type View } from './glide';
import { TimelineSurface } from './surface';

import { Or } from 'koota';

import type { Entity, World } from 'koota';

export function getTimelineScene(world: World): Entity | null {
	return getActiveEntity(world);
}

/** The scroll starts slightly negative so frame 0 sits a padding's width in from the left edge. */
export function ensureTimelineView(world: World, scene: Entity): void {
	if (scene.has(Timeline)) return;

	scene.add(Timeline);

	const view = store(world, Timeline);
	const eid = scene.id();
	view.resolution[eid] = DEFAULT_TIMELINE_RESOLUTION;
	view.scrollX[eid] = -TIMELINE_PADDING_LEFT / DEFAULT_TIMELINE_RESOLUTION;
	view.scrollY[eid] = 0;

	updateTimelineTransform(world, scene);
}

/** Pixels per frame; never 0, which would collapse the timeline onto one column. */
export function getResolution(world: World, scene: Entity): number {
	return store(world, Timeline).resolution[scene.id()] || DEFAULT_TIMELINE_RESOLUTION;
}

/** In frames, not pixels, so zoom does not move it. */
export function getScrollX(world: World, scene: Entity): number {
	return store(world, Timeline).scrollX[scene.id()] ?? 0;
}

/** In pixels. */
export function getScrollY(world: World, scene: Entity): number {
	return store(world, Timeline).scrollY[scene.id()] ?? 0;
}

/** Not the scene's `duration`: that starts counting at its first clip, and a fixed one can end before its last. */
function getContentEnd(world: World, scene: Entity): number {
	const computed = store(world, Computed);
	let end = computed.end[scene.id()] ?? 0;
	for (const child of scene.get(Cache)?.children ?? []) {
		if (!computed.empty[child.id()]) end = Math.max(end, computed.end[child.id()] ?? 0);
	}
	return end;
}

/** The furthest the view goes: a little past the last clip, or just far enough to show a playhead beyond that. */
export function getMaxScrollX(world: World, scene: Entity): number {
	const resolution = getResolution(world, scene);
	const view = (world.get(TimelineSurface)?.layout.width ?? 0) / resolution;
	const padding = TIMELINE_PADDING_LEFT / resolution;
	const end = Math.max(getContentEnd(world, scene) + view * TIMELINE_END_ROOM, getCurrentFrame(world, scene) + padding);
	return Math.max(-padding, end - view);
}

/** A view already past the end, as after deleting the last clip, isn't pulled back: it just can't go further. */
export function setScrollX(world: World, scene: Entity, frames: number): void {
	const min = -TIMELINE_PADDING_LEFT / getResolution(world, scene);
	const from = getScrollX(world, scene);
	const next = Math.max(min, Math.min(Math.max(getMaxScrollX(world, scene), from), frames));
	if (next === from) return;
	stopGlide(world);
	store(world, Timeline).scrollX[scene.id()] = next;
	keepOwnView(world, scene);
}

export function setScrollY(world: World, scene: Entity, pixels: number): void {
	store(world, Timeline).scrollY[scene.id()] = pixels;
}

export function setResolution(world: World, scene: Entity, resolution: number): void {
	if (resolution === getResolution(world, scene)) return;
	stopGlide(world);
	store(world, Timeline).resolution[scene.id()] = resolution;
	keepOwnView(world, scene);
}

/** From here on the view is the person's, and nothing added refits it. An empty scene has no view worth keeping. */
function keepOwnView(world: World, scene: Entity): void {
	if (store(world, Computed).empty[scene.id()]) return;
	world.get(TimelineSurface)?.views.set(scene, 'own');
}

function getFitResolution(world: World, scene: Entity, width: number): number {
	const end = Math.max(getContentEnd(world, scene), MIN_FIT_SECONDS * getFrameRate(world));
	return Math.min(MAX_TIMELINE_RESOLUTION, (width * (1 - TIMELINE_END_ROOM) - TIMELINE_PADDING_LEFT) / end);
}

/** Zoomed all the way out. A view already further out, as after deleting a long clip, stays where it is. */
export function getMinResolution(world: World, scene: Entity): number {
	const resolution = getResolution(world, scene);
	const width = world.get(TimelineSurface)?.layout.width ?? 0;
	if (width <= 0) return resolution;
	return Math.min(resolution, getFitResolution(world, scene, width) / 2, width / (MIN_ZOOMED_OUT_SECONDS * getFrameRate(world)));
}

/** Shows the whole video, with the room to add to after it. */
export function fitTimeline(world: World, scene: Entity): void {
	const surface = world.get(TimelineSurface);
	if (!surface || surface.layout.width <= 0) return;

	const view = store(world, Timeline);
	const resolution = getFitResolution(world, scene, surface.layout.width);
	view.resolution[scene.id()] = resolution;
	view.scrollX[scene.id()] = -TIMELINE_PADDING_LEFT / resolution;
	surface.views.set(scene, 'fitted');
	surface.fittedWidth = surface.layout.width;
}

const getView = (world: World, scene: Entity): View => ({ resolution: getResolution(world, scene), scrollX: getScrollX(world, scene) });

function putView(world: World, scene: Entity, { resolution, scrollX }: View): void {
	const view = store(world, Timeline);
	view.resolution[scene.id()] = resolution;
	view.scrollX[scene.id()] = scrollX;
}

/** Glides from the view on screen to the one `change` makes. `change` starts from where a glide under way was going, so quick presses add up. */
export function glideView(world: World, scene: Entity, change: () => void): void {
	const surface = world.get(TimelineSurface);
	const from = getView(world, scene);
	if (surface?.glide?.scene === scene) putView(world, scene, surface.glide.to);
	change();
	if (!surface) return;
	const to = getView(world, scene);
	const moves = to.resolution !== from.resolution || to.scrollX !== from.scrollX;
	surface.glide = moves && !prefersLessMotion() ? { scene, from, to, since: performance.now() } : null;
	if (surface.glide) putView(world, scene, from);
}

/** Once a pass. A press stops the view where it is, so what was pressed stays under the pointer. */
export function stepGlide(world: World, scene: Entity): void {
	const surface = world.get(TimelineSurface);
	const glide = surface?.glide;
	if (!surface || !glide) return;
	if (glide.scene !== scene || surface.pointer?.position?.state === 'pressed') {
		if (glide.scene !== scene) putView(world, glide.scene, glide.to);
		surface.glide = null;
		return;
	}
	const { view, done } = glideAt(glide, performance.now());
	putView(world, scene, view);
	if (done) surface.glide = null;
}

function stopGlide(world: World): void {
	const surface = world.get(TimelineSurface);
	if (surface) surface.glide = null;
}

/**
 * Fits a scene when it is first shown with something in it, and again when what's added no longer fits
 * or its panel changes width, until the person zooms, scrolls or drags a clip. Never reported: looking at a project is not an edit.
 */
export function keepTimelineFitted(world: World, scene: Entity): void {
	const surface = world.get(TimelineSurface);
	if (!surface || surface.layout.width <= 0 || store(world, Computed).empty[scene.id()]) return;

	const state = surface.views.get(scene);
	if (state === 'own') return;
	const resized = state === 'fitted' && surface.fittedWidth !== surface.layout.width;
	if (surface.glide && !resized) return;
	if (world.query(Or(ClipDragOrigin, TrimDragOrigin)).length > 0) {
		surface.views.set(scene, 'own');
		return;
	}

	const resolution = getResolution(world, scene);
	const right = getScrollX(world, scene) + surface.layout.width / resolution;
	// Until something is edited, a change in length is a file loading: a clip has a stand-in length before its video is read.
	const loading = !getEditHistory(world).canUndo() && resolution !== getFitResolution(world, scene, surface.layout.width);
	if (state === undefined || loading || resized) {
		surface.glide = null;
		fitTimeline(world, scene);
	} else if (getContentEnd(world, scene) > right) {
		glideView(world, scene, () => fitTimeline(world, scene));
	}
}

/** 0 to 1 on a log scale from `min`, pixels per frame: each step should look like the same step. */
export function resolutionToZoom(resolution: number, min: number): number {
	return Math.log(resolution / min) / Math.log(MAX_TIMELINE_RESOLUTION / min);
}

export function zoomToResolution(zoom: number, min: number): number {
	return min * (MAX_TIMELINE_RESOLUTION / min) ** Math.min(1, Math.max(0, zoom));
}

export function framesToPixels(frames: number, resolution: number): number {
	return Math.floor(frames * resolution);
}

export function pixelsToFrames(pixels: number, resolution: number): number {
	return Math.round(pixels / resolution);
}

export function getCurrentFrame(world: World, scene: Entity): number {
	return store(world, Computed).localTime[scene.id()] ?? 0;
}

export function getFrameRate(world: World): number {
	return world.get(FrameRate)?.value ?? 30;
}

/** In the timeline's own pixels; render loops clip to it so a long project draws as cheaply as a short one. */
export function getViewport(world: World, scene: Entity, width: number): [left: number, right: number] {
	const left = getScrollX(world, scene) * getResolution(world, scene);
	return [left, left + width];
}

/** Called by every draw pass and by the gestures that move the view, so whatever wrote the store last is drawn. */
export function updateTimelineTransform(world: World, scene: Entity): void {
	ensureTimelineView(world, scene);

	const view = store(world, Timeline);
	const eid = scene.id();
	const dpr = window.devicePixelRatio;

	const transform = new DOMMatrix();
	transform.scaleSelf(dpr, dpr);
	transform.translateSelf(-(view.scrollX[eid]! * view.resolution[eid]!), -view.scrollY[eid]!);
	transform.translateSelf(0, RULER_HEIGHT);

	view.transform[eid] = transform;
}
