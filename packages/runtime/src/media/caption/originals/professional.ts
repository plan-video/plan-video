/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { colorMix, easeInOut, easeOut, easeOutExpo, f30, mix, withPose } from '../subtle/engine';
import { recipeStyle } from '../subtle/styles/recipe';
import { about, clipTo, downFill, inkWord, leave, reach, roundBox } from './kit';

import type { SubtleStyle } from '../subtle/style';

const SOFT = { color: 'rgba(0,0,0,0.6)', blur: 0.35, y: 0.03 };

/** Tight, quiet type that comes into focus as it's said. */
export const keynote = recipeStyle({
	font: { family: 'Inter', weight: 700 },
	case: 'sentence',
	size: 4.8,
	wideScale: 1.3,
	lineHeight: 1.08,
	letterSpacing: -0.04,
	color: '#FFFFFF',
	shadow: { x: 0, y: 0.1, blur: 1.4, color: 'rgba(0,0,0,0.55)' },
	position: { y: 64, marginX: 9 },
	page: { maxWords: 6, maxCharsPerLine: 18, maxCharsPerLineWide: 34, maxLines: 2, minFrames: 14, maxFrames: 100, gapBreakMs: 400 },
	anim: {
		recipe: {
			unit: 'word',
			enter: { kind: 'blur-in', frames: 9, distance: 0.5 },
			exit: { kind: 'cut' },
			upcoming: { opacity: 0 },
			emphasis: { color: '#FFFFFF' },
		},
	},
});

/** Ink on white, with a blue line that slides under the word being said. */
export const interview: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 600 },
		case: 'sentence',
		size: 3.6,
		wideScale: 1.35,
		lineHeight: 1.62,
		letterSpacing: -0.02,
		color: '#14161A',
		activeColor: '#1F5EFF',
		position: { y: 68, marginX: 8 },
		page: { maxWords: 7, maxCharsPerLine: 20, maxCharsPerLineWide: 40, maxLines: 2, minFrames: 16, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.5 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since } = p;
		const fs = L.fs;
		const active = Math.max(0, ws.findLastIndex((w) => w.since >= 0));
		withPose(ctx, { opacity: Math.min(reach(since, f30(3, f.fps)), leave(p, 3)) }, () => {
			L.lines.forEach((line) => {
				const h = L.lineH + 0.5;
				roundBox(ctx, { x: line.left - 0.42 * fs, y: line.y - h / 2, w: line.w + 0.84 * fs, h }, 0.16 * fs, '#FFFFFF');
			});
			const box = L.words[active]!;
			const from = L.words[active - 1];
			const k = from && from.line === box.line ? easeOutExpo(reach(ws[active]!.since, f30(7, f.fps))) : 1;
			const x = mix(from?.left ?? box.left, box.left, k);
			roundBox(ctx, { x, y: box.baseline + 0.15 * fs, w: mix(from?.w ?? box.w, box.w, k), h: 0.1 * fs }, 0.05 * fs, st.activeColor!);
			L.words.forEach((word, i) => inkWord(ctx, f, word, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color }));
		});
	},
};

/** Spaced capitals beside a yellow rule, as a film names a place. */
export const documentary: SubtleStyle = {
	style: {
		font: { family: 'Oswald', weight: 600 },
		case: 'upper',
		size: 4.2,
		wideScale: 1.35,
		lineHeight: 1.32,
		letterSpacing: 0.05,
		color: '#FFFFFF',
		activeColor: '#FFD60A',
		position: { y: 68, marginX: 9 },
		page: { maxWords: 6, maxCharsPerLine: 17, maxCharsPerLineWide: 34, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 0.32 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since } = p;
		const fs = L.fs;
		const shift = 0.32 * fs;
		withPose(ctx, { dx: shift, opacity: leave(p, 4) }, () => {
			const grow = easeOutExpo(reach(since, f30(12, f.fps)));
			const top = L.lines[0]!.baseline - L.capH;
			const h = L.lines[L.lines.length - 1]!.baseline - top;
			ctx.fillStyle = st.activeColor!;
			ctx.fillRect(L.left - 0.62 * fs, top + (h * (1 - grow)) / 2, 0.13 * fs, h * grow);
			L.words.forEach((box, i) => {
				const k = easeOut(reach(ws[i]!.since, f30(7, f.fps)));
				about(ctx, box, L, { dx: -0.25 * fs * (1 - k), opacity: k }, () => inkWord(ctx, f, box, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color, shadow: SOFT }));
			});
		});
	},
};

