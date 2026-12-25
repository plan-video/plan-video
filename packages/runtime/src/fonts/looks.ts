/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { isFamilyName } from './fixtures';

/** Lengths are in ems of the font size, so a look is the same at any size. A `<captions look>` keeps its preset's grouping and motion but gives up its face, colour, outline and shadow. */
export type TextLook = {
	/** One of the WebFonts, or a face the app added to the page itself, such as a font someone uploaded. */
	font: string;
	weight: number;
	italic?: boolean;
	/** Font size against the other looks, 1 being a plain title. */
	size: number;
	textCase?: 'upper' | 'lower';
	letterSpacing?: number;
	/** A colour, or a gradient from the top of the words to their foot. */
	fill: string | { from: string; to: string };
	/** Outlines, widest first: later ones draw over earlier ones. Widths are the line's, half of it outside the glyph. */
	strokes?: { color: string; width: number }[];
	shadows?: { color: string; blur: number; x?: number; y?: number; opacity?: number }[];
	/** A rounded box behind each line, the words sitting on it. */
	box?: string;
	/** A title's line height as a text's `leading`, where the face wants it tighter than usual. */
	leading?: number;
};

const WHITE = '#FFFFFF';
const BLACK_SHADOW = { color: '#000000', blur: 0.24, y: 0.04, opacity: 0.6 };

