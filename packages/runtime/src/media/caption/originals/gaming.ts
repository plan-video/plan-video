/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { blockBox, colorMix, easeOut, easeOutBack, easeOutExpo, f30, mix, textWidth, withAlpha, withPose } from '../subtle/engine';
import { about, capOf, chance, clipTo, downFill, inkWord, leave, reach, roundBox, setShade, star } from './kit';

import type { SubtleStyle } from '../subtle/style';

/** Cabinet pixels that drop in a step at a time and flash white. */
export const arcade: SubtleStyle = {
	style: {
		font: { family: 'Press Start 2P', weight: 400 },
		case: 'upper',
		size: 3.1,
		wideScale: 1.35,
		lineHeight: 1.75,
		letterSpacing: -0.03,
		color: '#FFE600',
		activeColor: '#59F8E8',
		position: { y: 63, marginX: 8 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	paint: ({ ctx, st, f, page, L, ws }) => {
		L.words.forEach((box, i) => {
			const since = Math.floor(ws[i]!.since);
			if (since < 0) return;
			const step = box.fs / 8;
			const drop = since < f30(2, f.fps) ? 4 : since < f30(4, f.fps) ? 2 : 0;
			const word = page.words[i]!;
			const fill = since < f30(4, f.fps) ? '#FFFFFF' : word.emphasis ? word.color ?? st.activeColor! : st.color;
			const at = (n: number) => ({ ...box, left: box.left + n * step, baseline: box.baseline + (n - drop) * step });
			for (const n of [3, 2]) inkWord(ctx, f, at(n), { fill: '#1B1040' });
			inkWord(ctx, f, at(1), { fill: '#FF2E88' });
			inkWord(ctx, f, at(0), { fill });
		});
	},
};

/** A role-playing game's text box: typed a letter at a time, with an arrow waiting for the next line. */
export const dialogue: SubtleStyle = {
	style: {
		font: { family: 'VT323', weight: 400 },
		case: 'sentence',
		size: 5.2,
		wideScale: 1.35,
		lineHeight: 1.02,
		letterSpacing: 0,
		color: '#FFFFFF',
		activeColor: '#FFD84D',
		position: { y: 70, marginX: 7 },
		page: { maxWords: 8, maxCharsPerLine: 21, maxCharsPerLineWide: 42, maxLines: 2, minFrames: 20, maxFrames: 130, gapBreakMs: 450 },
		anim: { lead: 0.85 },
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 0.62 }),
	paint: ({ ctx, st, f, page, L, ws, since, frame }) => {
		const fs = L.fs;
		const box = blockBox(L, 0.62 * fs, 0.42 * fs);
		const open = easeOut(reach(since, f30(5, f.fps)));
		withPose(ctx, { ox: L.cx, oy: L.cy, sy: mix(0.2, 1, open), opacity: reach(since, 2) }, () => {
			roundBox(ctx, box, 0.2 * fs, '#FFFFFF');
			const rim = 0.08 * fs;
			const inner = (n: number) => ({ x: box.x + n * rim, y: box.y + n * rim, w: box.w - 2 * n * rim, h: box.h - 2 * n * rim });
			roundBox(ctx, inner(1), 0.14 * fs, '#0B1038');
			roundBox(ctx, inner(1.6), 0.11 * fs, '#8FA3FF');
			const sky = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
			sky.addColorStop(0, '#2A3BB0');
			sky.addColorStop(1, '#101750');
			roundBox(ctx, inner(2.1), 0.08 * fs, sky);
		});
		let done = true;
		L.words.forEach((word, i) => {
			const w = ws[i]!;
			const letters = [...word.text];
			const shown = w.since < 0 ? 0 : Math.min(letters.length, Math.ceil(((w.since + 1) / Math.max(1, (w.endF - w.startF) * st.anim.lead)) * letters.length));
			if (shown < letters.length) done = false;
			if (!shown) return;
			const fill = page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color;
			inkWord(ctx, f, word, { fill, shadow: { color: 'rgba(5,8,40,0.9)', x: 0.055, y: 0.055 } }, letters.slice(0, shown).join(''));
		});
		if (!done || Math.floor(frame / f30(8, f.fps)) % 2) return;
		const x = box.x + box.w - 0.5 * fs;
		const y = box.y + box.h - 0.36 * fs;
		ctx.beginPath();
		ctx.moveTo(x - 0.15 * fs, y - 0.1 * fs);
		ctx.lineTo(x + 0.15 * fs, y - 0.1 * fs);
		ctx.lineTo(x, y + 0.1 * fs);
		ctx.fillStyle = '#FFFFFF';
		ctx.fill();
	},
};

/** A boss's name: gilded capitals swelling slowly over a band of shadow. */
export const boss: SubtleStyle = {
	style: {
		font: { family: 'Cinzel', weight: 700 },
		case: 'upper',
		size: 4.5,
		wideScale: 1.35,
		lineHeight: 1.24,
		letterSpacing: 0.08,
		color: '#F3E3B5',
		activeColor: '#FF4A3D',
		position: { y: 60, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 15, maxCharsPerLineWide: 30, maxLines: 2, minFrames: 20, maxFrames: 100, gapBreakMs: 400 },
		anim: {},
	},
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since } = p;
		const fs = L.fs;
		const show = Math.min(easeOut(reach(since, f30(10, f.fps))), leave(p, 8));
		const h = L.blockH + 1.5 * fs;
		const y = L.cy - h / 2;
		const band = ctx.createLinearGradient(0, y, 0, y + h);
		band.addColorStop(0, 'rgba(0,0,0,0)');
		band.addColorStop(0.3, 'rgba(0,0,0,0.72)');
		band.addColorStop(0.7, 'rgba(0,0,0,0.72)');
		band.addColorStop(1, 'rgba(0,0,0,0)');
		ctx.save();
		ctx.globalAlpha *= show;
		ctx.fillStyle = band;
		ctx.fillRect(0, y, f.W, h);
		ctx.restore();
		withPose(ctx, { ox: L.cx, oy: L.cy, scale: 0.94 + 0.06 * easeOut(since / f30(75, f.fps)), opacity: show }, () => {
			L.words.forEach((box, i) => {
				const k = easeOut(reach(ws[i]!.since, f30(12, f.fps)));
				if (k <= 0) return;
				const word = page.words[i]!;
				const hot = word.color ?? st.activeColor!;
				const fill = word.emphasis ? downFill(ctx, box, L, colorMix(0.35, hot, '#FFFFFF'), colorMix(0.35, hot, '#000000')) : downFill(ctx, box, L, '#FFF8DF', '#C79A4B');
				about(ctx, box, L, { opacity: k }, () => inkWord(ctx, f, box, { fill, shadow: { color: word.emphasis ? withAlpha(hot, 0.85) : 'rgba(255,196,92,0.45)', blur: 0.5 } }));
			});
		});
	},
};

