/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Emoji as Apple draws them, on every device. Apple doesn't license its drawings, so they're
// fetched from a public copy and never kept in the repo; until one arrives, the device's own is drawn.

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const SOURCE = 'https://cdn.jsdelivr.net/gh/iamcal/emoji-data@v16.0.0/img-apple-';
/** A grapheme the device would draw in colour; a bare ©, ♥ or digit stays text, as it does natively. */
const EMOJI = /\p{Emoji_Presentation}|️|⃣/u;
const VS16 = /️/g;

/** The file Apple's drawing of an emoji is in, by its code points. 64 px is a quarter of the download, for lists of many. */
export const appleEmojiUrl = (emoji: string, size: 64 | 160 = 160): string =>
	`${SOURCE}${size}/${[...emoji].map((char) => char.codePointAt(0)!.toString(16)).join('-')}.png`;

const drawings = new Map<string, ImageBitmap | null>();
const loading = new Map<string, Promise<void>>();

/** Typed emoji often leave out or add the "draw as emoji" mark that Apple's file names go by. */
function spellings(emoji: string): string[] {
	const bare = emoji.replace(VS16, '');
	const marked = [...bare].length === 1 ? `${bare}️` : bare;
	return [...new Set([emoji, bare, marked])];
}

function load(emoji: string): Promise<void> {
	let pending = loading.get(emoji);
	if (pending) return pending;
	pending = (async () => {
		for (const spelling of spellings(emoji)) {
			const response = await fetch(appleEmojiUrl(spelling)).catch(() => null);
			if (!response?.ok) continue;
			const bitmap = await response.blob().then(createImageBitmap).catch(() => null);
			if (bitmap) return void drawings.set(emoji, bitmap);
		}
		drawings.set(emoji, null);
	})().finally(() => loading.delete(emoji));
	loading.set(emoji, pending);
	return pending;
}

const canFetch = () => typeof fetch === 'function' && typeof createImageBitmap === 'function';

/** Apple's drawing once it's here; undefined while it loads, null where there's none. */
function drawing(emoji: string): ImageBitmap | null | undefined {
	if (drawings.has(emoji)) return drawings.get(emoji);
	if (!canFetch()) return null;
	void load(emoji);
	return undefined;
}

let segmenter: Intl.Segmenter | undefined;
const pieces = new Map<string, { text: string; emoji: boolean }[]>();

/** Text cut into runs of plain text and single emoji. */
function split(text: string): { text: string; emoji: boolean }[] {
	let cut = pieces.get(text);
	if (cut) return cut;
	segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
	cut = [];
	for (const { segment } of segmenter.segment(text)) {
		const emoji = EMOJI.test(segment);
		const last = cut[cut.length - 1];
		if (!emoji && last && !last.emoji) last.text += segment;
		else cut.push({ text: segment, emoji });
	}
	if (pieces.size > 2000) pieces.clear();
	pieces.set(text, cut);
	return cut;
}

/** Resolves once Apple's drawings of the emoji in `text` are here, or known to be missing. */
export function emojiReady(text: string): Promise<void> {
	if (!EMOJI.test(text) || !canFetch()) return Promise.resolve();
	return Promise.all(split(text).filter((piece) => piece.emoji && !drawings.has(piece.text)).map((piece) => load(piece.text))).then(() => {});
}

/** Every drawing still on its way, for a render that has to wait for them; null when none is. */
export function emojiLoading(): Promise<void> | null {
	return loading.size ? Promise.all(loading.values()).then(() => {}) : null;
}

/**
 * `fillText`, or `strokeText` with `stroke`, drawing emoji as Apple does. Emoji keep the device's
 * width, so text measured with `measureText` still lines up; an outline leaves them out.
 */
export function drawText(ctx: Ctx, text: string, x: number, y: number, stroke = false): void {
	const plain = () => (stroke ? ctx.strokeText(text, x, y) : ctx.fillText(text, x, y));
	if (!EMOJI.test(text) || ctx.direction === 'rtl') return plain();
	const cut = split(text);
	if (!cut.some((piece) => piece.emoji && drawing(piece.text))) return plain();

	const align = ctx.textAlign;
	const width = align === 'left' || align === 'start' ? 0 : ctx.measureText(text).width;
	let cursor = align === 'center' ? x - width / 2 : align === 'right' || align === 'end' ? x - width : x;
	const size = Number.parseFloat(ctx.font.split(' ').find((part) => part.endsWith('px')) ?? '') || 16;
	ctx.textAlign = 'left';
	for (const piece of cut) {
		const metrics = ctx.measureText(piece.text);
		const image = piece.emoji ? drawing(piece.text) : null;
		if (!image) {
			if (stroke) ctx.strokeText(piece.text, cursor, y);
			else ctx.fillText(piece.text, cursor, y);
		} else if (!stroke) {
			// Apple's drawing fills an em square, centred on where the device's own glyph sits.
			const middle = y + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2;
			ctx.drawImage(image, cursor + (metrics.width - size) / 2, middle - size / 2, size, size);
		}
		cursor += metrics.width;
	}
	ctx.textAlign = align;
}
