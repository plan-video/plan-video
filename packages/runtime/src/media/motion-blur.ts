/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Motion blur like After Effects' layer motion blur and ReelSmart Motion Blur together, on one shared
// WebGL2 context: optical flow to the previous and the next frame (coarse-to-fine block matching), the
// layer's own movement over the shutter, then a gather along each pixel's path. Where the two flows
// disagree a surface is being covered, which says what is in front: a moving thing smears over a still
// background, and a still HUD over moving footage stays sharp. No WebGL2 means no blur, never a failure.

import type { ShutterTransforms } from '../utils/shutter';

type Source = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;

export type Rect = { x: number; y: number; width: number; height: number };

/** The blurred frame, with `pad` pixels on every side for the blur that spills past its edges. */
export type MotionBlurred = { image: OffscreenCanvas | HTMLCanvasElement; pad: number };

export type FrameRegion = { image: CanvasImageSource; x: number; y: number; width: number; height: number };

/** A source frame next to the one on show, with its number. */
export type NeighbourFrame = FrameRegion & { frame: number };

/** The source frame on show and its neighbours; a neighbour is null while it isn't decoded. */
export type MotionFrames = { frame: number; previous: NeighbourFrame | null; next: NeighbourFrame | null };

export type MotionBlurRequest = {
	/** Who `current` belongs to (a decoder, an image), so each caches apart. */
	owner: object;
	current: Source;
	/** Null for a still image: then only the layer's own movement blurs. */
	frames: MotionFrames | null;
	/** The shutter in source frames: how much of the footage's own motion to blur. */
	footage: number;
	transform: ShutterTransforms | null;
	/** The part of the frame that shows, in its pixels; a moving layer's blur trails out from its edges. */
	visible: Rect;
	realtime: boolean;
	playing: boolean;
};

/** The flow's long side, in pixels; motion vectors need far less detail than the picture. */
const FLOW_SIZE = 512;
const MIN_LEVEL_SIZE = 16;
const MAX_LEVELS = 6;
const TILE = 16;
const MAX_SAMPLES = 64;
const MAX_PAD = 512;

const VERTEX = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`;

const DOWN = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
out vec4 o;
void main() { o = texture(uSrc, gl_FragCoord.xy * 2.0 / uSrcSize); }`;

