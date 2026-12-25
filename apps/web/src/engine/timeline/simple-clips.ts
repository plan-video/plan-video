/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { store } from '@/init';
import { createStoredSignal } from '@/lib/store';

/** Clips drawn as plain coloured bars with their names, without pictures or waveforms. */
export const [simpleClips, setSimpleClips] = createStoredSignal(store.define<boolean>('timeline.simpleClips', false));

/** Off, a dragged clip or edge stops wherever it is let go, not at the nearest edge. */
export const [snapping, setSnapping] = createStoredSignal(store.define<boolean>('timeline.snapping', true));

/** On, the clips after a deleted one slide back over the hole it leaves. */
export const [closesGaps, setClosesGaps] = createStoredSignal(store.define<boolean>('timeline.closesGaps', true));
