/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A picture averaged along its movement, as an open shutter sees it. The blur is built by doubling: each pass
// lays the picture over itself half as far along, so seven passes are 128 exposures.

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Box = { x: number; y: number; width: number; height: number };
type Surface = { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D };

/** About a box's middle, in the box's own units. */
export type Move = { scale?: number; rotate?: number; dx?: number; dy?: number };

/** `z -> a * z + b` on complex numbers: a turn, a scale and a shift. */
export type Similarity = { ar: number; ai: number; br: number; bi: number };

const MOST_PASSES = 7;
/** Canvas pixels between two exposures that still read as one smear. */
const GAP = 2;
/** Mirrored copies on each side of the picture. */
const MOST_TILES = 3;

export function moveAbout(cx: number, cy: number, { scale = 1, rotate = 0, dx = 0, dy = 0 }: Move): Similarity {
	const ar = scale * Math.cos(rotate);
	const ai = scale * Math.sin(rotate);
	return { ar, ai, br: cx + dx - (ar * cx - ai * cy), bi: cy + dy - (ai * cx + ar * cy) };
}

/** `p` after `q`. */
export function compose(p: Similarity, q: Similarity): Similarity {
	return {
		ar: p.ar * q.ar - p.ai * q.ai,
		ai: p.ar * q.ai + p.ai * q.ar,
		br: p.ar * q.br - p.ai * q.bi + p.br,
		bi: p.ar * q.bi + p.ai * q.br + p.bi,
	};
}

export function inverse({ ar, ai, br, bi }: Similarity): Similarity {
	const size = ar * ar + ai * ai;
	const ir = ar / size;
	const ii = -ai / size;
	return { ar: ir, ai: ii, br: -(ir * br - ii * bi), bi: -(ir * bi + ii * br) };
}

/** `share` of the way along `move`, so that two halves make the whole. */
export function partOf(move: Similarity, share: number): Similarity {
	const size = Math.hypot(move.ar, move.ai) ** share;
	const turn = Math.atan2(move.ai, move.ar) * share;
	const ar = size * Math.cos(turn);
	const ai = size * Math.sin(turn);
	const dr = move.ar - 1;
	const off = dr * dr + move.ai * move.ai;
	if (off < 1e-12) return { ar, ai, br: move.br * share, bi: move.bi * share };
	const kr = ((ar - 1) * dr + ai * move.ai) / off;
	const ki = (ai * dr - (ar - 1) * move.ai) / off;
	return { ar, ai, br: kr * move.br - ki * move.bi, bi: kr * move.bi + ki * move.br };
}

const at = (m: Similarity, x: number, y: number): [number, number] => [m.ar * x - m.ai * y + m.br, m.ai * x + m.ar * y + m.bi];

function boundsOf(m: Similarity, { x, y, width, height }: Box): Box {
	const corners = [at(m, x, y), at(m, x + width, y), at(m, x, y + height), at(m, x + width, y + height)];
	const left = Math.min(...corners.map(([px]) => px));
	const top = Math.min(...corners.map(([, py]) => py));
	return { x: left, y: top, width: Math.max(...corners.map(([px]) => px)) - left, height: Math.max(...corners.map(([, py]) => py)) - top };
}

const surfaces: (Surface | undefined)[] = [];

/** Kept between frames and only ever grown: a new size every frame would allocate every frame. */
function surface(index: number, width: number, height: number): Surface | null {
	let held = surfaces[index];
	if (!held) {
		const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
		const ctx = canvas?.getContext('2d') as Ctx2D | null | undefined;
		if (!canvas || !ctx) return null;
		held = surfaces[index] = { canvas, ctx };
	}
	const { canvas, ctx } = held;
	if (canvas.width < width) canvas.width = width;
	if (canvas.height < height) canvas.height = height;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = 'source-over';
	ctx.filter = 'none';
	ctx.clearRect(0, 0, width, height);
	return held;
}

export type Sweep = {
	ctx: Ctx2D;
	/** What the move is about, and what is mirrored past its edges. */
	box: Box;
	from: Move;
	to: Move;
	/** Fills what the move would leave empty with the picture turned over at its edges, and keeps to the box. */
	mirror: boolean;
	/** Draws the picture at rest, under the transform `ctx` had. */
	paint: (ctx: Ctx2D) => void;
};