// Flow from a pixel of the current frame to where it is in the other frame, in level pixels; z is how
// badly the best match fits, w how much texture the patch has. Each patch's brightness is taken out, so a
// flash isn't read as motion.
const MATCH = `#version 300 es
precision highp float;
uniform sampler2D uCur;
uniform sampler2D uOther;
uniform sampler2D uCoarse;
uniform vec2 uSize;
uniform vec2 uCoarseSize;
uniform int uRadius;
uniform bool uHasCoarse;
out vec4 o;
const vec2 OFF[13] = vec2[13](vec2(0.0), vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(0.0, -1.0), vec2(0.0, 1.0),
	vec2(-2.0, -2.0), vec2(0.0, -2.0), vec2(2.0, -2.0), vec2(-2.0, 0.0), vec2(2.0, 0.0), vec2(-2.0, 2.0), vec2(0.0, 2.0), vec2(2.0, 2.0));
float here[13];
float hereMean;
float lum(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
float cost(vec2 q) {
	float there[13];
	float mean = 0.0;
	for (int k = 0; k < 13; k++) { there[k] = lum(texture(uOther, (q + OFF[k]) / uSize)); mean += there[k]; }
	mean /= 13.0;
	float s = 0.0;
	for (int k = 0; k < 13; k++) s += abs((here[k] - hereMean) - (there[k] - mean));
	return s + 2.0 * abs(hereMean - mean);
}
void main() {
	vec2 p = gl_FragCoord.xy;
	hereMean = 0.0;
	for (int k = 0; k < 13; k++) { here[k] = lum(texture(uCur, (p + OFF[k]) / uSize)); hereMean += here[k]; }
	hereMean /= 13.0;
	float detail = 0.0;
	for (int k = 0; k < 13; k++) detail += abs(here[k] - hereMean);
	detail /= 13.0;
	// The coarser level's answer here or beside here, so a small moving thing found next door spreads in.
	vec2 guess = vec2(0.0);
	if (uHasCoarse) {
		float least = 1e9;
		for (int k = 0; k < 5; k++) {
			vec2 g = texture(uCoarse, (p * 0.5 + OFF[k]) / uCoarseSize).xy * 2.0;
			float c = cost(p + g);
			if (c < least - 0.01) { least = c; guess = g; }
		}
	}
	// A flat patch fits almost anywhere, so straying from the guess costs it more.
	float stray = 0.01 + 0.2 * (1.0 - smoothstep(0.0, 0.02, detail));
	float best = 1e9;
	vec2 flow = guess;
	for (int y = -4; y <= 4; y++) {
		if (abs(y) > uRadius) continue;
		for (int x = -4; x <= 4; x++) {
			if (abs(x) > uRadius) continue;
			vec2 d = vec2(float(x), float(y));
			float c = cost(p + guess + d) + stray * (abs(d.x) + abs(d.y));
			if (c < best) { best = c; flow = guess + d; }
		}
	}
	// Standing still wins ties, so a HUD or a watermark over moving footage stays put. A flat patch
	// matches anywhere, so it keeps the coarser level's answer instead.
	float still = cost(p);
	if (detail > 0.012 && still <= best + 0.02) { best = still; flow = vec2(0.0); }
	float c0 = cost(p + flow);
	float l = cost(p + flow - vec2(1.0, 0.0)), r = cost(p + flow + vec2(1.0, 0.0));
	float u = cost(p + flow - vec2(0.0, 1.0)), d = cost(p + flow + vec2(0.0, 1.0));
	float cx = l - 2.0 * c0 + r, cy = u - 2.0 * c0 + d;
	vec2 sub = vec2(cx > 1e-4 ? clamp(0.5 * (l - r) / cx, -0.5, 0.5) : 0.0, cy > 1e-4 ? clamp(0.5 * (u - d) / cy, -0.5, 0.5) : 0.0);
	o = vec4(flow + sub, c0, detail);
}`;

const MEDIAN = `#version 300 es
precision highp float;
uniform sampler2D uFlow;
uniform vec2 uSize;
out vec4 o;
void main() {
	vec4 v[9];
	int k = 0;
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) v[k++] = texture(uFlow, (gl_FragCoord.xy + vec2(float(x), float(y))) / uSize);
	float best = 1e9;
	vec4 pick = v[4];
	for (int i = 0; i < 9; i++) {
		float s = 0.0;
		for (int j = 0; j < 9; j++) s += abs(v[i].x - v[j].x) + abs(v[i].y - v[j].y);
		if (s < best) { best = s; pick = v[i]; }
	}
	o = pick;
}`;

// Smooths the field without bleeding it across edges in the picture, trusting textured patches most.
const SMOOTH = `#version 300 es
precision highp float;
uniform sampler2D uFlow;
uniform sampler2D uGuide;
uniform vec2 uSize;
out vec4 o;
float lum(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
void main() {
	vec2 p = gl_FragCoord.xy;
	float centre = lum(texture(uGuide, p / uSize));
	vec2 sum = vec2(0.0);
	float total = 0.0;
	for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
		vec2 q = (p + vec2(float(x), float(y))) / uSize;
		float dl = lum(texture(uGuide, q)) - centre;
		vec4 f = texture(uFlow, q);
		float w = exp(-float(x * x + y * y) / 8.0 - dl * dl / 0.008) * (0.05 + smoothstep(0.0, 0.03, f.w));
		sum += f.xy * w;
		total += w;
	}
	vec4 here = texture(uFlow, p / uSize);
	o = vec4(sum / total, here.zw);
}`;

