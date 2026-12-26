/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A text wearing one of the caption styles that draw themselves: its words are one page of that style, as large as
// the text's own font size.

import { TextAlign, TextBaseline } from '../../constants';
import { Chars, Computed, FrameRate, RenderSurface, Size, TextCache, TextPreset, TextStyle } from '../../traits';
import { Token } from '../../utils/text';
import { holdsAtRest } from '../../systems/motion';
import { store } from '../../world/store';
import { LIT_STYLES } from './originals/lit';
import { captionFrame } from './position';
import { applyCase, baseFontSize, layoutPage, spaceWidth, textMetrics, textWidth } from './subtle/engine';
import { fontString } from './subtle/fonts';
import { pickEmphasis } from './subtle/pages';
import { loadStyleFonts, paintSubtlePage } from './subtle/style';
import { SUBTLE_STYLES } from './subtle/styles';

import type { Entity, World } from 'koota';
import type { Ctx, Frame, SPage, SWord, Style, WordBox } from './subtle/engine';
import type { SubtleStyle } from './subtle/style';
import type { SubtleStyleName } from './subtle/styles';

export type TextPresetName = SubtleStyleName | keyof typeof LIT_STYLES;

const STYLES: Record<string, SubtleStyle> = { ...SUBTLE_STYLES, ...LIT_STYLES };

export const TEXT_PRESET_NAMES = Object.keys(STYLES) as TextPresetName[];

export function textPresetStyle(name: string | undefined): SubtleStyle | null {
	return name !== undefined && Object.hasOwn(STYLES, name) ? STYLES[name]! : null;
}

/** A text's font size where a plain title's is 1: the styles are drawn at different sizes. */
export const textPresetSize = (name: string): number => (textPresetStyle(name)?.style.size ?? PLAIN_SIZE) / PLAIN_SIZE;
const PLAIN_SIZE = 4.7;

const WORD_SECONDS = 0.26;
/** Of the text's time, for its words to come in. */
const WORDS_SHARE = 0.5;
/** Of the frame's width, for a text with no width of its own. */
const ROOM = 0.9;

const fonts = new Map<SubtleStyle, { ready: boolean; loaded: Promise<void> }>();

export function loadTextPreset(name: string | undefined): { ready: boolean; loaded: Promise<void> } | null {
	const style = textPresetStyle(name);
	if (!style) return null;
	let entry = fonts.get(style);
	if (!entry) {
		const loading = { ready: false, loaded: loadStyleFonts(style).then(() => void (loading.ready = true)) };
		fonts.set(style, (entry = loading));
	}
	return entry;
}

/** Piece by piece as typed: a word and the spaces around it. */
type Piece = { chars: string; word: string };

const piecesOf = (line: string): Piece[] => (line.match(/^\s*\S+\s*|\S+\s*/g) ?? []).map((chars) => ({ chars, word: chars.trim() }));

/** `x`, `y`: the block's corner on the frame it was laid out on. */
export type TextPresetPage = { parts: { page: SPage; dy: number }[]; st: Style; f: Frame; x: number; y: number; width: number; height: number; tokens: { token: Token; top: number }[][] };

/** They show a word or a phrase at a time, so a text's line is drawn as one. */
const BY_LINE = new Set<string>(['haiku', 'hop', 'ticket'] satisfies SubtleStyleName[]);
/** They place their words themselves, away from the frame's middle: what they paint is the text's box. */
const OWN_PLACE = new Set<string>(['achievement', 'block', 'bottom', 'chat', 'documentary', 'duo', 'editorial', 'glide', 'health', 'lower', 'magazine', 'stack', 'sticker', 'title', 'voice'] satisfies SubtleStyleName[]);

/** Sets each word's line, as few and as even as fit, and gives how many there are. `typed`: words on each line as written. */
function wrap(style: SubtleStyle, st: Style, f: Frame, page: SPage, typed: number[]): number {
	const opts = style.layout?.(st, f) ?? {};
	const specs = style.spec?.(page, st);
	const fs = baseFontSize(opts.sizePct ?? st.size, st, f);
	const room = f.W * (1 - st.position.marginX / 50) - 2 * (opts.padX ?? 0);
	const space = spaceWidth(st.font, fs, st.letterSpacing) * (opts.gap ?? 1);
	const widths = page.words.map((word, i) => {
		const spec = specs?.[i] ?? {};
		return textWidth(spec.text ?? applyCase(word.text, st.case), spec.font ?? st.font, fs * (spec.size ?? 1), spec.ls ?? st.letterSpacing) + (spec.pad ?? 0) * fs;
	});
	const fill = (from: number, to: number, most: number): number[] => {
		const starts = [from];
		let used = 0;
		for (let i = from; i < to; i++) {
			if (used && used + space + widths[i]! > most) {
				starts.push(i);
				used = 0;
			}
			used += (used ? space : 0) + widths[i]!;
		}
		return starts;
	};

	let line = 0;
	let from = 0;
	for (const words of typed) {
		const to = from + words;
		let starts = fill(from, to, room);
		let [least, most] = [0, room];
		for (let i = 0; starts.length > 1 && i < 8; i++) {
			const tighter = (least + most) / 2;
			const next = fill(from, to, tighter);
			if (next.length > starts.length) least = tighter;
			else [starts, most] = [next, tighter];
		}
		for (let i = from; i < to; i++) page.words[i]!.line = line + starts.filter((start) => start <= i).length - 1;
		line += starts.length;
		from = to;
	}
	return line;
}

