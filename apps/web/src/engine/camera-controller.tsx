/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { useTrait, useWorld } from '@plan.video/koota-solid';
import { Position, RenderSurface, Size, Tool, ToolType, getActiveEntity } from '@plan.video/runtime';
import { coverRect, panBy, zoomBy, zoomToFit } from './camera';
import { useActiveScene } from './hooks/use-active-scene';

import type { JSX } from 'solid-js';

/** deltaY is in lines (deltaMode 1) or pages (deltaMode 2) on some devices. */
const DELTA_MODE_SCALE = [1, 16, 600];

/** Cap a single wheel notch so a coarse mouse wheel doesn't jump zoom levels. */
const MAX_ZOOM_DELTA = 50;

const ZOOM_SENSITIVITY = 0.01;

const LEFT_BUTTON = 0;
const MIDDLE_BUTTON = 1;

function isEditable(target: EventTarget | null): boolean {
	if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
	return target instanceof HTMLElement && target.isContentEditable;
}

export function CameraController(): JSX.Element {
	const world = useWorld();
	const surface = useTrait(world, RenderSurface);
	const scene = useActiveScene();
	const position = useTrait(scene, Position);
	const size = useTrait(scene, Size);
	const [pressed, setPressed] = createSignal(false);

	const canvas = createMemo(() => {
		const target = surface()?.canvas;
		if (target instanceof HTMLCanvasElement) return target;
		return null;
	});

	let spaceHeld = false;
	let panning = false;
	let panPointerId: number | null = null;
	let lastX = 0;
	let lastY = 0;

	// Another scene opened, or this one changed size. Not mid-drag: a handle measures its pull through the camera.
	let fitted = '';
	createEffect(() => {
		// Followed for the change only: while one scene takes over from another, both are active for a moment.
		scene();
		position();
		size();
		const rect = coverRect(world);
		if (!rect || pressed()) return;
		const now = [getActiveEntity(world)?.id(), rect.x, rect.y, rect.width, rect.height].join();
		if (now === fitted) return;
		fitted = now;
		zoomToFit(world);
	});

	const handlePressEnd = (): void => {
		setPressed(false);
	};

	/** In canvas CSS pixels. */
	const localPoint = (event: { clientX: number; clientY: number }): [x: number, y: number] => {
		const rect = canvas()?.getBoundingClientRect();
		if (!rect) return [0, 0];
		return [event.clientX - rect.left, event.clientY - rect.top];
	};

	const endPan = (): void => {
		if (!panning) return;
		panning = false;

		if (panPointerId !== null && canvas()?.hasPointerCapture(panPointerId)) {
			canvas()?.releasePointerCapture(panPointerId);
		}

		panPointerId = null;
	};

	const handleWheel = (event: WheelEvent): void => {
		// Stop page scroll and the browser's own ctrl-wheel page zoom over the stage.
		event.preventDefault();

		const scale = DELTA_MODE_SCALE[event.deltaMode] ?? 1;

		if (event.ctrlKey || event.metaKey) {
			const [x, y] = localPoint(event);
			const dy = Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, event.deltaY * scale));
			zoomBy(world, Math.exp(-dy * ZOOM_SENSITIVITY), { x, y });
		} else {
			panBy(world, event.deltaX * scale, event.deltaY * scale);
		}
	};

	const handlePointerDown = (event: PointerEvent): void => {
		setPressed(true);
		const armed = spaceHeld || world.get(Tool)?.value === ToolType.HAND || panning;
		if (event.button !== MIDDLE_BUTTON && !(armed && event.button === LEFT_BUTTON)) return;

		// Middle-click would otherwise start autoscroll on some platforms.
		event.preventDefault();

		panning = true;
		panPointerId = event.pointerId;
		canvas()?.setPointerCapture(event.pointerId);

		[lastX, lastY] = localPoint(event);
	};

	const handlePointerMove = (event: PointerEvent): void => {
		if (!panning || event.pointerId !== panPointerId) return;

		const [x, y] = localPoint(event);
		panBy(world, lastX - x, lastY - y);
		[lastX, lastY] = [x, y];
	};

	const handlePointerUp = (event: PointerEvent): void => {
		if (event.pointerId !== panPointerId) return;
		endPan();
	};

	const handleKeyDown = (event: KeyboardEvent): void => {
		if (event.code !== 'Space' || event.repeat || isEditable(event.target)) return;
		spaceHeld = true;
	};

	const handleKeyUp = (event: KeyboardEvent): void => {
		if (event.code !== 'Space') return;
		spaceHeld = false;
		endPan();
	};

	const handleBlur = (): void => {
		// Key-up never arrives when focus leaves mid-hold (⌘-tab, devtools).
		spaceHeld = false;
		endPan();
	};

	onMount(() => {
		canvas()?.addEventListener('wheel', handleWheel, { passive: false });
		canvas()?.addEventListener('pointerdown', handlePointerDown);
		canvas()?.addEventListener('pointermove', handlePointerMove);
		canvas()?.addEventListener('pointerup', handlePointerUp);
		canvas()?.addEventListener('pointercancel', handlePointerUp);
		document.addEventListener('keydown', handleKeyDown);
		document.addEventListener('keyup', handleKeyUp);
		window.addEventListener('blur', handleBlur);
		window.addEventListener('pointerup', handlePressEnd);
		window.addEventListener('pointercancel', handlePressEnd);
	})

	onCleanup(() => {
		canvas()?.removeEventListener('wheel', handleWheel);
		canvas()?.removeEventListener('pointerdown', handlePointerDown);
		canvas()?.removeEventListener('pointermove', handlePointerMove);
		canvas()?.removeEventListener('pointerup', handlePointerUp);
		canvas()?.removeEventListener('pointercancel', handlePointerUp);
		document.removeEventListener('keydown', handleKeyDown);
		document.removeEventListener('keyup', handleKeyUp);
		window.removeEventListener('blur', handleBlur);
		window.removeEventListener('pointerup', handlePressEnd);
		window.removeEventListener('pointercancel', handlePressEnd);
		endPan();
	})

	return null;
}
