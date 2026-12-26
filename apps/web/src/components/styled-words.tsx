/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js";

import { drawTextSample, fontReady } from "@/components/clips/clip-canvas";
import { t } from "@/lib/i18n";
import { NEW_OWN_STYLE, ownLook, type OwnStyle } from "@/lib/text-styles";

const SETTLED: OwnStyle = { ...NEW_OWN_STYLE, font: "Anton", weight: 400, textCase: "upper", letterSpacing: 0.01, stroke: { color: "#000000", width: 0.14 }, lit: "#FFD83D" };
/** The first is what everyone has; the last is what it settles on. */
const STYLES: OwnStyle[] = [
  { ...NEW_OWN_STYLE, weight: 700, stroke: null, shadow: { color: "#000000", blur: 0.3, distance: 0.03, opacity: 0.7 } },
  { ...NEW_OWN_STYLE, font: "Fredoka", weight: 600, fill: "#141414", stroke: null, box: "#FFFFFF" },
  { ...NEW_OWN_STYLE, font: "Unbounded", weight: 800, stroke: { color: "#1B1464", width: 0.16 }, lit: "#8CE0FF" },
  SETTLED,
];
const STYLE_STEP_MS = 620;
const WORD_STEP_MS = 420;
/** Under a face, where captions usually are. */
const DOWN = 0.67;

/** Words on the video, drawn as captions are: going from the plain style through a few made ones, or `spoken`, lit one by one. `before`: as it was without. */
export function StyledWords(props: { spoken: boolean; before: boolean; still: boolean; width: number; top: number; bottom: number }) {
  const text = t("Best clip ever");
  const words = text.split(/\s+/).length;
  const frames = props.spoken
    ? [{ style: SETTLED, lit: -1 }, ...Array.from({ length: words }, (_, lit) => ({ style: SETTLED, lit }))]
    : // Without spaces it's all one word.
      STYLES.map((style) => ({ style, lit: Math.min(1, words - 1) }));
  const last = frames.length - 1;
  const [at, setAt] = createSignal(props.still ? last : 0);
  const [loaded, setLoaded] = createSignal(0);
  let canvas!: HTMLCanvasElement;
  const height = () => Math.round(props.width * 0.36);

  for (const style of new Set(frames.map((frame) => frame.style))) void fontReady(ownLook(style)).then(() => setLoaded((count) => count + 1));

  let seen = props.still;
  createEffect(() => {
    if (props.before) {
      if (seen) setAt(0);
      return;
    }
    if (seen) return void setAt(last);
    seen = true;
    setAt(1);
    const timer = setInterval(() => {
      if (untrack(at) >= last) clearInterval(timer);
      else setAt((index) => index + 1);
    }, props.spoken ? WORD_STEP_MS : STYLE_STEP_MS);
    onCleanup(() => clearInterval(timer));
  });

  createEffect(() => {
    loaded();
    const { style, lit } = frames[at()]!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(props.width * dpr), Math.round(height() * dpr)];
    Object.assign(canvas, { width: w, height: h });
    const ctx = canvas.getContext("2d");
    if (ctx) drawTextSample(ctx, text, ownLook(style), w * 0.105, w / 2, h / 2, w * 0.86, style.lit ? { word: lit, color: style.lit } : undefined);
  });

  createEffect(
    on(at, () => props.still || props.spoken || canvas.animate([{ transform: "scale(1.09)" }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }), { defer: true }),
  );

  return (
    <canvas
      ref={canvas}
      class="pointer-events-none absolute left-0 w-full transition-opacity duration-200"
      style={{ top: `${props.top + (props.bottom - props.top) * DOWN - height() / 2}px`, height: `${height()}px`, opacity: props.spoken && props.before ? 0 : 1 }}
      aria-hidden="true"
    />
  );
}