// Velocity per source frame from both flows. Where they disagree the pixel is hidden in one neighbour:
// the better match wins, and z marks it as a surface being covered or revealed.
const COMBINE = `#version 300 es
precision highp float;
uniform sampler2D uBack;
uniform sampler2D uFore;
uniform vec2 uSize;
uniform bool uHasBack;
uniform bool uHasFore;
uniform float uBackGap;
uniform float uForeGap;
out vec4 o;
void main() {
	vec2 uv = gl_FragCoord.xy / uSize;
	vec4 b = texture(uBack, uv);
	vec4 f = texture(uFore, uv);
	vec2 vb = -b.xy / uBackGap;
	vec2 vf = f.xy / uForeGap;
	if (uHasBack && uHasFore) {
		float tolerance = 0.75 + 0.2 * max(length(vb), length(vf));
		bool agree = length(vb - vf) < tolerance;
		o = vec4(agree ? 0.5 * (vb + vf) : (b.z <= f.z ? vb : vf), agree ? 0.0 : 1.0, 1.0);
	} else {
		o = vec4(uHasBack ? vb : vf, 0.0, 1.0);
	}
}`;

const PATH = `
uniform vec3 uMinusX;
uniform vec3 uMinusY;
uniform vec3 uPlusX;
uniform vec3 uPlusY;
vec2 minusOf(vec2 p) { return vec2(dot(uMinusX, vec3(p, 1.0)), dot(uMinusY, vec3(p, 1.0))); }
vec2 plusOf(vec2 p) { return vec2(dot(uPlusX, vec3(p, 1.0)), dot(uPlusY, vec3(p, 1.0))); }`;

// Each flow pixel's path over the shutter as one vector in frame pixels (xy), and how much it is being
// covered (z), for the gather's comparisons and its neighbourhood search.
const FIELD = `#version 300 es
precision highp float;
uniform sampler2D uVel;
uniform vec2 uSize;
uniform vec2 uFrameSize;
uniform float uFootage;
uniform bool uHasFlow;
${PATH}
out vec4 o;
void main() {
	vec2 uv = gl_FragCoord.xy / uSize;
	vec2 q = uv * uFrameSize;
	vec2 v = uHasFlow ? texture(uVel, uv).xy * (uFrameSize / uSize) * uFootage : vec2(0.0);
	float covered = 0.0;
	if (uHasFlow) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) covered += texture(uVel, (gl_FragCoord.xy + vec2(float(x), float(y))) / uSize).z;
	o = vec4((plusOf(q) - 0.5 * v) - (minusOf(q) + 0.5 * v), covered / 9.0, 1.0);
}`;

