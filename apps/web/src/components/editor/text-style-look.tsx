/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { loadWebFont } from "@plan.video/runtime";
import { useWorld } from "@plan.video/koota-solid";

import { textStyleWords, type LookSample, type StyleMotion } from "@/engine/text-presets";
import { t } from "@/lib/i18n";

const ACROSS = 0.8;
const DOWN = 0.36;

import "./text-style-look.css";

/** Lighter than a tile is, under a style with a black box, which wouldn't show on it. */
export function LightGround(props: { when?: boolean }) {
  return <Show when={props.when ?? true}><span class="absolute inset-0 bg-secondary-pressing" /></Show>;
}

export const isBlack = (color: string | undefined) => color === "#111111" || color === "#000000";

// Drawn in the renderer's order (runtime utils/text.ts) so the tile matches the scene: shadows, outlines widest first, fill.
// `motion` plays in CSS while the tile previews (preset-tile.css holds it still otherwise).
export function TextStyleLook(props: { style: LookSample; motion?: StyleMotion }) {
  const world = useWorld();
  let canvas!: HTMLCanvasElement;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [loaded, setLoaded] = createSignal(false);

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas);
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    const style = props.style;
    setLoaded(false);
    void loadWebFont(world, style.font)
      .catch(() => {})
      .then(() => document.fonts.load(fontOf(style, 100)))
      .catch(() => {})
      .then(() => setLoaded(true));
  });

  createEffect(() => {
    const { width, height } = size();
    const words = textStyleWords(props.style, t(props.style.sample));
    if (!loaded() || !width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx) draw(ctx, props.style, words, canvas.width, canvas.height);
  });

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      class="text-style-look absolute inset-0 size-full"
      data-motion={props.motion?.type}
      style={props.motion ? { "--motion-duration": `${props.motion.duration}s` } : undefined}
    />
  );
}

function fontOf(style: LookSample, size: number): string {
  return `${style.italic ? "italic " : ""}${style.weight} ${size}px "${style.font}"`;
}

function draw(ctx: CanvasRenderingContext2D, style: LookSample, words: string, width: number, height: number) {
  const strokes = style.strokes ?? [];
  const widest = strokes.reduce((most, stroke) => Math.max(most, stroke.width), 0);

  // Fitted by the ink, not the line box: that box keeps room for descenders and a line gap, so words centred on it sit high.
  ctx.font = fontOf(style, 100);
  ctx.letterSpacing = `${(style.letterSpacing ?? 0) * 100}px`;
  ctx.textBaseline = "alphabetic";
  const probe = ctx.measureText(words);
  const across = (probe.actualBoundingBoxLeft + probe.actualBoundingBoxRight) / 100 + widest;
  const down = (probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent) / 100 + widest;
  const size = Math.min((width * ACROSS) / across, (height * DOWN) / down);
  const em = (value: number) => value * size;

  ctx.font = fontOf(style, size);
  ctx.letterSpacing = `${em(style.letterSpacing ?? 0)}px`;
  ctx.lineJoin = "round";
  const metrics = ctx.measureText(words);
  const x = (width - metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2 + metrics.actualBoundingBoxLeft;
  const y = (height - metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 + metrics.actualBoundingBoxAscent;
  // The line box, which a gradient runs down as the renderer's does.
  const top = y - metrics.fontBoundingBoxAscent;
  const boxHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;

  if (style.box) {
    // Around the ink, as the renderer's is: some faces sit low or high in their line box.
    ctx.fillStyle = style.box;
    ctx.beginPath();
    ctx.roundRect(x - metrics.actualBoundingBoxLeft - em(0.3), (height - boxHeight) / 2 - em(0.02), metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight + em(0.6), boxHeight + em(0.04), em(0.22));
    ctx.fill();
  }

  for (const shadow of style.shadows ?? []) {
    ctx.save();
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = em(shadow.blur);
    ctx.shadowOffsetX = em(shadow.x ?? 0);
    ctx.shadowOffsetY = em(shadow.y ?? 0);
    ctx.globalAlpha = shadow.opacity ?? 1;
    ctx.fillStyle = shadow.color;
    ctx.strokeStyle = shadow.color;
    if (widest > 0) {
      ctx.lineWidth = em(widest);
      ctx.strokeText(words, x, y);
    } else {
      ctx.fillText(words, x, y);
    }
    ctx.restore();
  }

  for (const stroke of strokes) {
    ctx.lineWidth = em(stroke.width);
    ctx.strokeStyle = stroke.color;
    ctx.strokeText(words, x, y);
  }

  const fill = style.fill;
  if (typeof fill === "string") {
    ctx.fillStyle = fill;
  } else {
    const gradient = ctx.createLinearGradient(0, top, 0, top + boxHeight);
    gradient.addColorStop(0, fill.from);
    gradient.addColorStop(1, fill.to);
    ctx.fillStyle = gradient;
  }
  ctx.fillText(words, x, y);
}
