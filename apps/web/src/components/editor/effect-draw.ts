/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How a tile in Effects and Animate draws its effect: one picture that says it all at rest, the effect itself while pointed at.

import type { TransitionPainter, TransitionPose } from "@plan.video/runtime";

export type EffectTileId =
  | "flash" | "brightHit" | "blurHit" | "blackWhite" | "slowMotion" | "motionBlur" | "fade" | "blur" | "glow" | "vignette" | "bars" | "rgbSplit"
  | "faceZoom" | "gameZoom" | "punchIn" | "zoomOut" | "slowZoom" | "fullFace" | "autoZoom" | "shake";

type Box = { x: number; y: number; width: number; height: number };
/** Draws the face or the game of a split screen over the whole of `box`. */
export type PartPainter = (part: "face" | "game", box: Box) => void;

type Paint = {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  draw(pose?: TransitionPose): void;
  part: PartPainter;
};

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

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

function glow(paint: Paint, strength: number) {
  const { ctx, width, draw } = paint;
  draw();
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.75 * strength;
  draw({ blur: width * 0.045, brightness: 1.35 });
  ctx.restore();
}

function bars({ ctx, width, height }: Paint, share: number) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height * share);
  ctx.fillRect(0, height * (1 - share), width, height * share);
}

function drained(paint: Paint, strength: number) {
  const { ctx, draw } = paint;
  ctx.save();
  ctx.filter = `grayscale(${strength}) contrast(${1 + 0.15 * strength}) brightness(${1 - 0.02 * strength})`;
  draw();
  ctx.restore();
}

/** The share of the tile the face has in a split screen. */
const BAND = 0.42;

/** The split screen with one part zoomed: the face grows down over the game, the game stays inside its part. */
function split({ ctx, width, height, part }: Paint, zoom: { face?: number; game?: number } = {}, dim: { face?: number; game?: number } = {}) {
  const band = height * BAND;
  const shade = (box: Box, alpha = 0) => {
    ctx.fillStyle = `rgb(0 0 0 / ${alpha})`;
    ctx.fillRect(box.x, box.y, box.width, box.height);
  };
  const about = (box: Box, scale: number, y: number): Box => ({ x: box.x + (box.width * (1 - scale)) / 2, y: y + (box.y - y) * scale, width: box.width * scale, height: box.height * scale });
  const game = { x: 0, y: band, width, height: height - band };
  ctx.save();
  ctx.beginPath();
  ctx.rect(game.x, game.y, game.width, game.height);
  ctx.clip();
  part("game", about(game, zoom.game ?? 1, game.y + game.height / 2));
  shade(game, dim.game);
  ctx.restore();
  const face = about({ x: 0, y: 0, width, height: band }, zoom.face ?? 1, 0);
  part("face", face);
  shade(face, dim.face);
}

/** The face over the whole tile. */
const whole = ({ width, height, part }: Paint) => part("face", { x: 0, y: 0, width, height });

const bezier = (x1: number, y1: number, x2: number, y2: number) => (x: number) => {
  const at = (a: number, b: number, t: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let [low, high] = [0, 1];
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2;
    if (at(x1, x2, middle) < x) low = middle;
    else high = middle;
  }
  return at(y1, y2, low);
};
const THERE = bezier(0.51, 0, 0.49, 1);
const BACK = bezier(0.54, 0, 0.31, 1);
const PULL_OUT = bezier(0.45, 0.02, 0.16, 0.95);
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A quick zoom there and back, at the pace of the real one (engine/effects.tsx); `t` from 0 to 1 is a second of it. */
const punched = (t: number, scale: number) => 1 + (scale - 1) * (THERE(clamp((t - 0.06) / 0.2)) - BACK(clamp((t - 0.76) / 0.17)));

/** Blurred as far as `zoom` goes in half a frame. */
function moving(paint: Paint, t: number, zoom: (t: number) => number, draw: (scale: number) => void) {
  const [from, to] = [zoom(t - 1 / 120), zoom(t + 1 / 120)];
  const count = Math.min(10, 1 + Math.ceil(Math.abs(to - from) * 90));
  for (let index = 0; index < count; index++) {
    paint.ctx.save();
    paint.ctx.globalAlpha = 1 / (index + 1);
    draw(from + ((to - from) * (index + 0.5)) / count);
    paint.ctx.restore();
  }
}

/** The value at `t` in a row of `values`, each a thirtieth of a second. */
const thirtieth = (values: number[], t: number) => {
  const at = Math.min(values.length - 1, Math.max(0, t * 30));
  const index = Math.floor(at);
  return values[index]! + ((values[index + 1] ?? values[index]!) - values[index]!) * (at - index);
};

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
  brightHit: (paint) => {
    const { ctx, draw } = paint;
    draw({ brightness: 1.45 });
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.5;
    draw({ blur: paint.width * 0.03, brightness: 1.2 });
    ctx.restore();
  },
  blurHit: ({ width, draw }) => draw({ scale: 1.08, blur: width * 0.02, brightness: 1.3 }),
  faceZoom: (paint) => split(paint, { face: 1.34 }, { game: 0.5 }),
  gameZoom: (paint) => split(paint, { game: 1.7 }, { face: 0.5 }),
  fullFace: whole,
  punchIn: (paint) => {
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
  shake: (paint) => exposure(paint, [[-0.035, 0.02], [0.03, -0.03], [0.015, 0.03], [-0.02, -0.01]].map(([x, y]) => ({ scale: 1.12, dx: x! * paint.width, dy: y! * paint.height }))),
};

