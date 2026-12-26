/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createMemo, createResource, createSignal } from "solid-js";
import X from "lucide-solid/icons/x";
import { useQuery, useTrait, useWorld } from "@plan.video/koota-solid";
import { ChildOf, Root, Size } from "@plan.video/runtime";

import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { useProject } from "@/context/project";
import { useActiveScene } from "@/engine";
import { useDerived } from "@/engine/hooks";
import { isEmptyScene } from "@/engine/scene-drop";
import { t } from "@/lib/i18n";
import { downloadsMarked } from "@/lib/paid-tools";
import { drawWatermark, markBounds, offerCleanExports, watermarkFont } from "@/lib/watermark";
import { projectMaker } from "@/projects/host";

import { boxStyle, currentPreview, previewedScene, useSceneBox } from "./network-preview";

import type { Entity } from "koota";

/** The mark Free's downloads carry, where they carry it. Not in a network's preview: posts go out without it. */
export function WatermarkOverlay() {
  const world = useWorld();
  const active = useActiveScene();
  const roots = useQuery(ChildOf(world.get(Root)!));
  const scene = createMemo(() => (roots(), active() ?? previewedScene(world)));

  return (
    <Show when={downloadsMarked() && !currentPreview() && scene()} keyed>
      {(entity) => <SceneMark scene={entity} />}
    </Show>
  );
}

const SHORT_SIDE = 1080;
/** Around the mark, for its button. */
const ROOM = 6;

function SceneMark(props: { scene: Entity }) {
  const world = useWorld();
  const project = useProject();
  const box = useSceneBox(() => props.scene);
  const size = useTrait(() => props.scene, Size);
  const empty = useDerived(() => isEmptyScene(world, props.scene));
  const [side] = createResource(() => project.dir(), async (dir) => (await projectMaker(dir))?.markSide ?? "right");
  const [font] = createResource(() => watermarkFont().then(() => true));
  /** The mark's place, in shares of the video. */
  const [place, setPlace] = createSignal<{ x: number; y: number; width: number; height: number }>();
  let canvas!: HTMLCanvasElement;

  // Drawn once per shape at a download's own size, then scaled with the stage, so zooming never redraws it.
  createEffect(() => {
    const { width = 0, height = 0 } = size() ?? {};
    if (!width || !height || !font.latest || !side.latest) return;
    const scale = SHORT_SIDE / Math.min(width, height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawWatermark(ctx, canvas.width, canvas.height, side.latest);
    const at = markBounds(ctx, canvas.width, canvas.height, side.latest);
    setPlace({ x: at.x / canvas.width, y: at.y / canvas.height, width: at.width / canvas.width, height: at.height / canvas.height });
  });

  return (
    <div class="pointer-events-none absolute inset-0 z-1 overflow-hidden">
      <canvas ref={canvas} class="absolute" classList={{ hidden: empty() }} style={boxStyle(box())} aria-hidden="true" />
      <Show when={!empty() && place()}>
        {(at) => (
          <Tooltip placement="bottom">
            <TooltipTrigger
              type="button"
              aria-label={t("Remove watermark")}
              class="group pointer-events-auto absolute rounded-md outline-none transition-shadow hover:shadow-[0_0_0_1.5px_rgb(255_255_255/0.75)] focus-ring"
              style={boxStyle({
                x: box().x + at().x * box().width - ROOM,
                y: box().y + at().y * box().height - ROOM,
                width: at().width * box().width + 2 * ROOM,
                height: at().height * box().height + 2 * ROOM,
              })}
              onClick={offerCleanExports}
            >
              <span class="absolute -top-2 -right-2 grid size-4.5 place-items-center rounded-full bg-[#1c1d1f] text-[#fff] opacity-0 shadow-[0_0_0_1px_rgb(255_255_255/0.28)] transition group-hover:bg-[#fff] group-hover:text-[#0a0a0a] group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100">
                <X class="size-3" stroke-width={2.5} aria-hidden="true" />
              </span>
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent>{t("Remove watermark")}</TooltipContent>
            </TooltipPortal>
          </Tooltip>
        )}
      </Show>
    </div>
  );
}
