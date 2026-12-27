/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How each transition style draws, apart from the world: the renderer hands it the two clips, and the
// editor's preview tiles hand it two pictures, so a tile shows exactly what an export will.

import { TransitionDirection, TransitionEasing, TransitionType } from '../constants';
import { colorToHex } from './color';
import { rgbSplitFilter } from './svg-filter';
import { drawSweep, type Move } from './sweep';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type TransitionBox = { x: number; y: number; width: number; height: number };

/** In the parent's units, about the box's middle. `clip` adds paths in the posed clip's own space. */
export type TransitionPose = {
	scale?: number;
	rotate?: number;
	dx?: number;
	dy?: number;
	alpha?: number;
	blur?: number;
	/** 1 is as it was; more overexposes. */
	brightness?: number;
	contrast?: number;
	saturate?: number;
	split?: number;
	/** Any more of a canvas filter, after the rest. */
	filter?: string;
	clip?: (ctx: Ctx2D) => void;
	/** Blurred along the way from where the pose is to here. */
	trail?: Move;
	/** Fills what the pose leaves empty with the clip turned over at its edges, and keeps it to its box. */
	mirror?: boolean;
};

export type TransitionPainter = {
	ctx: Ctx2D;
	/** Both clips' box at a cut, the one clip's at an edge. */
	box: TransitionBox;
	/** The parent's frame, which slides and fades cover. */
	frame: TransitionBox;
	/** The whole picture, which light falls over as one, however many clips it is cut into. Left out, it is `box`. */
	picture?: TransitionBox | undefined;
	/** 0 is the clip going out, 1 the clip coming in. An edge has one clip, drawn for either. */
	draw: (side: 0 | 1, pose?: TransitionPose) => void;
	/** How much of the transition a thirtieth of a second is, which the blur of a move is as long as. */
	step?: number;
};

export type TransitionLook = {
	type: TransitionType;
	direction: TransitionDirection;
	/** With an easing set, `t` goes through that instead of the style's own curve, so Linear really is linear. */
	ease: (t: number, own: (t: number) => number) => number;
	color: (own: string) => string;
};

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeInCubic = (t: number) => t * t * t;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const easeOutExpo = (t: number) => 1 - settle(t, 8);
const linear = (t: number) => t;

const EASINGS: Record<TransitionEasing, ((t: number) => number) | null> = {
	[TransitionEasing.AUTO]: null,
	[TransitionEasing.LINEAR]: linear,
	[TransitionEasing.EASE_IN]: easeInCubic,
	[TransitionEasing.EASE_OUT]: easeOutCubic,
	[TransitionEasing.EASE_IN_OUT]: easeInOutCubic,
};

type Way = 'left' | 'right' | 'up' | 'down';

const WAYS: Record<Way, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

const DIRECTIONS: Record<TransitionDirection, Way | null> = {
	[TransitionDirection.AUTO]: null,
	[TransitionDirection.LEFT]: 'left',
	[TransitionDirection.RIGHT]: 'right',
	[TransitionDirection.UP]: 'up',
	[TransitionDirection.DOWN]: 'down',
};

function wayOf(direction: TransitionDirection, own: Way): [number, number] {
	return WAYS[DIRECTIONS[direction] ?? own];
}

/** `color` is a packed RGB, or negative for the style's own. */
export function transitionLook(
	type: TransitionType,
	direction = TransitionDirection.AUTO,
	easing = TransitionEasing.AUTO,
	color = -1,
): TransitionLook {
	const set = EASINGS[easing] ?? null;
	return {
		type,
		direction,
		ease: (t, own) => (set ?? own)(clamp01(t)),
		color: (own) => (color >= 0 ? colorToHex(color) : own),
	};
}

/**
 * A painter's `draw` for `paint`: poses it about the box's middle, then clips
 * and filters it. A canvas filter's lengths ignore the transform, so blur and
 * split are scaled by it to look the same in a small preview as in an export.
 */
