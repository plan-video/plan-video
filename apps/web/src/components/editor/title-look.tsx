/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { layoutTextPreset, loadTextPreset, paintTextPreset, textPresetSize } from "@plan.video/runtime";

import { usePreviewClock } from "@/components/ui/preset-tile";

import type { TextPreset } from "@plan.video/jsx";

const ACROSS = 0.82;
const DOWN = 0.76;
/** Of the tile's height, for a plain title. */
const EM = 0.24;
const SECONDS = 3;

/** A style that draws its own words, as a text on the video wears it: a still that plays while `playing`. */
export function TextPresetLook(props: { preset: TextPreset; words: string; playing: boolean }) {
  let canvas!: HTMLCanvasElement;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const [loaded, setLoaded] = createSignal(false);
  const [visible, setVisible] = createSignal(false);
  const time = usePreviewClock(() => props.playing, { loop: SECONDS, still: -1 });

  onMount(() => {
    const resize = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    const seen = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false));
    resize.observe(canvas);
    seen.observe(canvas);
    onCleanup(() => {
      resize.disconnect();
      seen.disconnect();
    });
  });

  createEffect(() => {
    if (!visible()) return;
    void loadTextPreset(props.preset)?.loaded.then(() => setLoaded(true));
  });

  createEffect(() => {
    const { width, height } = size();
    if (!loaded() || !visible() || !width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const page = layoutTextPreset(props.preset, props.words, h * EM * textPresetSize(props.preset), w * ACROSS, SECONDS);
    const scale = Math.min(1, (h * DOWN) / page.height, (w * ACROSS) / page.width);
    const seconds = time();
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-page.width / 2, -page.height / 2);
    paintTextPreset(ctx, props.preset, page, seconds < 0 ? undefined : seconds * 1000);
    ctx.restore();
  });

  return <canvas ref={canvas} aria-hidden="true" class="absolute inset-0 size-full" />;
}
