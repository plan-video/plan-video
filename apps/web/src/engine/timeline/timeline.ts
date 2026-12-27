/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Immediate mode: render functions handle what the pointer did to a thing as they draw it
// (see `./surface`).

import { ClipDragOrigin, TrimDragOrigin } from '@plan.video/runtime';
import { Or } from 'koota';

import { useCursor } from '@/hooks/use-cursor';
import { prefersLessMotion } from '@/lib/motion';
import { DEFAULT_TIMELINE_RESOLUTION, RULER_HEIGHT, SCROLLBAR_LANE, TIMELINE_PADDING_LEFT } from './config';
import { drawPlayhead, drawTicks, renderDropAim, renderLayers, renderMarquee, renderPlayhead, renderRuler, renderScrollbar, renderSnapLine, renderWorkarea, updateMarquee } from './render';
import { updateDragGestures } from './drag';
import { beginPlaces } from './glide';
import { TimelineSurface } from './surface';
import { getFrameRate, getTimelineScene, keepTimelineFitted, stepGlide, updateTimelineTransform } from './view';

import type { World } from 'koota';
import type { TimelinePointer } from './pointer';
import type { TimelineSurfaceState } from './surface';

const cursor = useCursor();

export function timelineSystem(world: World): void {
	const surface = world.get(TimelineSurface);
	const { canvas, ctx, pointer } = surface ?? {};
	if (!surface || !canvas || !ctx || !pointer) return;

	const scene = getTimelineScene(world);
	if (scene === null) {
		renderEmptyTimeline(world, surface, canvas, ctx, pointer);
		return;
	}

	// Every pass, not only on gestures: the view store can move under the draw loop, e.g. the
	// reconciler restoring `<scene timeline>`, or a resize while another scene was up.
	updateTimelineTransform(world, scene);
	stepGlide(world, scene);
	keepTimelineFitted(world, scene);
	updateTimelineTransform(world, scene);

	try {
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

		// Claimed during the pass by whatever the pointer is over.
		surface.cursor = 'default';
		surface.joins = [];
		surface.clips = [];

		// Before any drawing, rows or not: an ended gesture must close before its clips are laid
		// out again, and collapsing the timeline mid-drag must not strand one.
		updateDragGestures(world, surface);
		// While something is dragged, everything follows the pointer exactly.
		beginPlaces(surface.places, world.query(Or(ClipDragOrigin, TrimDragOrigin)).length > 0 || prefersLessMotion(), performance.now());

		// Rows are clipped between the ruler, painted over them afterwards, and the scrollbar's lane.
		if (!surface.minimized) {
			const clickedEmpty = updateMarquee(world, surface);

			ctx.save();
			ctx.beginPath();
			ctx.rect(0, RULER_HEIGHT, canvas.width, surface.layout.height - RULER_HEIGHT - SCROLLBAR_LANE);
			ctx.clip();
			renderLayers(world, scene, surface, clickedEmpty);
			renderMarquee(surface);
			ctx.restore();
		}

		renderRuler(world, scene, surface);
		renderWorkarea(world, scene, surface);
		renderPlayhead(world, scene, surface);

		if (!surface.minimized) {
			renderSnapLine(world, scene, surface);
			renderDropAim(world, scene, surface);
			renderScrollbar(world, scene, surface);
		}

		cursor.set(canvas, surface.cursor);
	} catch (error) {
		console.error(error);
	} finally {
		// The regions drawn this frame are what the next frame tests against.
		pointer.reset();
	}
}

/**
 * With no scene, the ruler and playhead stand where a new scene's will. The hit regions are dropped
 * so that scene's first frame is not tested against rows that are gone.
 */
function renderEmptyTimeline(
	world: World,
	surface: TimelineSurfaceState,
	canvas: HTMLCanvasElement,
	ctx: CanvasRenderingContext2D,
	pointer: TimelinePointer,
): void {
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
	ctx.translate(TIMELINE_PADDING_LEFT, 0);
	drawTicks(surface, getFrameRate(world), DEFAULT_TIMELINE_RESOLUTION, 0, surface.layout.width - TIMELINE_PADDING_LEFT);
	if (!surface.minimized) drawPlayhead(surface);

	surface.marquee = null;
	surface.snapX = null;
	surface.cursor = 'default';
	cursor.set(canvas, surface.cursor);

	pointer.reset();
}
