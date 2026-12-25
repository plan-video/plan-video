/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
	AssetId,
	Cache,
	Computed,
	Effect,
	EffectType,
	Hidden,
	Name,
	findGeometryAsset,
	hasHtmlPaint,
	hasSurfacePaint,
	isAdjustmentLayer,
	isAudio,
	isCaption,
	isGroup,
	isMask,
	isRect,
	isScene,
	isSequence,
	isText,
	readGrade,
	store,
} from '@plan.video/runtime';

import { effectOption } from '@/components/sidebar-right/inspector/effect-types';
import { t } from '@/lib/i18n';

import type { TimelineColors } from './constants';

import type { Asset } from '@plan.video/assets';
import type { Entity, World } from 'koota';

export type ClipStyle = {
	background: string;
	foreground: string;
	border?: string;
	primary?: string;
};

export function getClipStyle(colors: TimelineColors, entity: Entity, asset: Asset | null, errored = false): ClipStyle {
	if (errored && !entity.has(AssetId)) return colors.clip.failed;
	if (isCaption(entity)) return colors.clip.caption;
	if (isText(entity)) return colors.clip.text;
	if (isScene(entity)) return colors.clip.scene;
	if (isGroup(entity)) return colors.clip.group;
	if (isMask(entity)) return colors.clip.mask;
	if (isAdjustmentLayer(entity)) return colors.clip.adjustment;
	if (hasHtmlPaint(entity) || hasSurfacePaint(entity)) return colors.clip.html;

	switch (asset?.type) {
		case 'VIDEO':
		case 'SEQUENCE':
			return colors.clip.video;
		case 'IMAGE':
			return colors.clip.image;
		case 'AUDIO':
			return colors.clip.audio;
		default:
			return colors.clip.shape;
	}
}

/** An adjustment layer's bar says what is on it, or that nothing is yet, so it reads without opening. */
export function adjustmentLabel(world: World, entity: Entity): string {
	const types = store(world, Effect).type;
	const values = store(world, Computed).value;
	// Full grayscale is what the Effects tab calls Black and white.
	const name = (effect: Entity) =>
		types[effect.id()] === EffectType.GRAYSCALE && (values[effect.id()] ?? 0) >= 1 ? t('Black and white') : t(effectOption(types[effect.id()]).label);
	const parts = (entity.get(Cache)?.effects ?? []).filter((effect) => !effect.has(Hidden)).map(name);
	if (readGrade(world, entity)) parts.push(t('Color'));
	for (const child of entity.get(Cache)?.children ?? []) {
		const name = child.get(Name)?.value;
		if (name && !child.has(Hidden)) parts.push(t(name));
	}
	const what = parts.length > 0 ? parts.join(', ') : t('Pick an effect');
	return `${t('Adjustment layer')} · ${what}`;
}

/** What its row says. */
export function clipName(world: World, entity: Entity): string {
	return entity.get(Name)?.value || getClipFallbackName(world, entity);
}

/** Display-only, never written back. Follows `getClipStyle`'s cascade so the word and the colour agree. */
export function getClipFallbackName(world: World, entity: Entity): string {
	if (isCaption(entity)) return t('Captions');
	if (isText(entity)) return t('Text');
	if (isScene(entity)) return t('Scene');
	if (isSequence(entity)) return t('Sequence');
	if (isGroup(entity)) return t({ message: 'Group', context: 'noun' });
	if (isMask(entity)) return t('Mask');
	if (isAdjustmentLayer(entity)) return t('Adjustment layer');
	if (hasHtmlPaint(entity)) return 'HTML';
	if (hasSurfacePaint(entity)) return t('Surface');

	switch (getClipAsset(world, entity)?.type) {
		case 'VIDEO':
		case 'SEQUENCE':
			return t('Video');
		case 'IMAGE':
			return t('Image');
		case 'AUDIO':
			return t('Audio');
	}

	return isRect(entity) ? t('Rectangle') : t('Layer');
}

export function getClipAsset(world: World, entity: Entity): Asset | null {
	return findGeometryAsset(world, entity);
}

/** Whether muting it could change what is heard: it plays sound itself, or holds layers that might. */
export function clipMakesSound(world: World, entity: Entity): boolean {
	if (isAudio(entity)) return true;
	if (isGroup(entity) || isScene(entity) || isSequence(entity)) {
		return (entity.get(Cache)?.children ?? []).some((child) => clipMakesSound(world, child));
	}

	const asset = getClipAsset(world, entity);
	return asset?.type === 'AUDIO' || (asset?.type === 'VIDEO' && !!asset.sampleRate);
}
