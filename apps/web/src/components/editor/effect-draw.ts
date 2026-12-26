/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How a tile in Effects and Animate draws its effect: one picture that says it all at rest, the effect itself while pointed at.

import type { TransitionPainter, TransitionPose } from "@plan.video/runtime";
import type { EffectKind } from "@/engine/effects";

export type EffectTileId = EffectKind | "zoomOut";

type Paint = {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  draw(pose?: TransitionPose): void;
};

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const swell = (t: number) => Math.sin(Math.PI * t);

function fill({ ctx, width, height }: Paint, style: string | CanvasGradient, alpha = 1, blend: GlobalCompositeOperation = "source-over") {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = blend;
  ctx.fillStyle = style;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function gradient(shape: CanvasGradient, stops: [number, string][]): CanvasGradient {
  for (const [at, color] of stops) shape.addColorStop(at, color);
  return shape;
}

const across = ({ ctx, width }: Paint, stops: [number, string][]) => gradient(ctx.createLinearGradient(0, 0, width, 0), stops);
const around = ({ ctx }: Paint, x: number, y: number, from: number, to: number, stops: [number, string][]) =>
  gradient(ctx.createRadialGradient(x, y, from, x, y, to), stops);

/** One long exposure of `poses`. */
function exposure({ ctx, draw }: Paint, poses: TransitionPose[]) {
  poses.forEach((pose, index) => {
    ctx.save();
    ctx.globalAlpha = 1 / (index + 1);
    draw(pose);
    ctx.restore();
  });
}

const steps = (count: number, pose: (t: number) => TransitionPose) => Array.from({ length: count }, (_, index) => pose(index / (count - 1)));

/** `inside` drawn in a rounded frame about the middle, `share` of the tile across. */
function framed({ ctx, width, height }: Paint, share: number, inside: () => void, line = 0.85) {
  const w = width * share;
  const h = height * share;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect((width - w) / 2, (height - h) / 2, w, h, width * 0.03);
  ctx.save();
  ctx.clip();
  inside();
  ctx.restore();
  ctx.lineWidth = width * 0.008;
  ctx.strokeStyle = `rgb(255 255 255 / ${line})`;
  ctx.stroke();
  ctx.restore();
}

/** Height of the slice, how far down it starts, and how far it jumps. */
const SLICES: [number, number, number][] = [
  [0.08, 0.16, 0.09],
  [0.05, 0.38, -0.12],
  [0.11, 0.55, 0.07],
];

function glitch(paint: Paint, strength: number, turn: number) {
  const { width, height, draw } = paint;
  draw({ scale: 1.04, split: width * 0.02 * strength });
  SLICES.forEach(([tall, top, jump], index) => {
    if ((index + turn) % 3 === 0 && turn) return;
    draw({ dx: jump * strength * width, scale: 1.06, split: width * 0.02 * strength, clip: (c) => c.rect(-width, height * top, width * 3, height * tall) });
  });
}

function glow(paint: Paint, strength: number) {
  const { ctx, width, draw } = paint;
  draw();
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.75 * strength;
  draw({ blur: width * 0.045, brightness: 1.35 });
  ctx.restore();
}

const leak = (paint: Paint, x: number) =>
  fill(paint, around(paint, paint.width * x, paint.height * 0.22, 0, paint.width * 0.95, [
    [0, "rgb(255 190 110 / 0.95)"],
    [0.4, "rgb(255 110 60 / 0.55)"],
    [1, "rgb(255 60 90 / 0)"],
  ]), 1, "screen");

function bars({ ctx, width, height }: Paint, share: number) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height * share);
  ctx.fillRect(0, height * (1 - share), width, height * share);
}

function drained(paint: Paint, strength: number) {
  const { ctx, draw } = paint;
  ctx.save();
  ctx.filter = `grayscale(${strength}) contrast(${1 + 0.12 * strength})`;
  draw();
  ctx.restore();
}

/** A voice, loud at the punch-ins. */
const VOICE = [0.2, 0.35, 0.25, 0.45, 0.95, 0.8, 0.55, 0.3, 0.2, 0.35, 0.5, 1, 0.85, 0.5, 0.25, 0.3, 0.2];
const PUNCHES = [[0.2, 0.46], [0.6, 0.86]] as const;