export function posedDraw(
	ctx: Ctx2D,
	box: TransitionBox,
	/** Onto the context it is given, which for a blurred move is not `ctx`. */
	paint: (side: 0 | 1, ctx: Ctx2D) => void,
	/** False for clips that only draw on their own canvas: they move without the blur. */
	layered = true,
): TransitionPainter['draw'] {
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	return (side, pose = {}) => {
		const alpha = pose.alpha ?? 1;
		if (alpha <= 0) return;
		if (layered && ((pose.trail && !sameMove(pose, pose.trail)) || (pose.mirror && !sameMove(pose, {})))) {
			ctx.save();
			ctx.globalAlpha *= alpha;
			addFilters(ctx, pose);
			const drawn = drawSweep({ ctx, box, from: pose, to: pose.trail ?? pose, mirror: pose.mirror ?? false, paint: (to) => paint(side, to) });
			ctx.restore();
			if (drawn) return;
		}
		ctx.save();
		ctx.translate(cx + (pose.dx ?? 0), cy + (pose.dy ?? 0));
		if (pose.rotate) ctx.rotate(pose.rotate);
		if (pose.scale !== undefined && pose.scale !== 1) ctx.scale(pose.scale, pose.scale);
		ctx.translate(-cx, -cy);
		if (pose.clip) {
			ctx.beginPath();
			pose.clip(ctx);
			ctx.clip();
		}
		ctx.globalAlpha *= alpha;
		addFilters(ctx, pose);
		paint(side, ctx);
		ctx.restore();
	};
}

const sameMove = (a: Move, b: Move) =>
	Math.abs((a.scale ?? 1) - (b.scale ?? 1)) < 1e-4 &&
	Math.abs((a.rotate ?? 0) - (b.rotate ?? 0)) < 1e-4 &&
	Math.abs((a.dx ?? 0) - (b.dx ?? 0)) < 0.05 &&
	Math.abs((a.dy ?? 0) - (b.dy ?? 0)) < 0.05;

function addFilters(ctx: Ctx2D, pose: TransitionPose): void {
	const m = ctx.getTransform();
	const toCanvas = Math.hypot(m.a, m.b);
	const parts: string[] = [];
	for (const name of ['brightness', 'contrast', 'saturate'] as const) {
		const amount = pose[name] ?? 1;
		if (Math.abs(amount - 1) > 1e-3) parts.push(`${name}(${amount.toFixed(3)})`);
	}
	if (pose.split) {
		const split = rgbSplitFilter(pose.split * toCanvas);
		if (split) parts.push(split);
	}
	if (pose.blur && pose.blur >= 0.25) parts.push(`blur(${(pose.blur * toCanvas).toFixed(2)}px)`);
	if (pose.filter) parts.push(pose.filter);
	if (parts.length === 0) return;
	const current = ctx.filter;
	ctx.filter = current && current !== 'none' ? `${current} ${parts.join(' ')}` : parts.join(' ');
}

function wipeRect(ctx: Ctx2D, box: TransitionBox, [ux, uy]: [number, number], fraction: number, leading: boolean): void {
	const w = ux ? box.width * fraction : box.width;
	const h = uy ? box.height * fraction : box.height;
	const far = (u: number) => (u > 0) === leading;
	const x = ux && far(ux) ? box.x + box.width - w : box.x;
	const y = uy && far(uy) ? box.y + box.height - h : box.y;
	ctx.rect(x, y, w, h);
}

const STRIPES = 6;
const STRIPE_STAGGER = 0.45;

/** Bands across the way it wipes, each wiping in a little after the one before. */
function stripesPath(ctx: Ctx2D, box: TransitionBox, way: [number, number], progress: number, leading: boolean): void {
	const across = way[0] !== 0;
	for (let index = 0; index < STRIPES; index++) {
		const delay = (STRIPE_STAGGER * index) / (STRIPES - 1);
		const local = easeInOutCubic(clamp01((progress - delay) / (1 - STRIPE_STAGGER)));
		if (local <= 0) continue;
		const band = across
			? { x: box.x, y: box.y + (box.height * index) / STRIPES, width: box.width, height: box.height / STRIPES + 0.5 }
			: { x: box.x + (box.width * index) / STRIPES, y: box.y, width: box.width / STRIPES + 0.5, height: box.height };
		wipeRect(ctx, band, way, local, leading);
	}
}

function clockPath(ctx: Ctx2D, box: TransitionBox, fraction: number): void {
	if (fraction <= 0) return;
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const radius = Math.hypot(box.width, box.height) / 2 + 1;
	ctx.moveTo(cx, cy);
	ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
	ctx.closePath();
}

