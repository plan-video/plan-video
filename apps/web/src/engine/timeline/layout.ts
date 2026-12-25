/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Shared by the canvas that draws clips and the DOM column that labels them, so a row and
// its label stay the same height.

import { Cache, ClipHeight, Paint, PaintType, Timeline, getIntrinsicPaint, isSequence, store } from '@plan.video/runtime';

import { CLIP_INSET, DEFAULT_CLIP_HEIGHT, DEFAULT_VIDEO_HEIGHT, KEYFRAME_TRACK_HEIGHT } from './config';

import type { TimelineNode } from '@plan.video/runtime';
import type { Entity, World } from 'koota';

/** Threaded through the render pass rather than kept on the surface: it only means anything mid-walk. */
export type RowCursor = {
	top: number;
	height: number;
};

/** Where a row draws its clips, from the row's own top. */
export type RowBody = {
	top: number;
	height: number;
};

export function getRowBody(row: RowCursor): RowBody {
	return { top: CLIP_INSET, height: row.height - CLIP_INSET * 2 };
}

export function getClipHeight(entity: Entity): number {
	const set = entity.get(ClipHeight)?.value;
	if (set !== undefined) return set;
	const video = isSequence(entity) ? (entity.get(Cache)?.children ?? []).some(showsVideo) : showsVideo(entity);
	return video ? DEFAULT_VIDEO_HEIGHT : DEFAULT_CLIP_HEIGHT;
}

const showsVideo = (entity: Entity): boolean =>
	getIntrinsicPaint(entity) === PaintType.VIDEO || (entity.get(Cache)?.fills ?? []).some((fill) => fill.get(Paint)?.value === PaintType.VIDEO);

export function getNodeHeight(node: TimelineNode): number {
	if (node.kind === 'geometry') {
		return getClipHeight(node.entity);
	}

	return KEYFRAME_TRACK_HEIGHT;
}

export function getSubtreeHeight(node: TimelineNode): number {
	let height = getNodeHeight(node);
	for (const child of node.children) height += getSubtreeHeight(child);
	return height;
}

export function getRowsHeight(nodes: TimelineNode[]): number {
	let height = 0;
	for (const node of nodes) height += getSubtreeHeight(node);
	return height;
}

/** So a render function can work in the row's own space from (0, 0). */
export function getRowTransform(world: World, scene: Entity, top: number): DOMMatrix | undefined {
	return store(world, Timeline).transform[scene.id()]?.translate(0, top);
}