/** In the order the editor shows them, two to a row. */
export const TEXT_LOOKS = {
	commentary: {
		font: 'Montserrat', weight: 800, size: 1,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.22, y: 0.05, opacity: 0.8 }],
	},
	hook: {
		font: 'Luckiest Guy', weight: 400, size: 1, textCase: 'upper',
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.2 }],
		shadows: [{ color: '#000000', blur: 0.3, opacity: 0.8 }],
	},
	punch: {
		font: 'Montserrat', weight: 900, size: 1.1, textCase: 'upper', italic: true,
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.18 }],
		shadows: [{ color: '#000000', blur: 0.3, y: 0.06, opacity: 0.6 }],
	},
	yellow: {
		font: 'Montserrat', weight: 800, size: 1,
		fill: '#FFE14D',
		strokes: [{ color: '#000000', width: 0.16 }],
	},
	glow: {
		font: 'Montserrat', weight: 800, size: 1, textCase: 'upper',
		fill: WHITE,
		shadows: [
			{ color: '#FFFFFF', blur: 0.6, opacity: 0.7 },
			{ color: '#FFFFFF', blur: 0.16, opacity: 0.8 },
		],
	},
	neon: {
		font: 'Rubik', weight: 800, size: 0.9, textCase: 'upper',
		fill: '#D2FFFF',
		shadows: [
			{ color: '#00D8FF', blur: 0.7 },
			{ color: '#00D8FF', blur: 0.2 },
		],
	},
	cinema: {
		font: 'Anton', weight: 400, size: 1.1, textCase: 'upper', letterSpacing: 0.01,
		fill: WHITE,
		shadows: [BLACK_SHADOW],
	},
	teal: {
		font: 'Anton', weight: 400, size: 1.1, textCase: 'upper', letterSpacing: 0.01,
		fill: '#45F2D6',
		shadows: [BLACK_SHADOW],
	},
	fire: {
		font: 'Anton', weight: 400, size: 1.1, textCase: 'upper', letterSpacing: 0.01,
		fill: { from: '#FFE873', to: '#FF8400' },
		shadows: [{ color: '#FF6A00', blur: 0.6, opacity: 0.9 }],
	},
	alert: {
		font: 'Anton', weight: 400, size: 1.1, textCase: 'upper', letterSpacing: 0.01,
		fill: WHITE,
		shadows: [
			{ color: '#FF2A2A', blur: 0.7 },
			{ color: '#FF2A2A', blur: 0.18 },
		],
	},
	sticker: {
		font: 'Luckiest Guy', weight: 400, size: 0.9, textCase: 'upper',
		fill: WHITE,
		strokes: [
			{ color: WHITE, width: 0.44 },
			{ color: '#1E8BFF', width: 0.26 },
		],
		shadows: [{ color: '#000000', blur: 0.24, y: 0.06, opacity: 0.4 }],
	},
	slime: {
		font: 'Luckiest Guy', weight: 400, size: 1, textCase: 'upper',
		fill: { from: '#F4FF80', to: '#6CFF3A' },
		strokes: [{ color: '#0B3D12', width: 0.18 }],
	},
	bubblegum: {
		font: 'Lilita One', weight: 400, size: 1,
		fill: '#FF8CC6',
		strokes: [{ color: '#7A0A3A', width: 0.16 }],
		shadows: [{ color: '#FF3D96', blur: 0.5, opacity: 0.7 }],
	},
	magenta: {
		font: 'Luckiest Guy', weight: 400, size: 1, textCase: 'upper',
		fill: { from: '#FF9CF2', to: '#C13CFF' },
		shadows: [{ color: '#E040FB', blur: 0.5, opacity: 0.9 }],
	},
	lime: {
		font: 'Montserrat', weight: 900, size: 1.1, textCase: 'upper', italic: true,
		fill: '#C6FF4A',
		shadows: [{ color: '#7BFF00', blur: 0.5, opacity: 0.8 }],
	},
	chrome: {
		font: 'Montserrat', weight: 900, size: 1, textCase: 'upper',
		fill: { from: '#FFFFFF', to: '#9EA8B6' },
		shadows: [{ color: '#000000', blur: 0.3, y: 0.05, opacity: 0.7 }],
	},
	gold: {
		font: 'Montserrat', weight: 900, size: 1, textCase: 'upper',
		fill: { from: '#FFF2B0', to: '#E0A022' },
		strokes: [{ color: '#3A2200', width: 0.1 }],
		shadows: [{ color: '#000000', blur: 0.3, y: 0.05, opacity: 0.6 }],
	},
	retro: {
		font: 'Rubik', weight: 900, size: 1, textCase: 'upper',
		fill: '#FFE7A8',
		shadows: [{ color: '#FF4D6D', blur: 0, x: 0.07, y: 0.07 }],
	},
	comic: {
		font: 'Bangers', weight: 400, size: 1.2, textCase: 'upper', letterSpacing: 0.03,
		fill: '#FFD60A',
		strokes: [{ color: '#000000', width: 0.16 }],
		shadows: [{ color: '#000000', blur: 0.2, y: 0.06, opacity: 0.7 }],
	},
	cute: {
		font: 'Chewy', weight: 400, size: 1.1,
		fill: WHITE,
		strokes: [{ color: '#FF5FA2', width: 0.2 }],
	},
	plain: {
		font: 'Inter', weight: 600, size: 0.8,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.2, y: 0.03, opacity: 0.5 }],
	},
	soft: {
		font: 'Nunito', weight: 900, size: 0.9, textCase: 'lower',
		fill: '#FFF1D0',
		shadows: [{ color: '#000000', blur: 0.2, opacity: 0.5 }],
	},
	handwritten: {
		font: 'Permanent Marker', weight: 400, size: 1,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.2, y: 0.03, opacity: 0.5 }],
	},
	ink: {
		font: 'Rubik', weight: 900, size: 1, textCase: 'upper',
		fill: '#111111',
		strokes: [{ color: WHITE, width: 0.22 }],
	},
	heavy: {
		font: 'Montserrat', weight: 900, size: 0.95, textCase: 'upper',
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.16 }],
		shadows: [{ color: '#000000', blur: 0.2, y: 0.05, opacity: 0.6 }],
	},
	outline: {
		font: 'Inter', weight: 800, size: 0.95,
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.16 }],
		shadows: [{ color: '#000000', blur: 0.12, y: 0.05, opacity: 0.7 }],
	},
	loud: {
		font: 'Inter', weight: 800, size: 0.95, textCase: 'upper', letterSpacing: -0.02,
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.14 }],
		shadows: [{ color: '#000000', blur: 0, x: 0.05, y: 0.05 }],
	},
	italic: {
		font: 'Rubik', weight: 700, size: 0.85, italic: true, leading: 0.78,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.4, y: 0.04, opacity: 0.8 }],
	},
	'white-box': {
		font: 'Figtree', weight: 800, size: 0.9,
		fill: '#111111',
		box: WHITE,
	},
	'black-box': {
		font: 'Figtree', weight: 800, size: 0.9,
		fill: WHITE,
		box: '#111111',
	},
	'red-box': {
		font: 'Montserrat', weight: 900, size: 0.9, textCase: 'upper',
		fill: WHITE,
		box: '#E5262D',
	},
	'yellow-box': {
		font: 'Montserrat', weight: 900, size: 0.9, textCase: 'upper',
		fill: '#111111',
		box: '#FFD60A',
	},
	headline: {
		font: 'Inter Tight', weight: 800, size: 1.05, letterSpacing: -0.035, leading: 0.9,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.35, y: 0.03, opacity: 0.55 }],
	},
	social: {
		font: 'TikTok Sans', weight: 800, size: 0.95,
		fill: WHITE,
		strokes: [{ color: '#000000', width: 0.14 }],
	},
	modern: {
		font: 'Bricolage Grotesque', weight: 800, size: 1.05, letterSpacing: -0.03, leading: 0.88,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.35, y: 0.03, opacity: 0.6 }],
	},
	wide: {
		font: 'Unbounded', weight: 800, size: 0.72, letterSpacing: -0.03,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.35, y: 0.03, opacity: 0.6 }],
	},
	editorial: {
		font: 'Instrument Serif', weight: 400, size: 1.3, letterSpacing: -0.02, leading: 0.82,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.3, y: 0.02, opacity: 0.55 }],
	},
	story: {
		font: 'Instrument Serif Italic', weight: 400, size: 1.35, letterSpacing: -0.02, leading: 0.8,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.3, y: 0.02, opacity: 0.55 }],
	},
	magazine: {
		font: 'DM Serif Display', weight: 400, size: 1.1, leading: 0.9,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.3, y: 0.02, opacity: 0.55 }],
	},
	elegant: {
		font: 'Playfair Display Italic', weight: 800, size: 1.05, leading: 0.9,
		fill: '#FFF4DC',
		shadows: [{ color: '#000000', blur: 0.3, y: 0.02, opacity: 0.55 }],
	},
	documentary: {
		font: 'Oswald', weight: 600, size: 1, textCase: 'upper', letterSpacing: 0.04,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.3, y: 0.03, opacity: 0.65 }],
	},
	poster: {
		font: 'League Gothic', weight: 400, size: 1.55, textCase: 'upper', leading: 0.78,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.25, y: 0.03, opacity: 0.6 }],
	},
	'yellow-poster': {
		font: 'League Gothic', weight: 400, size: 1.55, textCase: 'upper', leading: 0.78,
		fill: '#FFE14D',
		shadows: [{ color: '#000000', blur: 0.25, y: 0.03, opacity: 0.6 }],
	},
	sport: {
		font: 'Barlow Condensed Italic', weight: 800, size: 1.3, textCase: 'upper', leading: 0.8,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.25, y: 0.04, opacity: 0.7 }],
	},
	trailer: {
		font: 'Montserrat', weight: 600, size: 0.68, textCase: 'upper', letterSpacing: 0.18,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.4, y: 0.03, opacity: 0.8 }],
	},
	block: {
		font: 'Archivo Black', weight: 400, size: 0.9, textCase: 'upper', letterSpacing: -0.02,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0, x: 0.06, y: 0.06 }],
	},
	note: {
		font: 'Caveat', weight: 700, size: 1.35, leading: 0.8,
		fill: WHITE,
		shadows: [{ color: '#000000', blur: 0.2, y: 0.03, opacity: 0.6 }],
	},
	'news-box': {
		font: 'Oswald', weight: 600, size: 0.95, textCase: 'upper', letterSpacing: 0.02,
		fill: '#111111',
		box: WHITE,
	},
	'cream-box': {
		font: 'DM Serif Display', weight: 400, size: 0.98,
		fill: '#2A211A',
		box: '#F6EFE2',
	},
	'typewriter-box': {
		font: 'Special Elite', weight: 400, size: 0.85,
		fill: '#111111',
		box: '#F4EFE4',
	},
	'blue-box': {
		font: 'Inter Tight', weight: 800, size: 0.95, letterSpacing: -0.02,
		fill: WHITE,
		box: '#1F5EFF',
	},
	'green-box': {
		font: 'TikTok Sans', weight: 800, size: 0.88,
		fill: '#111111',
		box: '#C9F73A',
	},
	'pink-box': {
		font: 'Bricolage Grotesque', weight: 800, size: 0.95,
		fill: '#3B0F24',
		box: '#FFC4DA',
	},
} satisfies Record<string, TextLook>;

