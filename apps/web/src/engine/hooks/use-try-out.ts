/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal, onCleanup } from 'solid-js';
import { useWorld } from '@plan.video/koota-solid';

import { isTryingOut } from '../try-out';
import { useDerived } from './use-derived';

import type { Accessor } from 'solid-js';

/** Long enough that crossing a grid on the way elsewhere starts nothing. */
const REST_MS = 160;

/**
 * Tiles shown on the video itself while pointed at. `missed` is the tile there was no clip for,
 * which can show its own picture instead.
 */
export function useTryOut<T>(start: (item: T) => (() => void) | null): { point(item: T, on: boolean): void; missed: Accessor<T | null> } {
	const [missed, setMissed] = createSignal<T | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stop: (() => void) | null = null;

	const leave = () => {
		clearTimeout(timer);
		stop?.();
		stop = null;
	};
	const point = (item: T, on: boolean) => {
		leave();
		setMissed(null);
		if (!on) return;
		timer = setTimeout(() => {
			stop = start(item);
			if (!stop) setMissed(() => item);
		}, REST_MS);
	};

	// First in line, so a click or a shortcut acts on the video as it really is.
	window.addEventListener('pointerdown', leave, true);
	window.addEventListener('keydown', leave, true);
	onCleanup(() => {
		window.removeEventListener('pointerdown', leave, true);
		window.removeEventListener('keydown', leave, true);
		leave();
	});
	return { point, missed };
}

/** `useDerived`, holding its last answer while something is only being tried out. */
export function useSettled<T>(read: () => T, equals?: (prev: T, next: T) => boolean): Accessor<T> {
	const world = useWorld();
	let last: { value: T } | undefined;
	return useDerived(() => {
		if (!last || !isTryingOut(world)) last = { value: read() };
		return last.value;
	}, equals);
}
