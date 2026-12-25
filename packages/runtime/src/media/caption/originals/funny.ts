/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { blockBox, capHeight, colorMix, easeOutBack, easeOutExpo, f30, mix, withPose } from '../subtle/engine';
import { about, chance, downFill, inkWord, lettersOf, leave, reach, setShade, spring } from './kit';

import type { FontSpec, WordSpec } from '../subtle/engine';
import type { SubtleStyle } from '../subtle/style';

/** The picture-with-words classic: huge white capitals in a thick black outline, no tricks. */
export const meme: SubtleStyle = {
	style: {
		font: { family: 'Anton', weight: 400 },
		case: 'upper',
		size: 7.6,
		wideScale: 1.15,
		lineHeight: 1.18,
		letterSpacing: 0.005,
		color: '#FFFFFF',
		position: { y: 72, marginX: 6 },
		page: { maxWords: 6, maxCharsPerLine: 15, maxCharsPerLineWide: 30, maxLines: 2, minFrames: 14, maxFrames: 100, gapBreakMs: 400 },
		anim: {},
	},
	layout: () => ({ gap: 1.2 }),
	paint: ({ ctx, st, f, page, L }) => {
		for (const box of L.words) inkWord(ctx, f, box, { fill: page.words[box.i]!.color ?? st.color, strokes: [{ color: '#000000', width: 0.085 }] });
	},
};

const CANDY = ['#FF3D77', '#FFA800', '#12B886', '#2E8BFF', '#9B51F5'];