const TILE_MAX = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform vec2 uSize;
out vec4 o;
void main() {
	vec2 base = floor(gl_FragCoord.xy) * ${TILE}.0;
	vec2 best = vec2(0.0);
	for (int y = 0; y < ${TILE}; y++) for (int x = 0; x < ${TILE}; x++) {
		vec2 d = texture(uField, (base + vec2(float(x), float(y)) + 0.5) / uSize).xy;
		if (dot(d, d) > dot(best, best)) best = d;
	}
	o = vec4(best, 0.0, 1.0);
}`;

const NEIGHBOUR_MAX = `#version 300 es
precision highp float;
uniform sampler2D uTiles;
uniform vec2 uSize;
out vec4 o;
void main() {
	vec2 best = vec2(0.0);
	for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec2 d = texture(uTiles, (gl_FragCoord.xy + vec2(float(x), float(y))) / uSize).xy;
		if (dot(d, d) > dot(best, best)) best = d;
	}
	o = vec4(best, 0.0, 1.0);
}`;

// A pixel gathers along its own path with even weights, like an open shutter, counting what moves like
// it and any background seen through it. A covered background pixel also takes the faster neighbour
// passing over it, for the share of the shutter it is covered. Samples read a footprint stretched along
// the path, so a long streak stays smooth. Past the layer's edge is transparent, so its border blurs.
const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform sampler2D uVel;
uniform sampler2D uField;
uniform sampler2D uNeighbour;
uniform sampler2D uTile;
uniform vec2 uFrameSize;
uniform vec2 uFlowSize;
uniform vec2 uOutSize;
uniform float uPad;
uniform vec4 uVisible;
uniform float uFootage;
uniform bool uHasFlow;
${PATH}
out vec4 o;
float tolerance(float len) { return 2.0 + 0.06 * len * len; }
bool inside(vec2 p) { return all(greaterThanEqual(p, uVisible.xy)) && all(lessThanEqual(p, uVisible.zw)); }
vec4 tap(vec2 p, vec2 along) {
	vec2 across = normalize(vec2(-along.y, along.x) + 1e-6);
	return textureGrad(uFrame, p / uFrameSize, along / uFrameSize, across / uFrameSize);
}
void main() {
	vec2 q = vec2(gl_FragCoord.x, uOutSize.y - gl_FragCoord.y) - uPad;
	vec2 uv = q / uFrameSize;
	vec4 centre = inside(q) ? textureLod(uFrame, uv, 0.0) : vec4(0.0);
	vec2 v = uHasFlow ? texture(uVel, uv).xy * (uFrameSize / uFlowSize) * uFootage : vec2(0.0);
	vec2 opening = minusOf(q);
	vec2 closing = plusOf(q);
	vec2 own = (closing - 0.5 * v) - (opening + 0.5 * v);
	float ownLen = length(own);
	float covered = texture(uField, uv).z;
	vec2 fast = texture(uNeighbour, uv).xy;
	float fastLen = length(fast);
	if (max(ownLen, fastLen) < 0.5) { o = centre; return; }
	float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;

	vec4 colour = centre;
	if (ownLen >= 0.5) {
		int n = int(clamp(ceil(ownLen * 0.75), 3.0, ${MAX_SAMPLES}.0));
		vec2 along = own / float(n);
		vec4 sum = vec4(0.0);
		float total = 0.0;
		for (int i = 0; i < ${MAX_SAMPLES}; i++) {
			if (i >= n) break;
			float t = (float(i) + 0.5 + jitter) / float(n) - 0.5;
			vec2 moved = t < 0.0 ? mix(q, opening, -2.0 * t) : mix(q, closing, 2.0 * t);
			vec2 p = moved - t * v;
			float w = 1.0;
			if (uHasFlow) {
				vec4 f = texture(uField, p / uFrameSize);
				vec2 dv = f.xy - own;
				float same = exp(-dot(dv, dv) / (2.0 * tolerance(ownLen)));
				w = same + (1.0 - same) * f.z;
			}
			sum += (inside(moved) ? tap(p, along) : vec4(0.0)) * w;
			total += w;
		}
		if (total > 1e-3) colour = sum / total;
	}

	// Two lines to search: the fastest motion nearby, and the fastest in this pixel's own tile, so trails
	// going different ways (a spinning wheel) are all found.
	if (uHasFlow && covered > 0.05 && fastLen > ownLen + 1.0) {
		vec2 local = texture(uTile, uv).xy;
		bool two = length(local) > ownLen + 1.0 && abs(dot(normalize(local), fast / fastLen)) < 0.9;
		int n = int(clamp(ceil(fastLen * 0.75), 4.0, ${MAX_SAMPLES}.0));
		vec4 sum = vec4(0.0);
		float weight = 0.0;
		float coverage = 0.0;
		for (int i = 0; i < ${MAX_SAMPLES}; i++) {
			if (i >= n) break;
			bool second = two && (i & 1) == 1;
			vec2 line = second ? local : fast;
			float t = (float(i) + 0.5 + jitter) / float(n) - 0.5;
			vec2 p = q + t * line;
			vec4 f = texture(uField, p / uFrameSize);
			float len = length(f.xy);
			if (len <= ownLen + 1.0) continue;
			// How close this neighbour's path over the shutter passes to this pixel.
			vec2 toQ = q - p;
			float along = clamp(dot(toQ, f.xy) / (len * len), -0.5, 0.5);
			float k = (1.0 - f.z) * clamp(1.5 - length(toQ - along * f.xy), 0.0, 1.0);
			sum += (inside(p) ? tap(p, line / float(n)) : vec4(0.0)) * k;
			weight += k;
			coverage += k * length(line) / (float(two ? n / 2 : n) * len);
		}
		if (weight > 1e-3) colour = mix(colour, sum / weight, min(1.0, coverage) * smoothstep(0.05, 0.5, covered));
	}
	o = colour;
}`;

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number };

