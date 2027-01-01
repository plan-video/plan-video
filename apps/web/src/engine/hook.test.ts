/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createComponent } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { authoredElement, createRuntimeDocument, renderAuthored } from '@plan.video/reconciler';
import { Chars, ChildOf, Root, Source, TextRange, createRuntimeWorld, getEntityChildren, getTextLook } from '@plan.video/runtime';

import { CAPTION_TEMPLATES } from '@/lib/caption-templates';
import { HOOK_LOOKS } from '@/lib/clip-studio';
import { hookText } from '@/lib/post-builder';
import { NEW_OWN_STYLE, writtenLook, type OwnStyle } from '@/lib/text-styles';

import { getDocumentEditor } from './editor';
import { addHook, hookMotion, wearHookLook, wornHookLook } from './hook';
import { hookStyles, textStyles } from './title-styles';

import type { Entity } from 'koota';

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

	const hook = addHook(world, 'Wait for it', looks[1])!;
	expect(wornHookLook(world, hook, looks)).toBe(looks[1]);
	for (const look of [looks[2]!, looks[0]!]) {
		wearHookLook(world, hook, look, looks);
		expect(wornHookLook(world, hook, looks)).toBe(look);
	}
});

it('knows which of the tab\'s styles a hook has on, whichever it had before', () => {
	const world = createRuntimeWorld('hook styles');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	const styles = hookStyles('all');
	const hook = addHook(world, 'Wait for it', styles.at(-1))!;
	const size = authoredElement(hook)!.props.fontSize;
	for (const style of styles) {
		wearHookLook(world, hook, style, styles);
		expect(wornHookLook(world, hook, styles)).toBe(style);
	}
	expect(authoredElement(hook)!.props.fontSize).toBeCloseTo(size as number, -1);
});

it('offers every caption style in the Hook and Text tabs too', () => {
	const drawnOrLook = (style: { preset?: string; look?: unknown }) => style.preset ?? JSON.stringify(typeof style.look === 'string' ? getTextLook(style.look) : style.look);
	const hooks = hookStyles('all').map(drawnOrLook);
	const texts = textStyles('all').map(drawnOrLook);
	expect(new Set(hooks)).toEqual(new Set(texts));
	expect(new Set(texts).size).toBe(texts.length);
	expect(new Set(textStyles('all').map((style) => style.id)).size).toBe(texts.length);
	expect(textStyles('all').filter((style) => !style.name)).toEqual([]);
	for (const template of CAPTION_TEMPLATES) {
		const drawn = [template.preset, `${template.look}-${template.preset}`].find((name) => hooks.includes(name));
		expect(drawn ?? hooks.includes(JSON.stringify(getTextLook(template.look)))).toBeTruthy();
	}
	for (const { look } of HOOK_LOOKS) expect(CAPTION_TEMPLATES.some((template) => template.look === look)).toBe(true);
});

it('keeps the colour on its word as the words around it are typed, until the word is gone', () => {
	const world = createRuntimeWorld('hook accent');
	createRuntimeDocument(world);
	world.get(Root)!.add(Source({ value: 'root' }));
	const editor = getDocumentEditor(world);
	const coloured = (hook: Entity) =>
		getEntityChildren(world, hook).flatMap((entity) => {
			const range = entity.get(TextRange);
			return range ? [hook.get(Chars)!.value.slice(range.start, range.end ?? undefined)] : [];
		});
	const [hook] = editor.insertElement(addHook(world, 'x')!.targetFor(ChildOf)!, () => renderAuthored(hookText({ text: '3 kills\nin one round', seconds: 3, look: 'heavy', motion: 'none', accent: { text: '3 kills', color: '#FFE14D' } })));
	expect(coloured(hook!)).toEqual(['3 kills']);
	expect(hookMotion(world, hook!)).toBe('none');
	for (const [text, left] of [['3 kills\nin a row', '3 kills'], [' kills\nin a row', ' kills'], ['4 kills\nin a row', '4 kills'], ['in a row', undefined]] as const) {
		editor.typeText(hook!, text);
		expect(coloured(hook!)).toEqual(left ? [left] : []);
	}
});
