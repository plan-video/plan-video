/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Playback } from '@plan.video/runtime';

import { assert } from '@/utils';
import { RULER_INTERVALS } from '../constants';
import {
	RULER_HEIGHT,
	RULER_LABEL_X,
	RULER_LABEL_Y,
	RULER_TICK_HEIGHT_MAJOR,
	RULER_TICK_HEIGHT_MINOR,
	TARGET_MAJOR_TICK_DISTANCE,
} from '../config';
import { editPlayhead, editWorkarea } from '../../timing';
import { framesToPixels, getFrameRate, getResolution, getScrollX, getViewport, pixelsToFrames } from '../view';

import type { Entity, World } from 'koota';
import type { TimelineSurfaceState } from '../surface';

export function renderRuler(world: World, scene: Entity, surface: TimelineSurfaceState): void {
	const { ctx, pointer } = surface;
	if (!ctx || !pointer) return;

	const scrollX = getScrollX(world, scene);
	const resolution = getResolution(world, scene);
	const fps = getFrameRate(world);

	ctx.save();
	ctx.translate(-(scrollX * resolution), 0);

	const [minX, maxX] = getViewport(world, scene, surface.layout.width);

	const { dragging, clicked } = pointer
		.scope('ruler')
		.region(minX, 0, maxX - minX, RULER_HEIGHT);

	if (clicked || (dragging && !pointer.shiftPressed)) {
		assert(pointer.position, 'Pointer position must be set');

		// Set only when it changes something: the transport button is watching.
		if (scene.get(Playback)?.playing) scene.set(Playback, { playing: false });

		editPlayhead(world, scene, pixelsToFrames(pointer.position.currentX + scrollX * resolution, resolution));
	}

	if (dragging && pointer.shiftPressed) {
		assert(pointer.position, 'Pointer position must be set');
		assert(pointer.position.state !== 'idle', 'Pointer must be pressing');

		const start = pixelsToFrames(pointer.position.initialX + scrollX * resolution, resolution);
		const end = pixelsToFrames(pointer.position.currentX + scrollX * resolution, resolution);

		editWorkarea(world, scene, [start, end]);

		editPlayhead(world, scene, pointer.position.currentX > pointer.position.initialX ? end : start);
	}

	drawTicks(surface, fps, resolution, minX, maxX);
	ctx.restore();
}

/** In the timeline's own pixels, from `minX` to `maxX`. */
export function drawTicks(surface: TimelineSurfaceState, fps: number, resolution: number, minX: number, maxX: number): void {
	const ctx = surface.ctx!;
	const interval = getRulerInterval(resolution);
	const lastFrame = pixelsToFrames(maxX, resolution);
	const step = Math.max(1, Math.round(interval.numerator / interval.denominator));
	// One major tick back: its label reaches into view after the tick itself has scrolled out.
	const firstFrame = Math.max(0, Math.floor(pixelsToFrames(minX, resolution) / interval.numerator - 1) * interval.numerator);

	ctx.font = '500 10px JetBrains Mono';
	ctx.textBaseline = 'middle';
	ctx.textAlign = 'left';
	ctx.lineWidth = 1;

	for (let frame = firstFrame; frame <= lastFrame; frame += step) {
		// On the half pixel, so the hairline is one crisp pixel wide.
		const x = framesToPixels(frame, resolution) + 0.5;
		const major = frame % interval.numerator === 0;

		if (major) {
			ctx.fillStyle = surface.colors.ruler.text;
			ctx.fillText(formatTickLabel(frame, fps), x + RULER_LABEL_X, RULER_LABEL_Y);
		}

		ctx.strokeStyle = major ? surface.colors.ruler.major : surface.colors.ruler.tick;
		ctx.beginPath();
		ctx.moveTo(x, RULER_HEIGHT - (major ? RULER_TICK_HEIGHT_MAJOR : RULER_TICK_HEIGHT_MINOR));
		ctx.lineTo(x, RULER_HEIGHT);
		ctx.stroke();
	}
}

function formatTickLabel(frame: number, fps: number): string {
	if (frame === 0) return '0';
	if (frame % fps !== 0) return `${frame}f`;

	const total = Math.round(frame / fps);
	const minutes = Math.floor(total / 60).toString().padStart(2, '0');
	const seconds = Math.floor(total % 60).toString().padStart(2, '0');

	return `${minutes}:${seconds}`;
}

function getRulerInterval(resolution: number) {
	let closest = RULER_INTERVALS[0]!;
	let closestDelta = Infinity;

	for (const interval of RULER_INTERVALS) {
		const delta = Math.abs(framesToPixels(interval.numerator, resolution) - TARGET_MAJOR_TICK_DISTANCE);
		if (delta < closestDelta) {
			closest = interval;
			closestDelta = delta;
		}
	}

	return closest;
}
