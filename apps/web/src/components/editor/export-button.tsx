/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import DownloadIcon from "lucide-solid/icons/download";
import { Show, createEffect, createSignal, on } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { getActiveEntity, getParentNode } from "@plan.video/runtime";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ExportSettingsDialog } from "@/components/sidebar-right/inspector/export";
import { useExport } from "@/context/export";
import { useTimelineIndex } from "@/engine/hooks";
import { t } from "@/lib/i18n";

import { exportAsked } from "./editor-view";

import type { Entity, World } from "koota";

function exportedScene(world: World): Entity | null {
  let scene = getActiveEntity(world);
  while (scene) {
    const parent = getParentNode(scene);
    if (!parent) break;
    scene = parent;
  }
  return scene ?? null;
}

export function ExportButton() {
  const world = useWorld();
  const index = useTimelineIndex();
  const { exporting } = useExport();
  const [scene, setScene] = createSignal<Entity | null>(null);

  let trigger: HTMLElement | undefined;

  const open = () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const next = exportedScene(world);
    if (!next) {
      toast(t("Nothing to export"), { description: t("Add something to your video first.") });
      return;
    }
    setScene(next);
  };
  const toggle = () => (scene() ? setScene(null) : open());
  createEffect(on(exportAsked, open, { defer: true }));

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          as={Button}
          ref={trigger}
          variant="secondary"
          class="h-7 shrink-0 gap-1.5 px-2.5"
          aria-label={t("Export")}
          disabled={exporting() || !index().root}
          onClick={toggle}
          data-tour="export-button"
        >
          <DownloadIcon class="size-3.5" stroke-width={2} />
          <span class="max-lg:hidden">{t("Export")}</span>
        </TooltipTrigger>
        <TooltipContent>{t("Save the video to your computer")}</TooltipContent>
      </Tooltip>
      <Show when={scene()?.isAlive() && scene()} keyed>
        {(current) => (
          <ExportSettingsDialog scene={current} anchorRef={trigger} onClose={() => setScene(null)} />
        )}
      </Show>
    </>
  );
}