/** A dark news strip that wipes open; the words come up from behind its edge. */
export const lower: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 700 },
		case: 'sentence',
		size: 3.7,
		wideScale: 1.35,
		lineHeight: 1.72,
		letterSpacing: -0.02,
		color: '#FFFFFF',
		activeColor: '#6EA8FF',
		position: { y: 72, marginX: 7 },
		page: { maxWords: 7, maxCharsPerLine: 20, maxCharsPerLineWide: 42, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 0.65 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since } = p;
		const fs = L.fs;
		withPose(ctx, { opacity: leave(p, 3) }, () => {
			L.lines.forEach((line, li) => {
				const open = easeOutExpo(reach(since - li * f30(3, f.fps), f30(12, f.fps)));
				const box = { x: line.left - 0.65 * fs, y: line.y - L.lineH / 2, w: (line.w + 1.2 * fs) * open, h: L.lineH + 0.5 };
				if (open <= 0) return;
				ctx.fillStyle = 'rgba(12,15,22,0.94)';
				ctx.fillRect(box.x, box.y, box.w, box.h);
				ctx.fillStyle = '#2F6BFF';
				ctx.fillRect(box.x, box.y, Math.min(box.w, 0.2 * fs), box.h);
				clipTo(ctx, box, () => {
					for (const i of line.idx) {
						const word = L.words[i]!;
						const k = easeOutExpo(reach(since - f30(4, f.fps) - li * f30(3, f.fps), f30(12, f.fps)));
						const said = reach(ws[i]!.since, f30(4, f.fps));
						const fill = page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color;
						about(ctx, word, L, { dy: L.lineH * (1 - k), opacity: mix(0.5, 1, said) }, () => inkWord(ctx, f, word, { fill }));
					}
				});
			});
		});
	},
};