/** The two halves of a split, each as `clip` paths, and which way each one leaves. */
function splitHalves(box: TransitionBox, direction: TransitionDirection) {
	const [ux] = wayOf(direction, 'left');
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	return ux !== 0
		? [
				{ clip: (ctx: Ctx2D) => ctx.rect(box.x, box.y, cx - box.x, box.height), ux: -1, uy: 0 },
				{ clip: (ctx: Ctx2D) => ctx.rect(cx, box.y, box.x + box.width - cx, box.height), ux: 1, uy: 0 },
			]
		: [
				{ clip: (ctx: Ctx2D) => ctx.rect(box.x, box.y, box.width, cy - box.y), ux: 0, uy: -1 },
				{ clip: (ctx: Ctx2D) => ctx.rect(box.x, cy, box.width, box.y + box.height - cy), ux: 0, uy: 1 },
			];
}

/** Warm light washing over the box: three soft lights drifting across, screened over what is there. */
function lightLeak(ctx: Ctx2D, box: TransitionBox, progress: number, strength: number, color: string): void {
	if (strength <= 0.002) return;
	const size = Math.max(box.width, box.height);
	const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
	const light = (fx: number, fy: number, radius: number, stops: [number, string][]) => {
		const [x, y] = at(fx, fy);
		const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius * size);
		for (const [offset, value] of stops) gradient.addColorStop(offset, value);
		ctx.fillStyle = gradient;
		ctx.fillRect(box.x, box.y, box.width, box.height);
	};
	const [r, g, b] = hexRgb(color);
	const tint = (alpha: number) => `rgba(${r},${g},${b},${alpha})`;

	ctx.save();
	ctx.beginPath();
	ctx.rect(box.x, box.y, box.width, box.height);
	ctx.clip();
	ctx.globalCompositeOperation = 'screen';
	ctx.globalAlpha *= strength;
	light(-0.1 + 0.9 * progress, 0.2 + 0.2 * progress, 0.75, [[0, tint(1)], [0.45, tint(0.55)], [1, tint(0)]]);
	light(1.05 - 0.6 * progress, 0.85 - 0.3 * progress, 0.55, [[0, 'rgba(255,72,110,0.85)'], [0.5, 'rgba(255,72,110,0.3)'], [1, 'rgba(255,72,110,0)']]);
	light(0.15 + 0.7 * progress, 0.5, 0.4, [[0, 'rgba(255,244,214,0.95)'], [0.4, 'rgba(255,214,150,0.4)'], [1, 'rgba(255,214,150,0)']]);
	ctx.restore();
}

function hexRgb(hex: string): [number, number, number] {
	const value = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
	return Number.isFinite(value) ? [(value >> 16) & 255, (value >> 8) & 255, value & 255] : [255, 138, 61];
}

function seeded(seed: number) {
	let state = (seed * 2654435761) >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/**
 * A glitch's look at `progress`: a few tearing slices over a frame split into
 * its colours, both `intensity` strong. `side` picks which clip each draw
 * shows, or none. The randomness steps 20 times over it, so it reads as frames.
 */
function glitch(paint: TransitionPainter, progress: number, intensity: number, side: (roll: number) => 0 | 1 | null): void {
	const { box, draw } = paint;
	const random = seeded(Math.floor(progress * 20) + 1);
	const reach = Math.max(box.width, box.height);
	const split = intensity * reach * 0.012;
	const show = (pose: TransitionPose) => {
		const which = side(random());
		if (which !== null) draw(which, pose);
	};
	show({ split, dx: (random() - 0.5) * intensity * box.width * 0.03 });
	if (intensity < 0.15) return;
	const slices = 2 + Math.floor(random() * 4 * intensity);
	for (let index = 0; index < slices; index++) {
		const y = box.y + random() * box.height;
		const height = box.height * (0.02 + random() * 0.14);
		const dx = (random() - 0.5) * intensity * box.width * 0.18;
		show({ split: split * 1.6, dx, clip: (ctx) => ctx.rect(box.x - box.width, y, box.width * 3, height) });
	}
}

/** Damped shake for an impact `q` (0..1) after the hit: offsets, a turn and the zoom that hides the edges. */
function impactPose(box: TransitionBox, q: number) {
	const decay = (1 - clamp01(q)) ** 2;
	return {
		scale: 1 + 0.2 * decay,
		dx: Math.sin(q * 41) * decay * box.width * 0.028,
		dy: Math.cos(q * 33) * decay * box.height * 0.034,
		rotate: Math.sin(q * 27) * decay * 0.025,
		blur: decay * Math.max(box.width, box.height) * 0.006,
	};
}

function fill(ctx: Ctx2D, box: TransitionBox, color: string, alpha: number, mode?: GlobalCompositeOperation): void {
	if (alpha <= 0) return;
	ctx.save();
	ctx.globalAlpha *= alpha;
	if (mode) ctx.globalCompositeOperation = mode;
	ctx.fillStyle = color;
	ctx.fillRect(box.x, box.y, box.width, box.height);
	ctx.restore();
}

// Values a frame apart, measured off streamers' own clips. Between two frames they are read in a straight line.
const FLASH_UP = [0, 0.33, 0.6, 0.85, 0.96, 1];
const FLASH_DOWN = [1, 0.96, 0.87, 0.68, 0.45, 0.2, 0];
const HAZE_UP = [0, 0.07, 0.18, 0.3, 0.42, 0.52, 0.56];

function read(values: readonly number[], t: number): number {
	const at = clamp01(t) * (values.length - 1);
	const index = Math.min(values.length - 2, Math.floor(at));
	return values[index]! + (values[index + 1]! - values[index]!) * (at - index);
}

/** 1 to 0, most of it in the first frames and a long way settling. */
const settle = (t: number, speed: number) => (2 ** (-speed * clamp01(t)) - 2 ** -speed) / (1 - 2 ** -speed);

const between = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));

