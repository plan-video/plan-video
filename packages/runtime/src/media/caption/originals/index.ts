/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import * as funny from './funny';
import * as gaming from './gaming';
import * as professional from './professional';
import * as stream from './stream';

import type { SubtleStyle } from '../subtle/style';

/** plan.video's own caption styles by preset name, beside Subtle's and on the same engine. */
export const ORIGINAL_STYLES = {
	...professional,
	...gaming,
	...stream,
	...funny,
} as const satisfies Record<string, SubtleStyle>;