type Programs = Record<'down' | 'match' | 'median' | 'smooth' | 'combine' | 'field' | 'tileMax' | 'neighbourMax' | 'blur', WebGLProgram>;

const STILL: ShutterTransforms = { minus: [1, 0, 0, 1, 0, 0], plus: [1, 0, 0, 1, 0, 0] };

class MotionBlur {
	readonly canvas: OffscreenCanvas | HTMLCanvasElement;
	readonly software: boolean;
	private gl: WebGL2RenderingContext;
	private programs: Programs;
	private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
	private frame: WebGLTexture;
	private small = [makeCanvas(1, 1), makeCanvas(1, 1), makeCanvas(1, 1)] as const;
	/** Previous, current and next, each a pyramid. */
	private images: [Target[], Target[], Target[]] = [[], [], []];
	private flows: [Target[], Target[]] = [[], []];
	private scratch: Target[] = [];
	private smoothed: Target[] = [];
	private velocity: Target | null = null;
	private field: Target | null = null;
	private tiles: Target | null = null;
	private neighbours: Target | null = null;
	private flowKey = '';
	private drawnKey = '';
	private hasFlow = false;

	constructor(canvas: OffscreenCanvas | HTMLCanvasElement, gl: WebGL2RenderingContext) {
		this.canvas = canvas;
		this.gl = gl;
		this.programs = {
			down: program(gl, DOWN),
			match: program(gl, MATCH),
			median: program(gl, MEDIAN),
			smooth: program(gl, SMOOTH),
			combine: program(gl, COMBINE),
			field: program(gl, FIELD),
			tileMax: program(gl, TILE_MAX),
			neighbourMax: program(gl, NEIGHBOUR_MAX),
			blur: program(gl, BLUR),
		};
		this.frame = gl.createTexture()!;
		configureTexture(gl, this.frame, gl.LINEAR_MIPMAP_LINEAR);
		const anisotropic = gl.getExtension('EXT_detailfilter_anisotropic');
		if (anisotropic) gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		gl.bindVertexArray(gl.createVertexArray());
		const info = gl.getExtension('WEBGL_debug_renderer_info');
		const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
		this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
	}

	get lost(): boolean {
		return this.gl.isContextLost();
	}

	apply(request: MotionBlurRequest, key: string): MotionBlurred {
		const gl = this.gl;
		const { current, frames } = request;
		const width = current.width;
		const height = current.height;
		const fit = Math.min(1, FLOW_SIZE / Math.max(width, height));
		const fw = Math.max(MIN_LEVEL_SIZE, Math.round(width * fit));
		const fh = Math.max(MIN_LEVEL_SIZE, Math.round(height * fit));
		const flowing = hasFootageMotion(request);
		const transform = request.transform ?? STILL;

		const flowKey = `${key}:${frames?.frame}:${frames?.previous?.frame}:${frames?.next?.frame}:${flowing}:${width}x${height}`;
		const { visible } = request;
		const pad = request.transform ? spill(request.transform, visible) : 0;
		const drawnKey = `${flowKey}:${request.footage}:${transform.minus}:${transform.plus}:${visible.x},${visible.y},${visible.width},${visible.height}`;
		if (drawnKey === this.drawnKey) return { image: this.canvas, pad };

		this.ensureTargets(fw, fh);
		if (flowKey !== this.flowKey) {
			this.flowKey = '';
			this.hasFlow = flowing;
			if (flowing) this.estimateFlow(current, frames!);
			gl.bindTexture(gl.TEXTURE_2D, this.frame);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, current);
			gl.generateMipmap(gl.TEXTURE_2D);
			this.flowKey = flowKey;
		}

		const { field, tileMax, neighbourMax, blur } = this.programs;
		const velocity = this.velocity!;
		const tiles = this.tiles!;
		const footage = flowing ? request.footage : 0;

