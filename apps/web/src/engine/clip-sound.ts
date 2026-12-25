/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Audio, Hidden, Muted, Name, Volume, findGeometryAsset, getActiveEntity, getEntityTree, getSceneAncestor, isPaintEntity, isScene, setSoundCleaner } from '@plan.video/runtime';
import { createRoot, createSignal } from 'solid-js';

import { cleanOffPage } from '@/lib/clean-sound-off-page';
import { encodeWav, readStretch } from '@/lib/clip-audio';
import { t } from '@/lib/i18n';

import { getDocumentEditor } from './editor';
import { syncKeyframe } from './keyframes';

import type { AudioAsset, VideoAsset } from '@plan.video/assets';
import type { Entity, World } from 'koota';

/** A file's whole sound is held in memory to clean it. */
export const LONGEST_CLEANED_SECONDS = 600;
export const QUIETEST_DB = -60;

const [cleaning, setCleaning] = createRoot(() => createSignal(0));
export const isCleaningSound = () => cleaning() > 0;

setSoundCleaner(async (source, file, settings) => {
	if (source.duration > LONGEST_CLEANED_SECONDS) throw new Error('The file is too long to clean up');
	setCleaning((count) => count + 1);
	try {
		const read = await readStretch(file, 0, source.duration);
		if (!read) return file;
		return encodeWav(await cleanOffPage(read.channels, read.sampleRate, settings), read.sampleRate);
	} finally {
		setCleaning((count) => count - 1);
	}
});

/** The file a clip's own sound comes from; null for a clip that has none. */
export function soundOf(world: World, clip: Entity): AudioAsset | VideoAsset | null {
	const asset = findGeometryAsset(world, clip);
	if (asset?.type === 'AUDIO') return asset;
	return asset?.type === 'VIDEO' && asset.channels ? asset : null;
}

export function sceneOf(world: World): Entity | null {
	const active = getActiveEntity(world);
	if (!active) return null;
	return isScene(active) ? active : getSceneAncestor(active);
}

/** The videos' own sound, kept as a layer beside them. */
export const isClipSound = (layer: Entity) => layer.has(Audio) && layer.get(Name)?.value === t('Clip sound');

export type SceneSounds = { original: Entity[]; added: Entity[] };

/** The videos' own sound, which a cleaned clip from Clip Studio carries as a layer beside its muted videos, and the rest. */
export function sceneSounds(world: World): SceneSounds {
	const scene = sceneOf(world);
	const sounds: SceneSounds = { original: [], added: [] };
	if (!scene) return sounds;
	for (const node of getEntityTree(world, scene)) {
		if (node.has(Hidden) || !soundOf(world, node)) continue;
		if (node.has(Audio)) (isClipSound(node) ? sounds.original : sounds.added).push(node);
		else if (!node.has(Muted) && !isPaintEntity(node)) sounds.original.push(node);
	}
	return sounds;
}

/** 0–1 of the file's own loudness. */
export function shareOf(clip: Entity): number {
	const volume = clip.get(Volume)?.value ?? 0;
	return volume <= QUIETEST_DB ? 0 : Math.min(1, 10 ** (volume / 20));
}

export const decibels = (share: number) => (share <= 0 ? QUIETEST_DB : Math.max(QUIETEST_DB, Math.round(20 * Math.log10(share) * 10) / 10));

export function setShare(world: World, clip: Entity, share: number): void {
	const editor = getDocumentEditor(world);
	const volume = decibels(share);
	editor.editProperty(clip, 'volume', volume === 0 ? false : volume);
	syncKeyframe(world, editor, clip, 'volume', volume);
}
