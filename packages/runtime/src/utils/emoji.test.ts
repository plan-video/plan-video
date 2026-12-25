/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appleEmojiUrl, drawText, emojiLoading, emojiReady } from './emoji';

/** A context where every grapheme is 10 px wide and draws are recorded. */
function fakeCtx(textAlign: CanvasTextAlign = 'left') {
	const calls: string[] = [];
	const ctx = {
		font: '700 20px Inter',
		textAlign,
		direction: 'ltr',
		measureText: (text: string) => ({
			width: [...new Intl.Segmenter().segment(text)].length * 10,
			actualBoundingBoxAscent: 16,
			actualBoundingBoxDescent: 4,
		}),
		fillText: (text: string, x: number) => calls.push(`fill ${text} @${x}`),
		strokeText: (text: string, x: number) => calls.push(`stroke ${text} @${x}`),
		drawImage: (image: { name: string }, x: number, y: number, w: number) => calls.push(`image ${image.name} @${x},${y} ${w}`),
	};
	return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

let served: Set<string>;
const fetched: string[] = [];

beforeEach(() => {
	served = new Set();
	fetched.length = 0;
	vi.stubGlobal('fetch', async (url: string) => {
		fetched.push(url);
		const name = url.split('/').pop()!;
		return served.has(name) ? { ok: true, blob: async () => ({ name }) } : { ok: false };
	});
	vi.stubGlobal('createImageBitmap', async (blob: { name: string }) => blob);
});

afterEach(() => vi.unstubAllGlobals());

describe('drawText', () => {
	it('leaves text without emoji to the canvas', () => {
		const { ctx, calls } = fakeCtx();
		drawText(ctx, 'GG ♥ 100', 5, 0);
		expect(calls).toEqual(['fill GG ♥ 100 @5']);
	});

	it("draws the device's emoji while Apple's loads, then Apple's in its place", async () => {
		served.add('1f525.png');
		const { ctx, calls } = fakeCtx();
		drawText(ctx, 'hi 🔥 x', 0, 30);
		expect(calls).toEqual(['fill hi 🔥 x @0']);
		await emojiLoading();
		calls.length = 0;
		drawText(ctx, 'hi 🔥 x', 0, 30);
		// The emoji is an em square in its 10 px slot, centred on where the glyph sits.
		expect(calls).toEqual(['fill hi  @0', 'image 1f525.png @25,14 20', 'fill  x @40']);
	});

	it('keeps centred and right-aligned text where the canvas would put it', async () => {
		served.add('1f480.png');
		await emojiReady('💀');
		for (const [align, start] of [['center', 85], ['right', 70]] as const) {
			const { ctx, calls } = fakeCtx(align);
			drawText(ctx, 'ab💀', 100, 0);
			expect(calls[0]).toBe(`fill ab @${start}`);
			expect(ctx.textAlign).toBe(align);
		}
	});

	it('leaves emoji out of an outline', async () => {
		served.add('1f602.png');
		await emojiReady('😂');
		const { ctx, calls } = fakeCtx();
		drawText(ctx, 'lol😂', 0, 0, true);
		expect(calls).toEqual(['stroke lol @0']);
	});

	it('finds Apple\'s file whether or not the emoji carries the "draw as emoji" mark', async () => {
		served.add('1f3c6.png');
		await emojiReady('\u{1F3C6}\uFE0F');
		const { ctx, calls } = fakeCtx();
		drawText(ctx, '\u{1F3C6}\uFE0F', 0, 0);
		expect(calls[0]).toMatch(/^image 1f3c6\.png/);
	});

	it("keeps the device's emoji where Apple has none", async () => {
		await emojiReady('🫨');
		const { ctx, calls } = fakeCtx();
		drawText(ctx, 'a🫨', 0, 0);
		expect(calls).toEqual(['fill a🫨 @0']);
	});
});

describe('appleEmojiUrl', () => {
	it("names a sequence by its code points, as Apple's files are", () => {
		expect(appleEmojiUrl('😶‍🌫️')).toMatch(/-160\/1f636-200d-1f32b-fe0f\.png$/);
		expect(appleEmojiUrl('😶‍🌫️', 64)).toMatch(/-64\/1f636-200d-1f32b-fe0f\.png$/);
	});
});
