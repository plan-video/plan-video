/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The tiles in Effects, Transitions and Animate: the person's own video with the effect on it, and its name over the foot.

import { createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { TRANSITION_TYPES } from "@plan.video/reconciler";
import { TransitionType, drawTransitionCut, glowFilter, posedDraw, transitionLook } from "@plan.video/runtime";

import { PresetTile, usePreviewClock, type PresetTileProps } from "@/components/ui/preset-tile";
import { openingPose } from "@/engine/openings";
import { transitionSeconds } from "@/engine/transitions";
import { KILL_FLASH_SECONDS, visualPose } from "@/lib/clip-visual-effects";
import { t } from "@/lib/i18n";
import { drawEffect, type EffectTileId, type PartPainter } from "./effect-draw";

import type { TransitionOption } from "@/components/sidebar-right/inspector/transition-types";
import type { HookCamera } from "@/engine/hook-camera";
import type { Shot, Shots } from "@/engine/own-shots";
import type { KillHit } from "@/lib/clip-short";
import type { TransitionPainter } from "@plan.video/runtime";
import type { TransitionType as TransitionName } from "@plan.video/jsx";

/** Seconds: a beat before it, the thing itself, and a beat after. */
const LOOP = 2.1;
const FROM = 0.25;
const EFFECT_LENGTH = 1.6;
/** Slower than it plays in the video, so a few frames can be seen for what they are. */
const SLOWED = 1.6;

/** How far into a transition its tile rests, where that isn't half way. */
const RESTS: Partial<Record<TransitionName, number>> = {
  fadeToBlack: 0.35,
  fadeToWhite: 0.36,
  blur: 0.42,
  slideFromRight: 0.2,
  pushLeft: 0.46,
  whip: 0.53,
  split: 0.45,
  snap: 0.505,
  zoomIn: 0.54,
  zoomOut: 0.54,
  crossZoom: 0.54,
  flash: 0.18,
  glowZoom: 0.52,
  filmBurn: 0.74,
  bloom: 0.3,
};

/** Room left round the picture, so a blur or a split has something past the tile's edge to draw on. */
const SPARE = 0.07;

function paintShot(ctx: Context, { picture, area }: Shot, width: number, height: number) {
  const scale = Math.max(width / area.width, height / area.height) / (1 - 2 * SPARE);
  const spare = ctx.filter && ctx.filter !== "none" ? SPARE : 0;
  const w = (width * (1 + 2 * spare)) / scale;
  const h = (height * (1 + 2 * spare)) / scale;
  ctx.drawImage(picture, area.x + (area.width - w) / 2, area.y + (area.height - h) / 2, w, h, -spare * width, -spare * height, width * (1 + 2 * spare), height * (1 + 2 * spare));
}

function fillBox(ctx: Context, { picture, area }: Shot, box: { x: number; y: number; width: number; height: number }) {
  const scale = Math.max(box.width / area.width, box.height / area.height);
  const w = box.width / scale;
  const h = box.height / scale;
  ctx.drawImage(picture, area.x + (area.width - w) / 2, area.y + (area.height - h) / 2, w, h, box.x, box.y, box.width, box.height);
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number, draw: TransitionPainter["draw"], time: number | null, part: PartPainter) => void;
type TileProps = { shots: Shots | null; aspect?: string } & Pick<PresetTileProps, "selected" | "drag" | "onPoint" | "onClick">;

function ShotTile(props: TileProps & { label: string; title?: string; draw: Draw }) {
  let canvas!: HTMLCanvasElement;
  const [playing, setPlaying] = createSignal(false);
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const time = usePreviewClock(playing, { loop: LOOP, still: 0 });

  onMount(() => {
    const resize = new ResizeObserver(() => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      setSize({ width: Math.round(canvas.clientWidth * ratio), height: Math.round(canvas.clientHeight * ratio) });
    });
    resize.observe(canvas);
    onCleanup(() => resize.disconnect());
  });

  createEffect(() => {
    const { shots } = props;
    const { width, height } = size();
    const at = playing() ? time() : null;
    const ctx = canvas.getContext("2d");
    if (!shots || !ctx || !width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    const draw = posedDraw(ctx, { x: 0, y: 0, width, height }, (side, to) => paintShot(to, side ? shots.next : shots.first, width, height));
    props.draw(ctx, width, height, draw, at, (part, box) => fillBox(ctx, shots[part], box));
  });

  const picture = <canvas ref={canvas} aria-hidden="true" class="absolute inset-0 size-full" />;

  return (
    <PresetTile
      over
      aspect={props.aspect ?? "1 / 1"}
      label={props.label}
      title={props.title}
      selected={props.selected}
      drag={props.drag}
      onPoint={(on) => {
        setPlaying(on);
        props.onPoint?.(on);
      }}
      onClick={(event) => props.onClick?.(event)}
    >
      {() => picture}
    </PresetTile>
  );
}

const share = (time: number, length: number) => Math.min(1, Math.max(0, (time - FROM) / length));

export function EffectTile(props: TileProps & { id: EffectTileId; label: string; title: string }) {
  return (
    <ShotTile
      {...props}
      draw={(ctx, width, height, draw, time, part) => drawEffect(ctx, width, height, draw, part, props.id, time === null ? null : share(time, EFFECT_LENGTH))}
    />
  );
}

export function TransitionTile(props: TileProps & { option: TransitionOption }) {
  return (
    <ShotTile
      {...props}
      label={t(props.option.label)}
      draw={(ctx, width, height, draw, time) => {
        const box = { x: 0, y: 0, width, height };
        const look = transitionLook(TRANSITION_TYPES[props.option.name] ?? TransitionType.DISSOLVE);
        const length = transitionSeconds(props.option.name);
        drawTransitionCut({ ctx, box, frame: box, draw, step: 1 / 30 / length }, look, time === null ? (RESTS[props.option.name] ?? 0.5) : share(time, length * SLOWED));
      }}
    />
  );
}

const OPENING_SECONDS = 1.6;

export function OpeningTile(props: TileProps & { camera: HookCamera }) {
  const poseAt = (time: number) => {
    const { camera } = props;
    if (camera.opening) return openingPose(camera.opening, time);
    const keys = camera.scale(OPENING_SECONDS);
    const next = keys.findIndex(([at]) => at > time);
    const [from, to] = next < 1 ? [keys.at(-1)!, keys.at(-1)!] : [keys[next - 1]!, keys[next]!];
    const scale = to[0] > from[0] ? from[1] + ((to[1] - from[1]) * (time - from[0])) / (to[0] - from[0]) : to[1];
    return { scale, light: 1, smear: 0, x: 0, y: 0, turn: 0 };
  };
  const rest = () => {
    const { opening } = props.camera;
    if (!opening) return props.camera.id === "pullOut" ? 0 : OPENING_SECONDS * 0.95;
    // Early, while a zoom still shows; a flash is only white that soon.
    const lit = opening.parts.find((part) => part.does === "light" && part.length > 0.2);
    return lit ? lit.at + lit.length * 0.22 : Math.max(...opening.parts.map((part) => part.at)) + 0.05;
  };
  return (
    <ShotTile
      {...props}
      label={t(props.camera.label)}
      draw={(_ctx, width, height, draw, time) => {
        const at = time === null ? rest() : time - FROM;
        const { scale, light, smear, x, y, turn } = at < 0 ? poseAt(Infinity) : poseAt(at);
        const before = at >= 0 && at < (props.camera.opening?.rewind ?? 0);
        draw(before ? 1 : 0, { scale, brightness: light, blur: (smear * width) / 1080 / 2, dx: x * width, dy: y * height, rotate: (turn * Math.PI) / 180 });
      }}
    />
  );
}

/** The video as it is, for going without. */
export function PlainTile(props: TileProps & { label: string }) {
  return <ShotTile {...props} draw={(_ctx, _width, _height, draw) => draw(0)} />;
}

const HIT_KINDS = { flash: "killFlash", glow: "killGlow", zoom: "killZoomIn" } as const;
const HIT_LENGTH = 1.2;
/** How far into it its tile rests. */
const HIT_RESTS = { flash: 0.05, glow: 0.14, zoom: 0.16 };

/** What a kill does to the picture as it lands. */
export function KillHitTile(props: TileProps & { hit: KillHit; label: string }) {
  return (
    <ShotTile
      {...props}
      draw={(ctx, width, height, draw, time) => {
        const at = time === null ? HIT_RESTS[props.hit] : time - FROM;
        const pose = at >= 0 && at < HIT_LENGTH ? visualPose([{ kind: HIT_KINDS[props.hit], strength: "medium", start: 0, end: props.hit === "flash" ? KILL_FLASH_SECONDS : HIT_LENGTH }], at) : null;
        const { hit, veil = 0 } = pose ?? {};
        // The glow is measured on the whole frame, which the tile shows smaller.
        const scale = width / 400;
        draw(0, hit ? { scale: hit.scale, brightness: hit.light, blur: hit.soft * scale * 0.4, filter: glowFilter(hit.bloom * scale) ?? undefined } : {});
        if (!veil) return;
        ctx.fillStyle = `rgb(255 255 255 / ${veil})`;
        ctx.fillRect(0, 0, width, height);
      }}
    />
  );
}

/** Four across, or two where it's narrow: each of the three pages has a number of tiles both divide. */
export function ShotGrid(props: { children: JSX.Element }) {
  return (
    <div class="@container px-2 pt-1 pb-3">
      <div class="grid grid-cols-2 gap-1.5 @[420px]:grid-cols-4">{props.children}</div>
    </div>
  );
}
