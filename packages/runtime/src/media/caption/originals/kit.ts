/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What plan.video's own caption styles share, on top of the engine they're drawn with.

import { clamp01, f30, fadeOut, setFont, textWidth, withPose } from '../subtle/engine';
import { drawText } from '../../../utils/emoji';

import type { Ctx, Frame, Layout, Paint, WordBox } from '../subtle/engine';
import type { PaintProps } from '../subtle/style';

/** Lengths are ems of the word's size; an outline's `width` is what shows outside the letters. */
export type Ink = {
	fill: Paint;
	/** Widest first. */
	strokes?: { color: string; width: number }[];
	shadow?: Shade | null;
};
export type Shade = { color: string; blur?: number; x?: number; y?: number };

/** `size` is what the ems are of, in px of the frame. Canvas shadows ignore the transform, so they are scaled here. */
export function setShade(ctx: Ctx, f: Frame, size: number, shade: Shade): void {
	ctx.shadowColor = shade.color;
	ctx.shadowBlur = (shade.blur ?? 0) * size * f.unit;
	ctx.shadowOffsetX = (shade.x ?? 0) * size * f.unit;
	ctx.shadowOffsetY = (shade.y ?? 0) * size * f.unit;
}

const NO_SHADE = 'rgba(0,0,0,0)';

/** A word, or a letter of one, at its baseline: shadow, outlines, fill. */
export function inkWord(ctx: Ctx, f: Frame, box: WordBox, ink: Ink, text = box.text): void {
	ctx.save();
	setFont(ctx, box.font, box.fs, box.ls);
	ctx.textAlign = 'left';
	ctx.textBaseline = 'alphabetic';
	ctx.lineJoin = 'round';
	if (ink.shadow) setShade(ctx, f, box.fs, ink.shadow);
	for (const stroke of ink.strokes ?? []) {
		ctx.lineWidth = 2 * stroke.width * box.fs;
		ctx.strokeStyle = stroke.color;
		drawText(ctx, text, box.left, box.baseline, true);
		ctx.shadowColor = NO_SHADE;
	}
	ctx.fillStyle = ink.fill;
	drawText(ctx, text, box.left, box.baseline);
	ctx.restore();
}

const JOINED = /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Thai}\p{Script=Tamil}]/u;
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** A word's letters where the whole word has them. Scripts whose letters join stay whole. */
export function lettersOf(box: WordBox): WordBox[] {
	if (JOINED.test(box.text)) return [box];
	const parts = segmenter ? [...segmenter.segment(box.text)].map((part) => part.segment) : [...box.text];
	let before = '';
	return parts.map((text, i) => {
		const left = box.left + (before ? textWidth(before + text, box.font, box.fs, box.ls) - textWidth(text, box.font, box.fs, box.ls) : 0);
		before += text;
		const w = textWidth(text, box.font, box.fs, box.ls);
		return { ...box, i, text, left, w, cx: left + w / 2 };
	});
}

/** The same number in 0..1 for the same `n`, so a preview and its export match. */
export function chance(n: number): number {
	const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
	return x - Math.floor(x);
}

export const capOf = (box: WordBox, L: Layout) => L.capH * (box.fs / L.fs);
export const middleOf = (box: WordBox, L: Layout) => box.baseline - capOf(box, L) / 2;

/** Top to foot of a word's capitals. */
export function downFill(ctx: Ctx, box: WordBox, L: Layout, from: string, to: string): CanvasGradient {
	const gradient = ctx.createLinearGradient(0, box.baseline - capOf(box, L), 0, box.baseline);
	gradient.addColorStop(0, from);
	gradient.addColorStop(1, to);
	return gradient;
}

/** 0 to 1 over `frames`, already moving on the first one. */
export const reach = (since: number, frames: number) => (since < 0 ? 0 : clamp01((since + 1) / (frames + 1)));

/** The page's fade over its last `frames`. None when the next page follows at once: that would blink on every line. */
export function leave({ f, t, left }: PaintProps, frames: number): number {
	const frameCount = f30(frames, f.fps);
	return t.e - t.wordE[t.wordE.length - 1]! < frameCount ? 1 : fadeOut(left, frameCount);
}

/** Settles at 1 after ringing past it. */
export const spring = (since: number, stiffness = 0.55, damping = 0.2) => (since < 0 ? 0 : 1 - Math.exp(-damping * (since + 1)) * Math.cos(stiffness * (since + 1)));

export type Cut = { x: number; y: number; w: number; h: number };

export function clipTo(ctx: Ctx, cut: Cut, draw: () => void): void {
	ctx.save();
	ctx.beginPath();
	ctx.rect(cut.x, cut.y, cut.w, cut.h);
	ctx.clip();
	draw();
	ctx.restore();
}

export function roundBox(ctx: Ctx, box: Cut, radius: number, fill: Paint): void {
	ctx.beginPath();
	ctx.roundRect(box.x, box.y, Math.max(0, box.w), Math.max(0, box.h), Math.max(0, Math.min(radius, box.w / 2, box.h / 2)));
	ctx.fillStyle = fill;
	ctx.fill();
}

export function star(ctx: Ctx, cx: number, cy: number, r: number, points = 5, inner = 0.45, turn = -Math.PI / 2): void {
	ctx.beginPath();
	for (let i = 0; i < points * 2; i++) {
		const a = turn + (i * Math.PI) / points;
		const d = i % 2 ? r * inner : r;
		ctx.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
	}
	ctx.closePath();
}

/** Turns, scales or fades a word about the middle of its capitals. */
export function about(ctx: Ctx, box: WordBox, L: Layout, pose: { scale?: number; sx?: number; sy?: number; rotate?: number; dx?: number; dy?: number; opacity?: number; foot?: boolean }, draw: () => void): void {
	const { foot, ...rest } = pose;
	withPose(ctx, { ...rest, ox: box.cx, oy: foot ? box.baseline : middleOf(box, L) }, draw);
}
