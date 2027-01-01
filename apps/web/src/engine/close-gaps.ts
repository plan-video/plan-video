/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Deleting footage leaves a hole in the video. With "Close gaps" on, what comes after slides back over it.

import { Audio, Computed, FrameRate, Keyframe, findGeometryAsset, getEntityChildren, getEntityTree, getParentEntity, getSceneAncestor, isScene } from '@plan.video/runtime';

import { MIN_CUT_SECONDS, cutSceneSeconds } from '@/lib/caption-cut';
import { mergeRanges, type TimeRange } from '@/lib/caption-edit';

import { isClipSound } from './clip-sound';
import { getDocumentEditor } from './editor';
import { clearEmptiedRows } from './emptied-rows';
import { footageIn, type Footage } from './footage';
import { isHookLayer } from './hook-camera';
import { closesGaps } from './timeline/simple-clips';

import type { CutOptions } from './cut-ranges';
import type { Entity, World } from 'koota';

const without = (ranges: TimeRange[], [from, to]: TimeRange): TimeRange[] =>
	ranges.flatMap(([start, end]) => {
		const sides: TimeRange[] = [[start, Math.min(end, from)], [Math.max(start, to), end]];
		return sides.filter((side) => side[1] > side[0]);
	});

/** Where no footage is left once `doomed` are gone but more comes after, in frames of the scene. */
function holesLeftBy(world: World, scene: Entity, doomed: Entity[]): TimeRange[] {
	const gone = new Set(doomed.flatMap((entity) => getEntityTree(world, entity)));
	const footage = footageIn(world, scene);
	const { start = 0, end = 0 } = scene.get(Computed) ?? {};
	const backdrop = (item: Footage) => item.type === 'IMAGE' && item.start <= start && item.end >= end;
	const left = footage.filter((item) => !gone.has(item.entity) && !backdrop(item));

	let holes = mergeRanges(footage.filter((item) => gone.has(item.entity)).map((item): TimeRange => [item.start, item.end]));
	for (const item of left) holes = without(holes, [item.start, item.end]);
	const shortest = MIN_CUT_SECONDS * (world.get(FrameRate)?.value ?? 30);
	return holes.filter(([from, to]) => to - from >= shortest && left.some((item) => item.start >= to));
}

/** A keyframe row goes with its last keyframe. */
function withEmptiedTracks(world: World, picked: Entity[]): Entity[] {
	const doomed = new Set(picked);
	for (const entity of picked) {
		const track = entity.has(Keyframe) ? getParentEntity(entity) : null;
		if (track && getEntityChildren(world, track).every((keyframe) => doomed.has(keyframe))) doomed.add(track);
	}
	return [...doomed];
}

/** What goes along when the video is cut: everything but the hook and the sounds that play on. */
export function cutWithVideo(world: World, scene: Entity): CutOptions {
	const files = new Set(footageIn(world, scene).map(({ file }) => file));
	return {
		stays: isHookLayer,
		// Music and voice-overs. A clip's own sound is cut with its picture, or the two drift apart.
		playsOn: (entity) => entity.has(Audio) && !isClipSound(entity) && !files.has(findGeometryAsset(world, entity)?.id ?? ''),
	};
}

export async function deleteLayers(world: World, picked: Entity[]): Promise<void> {
	const layers = withEmptiedTracks(world, picked);
	const scenes = new Set(layers.map((layer) => (isScene(layer) ? null : getSceneAncestor(layer))));
	const [scene] = scenes;
	const holes = closesGaps() && scene && scenes.size === 1 ? holesLeftBy(world, scene, layers) : [];
	if (!scene || holes.length === 0) {
		clearEmptiedRows(world, () => getDocumentEditor(world).remove(layers));
		return;
	}

	const fps = world.get(FrameRate)?.value ?? 30;
	await cutSceneSeconds(world, scene, holes.map(([from, to]): TimeRange => [from / fps, to / fps]), { remove: layers, ...cutWithVideo(world, scene) });
}