/** Sweet-coloured letters that land like jelly and wobble until they settle. */
export const jelly: SubtleStyle = {
	style: {
		font: { family: 'Lilita One', weight: 400 },
		case: 'sentence',
		size: 6,
		wideScale: 1.2,
		lineHeight: 1.18,
		letterSpacing: 0.01,
		color: '#FF5C8A',
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	layout: () => ({ gap: 1.25 }),
	paint: ({ ctx, f, page, pageIndex, L, ws }) => {
		const letters = L.words.map(lettersOf);
		const squash = (i: number, n: number) => spring(ws[i]!.since - n * f30(1, f.fps), 0.62, 0.13);
		const each = (draw: (i: number, n: number) => void) => letters.forEach((word, i) => ws[i]!.since >= 0 && word.forEach((_, n) => draw(i, n)));
		const posed = (i: number, n: number, draw: () => void) => {
			const k = squash(i, n);
			if (k > 0) about(ctx, letters[i]![n]!, L, { sx: mix(1.5, 1, k), sy: k, foot: true }, draw);
		};
		const color = (i: number) => page.words[i]!.color ?? CANDY[(pageIndex * 2 + i) % CANDY.length]!;
		each((i, n) => posed(i, n, () => inkWord(ctx, f, letters[i]![n]!, { fill: '#FFFFFF', strokes: [{ color: '#2B1140', width: 0.155 }, { color: '#FFFFFF', width: 0.11 }], shadow: { color: '#2B1140', y: 0.07 } })));
		each((i, n) => posed(i, n, () => {
			const box = letters[i]![n]!;
			inkWord(ctx, f, box, { fill: downFill(ctx, box, L, colorMix(0.16, color(i), '#FFFFFF'), color(i)) });
		}));
	},
};

/** Rainbow letters riding a wave. */
export const wobbly: SubtleStyle = {
	style: {
		font: { family: 'Luckiest Guy', weight: 400 },
		case: 'upper',
		size: 5.6,
		wideScale: 1.2,
		lineHeight: 1.36,
		letterSpacing: 0.01,
		color: '#FFFFFF',
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	layout: () => ({ gap: 1.2 }),
	paint: ({ ctx, f, page, L, ws, frame }) => {
		const speed = (Math.PI * 2) / f30(26, f.fps);
		L.words.forEach((word, i) => {
			const k = easeOutBack(reach(ws[i]!.since, f30(5, f.fps)), 2);
			if (ws[i]!.since < 0) return;
			for (const box of lettersOf(word)) {
				const along = (box.cx - L.left) / L.fs;
				const wave = frame * speed - along * 1.25;
				const hue = (along * 42 + frame * 4) % 360;
				about(ctx, box, L, { dy: Math.sin(wave) * 0.15 * L.fs, rotate: Math.cos(wave) * 9, scale: k }, () => inkWord(ctx, f, box, {
					fill: page.words[i]!.color ?? `hsl(${hue.toFixed(1)} 100% 64%)`,
					strokes: [{ color: '#17102B', width: 0.095 }],
					shadow: { color: 'rgba(0,0,0,0.45)', y: 0.08 },
				}));
			}
		});
	},
};

const CUTTINGS: [paper: string, ink: string][] = [['#F7F1E3', '#16130F'], ['#17171A', '#FFFFFF'], ['#E63B2E', '#FFF6E8'], ['#FFD23F', '#17130A'], ['#2F6DB5', '#FFFFFF'], ['#FFFFFF', '#C2241B'], ['#CDE7D0', '#173B24']];

/** Letters cut from different papers and stuck down crooked. */
export const ransom: SubtleStyle = {
	style: {
		font: { family: 'Archivo Black', weight: 400 },
		case: 'upper',
		size: 5,
		wideScale: 1.2,
		lineHeight: 1.42,
		letterSpacing: 0.24,
		color: '#16130F',
		emphasis: { fonts: [{ family: 'Archivo Black', weight: 400 }, { family: 'Playfair Display', weight: 900 }, { family: 'Courier Prime', weight: 700 }, { family: 'Anton', weight: 400 }, { family: 'Poppins', weight: 900 }] satisfies FontSpec[] },
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 11, maxCharsPerLineWide: 24, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	layout: () => ({ gap: 1.05 }),
	paint: ({ ctx, st, f, page, pageIndex, L, ws }) => {
		const fonts = st.emphasis!.fonts as FontSpec[];
		L.words.forEach((word, i) => {
			lettersOf(word).forEach((cell, n) => {
				const age = ws[i]!.since - n * 0.7;
				if (age < 0) return;
				const seed = pageIndex * 53 + i * 19 + n * 5;
				const [paper, ink] = CUTTINGS[Math.floor(chance(seed) * CUTTINGS.length)]!;
				const font = fonts[Math.floor(chance(seed + 0.4) * fonts.length)]!;
				const [box] = lettersOf({ ...cell, font, ls: 0, fs: cell.fs * (capHeight(st.font) / capHeight(font)) * mix(0.92, 1.12, chance(seed + 0.7)) });
				const glyph = { ...box!, left: cell.left + (cell.w - cell.fs * 0.24 - box!.w) / 2 };
				const pad = 0.1 * cell.fs;
				const card = { x: glyph.left - pad, y: cell.baseline - L.capH - 0.2 * cell.fs, w: box!.w + 2 * pad, h: L.capH + 0.4 * cell.fs };
				const k = easeOutExpo(reach(age, f30(4, f.fps)));
				withPose(ctx, { ox: card.x + card.w / 2, oy: card.y + card.h / 2, rotate: (chance(seed + 0.2) - 0.5) * 15, scale: mix(1.35, 1, k), dy: (chance(seed + 0.9) - 0.5) * 0.14 * cell.fs, opacity: reach(age, 1) }, () => {
					ctx.save();
					setShade(ctx, f, cell.fs, { color: 'rgba(0,0,0,0.5)', x: 0.03, y: 0.05, blur: 0.09 });
					ctx.beginPath();
					ctx.moveTo(card.x + chance(seed + 1) * pad, card.y);
					ctx.lineTo(card.x + card.w, card.y + chance(seed + 2) * pad);
					ctx.lineTo(card.x + card.w - chance(seed + 3) * pad, card.y + card.h);
					ctx.lineTo(card.x, card.y + card.h - chance(seed + 4) * pad);
					ctx.closePath();
					ctx.fillStyle = paper;
					ctx.fill();
					ctx.restore();
					inkWord(ctx, f, glyph, { fill: page.words[i]!.color ?? ink });
				});
			});
		});
	},
};

/** A comic-book burst behind the words, bursting again with each page. */
export const burst: SubtleStyle = {
	style: {
		font: { family: 'Bangers', weight: 400 },
		case: 'upper',
		size: 5.3,
		wideScale: 1.2,
		lineHeight: 1.04,
		letterSpacing: 0.03,
		color: '#15110A',
		activeColor: '#E5203A',
		position: { y: 62, marginX: 8 },
		page: { maxWords: 3, maxCharsPerLine: 10, maxCharsPerLineWide: 20, maxLines: 2, minFrames: 14, maxFrames: 70, gapBreakMs: 330 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 1.1 }),
	paint: ({ ctx, st, f, page, pageIndex, L, ws, since }) => {
		const fs = L.fs;
		const k = easeOutBack(reach(since, f30(7, f.fps)), 2.6);
		const rx = L.blockW / 2 + 0.95 * fs;
		const ry = L.blockH / 2 + 0.42 * fs;
		const spikes = 18;
		const shape = (grow: number, fill: string, dy = 0) => {
			ctx.beginPath();
			for (let i = 0; i < spikes * 2; i++) {
				const a = (i / (spikes * 2)) * Math.PI * 2;
				const d = i % 2 ? 0.86 : 1.08 + 0.2 * chance(i + pageIndex * 41);
				ctx.lineTo(L.cx + Math.cos(a) * (rx * d + grow), L.cy + dy + Math.sin(a) * (ry * d + grow));
			}
			ctx.closePath();
			ctx.fillStyle = fill;
			ctx.fill();
		};
		withPose(ctx, { ox: L.cx, oy: L.cy, scale: k, rotate: (pageIndex % 2 ? 1 : -1) * mix(16, 3, reach(since, f30(7, f.fps))), opacity: reach(since, 1) }, () => {
			shape(0.2 * fs, '#15110A', 0.06 * fs);
			shape(0.1 * fs, '#E5203A');
			shape(-0.05 * fs, '#FFE02E');
			L.words.forEach((box, i) => {
				const hop = ws[i]!.since < 0 ? 0 : Math.sin(Math.PI * reach(ws[i]!.since, f30(6, f.fps)));
				const word = page.words[i]!;
				about(ctx, box, L, { scale: 1 + 0.14 * hop }, () => inkWord(ctx, f, box, { fill: word.emphasis ? word.color ?? st.activeColor! : st.color, strokes: [{ color: '#FFFFFF', width: 0.055 }] }));
			});
		});
	},
};

/** A cartoon speech bubble, inked in black. */
export const bubble: SubtleStyle = {
	style: {
		font: { family: 'Comic Neue', weight: 700 },
		case: 'sentence',
		size: 4.4,
		wideScale: 1.3,
		lineHeight: 1.12,
		letterSpacing: -0.005,
		color: '#131316',
		activeColor: '#E5203A',
		position: { y: 60, marginX: 8 },
		page: { maxWords: 7, maxCharsPerLine: 17, maxCharsPerLineWide: 32, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.75 }),
	paint: ({ ctx, st, f, page, pageIndex, L, ws, since }) => {
		const fs = L.fs;
		const box = blockBox(L, 0.75 * fs, 0.5 * fs);
		const side = pageIndex % 2 ? 1 : -1;
		const foot = box.y + box.h;
		const at = L.cx + side * box.w * 0.24;
		const tip = { x: at + side * 0.5 * fs, y: foot + 0.72 * fs };
		withPose(ctx, { ox: tip.x, oy: tip.y, scale: easeOutBack(reach(since, f30(8, f.fps)), 2), opacity: reach(since, 1) }, () => {
			const r = Math.min(box.h / 2, 0.95 * fs);
			ctx.beginPath();
			ctx.roundRect(box.x, box.y, box.w, box.h, r);
			ctx.moveTo(at - 0.28 * fs, foot - 0.06 * fs);
			ctx.lineTo(tip.x, tip.y);
			ctx.lineTo(at + 0.28 * fs, foot - 0.06 * fs);
			ctx.lineWidth = 0.2 * fs;
			ctx.lineJoin = 'round';
			ctx.strokeStyle = '#131316';
			ctx.stroke();
			ctx.fillStyle = '#FFFFFF';
			ctx.fill();
			L.words.forEach((word, i) => {
				const spoken = page.words[i]!;
				about(ctx, word, L, { opacity: mix(0.28, 1, reach(ws[i]!.since, f30(2, f.fps))) }, () => inkWord(ctx, f, word, { fill: spoken.emphasis ? spoken.color ?? st.activeColor! : st.color }));
			});
		});
	},
};

/** Someone losing it: red-hot capitals that shake as they're shouted and grow as they go on. */
export const rage: SubtleStyle = {
	style: {
		font: { family: 'Anton', weight: 400 },
		case: 'upper',
		size: 6.4,
		wideScale: 1.15,
		lineHeight: 1.16,
		letterSpacing: 0.01,
		color: '#FFFFFF',
		position: { y: 62, marginX: 11 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 12, maxFrames: 80, gapBreakMs: 330 },
		anim: {},
	},
	spec: (page) => page.words.map((_, i): WordSpec => ({ size: 1 + (0.32 * i) / Math.max(1, page.words.length - 1) })),
	layout: () => ({ gap: 1.2 }),
	paint: (p) => {
		const { ctx, f, page, pageIndex, L, ws, frame } = p;
		const tick = Math.floor(frame / f30(1, f.fps));
		withPose(ctx, { opacity: leave(p, 1) }, () => {
			L.words.forEach((word, i) => {
				const w = ws[i]!;
				if (w.since < 0) return;
				const heat = (w.state === 'active' ? 1 : 0.35) * (0.6 + (0.4 * (i + 1)) / ws.length);
				const hot = page.words[i]!.color;
				lettersOf(word).forEach((box, n) => {
					const seed = tick * 3.1 + i * 17 + n * 7 + pageIndex;
					const pose = { dx: (chance(seed) - 0.5) * 0.17 * heat * word.fs, dy: (chance(seed + 0.5) - 0.5) * 0.17 * heat * word.fs, rotate: (chance(seed + 0.8) - 0.5) * 11 * heat, scale: mix(1.6, 1, easeOutExpo(reach(w.since, f30(5, f.fps)))) };
					about(ctx, box, L, pose, () => inkWord(ctx, f, box, {
						fill: hot ?? downFill(ctx, box, L, '#FFE04A', '#FF1E1E'),
						strokes: [{ color: '#1C0202', width: 0.085 }],
						shadow: { color: 'rgba(255,40,20,0.75)', blur: 0.45 },
					}));
				});
			});
		});
	},
};