function voice({ ctx, width, height }: Paint, heard: number) {
  const gap = width * 0.8 / VOICE.length;
  ctx.save();
  ctx.shadowColor = "rgb(0 0 0 / 0.5)";
  ctx.shadowBlur = width * 0.03;
  VOICE.forEach((loud, index) => {
    const tall = height * 0.26 * loud;
    ctx.fillStyle = index / VOICE.length <= heard ? "#fff" : "rgb(255 255 255 / 0.45)";
    ctx.beginPath();
    ctx.roundRect(width * 0.1 + gap * (index + 0.2), height * 0.46 - tall / 2, gap * 0.56, tall, gap * 0.28);
    ctx.fill();
  });
  ctx.restore();
}

const AT_REST: Record<EffectTileId, (paint: Paint) => void> = {
  flash: (paint) => {
    paint.draw();
    fill(paint, around(paint, paint.width * 0.55, paint.height * 0.42, 0, paint.width * 0.75, [[0, "#fff"], [0.35, "rgb(255 255 255 / 0.8)"], [1, "rgb(255 255 255 / 0.1)"]]));
  },
  fade: (paint) => {
    paint.draw();
    fill(paint, across(paint, [[0.08, "#000"], [0.85, "rgb(0 0 0 / 0)"]]));
  },
  glitch: (paint) => glitch(paint, 1, 0),
  blur: (paint) => {
    const { ctx, width, height, draw } = paint;
    draw();
    const soft = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
    const over = soft.getContext("2d")!;
    ctx.save();
    draw({ blur: width * 0.045 });
    over.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
    over.globalCompositeOperation = "destination-in";
    over.fillStyle = gradient(over.createLinearGradient(0, 0, width, 0), [[0.3, "#000"], [0.75, "rgb(0 0 0 / 0)"]]);
    over.fillRect(0, 0, width, height);
    draw();
    ctx.drawImage(soft, 0, 0);
  },
  rgbSplit: ({ width, draw }) => draw({ split: width * 0.022 }),
  glow: (paint) => glow(paint, 1),
  lightLeak: (paint) => {
    paint.draw();
    leak(paint, 0.92);
  },
  vignette: (paint) => {
    paint.draw();
    fill(paint, around(paint, paint.width / 2, paint.height / 2, paint.width * 0.2, paint.width * 0.72, [[0, "rgb(0 0 0 / 0)"], [1, "rgb(0 0 0 / 0.96)"]]));
  },
  blackWhite: (paint) => drained(paint, 1),
  bars: (paint) => {
    paint.draw();
    bars(paint, 0.15);
  },
  slowMotion: (paint) => exposure(paint, steps(4, (t) => ({ scale: 1.16, dx: (t - 0.5) * paint.width * 0.13 }))),
  motionBlur: (paint) => exposure(paint, steps(20, (t) => ({ scale: 1.16, dx: (t - 0.5) * paint.width * 0.14 }))),
  zoomIn: (paint) => {
    paint.draw();
    fill(paint, "#000", 0.55);
    framed(paint, 0.56, () => paint.draw());
  },
  zoomOut: (paint) => {
    paint.draw({ scale: 1.8 });
    fill(paint, "#000", 0.5);
    framed(paint, 0.62, () => paint.draw({ scale: 0.72 }));
  },
  autoZoom: (paint) => {
    paint.draw({ scale: 1.35 });
    fill(paint, "#000", 0.25);
    voice(paint, 1);
  },
  slowZoom: (paint) => {
    paint.draw();
    for (const share of [0.88, 0.74, 0.6]) {
      fill(paint, "#000", 0.24);
      framed(paint, share, () => paint.draw(), share === 0.6 ? 0.85 : 0.3);
    }
  },
  zoomBlur: (paint) => exposure(paint, steps(22, (t) => ({ scale: 1 + t * 0.42 }))),
  shake: (paint) => exposure(paint, [[-0.035, 0.02], [0.03, -0.03], [0.015, 0.03], [-0.02, -0.01]].map(([x, y]) => ({ scale: 1.12, dx: x! * paint.width, dy: y! * paint.height }))),
  handheld: ({ draw }) => draw({ scale: 1.2, rotate: 0.07 }),
  pulse: (paint) => {
    paint.draw({ scale: 1.34 });
    framed(paint, 0.84, () => paint.draw({ scale: 1.16 }), 0.3);
    framed(paint, 0.66, () => paint.draw());
  },
};

