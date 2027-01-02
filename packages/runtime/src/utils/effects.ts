/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { store } from '../world/store';
import { EffectType } from '../constants';
import { Hidden, Effect, Computed, Cache } from '../traits';
import { getFilterScale } from '../queries/camera';
import { adjustingLayers } from '../systems/transform';
import { getParentNode } from '../queries/hierarchy';
import { gradeFilter } from './grade';
import { glowFilter, rgbSplitFilter, sideBlurFilter } from './svg-filter';

import type { Entity, World } from 'koota';

const EPSILON = 1e-4;
/** 1 is as it was; brightness past it overexposes. */
const MOST_GAIN = 4;
/** Three stops, a flash's white. */
const MOST_LIGHT = 8;

/** Null if hidden or no-op. */
export function effectFilter(world: World, sub: Entity): string | null {
	if (sub.has(Hidden)) return null;

	const value = store(world, Computed).value[sub.id()]!;
	const type = store(world, Effect).type[sub.id()] ?? 0;

	if (type === EffectType.LAYER_BLUR) {
		const clamped = Math.max(0, value);
		return clamped > EPSILON ? `blur(${clamped * getFilterScale(world)}px)` : null;
	}
	if (type === EffectType.BRIGHTNESS) {
		const clamped = Math.min(MOST_LIGHT, Math.max(0, value));
		return Math.abs(clamped - 1) > EPSILON ? `brightness(${clamped})` : null;
	}
	if (type === EffectType.CONTRAST) {
		const clamped = Math.min(MOST_GAIN, Math.max(0, value));
		return Math.abs(clamped - 1) > EPSILON ? `contrast(${clamped})` : null;
	}
	if (type === EffectType.GRAYSCALE) {
		const clamped = Math.min(1, Math.max(0, value));
		return clamped > EPSILON ? `grayscale(${clamped})` : null;
	}
	if (type === EffectType.HUE_ROTATION) {
		return Math.abs(value) > EPSILON ? `hue-rotate(${value}deg)` : null;
	}
	if (type === EffectType.INVERT) {
		const clamped = Math.min(1, Math.max(0, value));
		return clamped > EPSILON ? `invert(${clamped})` : null;
	}
	if (type === EffectType.SATURATE) {
		const clamped = Math.min(MOST_GAIN, Math.max(0, value));
		return Math.abs(clamped - 1) > EPSILON ? `saturate(${clamped})` : null;
	}
	if (type === EffectType.SEPIA) {
		const clamped = Math.min(1, Math.max(0, value));
		return clamped > EPSILON ? `sepia(${clamped})` : null;
	}
	if (type === EffectType.RGB_SPLIT) return rgbSplitFilter(Math.max(0, value) * getFilterScale(world));
	if (type === EffectType.SIDE_BLUR) return sideBlurFilter(Math.max(0, value) * getFilterScale(world));
	if (type === EffectType.GLOW) return glowFilter(Math.max(0, value) * getFilterScale(world));
	return null;
}

export function buildEffects(world: World, entity: Entity): string | null {
	const parts: string[] = [];

	const blurVal = store(world, Computed).blur[entity.id()] ?? 0;
	if (blurVal > EPSILON) {
		parts.push(`blur(${blurVal * getFilterScale(world)}px)`);
	}

	const cache = store(world, Cache);
	const effects = cache.effects[entity.id()] ?? [];
	for (const effect of effects) {
		const f = effectFilter(world, effect);
		if (f) parts.push(f);
	}

	// An adjustment layer's grade and effects filter the clips it acts on, while it lasts.
	for (const layer of adjustingLayers(world, entity)) {
		const grade = gradeFilter(world, layer);
		if (grade) parts.push(grade);
		for (const effect of cache.effects[layer.id()] ?? []) {
			const f = effectFilter(world, effect);
			if (f) parts.push(f);
		}
	}

	if (parts.length === 0) return null;

	return parts.join(' ');
}

/**
 * The motion blur shutter on `entity`'s footage, as a share of a frame (0.5 is a 180° shutter): the
 * strongest among its own effects, the adjustment layers over it, and the same on every node around it.
 */
export function motionBlurAmount(world: World, entity: Entity): number {
	const cache = store(world, Cache);
	const types = store(world, Effect).type;
	const values = store(world, Computed).value;
	let amount = 0;
	const take = (holder: Entity) => {
		for (const effect of cache.effects[holder.id()] ?? []) {
			if (effect.has(Hidden) || types[effect.id()] !== EffectType.MOTION_BLUR) continue;
			amount = Math.max(amount, Math.min(1, values[effect.id()] ?? 0));
		}
	};
	for (let node: Entity | null = entity; node !== null; node = getParentNode(node)) {
		take(node);
		for (const layer of adjustingLayers(world, node)) take(layer);
	}
	return amount;
}
