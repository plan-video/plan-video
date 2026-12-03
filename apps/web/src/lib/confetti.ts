/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const COLORS = ["#3b82f6", "#38bdf8", "#34d399", "#fbbf24", "#fb7185", "#a78bfa"];
const FRAME_MS = 1000 / 60;
const FADE_MS = 650;
// Enough for a retina window without clearing ten million pixels a frame.
const MAX_PIXELS = 6_000_000;
const MAX_PARTS = 700;
// A ribbon remembers its head every SAMPLE px, TRAIL times: longer than any ribbon, at any frame rate.
const SAMPLE = 5;
const TRAIL = 180;
/** Radians a ribbon may be thrown across on each side, from just above level to just short of upright. */
const RIBBON_SIDE = 1;

/** Speeds are in px a frame at 60 frames a second; `wait`, `age` and `life` count those frames. */
type Part = {
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  gravity: number;
  wait: number;
  age: number;
  life: number;
  phase: number;
  swing: number;
  sway: number;
  /** Frames until the sway is at full strength. */
  settle: number;
};

type Piece = Part & { shape: "dot" | "triangle"; size: number; angle: number; spin: number; tumble: number };

/** `trail` is where its head has been, x then y, newest last. */
type Ribbon = Part & { width: number; length: number; trail: number[] };

type Stage = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; pieces: Piece[]; ribbons: Ribbon[]; width: number; height: number; frame: number; last: number };

const random = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

let stage: Stage | undefined;

function fit(now: Stage) {
  now.width = window.innerWidth;
  now.height = window.innerHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, now.width * now.height)));
  now.canvas.width = Math.round(now.width * ratio);
  now.canvas.height = Math.round(now.height * ratio);
  now.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function start(): Stage | undefined {
  if (stage) return stage;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "1000" });
  document.body.append(canvas);
  stage = { canvas, ctx, pieces: [], ribbons: [], width: 0, height: 0, frame: 0, last: performance.now() };
  fit(stage);
  stage.frame = requestAnimationFrame(tick);
  return stage;
}

function finish() {
  if (!stage) return;
  cancelAnimationFrame(stage.frame);
  stage.canvas.remove();
  stage = undefined;
}

/** The upward speed that tops out `rise` px higher, against this drag and gravity. */
function throwFor(rise: number, drag: number, gravity: number): number {
  const fall = gravity / (1 - drag);
  const top = (speed: number) => {
    const frames = Math.log(fall / (fall + speed)) / Math.log(drag);
    return ((speed + fall) * (1 - drag ** frames)) / (1 - drag) - fall * frames;
  };
  let low = 0;
  let high = 400;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (top(mid) < rise) low = mid;
    else high = mid;
  }
  return high;
}

/**
 * One burst, thrown up and out from `from` (the middle of the window without it) to fill the window
 * whatever its size. It draws over everything, takes no clicks, and its canvas is gone again once
 * the last piece has fallen or faded.
 */
export function confetti(from?: { x: number; y: number }) {
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = start();
  if (!now || now.pieces.length + now.ribbons.length > MAX_PARTS) return;

  const { width, height } = now;
  const x = from?.x ?? width / 2;
  const y = from?.y ?? height * 0.42;
  const amount = clamp((width * height) / (1440 * 900), 0.45, 1.6);
  const scale = clamp(Math.min(width, height) / 900, 0.7, 1.3);
  const pace = clamp(Math.sqrt(height / 900), 0.8, 1.3);
  const palette = [...COLORS].sort(() => Math.random() - 0.5);

  const pieces = Math.round(110 * amount);
  for (let i = 0; i < pieces; i++) {
    const towards = random(-Math.PI + 0.1, -0.1);
    const far = random(0.22, 1);
    const drag = random(0.964, 0.98);
    const gravity = random(0.18, 0.26) * pace;
    now.pieces.push({
      shape: i % 5 < 3 ? "dot" : "triangle",
      color: palette[i % palette.length]!,
      x: x + random(-12, 12),
      y: y + random(-12, 12),
      // Drag stops a sideways throw after speed / (1 - drag) px: the fastest reach the window's edge.
      vx: Math.cos(towards) * far * width * 0.52 * (1 - drag),
      vy: Math.sin(towards) * far * throwFor(y + height * 0.06, drag, gravity),
      drag,
      gravity,
      wait: random(0, 5),
      age: 0,
      life: random(175, 255),
      phase: random(0, Math.PI * 2),
      swing: random(0.05, 0.1),
      sway: random(0.3, 1.5) * scale,
      settle: 50,
      size: random(5, 11) * scale,
      angle: random(0, Math.PI * 2),
      spin: random(-0.14, 0.14),
      tumble: random(0, Math.PI * 2),
    });
  }

  const ribbons = Math.round(4 + 5 * amount);
  for (let i = 0; i < ribbons; i++) {
    // One to each slice of the fan, so they never leave in a bunch. None straight up: it would
    // fall back down the middle, over whatever the burst came from.
    const across = ((i + random(0.2, 0.8)) / ribbons) * RIBBON_SIDE * 2;
    const towards = across < RIBBON_SIDE ? -Math.PI + 0.28 + across : -0.28 - RIBBON_SIDE * 2 + across;
    const far = random(0.62, 1);
    const drag = random(0.957, 0.967);
    const gravity = random(0.2, 0.26) * pace;
    const swing = random(0.034, 0.056);
    now.ribbons.push({
      color: palette[i % palette.length]!,
      x,
      y,
      vx: Math.cos(towards) * far * width * 0.47 * (1 - drag),
      vy: Math.sin(towards) * far * throwFor(Math.max(40, y - height * 0.03), drag, gravity),
      drag,
      gravity,
      wait: random(0, 7),
      age: 0,
      life: random(210, 255),
      phase: random(0, Math.PI * 2),
      swing,
      sway: clamp(width * random(0.03, 0.065), 14, 120) * swing,
      settle: 26,
      width: random(7, 10) * scale,
      length: random(0.3, 0.46) * Math.min(width, height),
      trail: [x, y],
    });
  }
}

