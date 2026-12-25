/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Rect, SolidPaint } from '@plan.video/reconciler';
import { Computed, getNextName, store } from '@plan.video/runtime';

import { t } from '@/lib/i18n';

import { getDocumentEditor } from './editor';
import { stillTiming } from './insert-asset';
import { openScene } from './new-scene';

import type { Entity, World } from 'koota';

/** A plain colour over the whole frame, from the playhead on. */
export function addSolid(world: World): Entity | null {
	const scene = openScene(world);
	if (!scene) return null;

	const computed = store(world, Computed);
	const width = Math.round(computed.width[scene.id()] ?? 0);
	const height = Math.round(computed.height[scene.id()] ?? 0);
	if (!width || !height) return null;

	const editor = getDocumentEditor(world);
	const name = getNextName(world, t('Solid'));
	const timing = stillTiming(world, scene);
	const [entity] = editor.insertElement(scene, () => (
		<Rect name={name} x={0} y={0} width={width} height={height} {...timing}>
			<SolidPaint color="#000000" />
		</Rect>
	));
	if (entity) editor.select(entity);
	return entity ?? null;
}

/** The rectangle tool's shape, in the middle of the frame. */
export function addShape(world: World): Entity | null {
	const scene = openScene(world);
	if (!scene) return null;

	const computed = store(world, Computed);
	const width = computed.width[scene.id()] ?? 0;
	const height = computed.height[scene.id()] ?? 0;
	const size = Math.round(Math.min(width, height) / 3);
	if (!size) return null;

	const editor = getDocumentEditor(world);
	const name = getNextName(world, t('Shape'));
	const timing = stillTiming(world, scene);
	const [entity] = editor.insertElement(scene, () => (
		<Rect name={name} x={Math.round((width - size) / 2)} y={Math.round((height - size) / 2)} width={size} height={size} {...timing}>
			<SolidPaint color="#E0E0E0" />
		</Rect>
	));
	if (entity) editor.select(entity);
	return entity ?? null;
}