export type TextLookId = keyof typeof TEXT_LOOKS;

/** A look by name, or one written out in full as JSON, such as a style someone made. */
export function getTextLook(id: string | undefined): TextLook | null {
	if (id === undefined) return null;
	if (Object.hasOwn(TEXT_LOOKS, id)) return TEXT_LOOKS[id as TextLookId];
	if (!id.startsWith('{')) return null;
	let look = written.get(id);
	if (look === undefined) {
		look = readLook(id);
		if (written.size >= MOST_WRITTEN) written.clear();
		written.set(id, look);
	}
	return look;
}

const written = new Map<string, TextLook | null>();
const MOST_WRITTEN = 200;

const isNumber = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value);

/** Null unless every part is one a look can have, so a file can't hand the renderer anything else. */
function readLook(json: string): TextLook | null {
	let value: Partial<Record<keyof TextLook, unknown>>;
	try {
		value = JSON.parse(json);
	} catch {
		return null;
	}
	if (!value || typeof value !== 'object') return null;
	const { font, weight, italic, size, textCase, letterSpacing, fill, strokes, shadows, box, leading } = value;
	const fillOk = isColor(fill) || (!!fill && typeof fill === 'object' && isColor((fill as { from: unknown }).from) && isColor((fill as { to: unknown }).to));
	const strokesOk = strokes === undefined || (Array.isArray(strokes) && strokes.length <= 4 && strokes.every((stroke) => isColor(stroke?.color) && isNumber(stroke?.width, 0, 1)));
	const shadowsOk =
		shadows === undefined ||
		(Array.isArray(shadows) &&
			shadows.length <= 4 &&
			shadows.every((shadow) => isColor(shadow?.color) && isNumber(shadow?.blur, 0, 3) && [shadow.x, shadow.y].every((at) => at === undefined || isNumber(at, -1, 1)) && (shadow.opacity === undefined || isNumber(shadow.opacity, 0, 1))));
	if (
		typeof font !== 'string' ||
		!isFamilyName(font) ||
		!isNumber(weight, 100, 900) ||
		(italic !== undefined && typeof italic !== 'boolean') ||
		!isNumber(size, 0.2, 3) ||
		(textCase !== undefined && textCase !== 'upper' && textCase !== 'lower') ||
		(letterSpacing !== undefined && !isNumber(letterSpacing, -0.2, 1)) ||
		!fillOk ||
		!strokesOk ||
		!shadowsOk ||
		(box !== undefined && !isColor(box)) ||
		(leading !== undefined && !isNumber(leading, 0.5, 3))
	)
		return null;
	return value as TextLook;
}