/** Slanted yellow slabs that slam in with a flash, as when the round is won. */
export const victory: SubtleStyle = {
	style: {
		font: { family: 'Kanit', weight: 800, italic: true },
		case: 'upper',
		size: 5.6,
		wideScale: 1.25,
		lineHeight: 1.22,
		letterSpacing: -0.01,
		color: '#101014',
		activeColor: '#D90429',
		container: { fill: '#FFD400', lean: 0.2 },
		position: { y: 62, marginX: 7 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.5 }),
	paint: ({ ctx, st, f, page, L, since, ws }) => {
		const fs = L.fs;
		const lean = st.container!.lean;
		L.lines.forEach((line, li) => {
			const age = Math.min(since, ws[line.idx[0]!]!.since);
			if (age < 0) return;
			const k = easeOutExpo(reach(age, f30(7, f.fps)));
			const flash = 1 - reach(age - f30(3, f.fps), f30(5, f.fps));
			const h = L.lineH * 0.98;
			const half = line.w / 2 + 0.42 * fs;
			const cx = line.left + line.w / 2;
			const slab = (dx: number, dy: number, fill: string) => {
				ctx.beginPath();
				ctx.moveTo(cx - half + lean * h * 0.5 + dx, line.y - h / 2 + dy);
				ctx.lineTo(cx + half + lean * h * 0.5 + dx, line.y - h / 2 + dy);
				ctx.lineTo(cx + half - lean * h * 0.5 + dx, line.y + h / 2 + dy);
				ctx.lineTo(cx - half - lean * h * 0.5 + dx, line.y + h / 2 + dy);
				ctx.closePath();
				ctx.fillStyle = fill;
				ctx.fill();
			};
			withPose(ctx, { ox: cx, oy: line.y, sx: mix(1.7, 1, k), sy: mix(0.5, 1, k), dx: (li % 2 ? 1 : -1) * fs * 2.4 * (1 - k), opacity: reach(age, 2) }, () => {
				slab(0.1 * fs, 0.12 * fs, '#101014');
				slab(0, 0, colorMix(flash, st.container!.fill, '#FFFFFF'));
				for (const i of line.idx) {
					const word = page.words[i]!;
					inkWord(ctx, f, L.words[i]!, { fill: word.emphasis ? word.color ?? st.activeColor! : st.color });
				}
			});
		});
	},
};