		gl.useProgram(field);
		this.draw(this.field!);
		this.bind(field, 'uVel', 0, velocity.texture);
		gl.uniform2f(this.uniform(field, 'uSize'), fw, fh);
		gl.uniform2f(this.uniform(field, 'uFrameSize'), width, height);
		gl.uniform1f(this.uniform(field, 'uFootage'), footage);
		gl.uniform1i(this.uniform(field, 'uHasFlow'), this.hasFlow ? 1 : 0);
		this.setTransform(field, transform);
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		gl.useProgram(tileMax);
		this.draw(tiles);
		this.bind(tileMax, 'uField', 0, this.field!.texture);
		gl.uniform2f(this.uniform(tileMax, 'uSize'), fw, fh);
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		gl.useProgram(neighbourMax);
		this.draw(this.neighbours!);
		this.bind(neighbourMax, 'uTiles', 0, tiles.texture);
		gl.uniform2f(this.uniform(neighbourMax, 'uSize'), tiles.width, tiles.height);
		gl.drawArrays(gl.TRIANGLES, 0, 3);

		const outWidth = width + 2 * pad;
		const outHeight = height + 2 * pad;
		if (this.canvas.width !== outWidth || this.canvas.height !== outHeight) {
			this.canvas.width = outWidth;
			this.canvas.height = outHeight;
		}
		gl.useProgram(blur);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, outWidth, outHeight);
		this.bind(blur, 'uFrame', 0, this.frame);
		this.bind(blur, 'uVel', 1, velocity.texture);
		this.bind(blur, 'uField', 2, this.field!.texture);
		this.bind(blur, 'uNeighbour', 3, this.neighbours!.texture);
		this.bind(blur, 'uTile', 4, tiles.texture);
		gl.uniform2f(this.uniform(blur, 'uFrameSize'), width, height);
		gl.uniform2f(this.uniform(blur, 'uFlowSize'), fw, fh);
		gl.uniform2f(this.uniform(blur, 'uOutSize'), outWidth, outHeight);
		gl.uniform1f(this.uniform(blur, 'uPad'), pad);
		gl.uniform4f(this.uniform(blur, 'uVisible'), visible.x, visible.y, visible.x + visible.width, visible.y + visible.height);
		gl.uniform1f(this.uniform(blur, 'uFootage'), footage);
		gl.uniform1i(this.uniform(blur, 'uHasFlow'), this.hasFlow ? 1 : 0);
		this.setTransform(blur, transform);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		this.drawnKey = drawnKey;
		return { image: this.canvas, pad };
	}

	private setTransform(prog: WebGLProgram, { minus, plus }: ShutterTransforms): void {
		const gl = this.gl;
		gl.uniform3f(this.uniform(prog, 'uMinusX'), minus[0], minus[2], minus[4]);
		gl.uniform3f(this.uniform(prog, 'uMinusY'), minus[1], minus[3], minus[5]);
		gl.uniform3f(this.uniform(prog, 'uPlusX'), plus[0], plus[2], plus[4]);
		gl.uniform3f(this.uniform(prog, 'uPlusY'), plus[1], plus[3], plus[5]);
	}

	private ensureTargets(width: number, height: number): void {
		const base = this.velocity;
		if (base && base.width === width && base.height === height) return;

		const gl = this.gl;
		const all = [...this.images.flat(), ...this.flows.flat(), ...this.scratch, ...this.smoothed, this.velocity, this.field, this.tiles, this.neighbours];
		for (const target of all) {
			if (!target) continue;
			gl.deleteTexture(target.texture);
			gl.deleteFramebuffer(target.framebuffer);
		}
		this.images = [[], [], []];
		this.flows = [[], []];
		this.scratch = [];

		let w = width;
		let h = height;
		for (let level = 0; level < MAX_LEVELS && Math.min(w, h) >= MIN_LEVEL_SIZE; level++) {
			for (const pyramid of this.images) pyramid.push(target(gl, w, h, false));
			for (const flows of this.flows) flows.push(target(gl, w, h, true));
			this.scratch.push(target(gl, w, h, true));
			w = Math.max(1, Math.floor(w / 2));
			h = Math.max(1, Math.floor(h / 2));
		}
		this.smoothed = [target(gl, width, height, true), target(gl, width, height, true)];
		this.velocity = target(gl, width, height, true);
		this.field = target(gl, width, height, true);
		this.tiles = target(gl, Math.ceil(width / TILE), Math.ceil(height / TILE), true);
		this.neighbours = target(gl, this.tiles.width, this.tiles.height, true);
		this.flowKey = '';
		this.drawnKey = '';
	}

	/** All three frames shrink through the same 2D draw, so their filtering matches and doesn't read as motion. */
	private upload(level: Target, canvas: OffscreenCanvas | HTMLCanvasElement, region: FrameRegion): void {
		if (canvas.width !== level.width || canvas.height !== level.height) {
			canvas.width = level.width;
			canvas.height = level.height;
		}
		const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
		ctx.imageSmoothingEnabled = true;
		ctx.imageSmoothingQuality = 'medium';
		ctx.clearRect(0, 0, level.width, level.height);
		ctx.drawImage(region.image, region.x, region.y, region.width, region.height, 0, 0, level.width, level.height);
		const gl = this.gl;
		gl.bindTexture(gl.TEXTURE_2D, level.texture);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
	}

	private estimateFlow(current: Source, frames: MotionFrames): void {
		const gl = this.gl;
		const [previousPyramid, currentPyramid, nextPyramid] = this.images;
		const { previous, next } = frames;
		if (previous) this.upload(previousPyramid[0]!, this.small[0], previous);
		this.upload(currentPyramid[0]!, this.small[1], { image: current, x: 0, y: 0, width: current.width, height: current.height });
		if (next) this.upload(nextPyramid[0]!, this.small[2], next);

		const down = this.programs.down;
		gl.useProgram(down);
		for (const [index, pyramid] of this.images.entries()) {
			if ((index === 0 && !previous) || (index === 2 && !next)) continue;
			for (let level = 1; level < pyramid.length; level++) {
				this.draw(pyramid[level]!);
				this.bind(down, 'uSrc', 0, pyramid[level - 1]!.texture);
				gl.uniform2f(this.uniform(down, 'uSrcSize'), pyramid[level - 1]!.width, pyramid[level - 1]!.height);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
			}
		}

		if (previous) this.match(previousPyramid, 0);
		if (next) this.match(nextPyramid, 1);

		const combine = this.programs.combine;
		const velocity = this.velocity!;
		gl.useProgram(combine);
		this.draw(velocity);
		this.bind(combine, 'uBack', 0, this.smoothed[0]!.texture);
		this.bind(combine, 'uFore', 1, this.smoothed[1]!.texture);
		gl.uniform2f(this.uniform(combine, 'uSize'), velocity.width, velocity.height);
		gl.uniform1i(this.uniform(combine, 'uHasBack'), previous ? 1 : 0);
		gl.uniform1i(this.uniform(combine, 'uHasFore'), next ? 1 : 0);
		gl.uniform1f(this.uniform(combine, 'uBackGap'), previous ? Math.max(1, frames.frame - previous.frame) : 1);
		gl.uniform1f(this.uniform(combine, 'uForeGap'), next ? Math.max(1, next.frame - frames.frame) : 1);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	/** Coarse to fine, each level matched, cleaned and smoothed into `scratch`; the finest lands in `smoothed[direction]`. */
	private match(other: Target[], direction: 0 | 1): void {
		const gl = this.gl;
		const { match, median, smooth } = this.programs;
		const flows = this.flows[direction];
		const current = this.images[1];

		for (let level = flows.length - 1; level >= 0; level--) {
			const out = flows[level]!;
			const coarse = this.scratch[level + 1];
			const scratch = this.scratch[level]!;

			gl.useProgram(match);
			this.draw(scratch);
			this.bind(match, 'uCur', 0, current[level]!.texture);
			this.bind(match, 'uOther', 1, other[level]!.texture);
			this.bind(match, 'uCoarse', 2, (coarse ?? out).texture);
			gl.uniform2f(this.uniform(match, 'uSize'), out.width, out.height);
			gl.uniform2f(this.uniform(match, 'uCoarseSize'), coarse?.width ?? 1, coarse?.height ?? 1);
			gl.uniform1i(this.uniform(match, 'uRadius'), level === 0 ? 2 : 4);
			gl.uniform1i(this.uniform(match, 'uHasCoarse'), coarse ? 1 : 0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);

			gl.useProgram(median);
			this.draw(out);
			this.bind(median, 'uFlow', 0, scratch.texture);
			gl.uniform2f(this.uniform(median, 'uSize'), out.width, out.height);
			gl.drawArrays(gl.TRIANGLES, 0, 3);

			gl.useProgram(smooth);
			this.draw(level === 0 ? this.smoothed[direction]! : scratch);
			this.bind(smooth, 'uFlow', 0, out.texture);
			this.bind(smooth, 'uGuide', 1, current[level]!.texture);
			gl.uniform2f(this.uniform(smooth, 'uSize'), out.width, out.height);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}
	}

	private draw(into: Target): void {
		this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, into.framebuffer);
		this.gl.viewport(0, 0, into.width, into.height);
	}

	private bind(prog: WebGLProgram, name: string, unit: number, texture: WebGLTexture): void {
		const gl = this.gl;
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.uniform1i(this.uniform(prog, name), unit);
	}

	private uniform(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
		let table = this.uniforms.get(prog);
		if (!table) this.uniforms.set(prog, (table = new Map()));
		if (!table.has(name)) table.set(name, this.gl.getUniformLocation(prog, name));
		return table.get(name)!;
	}
}

