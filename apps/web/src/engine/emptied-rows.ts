/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { AdjustmentLayer, ChildOf, Geometry, Group, Root, getEntityTree, isGroup } from '@plan.video/runtime';
import { Or } from 'koota';

import { getDocumentEditor } from './editor';

import type { Entity, World } from 'koota';

const NODES = Or(Geometry, Group, AdjustmentLayer);

/** Runs `edit`; a timeline row or group it takes the last layer from goes too. One already empty stays: it was added to be filled. */
export function clearEmptiedRows<T>(world: World, edit: () => T): T {
	const isEmpty = (row: Entity) => world.query(NODES, ChildOf(row)).length === 0;
	const root = world.get(Root);
	const filled = root ? getEntityTree(world, root).filter((entity) => isGroup(entity) && !isEmpty(entity)) : [];
	const result = edit();
	// Innermost first, so a group left with only emptied rows goes as well.
	for (const row of filled.reverse()) if (row.isAlive() && isEmpty(row)) getDocumentEditor(world).remove(row);
	return result;
}
