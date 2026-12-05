/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createEffect, onCleanup, onMount, type JSX } from "solid-js";

import { postLayout } from "@/lib/post-builder";
import { CROP_COLORS, CROP_LABELS, type Box, type CropId, type Crops } from "@/lib/stream-layouts";
import { t } from "@/lib/i18n";

type CropEditorProps = {
  layout: string;
  /** Shares of the source; ones left out use the layout's own. */
  crops: Crops;
  picture?: Box;
  /** The picture to crop, drawn as it is now. */
  source: HTMLVideoElement | null;
  onChange(id: CropId, box: Box): void;
  /** Caps the picture's height, keeping its shape; it fills the width otherwise. */
  maxHeight?: string;
  /** Shows only these boxes. */
  only?: CropId[];
  /** Drawn over the picture's top right corner. */
  corner?: JSX.Element;
};

const LEAST = 0.05;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function CropEditor(props: CropEditorProps) {
  let canvas!: HTMLCanvasElement;
  let area!: HTMLDivElement;
  const aspect = () => (props.source?.videoWidth && props.source.videoHeight ? props.source.videoWidth / props.source.videoHeight : 16 / 9);

  /** Every crop the layout uses, as shares of the source. */
  const boxes = (): { id: CropId; box: Box }[] => {
    const width = props.source?.videoWidth || 1920;
    const height = props.source?.videoHeight || 1080;
    const { crops } = postLayout(props.layout, { width, height }, props.crops, props.picture);
    return (Object.entries(crops) as [CropId, Box][]).filter(([id]) => !props.only || props.only.includes(id)).map(([id, box]) => ({
      id,
      box: { x: box.x / width, y: box.y / height, width: box.width / width, height: box.height / height },
    }));
  };

  const paint = () => {
    const source = props.source;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.clientWidth || 300;
    const ratio = window.devicePixelRatio || 1;
    const across = Math.round(width * ratio);
    const down = Math.round((width / aspect()) * ratio);
    // Setting a size clears and reallocates the canvas, so only when it changed.
    if (canvas.width !== across || canvas.height !== down) {
      canvas.width = across;
      canvas.height = down;
    }
    if (source && source.readyState >= 2) ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    else {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  // Paints each frame the video shows, playing or seeked, and nothing while it holds still.
  createEffect(() => {
    const source = props.source;
    paint();
    if (!source) return;
    let handle = 0;
    const next = () => {
      paint();
      handle = source.requestVideoFrameCallback(next);
    };
    handle = source.requestVideoFrameCallback(next);
    onCleanup(() => source.cancelVideoFrameCallback(handle));
  });

  onMount(() => {
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    onCleanup(() => observer.disconnect());
  });

  /** A lone box dims the rest of the picture, so what it holds stands out. */
  const alone = () => boxes().length === 1;
  const size = (box: Box) => box.width * box.height;
  /** Smaller boxes sit on top, so one inside another can still be grabbed. */
  const layer = (box: Box) => 1 + boxes().filter((other) => size(other.box) > size(box)).length;

  const grab = (id: CropId, start: Box, mode: "move" | "nw" | "ne" | "sw" | "se") => (event: PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const bounds = area.getBoundingClientRect();
    const x0 = event.clientX;
    const y0 = event.clientY;
    const move = (next: PointerEvent) => {
      const dx = (next.clientX - x0) / bounds.width;
      const dy = (next.clientY - y0) / bounds.height;
      let { x, y, width, height } = start;
      if (mode === "move") {
        x = clamp(x + dx, 0, 1 - width);
        y = clamp(y + dy, 0, 1 - height);
      } else {
        const right = x + width;
        const bottom = y + height;
        if (mode.includes("w")) x = clamp(x + dx, 0, right - LEAST);
        if (mode.includes("e")) width = clamp(width + dx, LEAST, 1 - x);
        if (mode.includes("n")) y = clamp(y + dy, 0, bottom - LEAST);
        if (mode.includes("s")) height = clamp(height + dy, LEAST, 1 - y);
        if (mode.includes("w")) width = right - x;
        if (mode.includes("n")) height = bottom - y;
      }
      props.onChange(id, { x, y, width, height });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const nudge = (id: CropId, box: Box) => (event: KeyboardEvent) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    props.onChange(id, { ...box, x: clamp(box.x + dx, 0, 1 - box.width), y: clamp(box.y + dy, 0, 1 - box.height) });
  };

  return (
    <div
      ref={area}
      class="relative mx-auto w-full touch-none select-none overflow-hidden rounded-lg bg-black"
      style={{ "aspect-ratio": String(aspect()), "max-width": props.maxHeight ? `calc(${props.maxHeight} * ${aspect()})` : undefined }}
    >
      <canvas ref={canvas} class="absolute inset-0 size-full" aria-hidden="true" />
      {/* Index keeps each box the same element while it moves, so a drag holds on to it. */}
      <Index each={boxes()}>
        {(entry) => (
          <div
            role="slider"
            tabIndex={0}
            aria-label={t("{name} crop", { name: t(CROP_LABELS[entry().id]) })}
            aria-valuetext={`${Math.round(entry().box.x * 100)}%, ${Math.round(entry().box.y * 100)}%`}
            class="absolute cursor-move outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            style={{
              left: `${entry().box.x * 100}%`,
              top: `${entry().box.y * 100}%`,
              width: `${entry().box.width * 100}%`,
              height: `${entry().box.height * 100}%`,
              "z-index": layer(entry().box),
              "box-shadow": `inset 0 0 0 1.5px ${CROP_COLORS[entry().id]}${alone() ? ", 0 0 0 100vmax rgb(0 0 0 / 0.55)" : ""}`,
              "background-color": alone() ? undefined : `color-mix(in srgb, ${CROP_COLORS[entry().id]} 12%, transparent)`,
            }}
            onPointerDown={(event) => grab(entry().id, entry().box, "move")(event)}
            onKeyDown={(event) => nudge(entry().id, entry().box)(event)}
          >
            <Show when={!alone()}>
              <span
                class="absolute top-1 left-1 rounded-[4px] px-1.5 text-[10px] leading-4 font-semibold text-white"
                style={{ "background-color": CROP_COLORS[entry().id] }}
              >
                {t(CROP_LABELS[entry().id])}
              </span>
            </Show>
            <For each={["nw", "ne", "sw", "se"] as const}>
              {(corner) => (
                <span
                  class="absolute size-3 border-white drop-shadow-[0_0_1px_rgb(0_0_0/0.7)] before:absolute before:-inset-2.5 before:content-['']"
                  classList={{
                    "-top-px -left-px rounded-tl-[3px] border-t-[3px] border-l-[3px] cursor-nwse-resize": corner === "nw",
                    "-top-px -right-px rounded-tr-[3px] border-t-[3px] border-r-[3px] cursor-nesw-resize": corner === "ne",
                    "-bottom-px -left-px rounded-bl-[3px] border-b-[3px] border-l-[3px] cursor-nesw-resize": corner === "sw",
                    "-bottom-px -right-px rounded-br-[3px] border-r-[3px] border-b-[3px] cursor-nwse-resize": corner === "se",
                  }}
                  onPointerDown={(event) => grab(entry().id, entry().box, corner)(event)}
                />
              )}
            </For>
          </div>
        )}
      </Index>
      <Show when={props.corner}>
        <div class="absolute top-2 right-2" style={{ "z-index": boxes().length + 1 }}>
          {props.corner}
        </div>
      </Show>
    </div>
  );
}