/** Draws onto `ctx` with the alpha and filter it has. False when it can't be done here, with nothing drawn. */
export function drawSweep({ ctx, box, from, to, mirror, paint }: Sweep): boolean {
	const { width: cw, height: ch } = ctx.canvas;
	const base = ctx.getTransform();
	const view: Similarity = { ar: base.a, ai: base.b, br: base.e, bi: base.f };
	// Turned or flipped, the box is no longer the upright rectangle the mirroring needs.
	if (Math.abs(base.b) > 1e-6 || Math.abs(base.c) > 1e-6 || Math.abs(base.a - base.d) > 1e-6 || base.a <= 0) return false;
	if (box.width <= 0 || box.height <= 0) return true;

	const shown = boundsOf(view, box);
	const all = { x: 0, y: 0, width: cw, height: ch };
	const left = mirror ? Math.max(0, Math.floor(shown.x + 0.01)) : 0;
	const top = mirror ? Math.max(0, Math.floor(shown.y + 0.01)) : 0;
	const right = mirror ? Math.min(cw, Math.ceil(shown.x + shown.width - 0.01)) : cw;
	const bottom = mirror ? Math.min(ch, Math.ceil(shown.y + shown.height - 0.01)) : ch;
	const area = mirror ? { x: left, y: top, width: right - left, height: bottom - top } : all;
	if (area.width <= 0 || area.height <= 0) return true;

	const layer = surface(0, cw, ch);
	if (!layer) return false;
	layer.ctx.save();
	layer.ctx.setTransform(base);
	paint(layer.ctx);
	layer.ctx.restore();

	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const onCanvas = (move: Move) => compose(compose(view, moveAbout(cx, cy, move)), inverse(view));
	let start = onCanvas(from);
	let end = onCanvas(to);
	// Growing copies cover the frame from the inside; shrinking ones would need more of it past the edges.
	if (Math.hypot(end.ar, end.ai) < Math.hypot(start.ar, start.ai)) [start, end] = [end, start];
	const along = compose(end, inverse(start));

	const { x, y, width, height } = area;
	const moved = boundsOf(along, area);
	let far = 0;
	for (const [px, py] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]] as const) {
		const [qx, qy] = at(along, px, py);
		far = Math.max(far, Math.hypot(qx - px, qy - py));
	}
	const passes = Math.min(MOST_PASSES, Math.max(0, Math.ceil(Math.log2(far / GAP))));
	const padLeft = Math.ceil(Math.max(0, moved.x - x));
	const padTop = Math.ceil(Math.max(0, moved.y - y));
	const padRight = Math.ceil(Math.max(0, x + width - moved.x - moved.width));
	const padBottom = Math.ceil(Math.max(0, y + height - moved.y - moved.height));
	const w = width + (passes ? padLeft + padRight : 0);
	const h = height + (passes ? padTop + padBottom : 0);
	const ox = x - (passes ? padLeft : 0);
	const oy = y - (passes ? padTop : 0);

	let front = surface(1, w, h);
	let back = passes ? surface(2, w, h) : null;
	if (!front || (passes && !back)) return false;

	const place = (target: Ctx2D, m: Similarity) => target.setTransform(m.ar, m.ai, -m.ai, m.ar, m.br - ox, m.bi - oy);
	if (mirror) drawMirrored(front.ctx, layer.canvas, shown, start, place, { x: ox, y: oy, width: w, height: h });
	else {
		place(front.ctx, start);
		front.ctx.drawImage(layer.canvas, 0, 0, cw, ch, 0, 0, cw, ch);
	}

	for (let pass = 0; pass < passes && back; pass++) {
		const part = partOf(along, 2 ** pass / 2 ** passes);
		const next: Ctx2D = back.ctx;
		next.setTransform(1, 0, 0, 1, 0, 0);
		next.clearRect(0, 0, w, h);
		next.globalAlpha = 0.5;
		next.globalCompositeOperation = 'lighter';
		next.drawImage(front.canvas, 0, 0, w, h, 0, 0, w, h);
		place(next, part);
		next.drawImage(front.canvas, 0, 0, w, h, ox, oy, w, h);
		[front, back] = [back, front];
	}

	ctx.save();
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.drawImage(front.canvas, x - ox, y - oy, width, height, x, y, width, height);
	ctx.restore();
	return true;
}

/** `picture`'s `box` under `start`, with copies turned over at each edge as far as `area` reaches. */
function drawMirrored(ctx: Ctx2D, picture: CanvasImageSource, box: Box, start: Similarity, place: (ctx: Ctx2D, m: Similarity) => void, area: Box): void {
	const seen = boundsOf(inverse(start), area);
	const tile = (value: number) => Math.max(-MOST_TILES, Math.min(MOST_TILES, value));
	const [x0, x1] = [tile(Math.floor((seen.x - box.x) / box.width + 1e-6)), tile(Math.ceil((seen.x + seen.width - box.x) / box.width - 1e-6) - 1)];
	const [y0, y1] = [tile(Math.floor((seen.y - box.y) / box.height + 1e-6)), tile(Math.ceil((seen.y + seen.height - box.y) / box.height - 1e-6) - 1)];
	// Half a pixel in from the edge, which is only partly covered, and drawn that much larger so the copies meet.
	const inset = 0.5;
	for (let row = y0; row <= y1; row++) {
		for (let column = x0; column <= x1; column++) {
			place(ctx, start);
			const [flipX, flipY] = [column % 2 !== 0, row % 2 !== 0];
			ctx.translate(flipX ? 2 * box.x + (column + 1) * box.width : column * box.width, flipY ? 2 * box.y + (row + 1) * box.height : row * box.height);
			ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
			ctx.drawImage(picture, box.x + inset, box.y + inset, box.width - 2 * inset, box.height - 2 * inset, box.x - 0.25, box.y - 0.25, box.width + 0.5, box.height + 0.5);
		}
	}
}