/** `move` as it is at `t`, blurred over the shutter's share of a frame; `from` and `to` are when its clip is on. */
function swept(t: number, step: number, from: number, to: number, move: (t: number) => Move, shutter = 0.8): TransitionPose {
	// Closed at either end of the transition, where the clip on its own takes over.
	const half = Math.min((shutter * step) / 2, t, 1 - t);
	return { ...move(Math.max(from, Math.min(to, t - half))), trail: move(Math.max(from, Math.min(to, t + half))) };
}

/** Film catching the light at a splice: it comes in warm from the left, burns the frame out, and leaves green, yellow and red. */
function filmBurn({ ctx, box, picture = box }: TransitionPainter, p: number): void {
	if (p <= 0 || p >= 1) return;
	const { x, y, width, height } = picture;
	const band = (side: 'left' | 'right' | 'top' | 'bottom', reach: number, stops: [number, string][]) => {
		const [dx, dy] = side === 'left' ? [width, 0] : side === 'right' ? [-width, 0] : side === 'top' ? [0, height] : [0, -height];
		const [fx, fy] = [side === 'right' ? x + width : x, side === 'bottom' ? y + height : y];
		const gradient = ctx.createLinearGradient(fx, fy, fx + dx * reach, fy + dy * reach);
		for (const [offset, color] of stops) gradient.addColorStop(offset, color);
		ctx.fillStyle = gradient;
		ctx.fillRect(x, y, width, height);
	};
	const rgba = (color: string, alpha: number) => `rgba(${color},${clamp01(alpha).toFixed(3)})`;

	ctx.save();
	ctx.beginPath();
	ctx.rect(box.x, box.y, box.width, box.height);
	ctx.clip();
	if (p < 0.36) {
		const g = (p / 0.36) ** 0.75;
		ctx.globalCompositeOperation = 'screen';
		band('left', 0.3 + 0.9 * g, [[0, rgba('255,244,170', g * 1.3)], [0.4, rgba('255,216,96', g)], [0.75, rgba('255,118,150', 0.6 * g)], [1, rgba('255,118,150', 0)]]);
		band('right', 0.4 + 0.5 * g, [[0, rgba('255,120,190', 0.7 * g)], [1, rgba('255,150,190', 0)]]);
		band('bottom', 0.15 + 0.7 * g, [[0, rgba('255,255,255', g * 1.4)], [1, rgba('255,255,255', 0)]]);
		fill(ctx, box, '#FFFFFF', g ** 2.4);
	} else if (p <= 0.62) {
		fill(ctx, box, '#FFFFFF', 1);
	} else {
		// The white goes first, then the green and yellow at the edges, and the red at the foot last.
		const r = (p - 0.62) / 0.38;
		const near = 1 - smoothstep(between(r, 0.1, 0.62));
		const edges = Math.sin(Math.PI * between(r, 0.05, 0.85));
		const foot = Math.sin(Math.PI * between(r, -0.35, 1));
		ctx.globalCompositeOperation = 'screen';
		band('bottom', 0.3, [[0, rgba('255,14,66', 1.5 * foot)], [0.4, rgba('255,24,70', 0.8 * foot)], [1, rgba('255,24,70', 0)]]);
		band('right', 0.42, [[0, rgba('90,210,60', 0.1 * edges)], [0.45, rgba('64,206,60', 0.8 * edges)], [0.62, rgba('40,150,60', 0.5 * edges)], [1, rgba('40,150,60', 0)]]);
		band('top', 0.3, [[0, rgba('236,240,50', 0.9 * edges)], [0.35, rgba('110,190,40', 0.55 * edges)], [1, rgba('60,170,60', 0)]]);
		if (near > 0) {
			// Leaning, like light through a gate: a wide ellipse from past the left edge.
			const reach = width * (0.75 + 0.7 * near);
			const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
			for (const [offset, color] of [[0, rgba('255,255,255', near * 2)], [0.5, rgba('255,255,240', near * 1.8)], [0.68, rgba('255,240,70', near * 1.4)], [0.84, rgba('30,180,130', near * 0.9)], [1, rgba('30,180,130', 0)]] as const) glow.addColorStop(offset, color);
			ctx.save();
			ctx.translate(x - width * 0.3, y + height * 0.5);
			ctx.rotate(0.12);
			ctx.scale(1, (height / width) * 1.35);
			ctx.fillStyle = glow;
			ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
			ctx.restore();
			fill(ctx, box, '#FFFFFF', near ** 5 * 0.8);
		}
	}
	ctx.restore();
}