/** A moment every word is in and settled, before the text goes. */
function settledAt({ parts }: TextPresetPage): number {
	const page = parts[parts.length - 1]!.page;
	const said = page.words[page.words.length - 1]!.endMs;
	return Math.min(said + 500, Math.max(said, page.endMs - 400));
}

export function paintTextPreset(ctx: Ctx, name: TextPresetName, laid: TextPresetPage, ms = settledAt(laid)): void {
	const style = textPresetStyle(name)!;
	ctx.save();
	ctx.translate(-laid.x, -laid.y);
	const m = ctx.getTransform();
	const f = { ...laid.f, unit: Math.hypot(m.a, m.b) || 1 };
	for (const { page, dy } of laid.parts) {
		ctx.save();
		ctx.translate(0, dy);
		if (ms >= page.startMs) paintSubtlePage(ctx, style, laid.st, f, page, 0, ms);
		ctx.restore();
	}
	ctx.restore();
}

const INK_WIDTH = 320;
const INK_ALPHA = 100;

/** The box around what the style paints, on its own frame. */
function inkOf(name: TextPresetName, laid: TextPresetPage): { x: number; y: number; width: number; height: number } | null {
	const { f } = laid;
	const k = Math.min(1, INK_WIDTH / f.W);
	const width = Math.ceil(f.W * k);
	const height = Math.ceil(Math.min(f.H, laid.height * 2 + f.H * 0.2) * k);
	const top = f.H / 2 - height / k / 2;
	const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
	ctx.scale(k, k);
	paintTextPreset(ctx, name, { ...laid, x: 0, y: top });
	const { data } = ctx.getImageData(0, 0, width, height);
	let [x0, y0, x1, y1] = [width, height, -1, -1];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (data[(y * width + x) * 4 + 3]! < INK_ALPHA) continue;
			x0 = Math.min(x0, x);
			x1 = Math.max(x1, x);
			y0 = Math.min(y0, y);
			y1 = y;
		}
	}
	if (x1 < 0) return null;
	return { x: x0 / k, y: top + y0 / k, width: (x1 + 1 - x0) / k, height: (y1 + 1 - y0) / k };
}

/** `text` in the style at `fontSize`, broken where it was typed and where it runs out of `room`. */
export function layoutTextPreset(name: TextPresetName, text: string, fontSize: number, room: number, seconds: number): TextPresetPage {
	const style = textPresetStyle(name)!;
	const own = style.style;
	const st: Style = { ...own, position: { ...own.position, x: 50, y: 50 } };
	// The caption's frame, scaled until its words are as large as the text's.
	const f: Frame = { W: room / (1 - own.position.marginX / 50), H: (100 * fontSize) / own.size, fps: 30, wide: false, unit: 1 };

	const typed = text.split('\n').map(piecesOf);
	const pieces = typed.flat();
	const step = Math.min(WORD_SECONDS, (seconds * WORDS_SHARE) / Math.max(1, pieces.length)) * 1000;
	const words = pieces.map(({ word }, i): SWord => ({ text: word, startMs: i * step, endMs: (i + 1) * step, line: 0, emphasis: false }));
	const whole: SPage = { startMs: 0, endMs: seconds * 1000, words };
	const byLine = BY_LINE.has(name);
	// A word on its own is the one to highlight.
	if (words.length === 1) words[0]!.emphasis = true;
	else if (!byLine) pickEmphasis([whole], true);

	const count = wrap(style, st, f, whole, typed.map((line) => line.length));
	const tokens: TextPresetPage['tokens'] = Array.from({ length: count }, () => []);
	const laid: TextPresetPage = { parts: [], st, f, x: 0, y: 0, width: 0, height: fontSize * count, tokens };
	if (!pieces.length) return laid;

	const boxes: { chars: string; line: number; box: WordBox; top: number; height: number }[] = [];
	const lay = (page: SPage) => layoutPage(page, st, f, { ...style.layout?.(st, f), specs: style.spec?.(page, st) });
	if (byLine) {
		const used = [...new Set(words.map((word) => word.line))];
		const lines = used.map((line) => {
			const on = words.flatMap((word, i) => (word.line === line ? [i] : []));
			const page: SPage = { startMs: words[on[0]!]!.startMs, endMs: whole.endMs, words: [{ ...words[on[0]!]!, text: on.map((i) => words[i]!.text).join(' '), line: 0, emphasis: false }] };
			return { page, line, chars: on.map((i) => pieces[i]!.chars).join(''), L: lay(page) };
		});
		laid.width = Math.max(...lines.map(({ L }) => L.blockW));
		laid.height = lines.reduce((sum, { L }) => sum + L.blockH, 0);
		let top = f.H / 2 - laid.height / 2;
		for (const { page, line, chars, L } of lines) {
			laid.parts.push({ page, dy: top + L.blockH / 2 - f.H / 2 });
			boxes.push({ chars, line, box: { ...L.words[0]!, baseline: L.words[0]!.baseline + top - L.top }, top, height: L.blockH });
			top += L.blockH;
		}
	} else {
		const L = lay(whole);
		laid.parts.push({ page: whole, dy: 0 });
		laid.width = L.blockW;
		laid.height = L.blockH;
		for (const box of L.words) boxes.push({ chars: pieces[box.i]!.chars, line: words[box.i]!.line, box, top: L.lines[box.line]!.y - L.lineH / 2, height: L.lineH });
	}
	laid.x = f.W / 2 - laid.width / 2;
	laid.y = f.H / 2 - laid.height / 2;
	if (OWN_PLACE.has(name)) Object.assign(laid, inkOf(name, laid));

	for (const { chars, line, box, top, height } of boxes) {
		const token = new Token({ chars: applyCase(chars, st.case), offset: box.left - laid.x, ranges: [], metrics: textMetrics(box.text, box.font, box.fs, box.ls) });
		token.font = { css: fontString(box.font, box.fs), spacing: box.ls * box.fs };
		token.height = height;
		token.setLine({ offsetX: 0, offsetY: 0, baseline: box.baseline - top, height });
		tokens[line]!.push({ token, top: top - laid.y });
	}
	return laid;
}

