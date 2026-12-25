/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Sequence } from '@plan.video/reconciler';
import { getNextName } from '@plan.video/runtime';
import { toast } from 'somoto';

import { t } from '@/lib/i18n';

import { getDocumentEditor } from './editor';
import { openScene } from './new-scene';

import type { World } from 'koota';

/** An empty layer over the open scene's others, for clips that follow one another. */
export function addLayer(world: World): void {
	const scene = openScene(world);
	if (!scene) return void toast(t('Open a project first.'));
	const editor = getDocumentEditor(world);
	const [layer] = editor.insertElement(scene, () => <Sequence name={getNextName(world, t('Layer'))} />);
	if (layer) editor.select(layer);
}