/** White capitals torn into red and cyan as each word hits, with a stray twitch after. */
export const glitch: SubtleStyle = {
	style: {
		font: { family: 'Archivo Black', weight: 400 },
		case: 'upper',
		size: 5.4,
		wideScale: 1.2,
		lineHeight: 1.12,
		letterSpacing: -0.03,
		color: '#FFFFFF',
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 12, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	paint: ({ ctx, st, f, page, pageIndex, L, ws, frame }) => {
		const tick = Math.floor(frame / f30(2, f.fps));
		L.words.forEach((box, i) => {
			const { since } = ws[i]!;
			if (since < 0) return;
			const seed = pageIndex * 31 + i * 7 + tick;
			const hit = 1 - reach(since, f30(9, f.fps));
			const twitch = chance(seed * 1.7) > 0.93 ? 0.5 : 0;
			const force = Math.max(hit, twitch);
			const split = (0.035 + 0.2 * force) * box.fs;
			const word = page.words[i]!;
			const cap = capOf(box, L);
			const bands = force > 0.05 ? 5 : 1;
			const h = (cap + 0.5 * box.fs) / bands;
			for (let b = 0; b < bands; b++) {
				const slip = bands > 1 ? (chance(seed + b * 13) - 0.5) * 0.7 * force * box.fs : 0;
				clipTo(ctx, { x: box.left - box.fs, y: box.baseline - cap - 0.22 * box.fs + b * h, w: box.w + 2 * box.fs, h: h + 0.5 }, () => {
					const at = (dx: number) => ({ ...box, left: box.left + dx + slip });
					inkWord(ctx, f, at(-split), { fill: '#00F0FF', shadow: { color: 'rgba(0,0,0,0.55)', blur: 0.25 } });
					inkWord(ctx, f, at(split), { fill: '#FF1F5A' });
					inkWord(ctx, f, at(0), { fill: word.emphasis && word.color ? word.color : st.color });
				});
			}
		});
	},
};

/** A targeting frame closing round cyan readouts; the word being said burns white. */
export const hud: SubtleStyle = {
	style: {
		font: { family: 'Chakra Petch', weight: 700 },
		case: 'upper',
		size: 4.1,
		wideScale: 1.35,
		lineHeight: 1.24,
		letterSpacing: 0.02,
		color: '#5CF2FF',
		activeColor: '#FFFFFF',
		position: { y: 64, marginX: 8 },
		page: { maxWords: 6, maxCharsPerLine: 17, maxCharsPerLineWide: 34, maxLines: 2, minFrames: 16, maxFrames: 100, gapBreakMs: 380 },
		anim: {},
	},
	layout: (st, f) => ({ padX: (st.size / 100) * f.H * 0.6 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since, t, frame } = p;
		const fs = L.fs;
		const k = easeOutExpo(reach(since, f30(10, f.fps)));
		const box = blockBox(L, mix(1.5, 0.6, k) * fs, mix(1.1, 0.36, k) * fs);
		withPose(ctx, { opacity: Math.min(reach(since, f30(4, f.fps)), leave(p, 3)) }, () => {
			ctx.fillStyle = 'rgba(3,18,28,0.62)';
			ctx.fillRect(box.x, box.y, box.w, box.h);
			const arm = 0.42 * fs;
			ctx.beginPath();
			for (const [x, y, sx, sy] of [[box.x, box.y, 1, 1], [box.x + box.w, box.y, -1, 1], [box.x + box.w, box.y + box.h, -1, -1], [box.x, box.y + box.h, 1, -1]] as const) {
				ctx.moveTo(x + sx * arm, y);
				ctx.lineTo(x, y);
				ctx.lineTo(x, y + sy * arm);
			}
			ctx.lineWidth = 0.085 * fs;
			ctx.strokeStyle = st.color;
			ctx.stroke();
			const said = Math.min(1, Math.max(0, (frame - t.s) / Math.max(1, ws[ws.length - 1]!.endF - t.s)));
			ctx.fillStyle = withAlpha(st.color, 0.9);
			ctx.fillRect(box.x + arm * 1.4, box.y + box.h - 0.05 * fs, (box.w - arm * 2.8) * said, 0.05 * fs);
			L.words.forEach((word, i) => {
				const w = ws[i]!;
				const on = w.state === 'active';
				const base = page.words[i]!.emphasis ? page.words[i]!.color ?? '#FFC53D' : st.color;
				about(ctx, word, L, { opacity: mix(0.3, 1, reach(w.since, f30(2, f.fps))) }, () => inkWord(ctx, f, word, { fill: on ? st.activeColor! : base, shadow: { color: withAlpha(base, on ? 0.95 : 0.5), blur: on ? 0.5 : 0.25 } }));
			});
		});
	},
};

/** Every word is a hit: it slams in tilted, and the counter beside it goes up. */
export const combo: SubtleStyle = {
	style: {
		font: { family: 'Luckiest Guy', weight: 400 },
		noteFont: { family: 'Bangers', weight: 400 },
		case: 'upper',
		size: 5.6,
		wideScale: 1.2,
		lineHeight: 1.1,
		letterSpacing: 0,
		color: '#FFFFFF',
		position: { y: 63, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 13, maxCharsPerLineWide: 26, maxLines: 2, minFrames: 14, maxFrames: 80, gapBreakMs: 350 },
		anim: {},
	},
	layout: () => ({ gap: 1.2 }),
	paint: ({ ctx, st, f, page, L, ws }) => {
		let hits = 0;
		L.words.forEach((box, i) => {
			const { since } = ws[i]!;
			if (since < 0) return;
			hits = i + 1;
			const k = easeOutExpo(reach(since, f30(6, f.fps)));
			const word = page.words[i]!;
			const tilt = (i % 2 ? 1 : -1) * mix(14, 3, k);
			about(ctx, box, L, { scale: mix(2, 1, k), rotate: tilt, opacity: reach(since, 2) }, () => inkWord(ctx, f, box, {
				fill: since < f30(3, f.fps) ? '#FFFFFF' : word.color ?? (word.emphasis ? downFill(ctx, box, L, '#FFB0F3', '#FF2FA8') : downFill(ctx, box, L, '#FFF36B', '#FF8A00')),
				strokes: [{ color: '#FFFFFF', width: 0.13 }, { color: '#2A0A5E', width: 0.095 }],
				shadow: { color: 'rgba(20,0,50,0.7)', y: 0.1 },
			}));
		});
		if (hits < 2) return;
		const { since } = ws[hits - 1]!;
		const first = L.lines[0]!;
		const text = `x${hits}`;
		const fs = L.fs * 0.86;
		const ink = { i: 0, text, font: st.noteFont!, fs, ls: 0, line: 0, w: textWidth(text, st.noteFont!, fs), left: 0, cx: 0, baseline: first.baseline - L.capH - 0.24 * L.fs };
		ink.left = Math.min(L.left + L.blockW, f.W * 0.94) - ink.w;
		ink.cx = ink.left + ink.w / 2;
		withPose(ctx, { ox: ink.cx, oy: ink.baseline - 0.35 * fs, scale: mix(1.7, 1, easeOutExpo(reach(since, f30(7, f.fps)))), rotate: 8 }, () => inkWord(ctx, f, ink, { fill: '#5CF2FF', strokes: [{ color: '#2A0A5E', width: 0.11 }] }));
	},
};

/** Words over a health bar that drains while they're said. */
export const health: SubtleStyle = {
	style: {
		font: { family: 'Chakra Petch', weight: 700 },
		case: 'upper',
		size: 5,
		wideScale: 1.25,
		lineHeight: 1.12,
		letterSpacing: 0,
		color: '#FFFFFF',
		activeColor: '#FF5A4F',
		position: { y: 62, marginX: 9 },
		page: { maxWords: 4, maxCharsPerLine: 14, maxCharsPerLineWide: 28, maxLines: 2, minFrames: 16, maxFrames: 90, gapBreakMs: 350 },
		anim: {},
	},
	paint: ({ ctx, st, f, page, L, ws, since }) => {
		const fs = L.fs;
		const n = ws.length;
		// Each word is a hit; the pale part catches up behind the coloured one.
		const lost = (lag: number, frames: number) => ws.reduce((sum, w) => sum + easeOutExpo(reach(w.since - lag, frames)), 0) / n;
		const now = 1 - 0.88 * lost(0, f30(4, f.fps));
		const pale = 1 - 0.88 * lost(f30(6, f.fps), f30(9, f.fps));
		const last = ws.reduce((best, w) => (w.since >= 0 ? w.since : best), 99);
		const shake = last < f30(5, f.fps) ? (1 - last / f30(5, f.fps)) * 0.09 * fs * (Math.floor(last) % 2 ? 1 : -1) : 0;
		withPose(ctx, { dx: shake, opacity: reach(since, 2) }, () => {
			L.words.forEach((box, i) => {
				const k = reach(ws[i]!.since, f30(3, f.fps));
				if (k <= 0) return;
				about(ctx, box, L, { scale: mix(1.25, 1, easeOut(k)), opacity: k }, () => inkWord(ctx, f, box, {
					fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color,
					strokes: [{ color: '#0B0D12', width: 0.075 }],
					shadow: { color: 'rgba(0,0,0,0.55)', y: 0.05, blur: 0.1 },
				}));
			});
			const w = Math.max(L.blockW, 4.2 * fs);
			const h = 0.42 * fs;
			const x = L.cx - w / 2;
			const y = L.lines[L.lines.length - 1]!.baseline + 0.34 * fs;
			const rim = 0.075 * fs;
			roundBox(ctx, { x: x - rim, y: y - rim, w: w + 2 * rim, h: h + 2 * rim }, 0.1 * fs, '#0B0D12');
			roundBox(ctx, { x, y, w, h }, 0.05 * fs, '#3A3F4B');
			roundBox(ctx, { x, y, w: w * pale, h }, 0.05 * fs, '#FFE9C9');
			const tone = now > 0.5 ? colorMix((1 - now) * 2, '#3BE36B', '#FFC928') : colorMix((0.5 - now) * 2.4, '#FFC928', '#FF3B30');
			roundBox(ctx, { x, y, w: w * now, h }, 0.05 * fs, tone);
			roundBox(ctx, { x, y, w: w * now, h: h * 0.36 }, 0.05 * fs, 'rgba(255,255,255,0.32)');
		});
	},
};

/** An unlocked achievement: a medal pops up, then its card slides open with the words. */
export const achievement: SubtleStyle = {
	style: {
		font: { family: 'Poppins', weight: 600 },
		case: 'sentence',
		size: 3.3,
		wideScale: 1.35,
		lineHeight: 1.28,
		letterSpacing: -0.015,
		color: '#FFFFFF',
		activeColor: '#8CE04A',
		position: { y: 70, marginX: 7 },
		page: { maxWords: 7, maxCharsPerLine: 18, maxCharsPerLineWide: 40, maxLines: 2, minFrames: 24, maxFrames: 120, gapBreakMs: 420 },
		anim: {},
	},
	layout: (st, f) => ({ align: 'left', padX: (st.size / 100) * f.H * 1.65 }),
	paint: (p) => {
		const { ctx, st, f, page, L, ws, since } = p;
		const fs = L.fs;
		const h = Math.max(2.5 * fs, L.blockH + 0.9 * fs);
		const w = L.blockW + h + 1.1 * fs;
		const pop = since < 0 ? 0 : easeOutBack(reach(since, f30(7, f.fps)), 2);
		const open = easeOutExpo(reach(since - f30(4, f.fps), f30(12, f.fps)));
		const span = mix(h, w, open);
		const x = L.cx - span / 2;
		const y = L.cy - h / 2;
		withPose(ctx, { ox: L.cx, oy: L.cy, scale: pop, opacity: leave(p, 4) }, () => {
			ctx.save();
			setShade(ctx, f, fs, { color: 'rgba(0,0,0,0.45)', blur: 0.6, y: 0.12 });
			roundBox(ctx, { x, y, w: span, h }, h / 2, '#1B1E24');
			ctx.restore();
			const r = h / 2;
			ctx.beginPath();
			ctx.arc(x + r, L.cy, r * 0.8, 0, Math.PI * 2);
			const medal = ctx.createLinearGradient(0, y, 0, y + h);
			medal.addColorStop(0, '#9BEA55');
			medal.addColorStop(1, '#3C9A1C');
			ctx.fillStyle = medal;
			ctx.fill();
			star(ctx, x + r, L.cy + r * 0.04, r * 0.48);
			ctx.fillStyle = '#FFFFFF';
			ctx.fill();
			clipTo(ctx, { x: x + h * 0.96, y, w: Math.max(0, span - h - 0.2 * fs), h }, () => {
				const shift = x + h + 0.3 * fs - L.left;
				L.words.forEach((box, i) => {
					const said = reach(ws[i]!.since, f30(3, f.fps));
					withPose(ctx, { dx: shift, opacity: open * mix(0.45, 1, said) }, () => inkWord(ctx, f, box, { fill: page.words[i]!.emphasis ? page.words[i]!.color ?? st.activeColor! : st.color }));
				});
			});
		});
	},
};