/** `t` runs from 0 to 1 over the effect. */
const PLAYED: Record<EffectTileId, (paint: Paint, t: number) => void> = {
  flash: (paint, t) => {
    paint.draw();
    const since = t - 0.12;
    fill(paint, "#fff", since < 0 ? 0 : since < 1 / 30 ? 0.5 + since * 15 : clamp(1 - (since - 1 / 30) / 0.62) ** 1.9);
  },
  fade: (paint, t) => {
    paint.draw();
    fill(paint, "#000", 1 - smooth(t * 1.2));
  },
  blur: ({ width, draw }, t) => draw({ blur: width * 0.045 * (1 - smooth(t * 1.2)) }),
  rgbSplit: ({ width, draw }, t) => draw({ split: width * 0.022 * smooth(t * 3) }),
  glow: (paint, t) => glow(paint, smooth(t * 3)),
  vignette: (paint, t) => {
    paint.draw();
    fill(paint, around(paint, paint.width / 2, paint.height / 2, paint.width * 0.2, paint.width * 0.72, [[0, "rgb(0 0 0 / 0)"], [1, "rgb(0 0 0 / 0.96)"]]), smooth(t * 3));
  },
  blackWhite: (paint, t) => drained(paint, t > 0.25 ? 1 : 0),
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
  brightHit: (paint, t) => {
    const light = thirtieth([1, 1.1, 1.62, 1.74, 1.61, 1.41, 1.23, 1.06, 1], t - 0.1);
    paint.draw({ brightness: light });
    paint.ctx.save();
    paint.ctx.globalCompositeOperation = "screen";
    paint.ctx.globalAlpha = clamp((light - 1) * 0.9);
    paint.draw({ blur: paint.width * 0.03, brightness: 1.2 });
    paint.ctx.restore();
  },
  blurHit: ({ width, draw }, t) => {
    if (t < 0.12) return draw();
    const blur = thirtieth([1, 0.4, 0.12, 0], t - 0.12);
    draw({ scale: 1 + 0.09 * blur, blur: width * 0.03 * blur, brightness: thirtieth([1.37, 1.3, 1.2, 1.12, 1.05, 1.02, 1], t - 0.12) });
  },
  faceZoom: (paint, t) => moving(paint, t, (at) => punched(at, 1.3), (face) => split(paint, { face })),
  gameZoom: (paint, t) => moving(paint, t, (at) => punched(at, 1.6), (game) => split(paint, { game })),
  punchIn: (paint, t) => moving(paint, t, (at) => punched(at, 1.4), (scale) => paint.draw({ scale })),
  zoomOut: (paint, t) => moving(paint, t, (at) => 1.9 - 0.9 * PULL_OUT(clamp((at - 0.05) / 0.74)), (scale) => paint.draw({ scale })),
  fullFace: (paint, t) => (t > 0.18 && t < 0.86 ? whole(paint) : split(paint)),
  autoZoom: (paint, t) => {
    paint.draw({ scale: PUNCHES.some(([from, to]) => t >= from && t < to) ? 1.35 : 1 });
    voice(paint, t);
  },
  slowZoom: ({ draw }, t) => draw({ scale: 1 + (t < 0.94 ? 0.34 * t : 0) }),
  shake: (paint, t) => {
    if (t < 0.08 || t > 0.94) return paint.draw();
    const at = Math.floor(t * 30);
    const left = 1 - 0.75 * Math.max(0, (t - 0.5) * 2);
    const place = (frame: number) => ({ dx: Math.sin(frame * 5.3) * 0.016 * left, dy: (frame % 2 ? 1 : -1) * (0.026 + 0.012 * Math.sin(frame * 3.1)) * left });
    const [from, to] = [place(at), place(at + 1)];
    const along = (share: number): TransitionPose => ({ scale: 1.16, dx: (from.dx + (to.dx - from.dx) * share) * paint.width, dy: (from.dy + (to.dy - from.dy) * share) * paint.height });
    exposure(paint, steps(6, (share) => along(0.25 + share * 0.5)));
  },
};

/** At rest when `t` is null. */
export function drawEffect(ctx: CanvasRenderingContext2D, width: number, height: number, draw: TransitionPainter["draw"], part: PartPainter, id: EffectTileId, t: number | null): void {
  const paint: Paint = { ctx, width, height, draw: (pose) => draw(0, pose), part };
  if (t === null) AT_REST[id](paint);
  else PLAYED[id](paint, t);
}
