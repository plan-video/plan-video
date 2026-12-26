/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { blockBox, clamp01, colorMix, easeOut, easeOutBack, easeOutExpo, f30, mix, textWidth, withAlpha, withPose } from '../subtle/engine';
import { about, chance, clipTo, downFill, inkWord, leave, reach, roundBox, setShade, star } from './kit';

import type { Paint, WordBox } from '../subtle/engine';
import type { SubtleStyle } from '../subtle/style';

const CHATTERS = ['#FF6B6B', '#4DD4AC', '#FFB454', '#6EA8FF', '#D58CFF'];

/** Lines that arrive like messages in a stream's chat, each from its own chatter. */
export const chat: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 600 },
		case: 'sentence',
		size: 3.3,
		wideScale: 1.4,
		lineHeight: 1.86,
		letterSpacing: -0.015,
		color: '#F4F4F6',
		activeColor: '#C7A2FF',
		position: { y: 66, marginX: 7 },
		page: { maxWords: 9, maxCharsPerLine: 18, maxCharsPerLineWide: 36, maxLines: 3, minFrames: 24, maxFrames: 150, gapBreakMs: 450 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 1.15, maxLines: 3 }),
	paint: (p) => {
		const { ctx, st, f, page, pageIndex, L, ws } = p;
		const fs = L.fs;
		const face = 1.02 * fs;
		const shift = (face + 0.3 * fs) / 2;
		withPose(ctx, { opacity: leave(p, 3) }, () => {
			L.lines.forEach((line, li) => {
				const age = ws[line.idx[0]!]!.since;
				const k = easeOutExpo(reach(age, f30(9, f.fps)));
				if (k <= 0) return;
				const h = L.lineH * 0.88;
				const x = line.left + shift - face - 0.72 * fs;
				withPose(ctx, { ox: x, oy: line.y + h / 2, dy: 0.7 * fs * (1 - k), scale: mix(0.86, 1, k), opacity: reach(age, 3) }, () => {
					roundBox(ctx, { x, y: line.y - h / 2, w: line.w + face + 1.42 * fs, h }, 0.42 * fs, 'rgba(18,18,23,0.9)');
					const color = CHATTERS[(pageIndex * 2 + li) % CHATTERS.length]!;
					const cx = x + 0.42 * fs + face / 2;
					ctx.beginPath();
					ctx.arc(cx, line.y, face / 2, 0, Math.PI * 2);
					ctx.fillStyle = color;
					ctx.fill();
					ctx.fillStyle = '#16161B';
					for (const side of [-1, 1]) {
						ctx.beginPath();
						ctx.ellipse(cx + side * face * 0.17, line.y - face * 0.07, face * 0.06, face * 0.1, 0, 0, Math.PI * 2);
						ctx.fill();
					}
					ctx.beginPath();
					ctx.arc(cx, line.y + face * 0.07, face * 0.19, 0.15 * Math.PI, 0.85 * Math.PI);
					ctx.lineWidth = face * 0.07;
					ctx.lineCap = 'round';
					ctx.strokeStyle = '#16161B';
					ctx.stroke();
					for (const i of line.idx) {
						const box = L.words[i]!;
						const word = page.words[i]!;
						inkWord(ctx, f, { ...box, left: box.left + shift }, { fill: word.emphasis ? word.color ?? st.activeColor! : st.color });
					}
				});
			});
		});
	},
};

/** On air: a red LIVE tag with a beating light over the words. */
export const live: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 700 },
		noteFont: { family: 'Inter', weight: 800 },
		case: 'sentence',
		size: 3.9,
		wideScale: 1.35,
		lineHeight: 1.24,
		letterSpacing: -0.025,
		color: '#FFFFFF',
		activeColor: '#FF6B74',
		position: { y: 66, marginX: 8 },
		page: { maxWords: 7, maxCharsPerLine: 19, maxCharsPerLineWide: 38, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 400 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 0.55 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since, frame } = p;
		const fs = L.fs;
		const box = blockBox(L, 0.55 * fs, 0.38 * fs);
		withPose(ctx, { opacity: Math.min(reach(since, f30(3, f.fps)), leave(p, 3)) }, () => {
			roundBox(ctx, box, 0.26 * fs, 'rgba(14,14,18,0.88)');
			const small = 0.56 * fs;
			const text = 'LIVE';
			const w = textWidth(text, st.noteFont!, small, 0.04);
			const tag = { x: box.x + 0.3 * fs, y: box.y - 0.5 * fs, w: w + 1.12 * fs, h: 0.94 * fs };
			roundBox(ctx, tag, 0.2 * fs, '#E91930');
			const mid = tag.y + tag.h / 2;
			const beat = (frame % f30(30, f.fps)) / f30(30, f.fps);
			ctx.beginPath();
			ctx.arc(tag.x + 0.42 * fs, mid, 0.13 * fs * (1 + 1.1 * beat), 0, Math.PI * 2);
			ctx.fillStyle = withAlpha('#FFFFFF', 0.5 * (1 - beat));
			ctx.fill();
			ctx.beginPath();
			ctx.arc(tag.x + 0.42 * fs, mid, 0.13 * fs, 0, Math.PI * 2);
			ctx.fillStyle = '#FFFFFF';
			ctx.fill();
			const x = tag.x + 0.72 * fs;
			inkWord(ctx, f, { i: 0, text, font: st.noteFont!, fs: small, ls: 0.04, left: x, w, cx: x + w / 2, line: 0, baseline: mid + 0.364 * small }, { fill: '#FFFFFF' });
			L.words.forEach((word, i) => {
				const said = reach(ws[i]!.since, f30(4, f.fps));
				about(ctx, word, L, { opacity: mix(0.4, 1, said) }, () => inkWord(ctx, f, word, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color }));
			});
		});
	},
};

