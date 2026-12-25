/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createMemo, type Accessor } from 'solid-js';
import { useWorld } from '@plan.video/koota-solid';
import { AssetId } from '@plan.video/runtime';

import { useDerived } from './use-derived';

/** Ids of the project's files that are somewhere in the video. */
export function useUsedAssets(): Accessor<ReadonlySet<string>> {
	const world = useWorld();
	const ids = useDerived(() => [...new Set(world.query(AssetId).map((entity) => entity.get(AssetId)?.value ?? ''))].sort().join('\n'));

	return createMemo(() => new Set(ids().split('\n').filter(Boolean)));
}