/** The picture blown out by `r`: the highlights spill over yellow-green, and at the end the blacks turn red. */
function overexposed({ ctx, box, draw }: TransitionPainter, side: 0 | 1, r: number, alpha = 1): void {
	draw(side, { brightness: 1 + 0.7 * r, contrast: 1 + 0.25 * r, saturate: 1 + 0.15 * r, alpha });
	if (r <= 0) return;
	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	draw(side, { brightness: 0.95, contrast: 2.4, blur: Math.max(box.width, box.height) * 0.034, filter: 'sepia(1) saturate(7) hue-rotate(22deg)', alpha: Math.min(1, 1.2 * r) * alpha });
	ctx.restore();
	fill(ctx, box, '#F6FF6E', 0.25 * r * alpha, 'multiply');
	fill(ctx, box, '#5C0000', r ** 3 * alpha, 'lighten');
}

/** The cut between two clips, `completion` (0..1) of the way through. */
export function drawTransitionCut(paint: TransitionPainter, look: TransitionLook, completion: number): void {
	const { ctx, box, frame, draw, step = 1 / 15 } = paint;
	const { type } = look;
	const p = look.ease(completion, linear);
	const leaving = (move: (t: number) => Move) => swept(p, step, 0, 0.5, move);
	const arriving = (move: (t: number) => Move) => swept(p, step, 0.5, 1, move);
	const e = look.ease(completion, easeInOutCubic);
	// How far the blurs reach: a share of the frame, so they read the same at any size.
	const blurReach = Math.max(box.width, box.height) * 0.02;

	switch (type) {
		case TransitionType.SLIDE_FROM_RIGHT:
		case TransitionType.SLIDE_FROM_LEFT: {
			const [ux, uy] = wayOf(look.direction, type === TransitionType.SLIDE_FROM_RIGHT ? 'left' : 'right');
			const away = (t: number) => 1 - look.ease(t, easeOutExpo);
			draw(0);
			draw(1, swept(completion, step, 0, 1, (t) => ({ dx: -ux * away(t) * frame.width, dy: -uy * away(t) * frame.height })));
			break;
		}
		case TransitionType.FADE_TO_BLACK:
		case TransitionType.FADE_TO_WHITE: {
			draw(p < 0.5 ? 0 : 1);
			fill(ctx, frame, look.color(type === TransitionType.FADE_TO_BLACK ? '#000000' : '#FFFFFF'), p < 0.5 ? 2 * p : 2 * (1 - p));
			break;
		}
		case TransitionType.PUSH_LEFT:
		case TransitionType.PUSH_UP: {
			const [ux, uy] = wayOf(look.direction, type === TransitionType.PUSH_UP ? 'up' : 'left');
			const distance = ux ? box.width : box.height;
			const shift = (t: number) => look.ease(t, easeInOutCubic) * distance;
			draw(0, swept(completion, step, 0, 1, (t) => ({ dx: ux * shift(t), dy: uy * shift(t) }), 0.4));
			draw(1, swept(completion, step, 0, 1, (t) => ({ dx: ux * (shift(t) - distance), dy: uy * (shift(t) - distance) }), 0.4));
			break;
		}
		case TransitionType.WHIP: {
			// Two frames of the old clip setting off, then the next one flying in and settling over ten.
			const [ux, uy] = wayOf(look.direction, 'left');
			if (p < 0.5) {
				const gone = (t: number) => 0.3 * between(t, 0.36, 0.5) ** 2;
				draw(0, { ...leaving((t) => ({ dx: ux * gone(t) * box.width, dy: uy * gone(t) * box.height })), mirror: true });
			} else {
				const away = (t: number) => 0.75 * settle((t - 0.5) * 2, 8);
				draw(1, { ...arriving((t) => ({ dx: -ux * away(t) * box.width, dy: -uy * away(t) * box.height })), mirror: true });
			}
			break;
		}
		case TransitionType.ZOOM_IN:
		case TransitionType.ZOOM_OUT:
		case TransitionType.CROSS_ZOOM: {
			// Straight through: the old clip picks up speed, the next one is already moving and slows into place.
			const [out, into] = type === TransitionType.ZOOM_IN ? [1.7, 0.55] : type === TransitionType.ZOOM_OUT ? [0.6, 1.7] : [2, 2];
			if (p < 0.5) draw(0, { ...leaving((t) => ({ scale: out ** (between(t, 0.12, 0.5) ** 3) })), mirror: true });
			else draw(1, { ...arriving((t) => ({ scale: into ** settle((t - 0.5) * 2, 7) })), mirror: true });
			break;
		}
		case TransitionType.SNAP: {
			// A hard cut that lands: nearly all of the move is in its first two frames.
			if (p < 0.5) draw(0);
			else draw(1, { ...arriving((t) => ({ scale: 0.85 ** settle((t - 0.5) * 2, 7) })), mirror: true });
			break;
		}
		case TransitionType.GLOW_ZOOM: {
			// The old clip washes out and burns for a frame; the next one lands still smeared from the middle, and cools.
			if (p < 0.5) {
				const burning = p > 0.455;
				draw(0, burning ? { brightness: 1.7, saturate: 1.15 } : {});
				fill(ctx, box, '#FFFFFF', burning ? 0.12 : read(HAZE_UP, between(p, 0.2, 0.46)));
			} else {
				const t = (p - 0.5) * 2;
				const smear = 1 - between(t, 0.16, 0.3);
				const scale = 1 + 0.06 * smear;
				draw(1, { scale, trail: { scale: scale * (1 + 0.32 * smear) }, brightness: 1 + 0.6 * (1 - t) ** 1.8, mirror: true });
				fill(ctx, box, '#FFFFFF', 0.12 * (1 - t) ** 2);
			}
			break;
		}
		case TransitionType.FILM_BURN: {
			draw(p < 0.5 ? 0 : 1);
			filmBurn(paint, p);
			break;
		}
		case TransitionType.SPIN: {
			draw(0, { scale: 1 + 0.15 * e, alpha: 1 - smoothstep(clamp01((p - 0.35) / 0.5)) });
			draw(1, { scale: e, rotate: (1 - e) * -Math.PI, alpha: smoothstep(clamp01(p / 0.3)) });
			break;
		}
		case TransitionType.FLASH: {
			draw(p < 0.5 ? 0 : 1);
			fill(ctx, box, look.color('#FFFFFF'), p < 0.5 ? read(FLASH_UP, p * 2) : read(FLASH_DOWN, (p - 0.5) * 2));
			break;
		}
		case TransitionType.BLUR: {
			draw(0, { blur: e * blurReach * 2 });
			draw(1, { alpha: e, blur: (1 - e) * blurReach * 2 });
			break;
		}
		case TransitionType.WIPE: {
			draw(0);
			draw(1, { clip: (c) => wipeRect(c, box, wayOf(look.direction, 'right'), e, false) });
			break;
		}
		case TransitionType.IRIS: {
			draw(0);
			draw(1, { clip: (c) => c.arc(box.x + box.width / 2, box.y + box.height / 2, (e * Math.hypot(box.width, box.height)) / 2, 0, Math.PI * 2) });
			break;
		}
		case TransitionType.LIGHT_LEAK: {
			draw(0);
			draw(1, { alpha: smoothstep(clamp01((p - 0.3) / 0.4)) });
			lightLeak(ctx, box, p, Math.sin(Math.PI * p) ** 0.8, look.color('#FF8A3D'));
			break;
		}
		case TransitionType.BLOOM: {
			// Four frames burning out, one hard dark one, and the next clip with the last of the light on it.
			if (p < 0.38) overexposed(paint, 0, (p / 0.38) ** 1.4);
			else if (p < 0.5) draw(0, { brightness: 1.3, contrast: 1.7 });
			else {
				const left = (1 - (p - 0.5) * 2) ** 2;
				draw(1, { brightness: 1 + 0.25 * left, contrast: 1 + 0.35 * left });
				fill(ctx, box, '#A8FFE6', 0.6 * left, 'multiply');
			}
			break;
		}
		case TransitionType.SPLIT: {
			draw(1, { scale: 1.12 - 0.12 * e, alpha: smoothstep(clamp01(p / 0.25)) });
			const distance = (ux: number) => (ux ? box.width : box.height) / 2;
			for (const half of splitHalves(box, look.direction)) {
				const away = e * distance(half.ux);
				draw(0, { clip: half.clip, dx: half.ux * away, dy: half.uy * away });
			}
			break;
		}
		case TransitionType.STRIPES: {
			draw(0);
			draw(1, { clip: (c) => stripesPath(c, box, wayOf(look.direction, 'right'), p, false) });
			break;
		}
		case TransitionType.CLOCK: {
			draw(0);
			draw(1, { clip: (c) => clockPath(c, box, e) });
			break;
		}
		case TransitionType.GLITCH: {
			// The glitch flickers between the clips around the cut.
			const intensity = Math.sin(Math.PI * p) ** 0.7;
			glitch(paint, p, intensity, (roll) => (roll < clamp01((p - 0.32) / 0.36) ? 1 : 0));
			break;
		}
		case TransitionType.IMPACT: {
			if (p < 0.5) {
				const q = easeInCubic(p / 0.5);
				draw(0, { scale: 1 + 0.14 * q, blur: q * blurReach * 0.7 });
			} else {
				const q = (p - 0.5) / 0.5;
				draw(1, impactPose(box, q));
				fill(ctx, box, '#FFFFFF', (1 - clamp01(q / 0.18)) * 0.45, 'screen');
			}
			break;
		}
		default: {
			draw(0);
			draw(1, { alpha: look.ease(completion, linear) });
			break;
		}
	}
}

