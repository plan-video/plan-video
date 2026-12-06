/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';
import { createRuntimeWorld, Source } from '@plan.video/runtime';
import { createRuntimeDocument } from '@plan.video/reconciler';

import { getDocumentEditor, type EntityEdit } from './editor';

describe('DocumentEditor on a removed layer', () => {
	// A number field commits on blur, which can land after its layer was deleted or undone away.
	it('drops the edit instead of throwing', () => {
		const world = createRuntimeWorld('test');
		createRuntimeDocument(world);
		const editor = getDocumentEditor(world);
		const edits: EntityEdit[] = [];
		editor.onEdit((edit) => edits.push(edit));

		const layer = world.spawn(Source({ value: 'layer-1' }));
		layer.destroy();

		expect(() => editor.editProperty(layer, 'opacity', 0.5)).not.toThrow();
		expect(() => editor.editText(layer, 'hello')).not.toThrow();
		expect(edits).toEqual([]);
	});
});