/** Big outlined capitals; numbers and key words land larger, in money green. */
export const money: SubtleStyle = {
	style: {
		font: { family: 'Montserrat', weight: 900 },
		case: 'upper',
		size: 5.2,
		wideScale: 1.2,
		lineHeight: 1.16,
		letterSpacing: -0.02,
		color: '#FFFFFF',
		emphasis: { from: '#C6FF8A', to: '#19C24B', scale: 1.38 },
		position: { y: 62, marginX: 8 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 28, maxLines: 2, minFrames: 12, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	spec: (page, st) => page.words.map((word) => (word.emphasis ? { size: st.emphasis!.scale } : {})),
	layout: () => ({ gap: 1.25 }),
	paint: ({ ctx, st, f, page, L, ws }) => {
		L.words.forEach((box, i) => {
			const { since } = ws[i]!;
			if (since < 0) return;
			const word = page.words[i]!;
			const k = easeOutExpo(reach(since, f30(6, f.fps)));
			about(ctx, box, L, { scale: word.emphasis ? mix(1.5, 1, k) : mix(0.8, 1, k), opacity: reach(since, 1) }, () => inkWord(ctx, f, box, {
				fill: word.emphasis ? word.color ?? downFill(ctx, box, L, st.emphasis!.from, st.emphasis!.to) : st.color,
				strokes: [{ color: '#06120A', width: 0.075 }],
				shadow: { color: 'rgba(0,0,0,0.65)', y: 0.07, blur: 0.12 },
			}));
		});
	},
};

/** A magazine serif; the key word turns italic, in gold that catches the light. */
export const luxe: SubtleStyle = {
	style: {
		font: { family: 'Playfair Display', weight: 600 },
		emphasisFont: { family: 'Playfair Display', weight: 700, italic: true },
		case: 'sentence',
		size: 4.8,
		wideScale: 1.3,
		lineHeight: 1.16,
		letterSpacing: -0.015,
		color: '#FFFFFF',
		emphasis: { dark: '#D9A441', light: '#FFF3CF' },
		position: { y: 64, marginX: 9 },
		page: { maxWords: 6, maxCharsPerLine: 18, maxCharsPerLineWide: 34, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	spec: (page, st) => page.words.map((word) => (word.emphasis ? { font: st.emphasisFont, size: 1.12 } : {})),
	paint: (p) => {
		const { ctx, st, f, page, L, ws } = p;
		withPose(ctx, { opacity: leave(p, 5) }, () => {
			L.words.forEach((box, i) => {
				const { since } = ws[i]!;
				const k = easeOut(reach(since, f30(11, f.fps)));
				if (k <= 0) return;
				const word = page.words[i]!;
				let fill: string | CanvasGradient = st.color;
				if (word.emphasis) {
					const { dark, light } = word.color ? { dark: word.color, light: colorMix(0.7, word.color, '#FFFFFF') } : st.emphasis!;
					const glint = easeInOut(reach(since - f30(4, f.fps), f30(26, f.fps)));
					fill = ctx.createLinearGradient(box.left, box.baseline - L.capH, box.left + box.w, box.baseline);
					fill.addColorStop(0, dark);
					fill.addColorStop(Math.max(0, glint - 0.25), dark);
					fill.addColorStop(Math.min(1, Math.max(0, glint)), glint < 1 ? light : dark);
					fill.addColorStop(Math.min(1, glint + 0.25), dark);
					fill.addColorStop(1, dark);
				}
				about(ctx, box, L, { dy: 0.22 * L.fs * (1 - k), opacity: k }, () => inkWord(ctx, f, box, { fill, shadow: SOFT }));
			});
		});
	},
};

/** A stack of huge tight type, each word pushed up into place. */
export const poster: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 900 },
		case: 'sentence',
		size: 7.4,
		wideScale: 1.15,
		lineHeight: 0.98,
		letterSpacing: -0.06,
		color: '#FFFFFF',
		activeColor: '#FF4B2B',
		position: { y: 60, marginX: 8 },
		page: { maxWords: 4, maxCharsPerLine: 9, maxCharsPerLineWide: 18, maxLines: 3, minFrames: 14, maxFrames: 90, gapBreakMs: 350 },
		anim: {},
	},
	layout: () => ({ align: 'left', maxLines: 3 }),
	paint: ({ ctx, st, f, page, L, ws }) => {
		L.words.forEach((box, i) => {
			const k = easeOutExpo(reach(ws[i]!.since, f30(9, f.fps)));
			if (k <= 0) return;
			const fill = page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color;
			clipTo(ctx, { x: box.left - L.fs, y: box.baseline - L.capH - 0.24 * L.fs, w: box.w + 2 * L.fs, h: L.capH + 0.54 * L.fs }, () => {
				about(ctx, box, L, { dy: L.fs * 1.1 * (1 - k) }, () => inkWord(ctx, f, box, { fill, shadow: { color: 'rgba(0,0,0,0.45)', blur: 0.22, y: 0.02 } }));
			});
		});
	},
};

/** A felt-tip line drawn under each word as it's said, kept under the ones that matter. */
export const underline: SubtleStyle = {
	style: {
		font: { family: 'Poppins', weight: 700 },
		case: 'sentence',
		size: 4.7,
		wideScale: 1.3,
		lineHeight: 1.36,
		letterSpacing: -0.025,
		color: '#FFFFFF',
		activeColor: '#FFE14D',
		position: { y: 63, marginX: 9 },
		page: { maxWords: 5, maxCharsPerLine: 17, maxCharsPerLineWide: 32, maxLines: 2, minFrames: 14, maxFrames: 90, gapBreakMs: 380 },
		anim: {},
	},
	paint: ({ ctx, st, f, page, L, ws, since }) => {
		withPose(ctx, { opacity: reach(since, f30(2, f.fps)) }, () => {
			L.words.forEach((box, i) => {
				const word = page.words[i]!;
				const draw = easeOut(reach(ws[i]!.since, f30(6, f.fps)));
				const keep = word.emphasis || i === L.words.length - 1 ? 1 : 1 - reach(-ws[i]!.until, f30(4, f.fps));
				if (draw > 0 && keep > 0) {
					const y = box.baseline + 0.16 * box.fs;
					ctx.save();
					ctx.globalAlpha *= keep;
					ctx.beginPath();
					ctx.rect(box.left - 0.15 * box.fs, y - box.fs, (box.w + 0.3 * box.fs) * draw, 2 * box.fs);
					ctx.clip();
					ctx.beginPath();
					ctx.moveTo(box.left - 0.03 * box.fs, y + 0.03 * box.fs);
					ctx.bezierCurveTo(box.left + box.w * 0.3, y - 0.07 * box.fs, box.left + box.w * 0.65, y + 0.06 * box.fs, box.left + box.w + 0.03 * box.fs, y - 0.03 * box.fs);
					ctx.lineWidth = 0.13 * box.fs;
					ctx.lineCap = 'round';
					ctx.strokeStyle = word.color ?? st.activeColor!;
					ctx.stroke();
					ctx.restore();
				}
				inkWord(ctx, f, box, { fill: st.color, shadow: SOFT });
			});
		});
	},
};