/**
 * One clip's edge, with nothing on the other side: each style plays as its
 * half of a cut would. `shown` is how much of the clip is in, 0..1.
 */
export function drawTransitionEdge(paint: TransitionPainter, look: TransitionLook, edge: 'in' | 'out', shown: number): void {
	const { ctx, box, draw, step = 1 / 15 } = paint;
	const { type } = look;
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const s = look.ease(shown, linear);
	const e = look.ease(shown, easeInOutCubic);
	const side = edge === 'in' ? 1 : -1;
	const blurReach = Math.max(box.width, box.height) * 0.02;

	/** Off the way it goes by `away` of its size, blurred as it moves. */
	const travel = (own: Way, away: (t: number) => number) => {
		const [ux, uy] = wayOf(look.direction, own);
		const sign = edge === 'in' ? -1 : 1;
		return swept(shown, step, 0, 1, (t) => ({ dx: sign * ux * away(t) * box.width, dy: sign * uy * away(t) * box.height }));
	};
	const grown = (size: number, speed: number) => swept(s, step, 0, 1, (t) => ({ scale: size ** settle(t, speed) }));

	const fadeThrough = (color: string) => {
		const alpha = clamp01(s / 0.4);
		draw(0, { alpha });
		fill(ctx, box, color, alpha * smoothstep(clamp01((1 - s) / 0.6)));
	};

	switch (type) {
		case TransitionType.SLIDE_FROM_RIGHT:
		case TransitionType.SLIDE_FROM_LEFT: {
			draw(0, travel(type === TransitionType.SLIDE_FROM_RIGHT ? 'left' : 'right', (t) => 1 - look.ease(t, easeOutExpo)));
			break;
		}
		case TransitionType.PUSH_LEFT:
			draw(0, travel('left', (t) => 1 - look.ease(t, easeInOutCubic)));
			break;
		case TransitionType.PUSH_UP:
			draw(0, travel('up', (t) => 1 - look.ease(t, easeInOutCubic)));
			break;
		case TransitionType.WHIP:
			draw(0, travel('left', (t) => settle(look.ease(t, linear), 8)));
			break;
		case TransitionType.FADE_TO_BLACK:
			fadeThrough(look.color('#000000'));
			break;
		case TransitionType.FADE_TO_WHITE:
			fadeThrough(look.color('#FFFFFF'));
			break;
		case TransitionType.ZOOM_IN:
		case TransitionType.CROSS_ZOOM:
			draw(0, { ...grown(type === TransitionType.ZOOM_IN ? 1.5 : 2, 6), alpha: clamp01(s / 0.2) });
			break;
		case TransitionType.ZOOM_OUT:
			draw(0, { ...grown(0.6, 6), alpha: clamp01(s / 0.2) });
			break;
		case TransitionType.SNAP:
			draw(0, { ...grown(1.18, 7), alpha: s > 0 ? 1 : 0 });
			break;
		case TransitionType.GLOW_ZOOM: {
			const left = 1 - s;
			draw(0, { ...grown(1.6, 9), brightness: 1 + 1.1 * left ** 2, alpha: clamp01(s / 0.15) });
			fill(ctx, box, '#FFFFFF', 0.4 * left ** 3 * clamp01(s / 0.15));
			break;
		}
		case TransitionType.FILM_BURN: {
			if (s >= 0.5) draw(0);
			filmBurn(paint, edge === 'in' ? s : 1 - s);
			break;
		}
		case TransitionType.SPIN:
			draw(0, { scale: e, rotate: (1 - e) * -side * Math.PI, alpha: smoothstep(clamp01(s / 0.3)) });
			break;
		case TransitionType.FLASH: {
			if (s >= 0.5) draw(0);
			fill(ctx, box, look.color('#FFFFFF'), s >= 0.5 ? read(FLASH_DOWN, (s - 0.5) * 2) : read(FLASH_UP, s * 2));
			break;
		}
		case TransitionType.BLUR:
			draw(0, { alpha: e, blur: (1 - e) * blurReach * 2 });
			break;
		case TransitionType.WIPE:
			draw(0, { clip: (c) => wipeRect(c, box, wayOf(look.direction, 'right'), e, edge === 'out') });
			break;
		case TransitionType.IRIS:
			draw(0, { clip: (c) => c.arc(cx, cy, (e * Math.hypot(box.width, box.height)) / 2, 0, Math.PI * 2) });
			break;
		case TransitionType.LIGHT_LEAK: {
			draw(0, { alpha: smoothstep(clamp01((s - 0.15) / 0.5)) });
			lightLeak(ctx, box, edge === 'in' ? s : 1 - s, Math.sin(Math.PI * s) ** 0.8, look.color('#FF8A3D'));
			break;
		}
		case TransitionType.BLOOM:
			overexposed(paint, 0, 1 - smoothstep(s), clamp01(s / 0.25));
			break;
		case TransitionType.SPLIT: {
			const distance = (ux: number) => (ux ? box.width : box.height) / 2;
			for (const half of splitHalves(box, look.direction)) {
				const away = (1 - e) * distance(half.ux);
				draw(0, { clip: half.clip, dx: half.ux * away, dy: half.uy * away });
			}
			break;
		}
		case TransitionType.STRIPES:
			draw(0, { clip: (c) => stripesPath(c, box, wayOf(look.direction, 'right'), s, edge === 'out') });
			break;
		case TransitionType.CLOCK:
			draw(0, { clip: (c) => clockPath(c, box, e) });
			break;
		case TransitionType.GLITCH: {
			// Flickers in (or out) as it settles.
			const intensity = (1 - s) ** 0.6;
			glitch(paint, edge === 'in' ? s : 1 - s, intensity, (roll) => (roll < s * 1.5 ? 0 : null));
			break;
		}
		case TransitionType.IMPACT: {
			if (edge === 'in') {
				draw(0, impactPose(box, s));
				fill(ctx, box, '#FFFFFF', (1 - clamp01(s / 0.18)) * 0.45, 'screen');
			} else {
				const q = easeInCubic(1 - s);
				draw(0, { scale: 1 + 0.14 * q, blur: q * blurReach * 0.7, alpha: clamp01(s / 0.15) });
			}
			break;
		}
		default:
			draw(0, { alpha: s });
			break;
	}
}
