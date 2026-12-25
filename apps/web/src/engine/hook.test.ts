/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { createRuntimeDocument } from '@plan.video/reconciler';
import { Root, Source, createRuntimeWorld } from '@plan.video/runtime';

import { NEW_OWN_STYLE, writtenLook, type OwnStyle } from '@/lib/text-styles';

import { addHook, wearHookLook, wornHookLook } from './hook';

// The runtime tells hosts apart by `instanceof`; there is no DOM here.
for (const name of ['Element', 'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement']) vi.stubGlobal(name, class {});
class Text {
	constructor(public data: string) {}
	remove() {}
}
vi.stubGlobal('Text', Text);
vi.stubGlobal('document', { createTextNode: (data: string) => new Text(data) });

// Tests don't run Solid's compiler, so JSX arrives as React calls.
vi.stubGlobal('React', {
	createElement: (type: Parameters<typeof createComponent>[0], props: object, ...children: unknown[]) => createComponent(type, { ...props, children }),
});

it("tells someone's own styles apart when only an outline's width or the letter spacing differs", () => {
	const world = createRuntimeWorld('hook');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	const own = (change: Partial<OwnStyle>) => ({ look: writtenLook({ ...NEW_OWN_STYLE, ...change }) });
	const looks = [own({}), own({ stroke: { color: '#000000', width: 0.3 } }), own({ letterSpacing: 0.2 })];

	const hook = addHook(world, 'Wait for it', looks[1]!.look)!;
	expect(wornHookLook(world, hook, looks)).toBe(looks[1]);
	for (const look of [looks[2]!, looks[0]!]) {
		wearHookLook(world, hook, look.look, looks);
		expect(wornHookLook(world, hook, looks)).toBe(look);
	}
});