/** How far the visible part's corners travel over the shutter, so the canvas has room for the trail. */
function spill({ minus, plus }: ShutterTransforms, { x, y, width, height }: Rect): number {
	let far = 0;
	for (const [cx, cy] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]] as const) {
		for (const m of [minus, plus]) far = Math.max(far, Math.hypot(m[0] * cx + m[2] * cy + m[4] - cx, m[1] * cx + m[3] * cy + m[5] - cy));
	}
	return Math.min(MAX_PAD, Math.ceil(far));
}

function hasFootageMotion(request: MotionBlurRequest): boolean {
	const { frames } = request;
	return request.footage > 0 && frames !== null && (frames.previous !== null || frames.next !== null);
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
	if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function configureTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, minFilter: number = gl.LINEAR): void {
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function target(gl: WebGL2RenderingContext, width: number, height: number, vectors: boolean): Target {
	const texture = gl.createTexture()!;
	configureTexture(gl, texture);
	if (vectors) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
	else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	const framebuffer = gl.createFramebuffer()!;
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
	return { texture, framebuffer, width, height };
}

function program(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
	const prog = gl.createProgram()!;
	for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed');
		gl.attachShader(prog, shader);
	}
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link failed');
	return prog;
}

let shared: MotionBlur | null = null;
let unavailable = false;