const PARTY = ['#FFE14D', '#5CF2FF', '#FF7AC6', '#FFFFFF', '#9CFF6E'];

/** A follower alert: a bright card drops in and throws stars. */
export const alert: SubtleStyle = {
	style: {
		font: { family: 'Poppins', weight: 800 },
		case: 'sentence',
		size: 4.2,
		wideScale: 1.3,
		lineHeight: 1.2,
		letterSpacing: -0.025,
		color: '#FFFFFF',
		activeColor: '#FFE14D',
		position: { y: 62, marginX: 8 },
		page: { maxWords: 6, maxCharsPerLine: 16, maxCharsPerLineWide: 32, maxLines: 2, minFrames: 20, maxFrames: 100, gapBreakMs: 380 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.62 }),
	paint: (p) => {
		const { ctx, st, f, page, pageIndex, L, ws, since } = p;
		const fs = L.fs;
		const box = blockBox(L, 0.62 * fs, 0.42 * fs);
		const fly = reach(since - f30(3, f.fps), f30(24, f.fps));
		if (fly > 0 && fly < 1) {
			const far = easeOut(fly);
			for (let i = 0; i < 14; i++) {
				const a = ((i + chance(i + pageIndex * 17) * 0.8) / 14) * Math.PI * 2;
				const reachX = (box.w / 2) * (0.9 + 0.4 * chance(i * 3 + pageIndex));
				const reachY = box.h * (0.75 + 0.5 * chance(i * 5 + pageIndex));
				star(ctx, L.cx + Math.cos(a) * reachX * far, L.cy + Math.sin(a) * reachY * far + 0.7 * fs * fly * fly, (0.2 + 0.2 * chance(i * 7)) * fs, 5, 0.45, a + fly * 5);
				ctx.save();
				ctx.globalAlpha *= clamp01((1 - fly) * 2.5);
				ctx.fillStyle = PARTY[i % PARTY.length]!;
				ctx.fill();
				ctx.restore();
			}
		}
		const k = easeOutBack(reach(since, f30(9, f.fps)), 1.9);
		withPose(ctx, { ox: L.cx, oy: L.cy, dy: -1.1 * fs * (1 - k), scale: mix(0.7, 1, k), rotate: -4 * (1 - k), opacity: Math.min(reach(since, 2), leave(p, 3)) }, () => {
			const paint = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
			paint.addColorStop(0, '#6D3BFF');
			paint.addColorStop(1, '#E0359B');
			ctx.save();
			setShade(ctx, f, fs, { color: 'rgba(20,0,50,0.5)', blur: 0.6, y: 0.14 });
			roundBox(ctx, box, 0.42 * fs, paint);
			ctx.restore();
			L.words.forEach((word, i) => {
				const hop = ws[i]!.since < 0 ? 0 : Math.sin(Math.PI * reach(ws[i]!.since, f30(8, f.fps)));
				about(ctx, word, L, { dy: -0.13 * fs * hop, scale: 1 + 0.05 * hop }, () => inkWord(ctx, f, word, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color }));
			});
		});
	},
};