const laid = new WeakMap<World, Map<number, { key: string; page: TextPresetPage }>>();

const secondsOf = (world: World, entity: Entity) => (store(world, Computed).duration[entity.id()] ?? 0) / (world.get(FrameRate)?.value ?? 30);

/** Laid out again only when the words, their size, room or time change. A text without a box of its own takes the words' size. */
function layOut(world: World, entity: Entity): TextPresetPage | null {
	const name = entity.get(TextPreset)?.style as TextPresetName | undefined;
	const loading = loadTextPreset(name);
	if (!name || !loading || !world.get(RenderSurface)?.ctx) return null;
	const id = entity.id();
	const computed = store(world, Computed);
	const fixed = entity.has(Size) && computed.width[id] && computed.height[id];
	const text = store(world, Chars).value[id] ?? '';
	const fontSize = Math.max(1, store(world, TextStyle).fontSize[id] ?? 16);
	const parent = captionFrame(entity);
	const around = (parent && computed.width[parent.id()]) || fontSize * 20;
	const room = fixed ? computed.width[id]! : (entity.has(Size) && store(world, Size).width[id]) || around * ROOM;
	const seconds = Math.max(0.1, secondsOf(world, entity));

	let pages = laid.get(world);
	if (!pages) laid.set(world, (pages = new Map()));
	const key = [name, loading.ready, room, fontSize, seconds, text].join('\0');
	let known = pages.get(id);
	if (known?.key !== key) pages.set(id, (known = { key, page: layoutTextPreset(name, text, fontSize, room, seconds) }));
	const { page } = known;

	if (!fixed) {
		computed.width[id] = Math.ceil(page.width);
		computed.height[id] = Math.ceil(page.height);
	}
	return page;
}

/** As `measureText`, for a text in a preset. */
export function measureTextPreset(world: World, entity: Entity): void {
	if (!entity.has(Size)) layOut(world, entity);
}

export function renderTextPreset(world: World, entity: Entity): void {
	const ctx = world.get(RenderSurface)?.ctx;
	const name = entity.get(TextPreset)?.style as TextPresetName | undefined;
	const page = layOut(world, entity);
	if (!ctx || !page) return;
	const id = entity.id();
	const computed = store(world, Computed);
	const textStyle = store(world, TextStyle);
	const spare = [computed.width[id]! - page.width, computed.height[id]! - page.height] as const;
	const align = entity.has(Size) ? textStyle.textAlign[id] ?? TextAlign.LEFT : TextAlign.CENTER;
	const baseline = entity.has(Size) ? textStyle.textBaseline[id] ?? TextBaseline.TOP : TextBaseline.MIDDLE;
	const x = align === TextAlign.CENTER ? spare[0] / 2 : align === TextAlign.RIGHT ? spare[0] : 0;
	const y = baseline === TextBaseline.MIDDLE ? spare[1] / 2 : baseline === TextBaseline.BOTTOM ? spare[1] : 0;

	if (!entity.has(TextCache)) entity.add(TextCache);
	store(world, TextCache).tokens[id] = page.tokens.map((line) => line.map(({ token, top }) => {
		token.setLine({ ...token.line, offsetX: x, offsetY: top + y });
		return token;
	}));
	if (!page.parts.length || !loadTextPreset(name)!.ready) return;

	const ms = holdsAtRest(world, entity) ? undefined : ((computed.localTime[id] ?? 0) * 1000) / (world.get(FrameRate)?.value ?? 30);
	ctx.save();
	ctx.translate(x, y);
	paintTextPreset(ctx, name!, page, ms);
	ctx.restore();
}
