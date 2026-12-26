/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The caption looks whose motion colours, boxes or marks the word being said, drawn for a text, which has no decoder to do it.

import { capOf, inkWord, middleOf, roundBox } from './kit';
import { clamp01, easeOut } from '../subtle/engine';

import type { FontSpec, Style, WordBox } from '../subtle/engine';
import type { Shade } from './kit';
import type { PaintProps, SubtleStyle } from '../subtle/style';

type Mark = (p: PaintProps, word: WordBox, since: number) => void;
type Lit = { font: FontSpec; upper?: boolean; letterSpacing?: number; shadow: Shade; lit?: string; mark?: Mark };

const COMMENTARY = { font: { family: 'Montserrat', weight: 800 }, shadow: { color: 'rgba(0,0,0,0.8)', blur: 0.22, y: 0.05 } } satisfies Lit;

/** The last word said keeps its mark until the text ends. */
function litStyle({ font, upper, letterSpacing, shadow, lit, mark }: Lit): SubtleStyle {
	const style: Style = {
		font,
		case: upper ? 'upper' : 'sentence',
		size: 4.7,
		lineHeight: 1.25,
		letterSpacing,
		color: '#FFFFFF',
		position: { y: 72, marginX: 8 },
		page: { maxWords: 5, maxCharsPerLine: 16, maxLines: 2 },
		anim: {},
	};
	return {
		style,
		paint: (p) => {
			const said = Math.max(0, p.ws.findLastIndex((word) => word.since >= 0));
			mark?.(p, p.L.words[said]!, Math.max(0, p.ws[said]!.since) / p.f.fps);
			for (const word of p.L.words) inkWord(p.ctx, p.f, word, { fill: lit && word.i === said ? lit : style.color, shadow });
		},
	};
}

/** The sizes and timings of the box and marker captions (box.ts, marker.ts). */
const boxed = (color: string): Mark => ({ ctx, L }, word, since) => {
	const scale = 0.9 + 0.1 * easeOut(clamp01(since / 0.12));
	const w = (word.w + word.fs * 0.3) * scale;
	const h = (capOf(word, L) + word.fs * 0.42) * scale;
	roundBox(ctx, { x: word.cx - w / 2, y: middleOf(word, L) - h / 2, w, h }, h * 0.16, color);
};

const marked = (color: string): Mark => ({ ctx, L }, word, since) => {
	const pad = word.fs * 0.12;
	const h = word.fs * 0.76;
	ctx.save();
	ctx.globalAlpha *= 0.9;
	roundBox(ctx, { x: word.left - pad, y: middleOf(word, L) + word.fs * 0.08 - h / 2, w: (word.w + pad * 2) * easeOut(clamp01(since / 0.2)), h }, h * 0.18, color);
	ctx.restore();
};

/** By the look and motion the caption has. */
export const LIT_STYLES = {
	'commentary-spotlight': litStyle({ ...COMMENTARY, lit: '#FFE14D' }),
	'commentary-box': litStyle({ ...COMMENTARY, mark: boxed('#FF2D87') }),
	'commentary-marker': litStyle({ ...COMMENTARY, mark: marked('#D946EF') }),
	'plain-box': litStyle({ font: { family: 'Inter', weight: 600 }, shadow: { color: 'rgba(0,0,0,0.5)', blur: 0.2, y: 0.03 }, mark: boxed('#000000') }),
	'cinema-box': litStyle({ font: { family: 'Anton', weight: 400 }, upper: true, letterSpacing: 0.01, shadow: { color: 'rgba(0,0,0,0.6)', blur: 0.24, y: 0.04 }, mark: boxed('#7C3AED') }),
} as const satisfies Record<string, SubtleStyle>;