/** Moves one part a frame's worth; false once its time is up. */
function move(part: Part, step: number): boolean {
  if (part.wait > 0) {
    part.wait -= step;
    return true;
  }
  part.age += step;
  part.phase += part.swing * step;
  part.vx *= part.drag ** step;
  part.vy = part.vy * part.drag ** step + part.gravity * step;
  // The sway comes in as the throw runs out, like paper catching the air.
  part.x += (part.vx + Math.cos(part.phase) * part.sway * Math.min(1, part.age / part.settle)) * step;
  part.y += part.vy * step;
  return part.age < part.life;
}

const fade = (part: Part) => Math.min(1, ((part.life - part.age) * FRAME_MS) / FADE_MS);

/** Strokes the newest `ribbon.length` px of where it has been; false once all of that has fallen out of the window. */
function drawRibbon(ctx: CanvasRenderingContext2D, ribbon: Ribbon, floor: number): boolean {
  const { trail } = ribbon;
  let left = ribbon.length;
  let fromX = ribbon.x;
  let fromY = ribbon.y;
  let top = fromY;
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  for (let i = trail.length - 2; i >= 0; i -= 2) {
    const x = trail[i]!;
    const y = trail[i + 1]!;
    const span = Math.hypot(fromX - x, fromY - y);
    if (i === 0 || span >= left) {
      // The tail ends partway along this stretch, so it slides rather than hops from sample to sample.
      const part = span > 0 ? Math.min(1, left / span) : 0;
      const endY = fromY + (y - fromY) * part;
      ctx.lineTo(fromX + (x - fromX) * part, endY);
      top = Math.min(top, endY);
      break;
    }
    // Through the midpoints, so the corners between samples round off.
    ctx.quadraticCurveTo(x, y, (x + trail[i - 2]!) / 2, (y + trail[i - 1]!) / 2);
    top = Math.min(top, y);
    left -= span;
    fromX = x;
    fromY = y;
  }
  if (top > floor + ribbon.width) return false;
  ctx.globalAlpha = fade(ribbon);
  ctx.strokeStyle = ribbon.color;
  ctx.lineWidth = ribbon.width;
  ctx.stroke();
  return true;
}

function drawPiece(ctx: CanvasRenderingContext2D, piece: Piece) {
  ctx.globalAlpha = fade(piece);
  ctx.fillStyle = piece.color;
  ctx.beginPath();
  if (piece.shape === "dot") {
    ctx.arc(piece.x, piece.y, piece.size * 0.6, 0, Math.PI * 2);
  } else {
    // Squeezed along one axis as it turns, so it reads as paper tumbling rather than a flat sticker.
    const cos = Math.cos(piece.angle);
    const sin = Math.sin(piece.angle);
    const flat = 0.35 + 0.65 * Math.abs(Math.cos(piece.tumble));
    for (let corner = 0; corner < 3; corner++) {
      const around = (corner * Math.PI * 2) / 3;
      const px = Math.cos(around) * piece.size;
      const py = Math.sin(around) * piece.size * flat;
      ctx.lineTo(piece.x + px * cos - py * sin, piece.y + px * sin + py * cos);
    }
    ctx.closePath();
  }
  ctx.fill();
}

function tick(time: number) {
  const now = stage;
  if (!now) return;
  const step = clamp((time - now.last) / FRAME_MS, 0, 3);
  now.last = time;
  if (now.width !== window.innerWidth || now.height !== window.innerHeight) fit(now);
  const { ctx } = now;
  ctx.clearRect(0, 0, now.width, now.height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  now.ribbons = now.ribbons.filter((ribbon) => {
    if (!move(ribbon, step)) return false;
    if (ribbon.wait > 0) return true;
    const { trail } = ribbon;
    if (Math.hypot(ribbon.x - trail[trail.length - 2]!, ribbon.y - trail[trail.length - 1]!) >= SAMPLE) {
      trail.push(ribbon.x, ribbon.y);
      if (trail.length > TRAIL * 2) trail.splice(0, 2);
    }
    return drawRibbon(ctx, ribbon, now.height);
  });

  now.pieces = now.pieces.filter((piece) => {
    if (!move(piece, step)) return false;
    if (piece.wait > 0) return true;
    if (piece.y - piece.size > now.height) return false;
    piece.angle += piece.spin * step;
    piece.tumble += piece.swing * 1.6 * step;
    drawPiece(ctx, piece);
    return true;
  });

  ctx.globalAlpha = 1;
  if (now.pieces.length + now.ribbons.length === 0) return finish();
  now.frame = requestAnimationFrame(tick);
}
