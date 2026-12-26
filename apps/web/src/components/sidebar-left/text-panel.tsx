/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import HeadingIcon from "lucide-solid/icons/heading-1";
import TypeIcon from "lucide-solid/icons/type";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { createOwnStyleEditor, ownStyleName } from "@/components/clips/own-style-editor";
import { LightGround, TextStyleLook, isBlack } from "@/components/editor/text-style-look";
import { TextPresetLook } from "@/components/editor/title-look";
import { Button } from "@/components/ui/button";
import { PresetGrid, PresetTile } from "@/components/ui/preset-tile";
import { useAuth } from "@/context/auth";
import { mountTextInput } from "@/engine";
import { addTextBox, addTextStyle, type TitleStyle } from "@/engine/text-presets";
import { textStyles } from "@/engine/title-styles";
import { loadClipTemplates, myTextStyles, type TextStyleRow } from "@/lib/clip-templates";
import { t } from "@/lib/i18n";
import { ownLook } from "@/lib/text-styles";

import { CreateStyleTile, OwnStyleTile } from "./own-style-tiles";
import { StyleFilter } from "./style-filter";

import type { Entity } from "koota";
import type { CaptionFilter } from "@/lib/caption-templates";

const titleStyle = () => textStyles("all").find((style) => style.id === "serious")!;

const ownTextStyle = (row: TextStyleRow): TitleStyle => ({ id: row.id, name: ownStyleName(row), look: ownLook(row.style) });

// Kept while the editor is open, so the tab comes back as it was left.
const [filter, setFilter] = createSignal<CaptionFilter>("all");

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
  const auth = useAuth();
  createEffect(() => loadClipTemplates(auth.user()?.id));

  const shown = createMemo(() => textStyles(filter()));
  const put = (style: TitleStyle) => void add(() => addTextStyle(world, style));
  const styles = createOwnStyleEditor({ for: "title", picked: () => null, onPick: (row) => put(ownTextStyle(row)) });
  let scroller!: HTMLDivElement;

  return (
    <div class="flex min-h-0 flex-1 flex-col text-xs text-foreground">
      <div class="grid shrink-0 grid-cols-2 gap-1.5 px-2 pb-2">
        <Button variant="secondary" class="w-full gap-1.5" onClick={() => void add(() => addTextBox(world))}>
          <TypeIcon class="size-3.5" stroke-width={2} />
          {t("Add a text box")}
        </Button>
        <Button variant="secondary" class="w-full gap-1.5" onClick={() => void add(() => addTextStyle(world, titleStyle()))}>
          <HeadingIcon class="size-3.5" stroke-width={2} />
          {t("Add a big title")}
        </Button>
      </div>
      <div class="shrink-0 px-2 pb-2">
        <StyleFilter
          value={filter()}
          label={t("Style")}
          onChange={(next) => {
            setFilter(next);
            scroller.scrollTop = 0;
          }}
        />
      </div>
      <div ref={scroller} class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <PresetGrid dense>
          <Show when={filter() === "all"}>
            <CreateStyleTile onClick={styles.create} />
            <For each={myTextStyles()}>
              {(row) => {
                const look = <TextStyleLook style={{ ...ownLook(row.style), name: "", sample: ownStyleName(row) }} />;
                return (
                  <OwnStyleTile title={ownStyleName(row)} aspect="16 / 9" onClick={() => put(ownTextStyle(row))} onEdit={() => styles.edit(row)}>
                    {() => look}
                  </OwnStyleTile>
                );
              }}
            </For>
          </Show>
          <For each={shown()}>
            {(style) => {
              const { preset } = style;
              if (preset) {
                return (
                  <PresetTile title={style.name} aspect="16 / 9" onClick={() => put(style)}>
                    {(playing) => (
                      <>
                        <LightGround when={preset === "plain-box"} />
                        <TextPresetLook preset={preset} words={style.words ?? style.name} playing={playing} />
                      </>
                    )}
                  </PresetTile>
                );
              }
              // A still: made once, not again each time the tile is hovered.
              const look = (
                <>
                  <LightGround when={isBlack(style.look.box)} />
                  <TextStyleLook style={{ ...style.look, name: style.name, sample: style.name }} motion={style.loop ?? style.in} />
                </>
              );
              return (
                <PresetTile title={style.name} aspect="16 / 9" onClick={() => put(style)}>
                  {() => look}
                </PresetTile>
              );
            }}
          </For>
        </PresetGrid>
      </div>
      {styles.dialog()}
    </div>
  );
}
