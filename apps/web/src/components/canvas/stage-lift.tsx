/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { useQuery, useTrait, useWorld } from "@plan.video/koota-solid";
import { ChildOf, Computed, FrameRate, Playback, RenderSurface, Root, Silent, Size, setPlayhead, stopPlayback, store, togglePlayback } from "@plan.video/runtime";

import { useActiveScene, zoomToFit } from "@/engine";
import { useEngineContext } from "@/engine/context";
import { useDerived } from "@/engine/hooks";
import { isEmptyScene } from "@/engine/scene-drop";
import { Bare } from "@/engine/traits";
import { setStage, type Stage } from "@/lib/stage-lift";

import { boxStyle, previewedScene, useSceneBox } from "./network-preview";

import type { Entity } from "koota";

/** With less than this left there is nothing to watch, so it starts further back. */
const LEAST_SECONDS = 1;
/** The still stays this long after, while the video finds its way back to the playhead. */
const SETTLES_MS = 700;

/** Lends the open scene's picture to a dialog (lib/stage-lift.ts). */
export function StageLift() {
  const world = useWorld();
  const active = useActiveScene();
  const roots = useQuery(ChildOf(world.get(Root)!));
  const scene = createMemo(() => (roots(), active() ?? previewedScene(world)));
  return (
    <Show when={scene()} keyed>
      {(entity) => <SceneLift scene={entity} />}
    </Show>
  );
}

function SceneLift(props: { scene: Entity }) {
  const world = useWorld();
  const engine = useEngineContext();
  const box = useSceneBox(() => props.scene);
  const size = useTrait(() => props.scene, Size);
  const empty = useDerived(() => isEmptyScene(world, props.scene));
  const [lent, setLent] = createSignal(false);
  let root!: HTMLDivElement;
  let still!: HTMLCanvasElement;
  let giveBack: (() => void) | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const fits = () => {
    const { x, y, width, height } = box();
    return width > 1 && height > 1 && x > -2 && y > -2 && x + width < root.clientWidth + 2 && y + height < root.clientHeight + 2;
  };

  const draw: Stage["draw"] = (ctx, x, y, width, height) => {
    const canvas = world.get(RenderSurface)?.canvas;
    const from = box();
    if (!(canvas instanceof HTMLCanvasElement) || !canvas.clientWidth || from.width < 1 || from.height < 1) return;
    const scale = canvas.width / canvas.clientWidth;
    ctx.drawImage(canvas, from.x * scale, from.y * scale, from.width * scale, from.height * scale, x, y, width, height);
  };

  /** The preview as it stands, handles and all, so the editor behind the dialog doesn't change while its picture plays. */
  const keepStill = () => {
    const scale = window.devicePixelRatio || 1;
    still.width = Math.round(box().width * scale);
    still.height = Math.round(box().height * scale);
    const ctx = still.getContext("2d");
    if (ctx) draw(ctx, 0, 0, still.width, still.height);
    setLent(true);
  };

  const lend: Stage["lend"] = () => {
    giveBack?.();
    clearTimeout(settling);
    const scene = props.scene;
    const computed = store(world, Computed);
    const fps = world.get(FrameRate)?.value || 30;
    const playhead = computed.localTime[scene.id()] ?? 0;
    const length = computed.duration[scene.id()] ?? 0;
    const silenced = !world.has(Silent);
    const playing = () => scene.isAlive() && !!scene.get(Playback)?.playing;

    if (playing()) stopPlayback(world, scene);
    if (fits()) keepStill();
    else zoomToFit(world);
    world.add(Bare);
    if (silenced) world.add(Silent);
    engine.wake();

    let frame = 0;
    const play = (seconds: number) => {
      if (giveBack !== back || !scene.isAlive() || !scene.has(Playback)) return;
      const from = length - playhead < LEAST_SECONDS * fps ? Math.max(0, length - seconds * fps) : playhead;
      const until = Math.min(from + seconds * fps, length - 1);
      if (from !== playhead) setPlayhead(world, scene, from);
      togglePlayback(world, scene);
      const watch = () => {
        if (!playing()) return;
        if ((computed.localTime[scene.id()] ?? 0) >= until) return stopPlayback(world, scene);
        frame = requestAnimationFrame(watch);
      };
      frame = requestAnimationFrame(watch);
    };

    const back = () => {
      if (giveBack !== back) return;
      giveBack = undefined;
      cancelAnimationFrame(frame);
      world.remove(Bare);
      if (silenced) world.remove(Silent);
      settling = setTimeout(() => setLent(false), SETTLES_MS);
      if (!scene.isAlive()) return;
      stopPlayback(world, scene);
      setPlayhead(world, scene, playhead);
      engine.wake();
    };
    giveBack = back;
    return { play, playing, back };
  };

  createEffect(() => {
    const { width = 0, height = 0 } = size() ?? {};
    if (empty() || !width || !height) return setStage(null);
    setStage({
      width,
      height,
      place: () => {
        if (!fits()) return null;
        const at = root.getBoundingClientRect();
        const { x, y, width, height } = box();
        return new DOMRect(at.x + x, at.y + y, width, height);
      },
      draw,
      lend,
    });
  });
  onCleanup(() => {
    giveBack?.();
    clearTimeout(settling);
    setStage(null);
  });

  return (
    <div ref={root} class="pointer-events-none absolute inset-0 z-1 overflow-hidden" aria-hidden="true">
      <canvas ref={still} class="absolute" classList={{ hidden: !lent() }} style={boxStyle(box())} />
    </div>
  );
}