/** `t` runs from 0 to 1 over the effect. */
const PLAYED: Record<EffectTileId, (paint: Paint, t: number) => void> = {
  flash: (paint, t) => {
    paint.draw();
    fill(paint, "#fff", swell(t) ** 3);
  },
  fade: (paint, t) => {
    paint.draw();
    fill(paint, "#000", 1 - smooth(t * 1.2));
  },
  glitch: (paint, t) => glitch(paint, swell(t) ** 0.6, 1 + Math.floor(t * 12)),
  blur: ({ width, draw }, t) => draw({ blur: width * 0.045 * (1 - smooth(t * 1.2)) }),
  rgbSplit: ({ width, draw }, t) => draw({ split: width * 0.022 * smooth(t * 3) }),
  glow: (paint, t) => glow(paint, smooth(t * 3)),
  lightLeak: (paint, t) => {
    paint.draw();
    leak(paint, -0.5 + 2 * t);
  },
  vignette: (paint, t) => {
    paint.draw();
    fill(paint, around(paint, paint.width / 2, paint.height / 2, paint.width * 0.2, paint.width * 0.72, [[0, "rgb(0 0 0 / 0)"], [1, "rgb(0 0 0 / 0.96)"]]), smooth(t * 3));
  },
  blackWhite: (paint, t) => drained(paint, smooth(t * 3)),
  bars: (paint, t) => {
    paint.draw();
    bars(paint, 0.15 * smooth(t * 2.4));
  },
  // A pan at speed, slowed through its middle.
  slowMotion: ({ width, draw }, t) => draw({ scale: 1.3, dx: width * 0.13 * (4 * (t - 0.5) ** 3 * 1.6 + 0.4 * (t - 0.5)) }),
  motionBlur: (paint, t) => {
    const at = Math.sin(t * Math.PI * 4) * 0.09;
    const speed = Math.cos(t * Math.PI * 4) * 0.07;
    exposure(paint, steps(14, (s) => ({ scale: 1.32, dx: (at + (s - 0.5) * speed) * paint.width })));
  },
  zoomIn: ({ draw }, t) => draw({ scale: 1 + 0.6 * smooth(t * 3) * (1 - smooth((t - 0.7) * 3.3)) }),
  zoomOut: ({ draw }, t) => draw({ scale: 1.6 - 0.6 * smooth(t * 1.25) }),
  autoZoom: (paint, t) => {
    paint.draw({ scale: PUNCHES.some(([from, to]) => t >= from && t < to) ? 1.35 : 1 });
    voice(paint, t);
  },
  slowZoom: ({ draw }, t) => draw({ scale: 1 + 0.28 * t }),
  zoomBlur: (paint, t) => exposure(paint, steps(18, (s) => ({ scale: 1 + s * 0.6 * swell(t) }))),
  shake: ({ width, height, draw }, t) => {
    const left = 1 - smooth((t - 0.5) * 2);
    draw({ scale: 1 + 0.12 * left, dx: Math.sin(t * 61) * 0.045 * width * left, dy: Math.cos(t * 73) * 0.035 * height * left, rotate: Math.sin(t * 47) * 0.02 * left });
  },
  handheld: ({ width, height, draw }, t) => draw({ scale: 1.12, dx: Math.sin(t * Math.PI * 2) * 0.025 * width, dy: Math.sin(t * Math.PI * 4) * 0.015 * height, rotate: Math.sin(t * Math.PI * 2 + 1) * 0.018 }),
  pulse: ({ draw }, t) => draw({ scale: 1 + 0.16 * (1 - ((t * 4) % 1)) ** 2 }),
};

/** At rest when `t` is null. */
export function drawEffect(ctx: CanvasRenderingContext2D, width: number, height: number, draw: TransitionPainter["draw"], id: EffectTileId, t: number | null): void {
  const paint: Paint = { ctx, width, height, draw: (pose) => draw(0, pose) };
  if (t === null) AT_REST[id](paint);
  else PLAYED[id](paint, t);
}