/** A hype train's meter: the bar fills behind the words as they're said. */
export const train: SubtleStyle = {
	style: {
		font: { family: 'Poppins', weight: 800 },
		case: 'upper',
		size: 3.9,
		wideScale: 1.35,
		lineHeight: 1.66,
		letterSpacing: -0.015,
		color: '#FFFFFF',
		position: { y: 64, marginX: 7 },
		page: { maxWords: 5, maxCharsPerLine: 16, maxCharsPerLineWide: 32, maxLines: 2, minFrames: 16, maxFrames: 90, gapBreakMs: 380 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.6 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since, frame } = p;
		const fs = L.fs;
		withPose(ctx, { opacity: Math.min(reach(since, f30(3, f.fps)), leave(p, 3)) }, () => {
			L.lines.forEach((line) => {
				const h = L.lineH * 0.88;
				const box = { x: line.left - 0.6 * fs, y: line.y - h / 2, w: line.w + 1.2 * fs, h };
				let to = 0;
				for (const i of line.idx) {
					const word = L.words[i]!;
					const end = i === line.idx[line.idx.length - 1] ? box.x + box.w : word.left + word.w + 0.14 * fs;
					if (ws[i]!.since >= 0) to = mix(to, end - box.x, easeOutExpo(reach(ws[i]!.since, f30(9, f.fps))));
				}
				const rim = 0.09 * fs;
				roundBox(ctx, { x: box.x - rim, y: box.y - rim, w: box.w + 2 * rim, h: h + 2 * rim }, h, '#FFFFFF');
				roundBox(ctx, box, h / 2, '#231044');
				ctx.save();
				ctx.beginPath();
				ctx.roundRect(box.x, box.y, box.w, box.h, h / 2);
				ctx.clip();
				const paint = ctx.createLinearGradient(box.x, 0, box.x + box.w, 0);
				paint.addColorStop(0, '#7A3CFF');
				paint.addColorStop(0.6, '#E33BD0');
				paint.addColorStop(1, '#FF8A3C');
				ctx.fillStyle = paint;
				ctx.fillRect(box.x, box.y, to, h);
				clipTo(ctx, { x: box.x, y: box.y, w: to, h }, () => {
					const gap = 1.1 * fs;
					const move = ((frame / f30(24, f.fps)) % 1) * gap;
					ctx.fillStyle = 'rgba(255,255,255,0.13)';
					for (let x = box.x - 2 * gap + move; x < box.x + to + gap; x += gap) {
						ctx.beginPath();
						ctx.moveTo(x + h * 0.5, box.y);
						ctx.lineTo(x + h * 0.5 + gap * 0.42, box.y);
						ctx.lineTo(x + gap * 0.42, box.y + h);
						ctx.lineTo(x, box.y + h);
						ctx.fill();
					}
				});
				ctx.restore();
			});
			L.words.forEach((word, i) => inkWord(ctx, f, word, { fill: page.words[i]!.color ?? st.color, shadow: { color: 'rgba(30,5,60,0.55)', y: 0.05 } }));
		});
	},
};

/** The sign on the wall behind a streamer: pink tubes that stutter on; the key word is blue. */
export const neonsign: SubtleStyle = {
	style: {
		font: { family: 'Tilt Neon', weight: 400 },
		case: 'sentence',
		size: 5.6,
		wideScale: 1.25,
		lineHeight: 1.16,
		letterSpacing: 0,
		color: '#FF3FA4',
		activeColor: '#29C8FF',
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 14, maxCharsPerLineWide: 28, maxLines: 2, minFrames: 18, maxFrames: 90, gapBreakMs: 380 },
		anim: { flicker: [0.2, 1, 0.15, 0.7, 0.1, 1, 0.55] },
	},
	paint: (p) => {
		const { ctx, st, f, page, L, ws, frame } = p;
		const pattern = st.anim.flicker as number[];
		withPose(ctx, { opacity: leave(p, 3) }, () => {
			L.words.forEach((box, i) => {
				const since = Math.floor(ws[i]!.since / f30(1, f.fps));
				if (since < 0) return;
				const on = (pattern[since] ?? 1) * (0.96 + 0.04 * Math.sin(frame * 0.9 + i));
				const word = page.words[i]!;
				const tube = word.emphasis ? word.color ?? st.activeColor! : st.color;
				ctx.save();
				ctx.globalAlpha *= 0.55 + 0.45 * on;
				inkWord(ctx, f, box, { fill: tube, strokes: [{ color: tube, width: 0.022 }], shadow: { color: withAlpha(tube, on), blur: 1.1 } });
				inkWord(ctx, f, box, { fill: tube, shadow: { color: withAlpha(tube, on), blur: 0.35 } });
				ctx.globalAlpha *= on;
				inkWord(ctx, f, box, { fill: colorMix(0.68, tube, '#FFFFFF') });
				ctx.restore();
			});
		});
	},
};

