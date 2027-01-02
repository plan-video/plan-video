/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from 'vitest';

import { getPreviewQualityOption } from './preview-quality';

vi.mock('@/init', () => ({ store: { define: () => ({ value: 1 }) } }));

describe('getPreviewQualityOption', () => {
	it('keeps a lowered preview lowered when it was saved as a percentage', () => {
		expect([1, 0.75, 0.5, 0.25].map((saved) => getPreviewQualityOption(saved).label)).toEqual(['1080p', '720p', '480p', '360p']);
	});
});
