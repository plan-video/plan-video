/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import HeadingIcon from "lucide-solid/icons/heading-1";
import TypeIcon from "lucide-solid/icons/type";
import { For } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { TextStyleLook } from "@/components/editor/text-style-look";
import { Button } from "@/components/ui/button";
import { PresetGrid, PresetTile } from "@/components/ui/preset-tile";
import { mountTextInput } from "@/engine";
import { MOVING_TEXT_STYLES, addTextBox, addTextStyle } from "@/engine/text-presets";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

const TITLE_STYLE = MOVING_TEXT_STYLES.find((style) => style.id === "serious")!;

export function useAddText() {
  const world = useWorld();
  let busy = false;

  return async (make: () => Promise<Entity | null>) => {
    if (busy) return;
    busy = true;
    try {
      const added = await make();
      if (!added) toast(t("Open a project first."));
      else mountTextInput(world, added);
    } catch (error) {
      toast.error(t("Couldn't add text"), { description: (error as Error).message });
    } finally {
      busy = false;
    }
  };
}

/** Words to put on the video at the playhead, plain or in a style. */
export function TextPanel() {
  const world = useWorld();
  const add = useAddText();

  return (
    <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
      <div class="grid shrink-0 grid-cols-2 gap-1.5 px-2 pb-2">
        <Button variant="secondary" class="w-full gap-1.5" onClick={() => void add(() => addTextBox(world))}>
          <TypeIcon class="size-3.5" stroke-width={2} />
          {t("Add a text box")}
        </Button>
        <Button variant="secondary" class="w-full gap-1.5" onClick={() => void add(() => addTextStyle(world, TITLE_STYLE))}>
          <HeadingIcon class="size-3.5" stroke-width={2} />
          {t("Add a big title")}
        </Button>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <PresetGrid dense>
          <For each={MOVING_TEXT_STYLES}>
            {(style) => {
              // A still: made once, not again each time the tile is hovered.
              const look = <TextStyleLook style={style} motion={style.loop ?? style.in} />;
              return (
                <PresetTile title={t(style.name)} aspect="16 / 9" onClick={() => void add(() => addTextStyle(world, style))}>
                  {() => look}
                </PresetTile>
              );
            }}
          </For>
        </PresetGrid>
      </div>
    </div>
  );
}