/** Talking in voice chat: a lit ring and level bars that move while someone speaks. */
export const voice: SubtleStyle = {
	style: {
		font: { family: 'Inter', weight: 600 },
		case: 'sentence',
		size: 3.4,
		wideScale: 1.35,
		lineHeight: 1.3,
		letterSpacing: -0.015,
		color: '#FFFFFF',
		activeColor: '#4BE38A',
		position: { y: 68, marginX: 7 },
		page: { maxWords: 7, maxCharsPerLine: 18, maxCharsPerLineWide: 38, maxLines: 2, minFrames: 18, maxFrames: 110, gapBreakMs: 420 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 1.5 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since, frame } = p;
		const fs = L.fs;
		const d = 1.66 * fs;
		const h = Math.max(L.blockH + 0.8 * fs, d + 0.6 * fs);
		const w = L.blockW + d + 1.45 * fs;
		const x = L.cx - w / 2;
		const talking = ws.some((word) => word.state === 'active') ? 1 : 0.25;
		withPose(ctx, { ox: L.cx, oy: L.cy, scale: mix(0.92, 1, easeOutExpo(reach(since, f30(7, f.fps)))), opacity: Math.min(reach(since, f30(3, f.fps)), leave(p, 3)) }, () => {
			roundBox(ctx, { x, y: L.cy - h / 2, w, h }, 0.6 * fs, 'rgba(24,25,30,0.92)');
			const cx = x + 0.38 * fs + d / 2;
			ctx.beginPath();
			ctx.arc(cx, L.cy, d / 2, 0, Math.PI * 2);
			ctx.fillStyle = '#4A56E8';
			ctx.fill();
			ctx.beginPath();
			ctx.arc(cx, L.cy, d / 2 + 0.03 * fs, 0, Math.PI * 2);
			ctx.lineWidth = 0.11 * fs;
			ctx.strokeStyle = withAlpha(st.activeColor!, 0.35 + 0.65 * talking);
			ctx.stroke();
			for (let i = 0; i < 4; i++) {
				const level = 0.2 + 0.8 * Math.abs(Math.sin(frame * (0.31 + 0.07 * i) + i * 1.9));
				const tall = d * (0.14 + 0.44 * level * talking);
				roundBox(ctx, { x: cx + (i - 1.5) * 0.24 * fs - 0.065 * fs, y: L.cy - tall / 2, w: 0.13 * fs, h: tall }, 0.065 * fs, '#FFFFFF');
			}
			const shift = x + d + 0.85 * fs - L.left;
			L.words.forEach((word, i) => {
				const said = reach(ws[i]!.since, f30(3, f.fps));
				withPose(ctx, { dx: shift, opacity: mix(0.42, 1, said) }, () => inkWord(ctx, f, word, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color }));
			});
		});
	},
};

/** White capitals with a close white glow; the last line, or the last word of a single line, glows pink to violet. */
export const violet: SubtleStyle = {
	style: {
		font: { family: 'Montserrat', weight: 900 },
		case: 'upper',
		size: 4.7,
		wideScale: 1.3,
		lineHeight: 0.92,
		letterSpacing: 0,
		color: '#FFFFFF',
		emphasis: { from: '#F690FF', to: '#8A30FF', glow: '#8B2CFF' },
		position: { y: 63, marginX: 7 },
		page: { maxWords: 5, maxCharsPerLine: 15, maxCharsPerLineWide: 18, maxLines: 2, minFrames: 14, maxFrames: 90, gapBreakMs: 350 },
		anim: {},
	},
	paint: ({ ctx, st, f, page, L, ws }) => {
		const { from, to, glow } = st.emphasis!;
		const last = L.words.length - 1;
		const isLit = (box: WordBox, i: number) => (L.lines.length > 1 ? box.line === L.lines.length - 1 : last ? i === last : page.words[i]!.emphasis);
		const draw = (paint: (box: WordBox, fill: Paint, light: string) => void) => {
			L.words.forEach((box, i) => {
				const { since } = ws[i]!;
				if (since < 0) return;
				const word = page.words[i]!;
				const lit = isLit(box, i);
				const fill = word.color ?? (lit ? downFill(ctx, box, L, from, to) : st.color);
				const k = easeOutBack(reach(since, f30(6, f.fps)));
				about(ctx, box, L, { scale: mix(0.8, 1, k), opacity: reach(since, 2) }, () => paint(box, fill, word.color ?? (lit ? glow : st.color)));
			});
		};
		// Every glow goes under every word, or the last line's would stain the one above.
		draw((box, fill, light) => {
			inkWord(ctx, f, box, { fill, shadow: { color: 'rgba(0,0,0,0.8)', blur: 0.45, y: 0.03 } });
			inkWord(ctx, f, box, { fill, shadow: { color: withAlpha(light, 0.75), blur: 0.26 } });
		});
		draw((box, fill) => inkWord(ctx, f, box, { fill }));
	},
};