function motionBlur(): MotionBlur | null {
	if (shared?.lost) shared = null;
	if (shared || unavailable) return shared;
	try {
		const canvas = makeCanvas(1, 1);
		const gl = canvas.getContext('webgl2', {
			alpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			premultipliedAlpha: true,
			preserveDrawingBuffer: true,
		}) as WebGL2RenderingContext | null;
		if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) {
			unavailable = true;
			console.warn('[motion-blur] WebGL2 with float targets is not available; motion blur is off');
			return null;
		}
		shared = new MotionBlur(canvas, gl);
	} catch (error) {
		unavailable = true;
		console.error('[motion-blur]', error);
	}
	return shared;
}

const ids = new WeakMap<object, number>();
let nextId = 1;

function idOf(owner: object): number {
	let id = ids.get(owner);
	if (id === undefined) ids.set(owner, (id = nextId++));
	return id;
}

/** `current` blurred over the shutter, or null to draw it as it is. */
export function blurMotion(request: MotionBlurRequest): MotionBlurred | null {
	const { current } = request;
	if ((!hasFootageMotion(request) && request.transform === null) || current.width === 0 || current.height === 0) return null;
	const blur = motionBlur();
	if (!blur) return null;
	const live = request.realtime && request.playing;
	// A software renderer can't keep up with playback; a paused frame and an export still get it.
	if (blur.software && live) return null;
	// Playback matches one neighbour, for half the work; a paused frame and an export match both.
	const frames = live && request.frames?.previous ? { ...request.frames, next: null } : request.frames;
	return blur.apply({ ...request, frames }, String(idOf(request.owner)));
}
