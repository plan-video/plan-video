/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { PreviewQuality } from '@plan.video/runtime';
import { useTrait, useWorld } from '@plan.video/koota-solid';

import { store } from '@/init';

import type { Accessor } from 'solid-js';
import type { World } from 'koota';

export type PreviewQualityOption = {
	value: number;
	label: string;
	shortcut?: string;
};

export const PREVIEW_QUALITIES: readonly PreviewQualityOption[] = [
	{ value: 1, label: '1080p', shortcut: '⌘J' },
	{ value: 720 / 1080, label: '720p' },
	{ value: 480 / 1080, label: '480p', shortcut: '⇧⌘J' },
	{ value: 360 / 1080, label: '360p' },
];

const saved = store.define<number>('preview.quality', 1);

export function getSavedPreviewQuality(): number {
	return getPreviewQualityOption(saved.value).value;
}

export function setPreviewQuality(world: World, value: number): void {
	world.set(PreviewQuality, { value });
	saved.value = value;
}

/** The nearest one: a browser may have kept 0.75, 0.5 or 0.25, which used to be the choices. */
export function getPreviewQualityOption(value: number): PreviewQualityOption {
	return PREVIEW_QUALITIES.reduce((best, option) => (Math.abs(option.value - value) < Math.abs(best.value - value) ? option : best));
}

export function usePreviewQuality(): Accessor<number> {
	const world = useWorld();
	const quality = useTrait(world, PreviewQuality);
	return () => quality()?.value ?? 1;
}
