/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { toast } from 'somoto';

import { splitAtPlayhead, trimToPlayhead } from '@/engine/split';
import { t } from '@/lib/i18n';

import type { World } from 'koota';

/** Splits at the playhead, or cuts away the side named; says so when no clip is there. */
export function cutClip(world: World, cut: 'split' | 'before' | 'after'): void {
  const clips = cut === 'split' ? splitAtPlayhead(world) : trimToPlayhead(world, cut === 'before' ? 'start' : 'end');
  if (clips.length === 0) toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
}
