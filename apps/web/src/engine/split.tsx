/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Sequence } from '@plan.video/reconciler';
import {
	AdjustmentLayer,
	ChildOf,
	Computed,
	Geometry,
	Group,
	Selected,
	getActiveEntity,
	getParentEntity,
	isGroup,
	isSequence,
	store,
} from '@plan.video/runtime';
import { Or } from 'koota';

import { cutApart } from './cut-apart';
import { getDocumentEditor } from './editor';
import { clipName } from './timeline';
import { trimIn, trimOut } from './timing';

import type { Entity, World } from 'koota';

const NODES = Or(Geometry, Group, AdjustmentLayer);

// The scene is the editing context, so it is never a target, even when selected.
function splitTargets(world: World, scene: Entity): Entity[] {
	const selection = [...world.query(Selected, NODES)].filter((entity) => entity !== scene);
	if (selection.length > 0) return selection;

	return [...world.query(NODES, ChildOf(scene))];
}

// Sequences are opened up: a sequence's time is whatever its children span. "Over it" is read from the bounds,
// not `Computed.visibility`, which playback only updates next tick; bounds also skip clips held visible through a transition.
function splitUnits(world: World, targets: Entity[], frame: number): Entity[] {
	const computed = store(world, Computed);
	const units = new Set<Entity>();

	const walk = (entity: Entity): void => {
		const start = computed.start[entity.id()] ?? 0;
		const end = computed.end[entity.id()] ?? 0;

		if (isSequence(entity)) {
			if (frame < start || frame >= end) return;
			for (const child of world.query(NODES, ChildOf(entity))) walk(child);
			return;
		}

		if (frame <= start || frame >= end) return;

		units.add(entity);
	};

	for (const entity of targets) walk(entity);

	return [...units];
}

/** The selected clips the playhead is over, or with none selected, every clip it is over. */
function unitsAtPlayhead(world: World): { units: Entity[]; frame: number } {
	const scene = getActiveEntity(world);
	if (scene === null) return { units: [], frame: 0 };
	const frame = store(world, Computed).localTime[scene.id()] ?? 0;
	return { units: splitUnits(world, splitTargets(world, scene), frame), frame };
}

/** Cuts away what plays before the playhead, or after it. */
export function trimToPlayhead(world: World, edge: 'start' | 'end'): Entity[] {
	const { units, frame } = unitsAtPlayhead(world);
	for (const entity of units) (edge === 'start' ? trimIn : trimOut)(world, entity, frame);
	return units;
}

export function splitAtPlayhead(world: World): Entity[] {
	const { units, frame } = unitsAtPlayhead(world);
	if (units.length === 0) return [];

	const editor = getDocumentEditor(world);
	// Copied before anything is trimmed, so each copy still runs to the end the whole clip ran to.
	const pairs = editor.duplicateInPlace(units);

	for (const { original, copy } of pairs) {
		cutApart(world, original, copy, frame);
	}

	// Two clips side by side under a scene are two layers, so the halves are wrapped to read as one clip.
	// A group or sequence parent (every sequence is a group) already does that. The row keeps the clip's name.
	for (const { original, copy } of pairs) {
		const parent = getParentEntity(original);
		if (parent === null || isGroup(parent)) continue;

		editor.wrap([original, copy], () => <Sequence name={clipName(world, original)} />);
	}

	const copies = pairs.map(({ copy }) => copy);
	if (copies.length > 0) editor.select(copies);

	return copies;
}
