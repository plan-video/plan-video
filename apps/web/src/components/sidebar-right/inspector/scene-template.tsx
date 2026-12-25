/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal } from "solid-js";
import { Icon } from "@/components/ui/icon";
import { PresetTile } from "@/components/ui/preset-tile";
import { useWorld } from "@plan.video/koota-solid";
import { getActiveEntity, isScene } from "@plan.video/runtime";
import { getDocumentEditor } from "@/engine/editor";
import { activeLayoutId, layoutTarget, openStreamLayout } from "@/engine/stream-layout";
import { setEmptyFormat } from "@/engine/new-scene";
import { resizeScene } from "@/engine/scene-size";

import { msg, t } from "@/lib/i18n";
import { PRESET_CATEGORIES, type LayoutPresetCategory, type LayoutPreset } from "@/lib/layout-presets";
import {
  LAYOUT_HEIGHT,
  LAYOUT_WIDTH,
  STREAM_LAYOUTS,
  slotView,
  thumbnailSlots,
  type Box,
  type CropId,
  type StreamLayout,
} from "@/lib/stream-layouts";

import type { World } from "koota";

/** Resizes the open scene, or sets what an empty project's will be. */
export function applyScenePreset(world: World, preset: LayoutPreset): void {
  const editor = getDocumentEditor(world);
  const active = getActiveEntity(world);
  if (active && isScene(active)) {
    resizeScene(world, active, preset.width, preset.height);
    editor.activate(active);
    editor.select(active);
    return;
  }
  setEmptyFormat(preset);
}

export function SceneTemplatePanel() {
  const world = useWorld();

  return (
    <>
      <div class="flex h-10 items-center gap-4 px-4" role="tablist">
        <For each={TEMPLATE_TABS}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              aria-selected={templateTab() === tab.id}
              class="text-xs font-450 transition-colors focus-ring rounded-sm"
              classList={{
                "text-foreground": templateTab() === tab.id,
                "text-muted-foreground hover:text-foreground": templateTab() !== tab.id,
              }}
              onClick={() => setTemplateTab(tab.id)}
            >
              {t(tab.label)}
            </button>
          )}
        </For>
      </div>
      <Show when={templateTab() === "layouts"}>
        <LayoutGrid />
      </Show>
      <Show when={templateTab() === "sizes"}>
        <For each={PRESET_CATEGORIES}>
          {(category) => <PresetGroup category={category} onSelect={(preset) => applyScenePreset(world, preset)} />}
        </For>
      </Show>
    </>
  );
}

type TemplateTab = "layouts" | "sizes";

const TEMPLATE_TABS: { id: TemplateTab; label: string }[] = [
  { id: "layouts", label: msg("Arrange") },
  { id: "sizes", label: msg("Size") },
];

const [templateTab, setTemplateTab] = createSignal<TemplateTab>("layouts");

export function LayoutGrid() {
  const world = useWorld();

  return (
    <div class="px-4 pb-4">
      <div class="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-x-2 gap-y-2.5">
        <For each={STREAM_LAYOUTS}>
          {(layout) => <LayoutTile layout={layout} label selected={!!layoutTarget() && activeLayoutId() === layout.id} onClick={() => openStreamLayout(world, layout.id)} />}
        </For>
      </div>
    </div>
  );
}

const PICTURE_WIDTH = 540;
const PICTURE_HEIGHT = 960;
const GAME_BAR: Box = { x: 120, y: 880, width: 300, height: 78 };

/** The part of a 540×960 still each crop shows. */
const PICTURES: Record<CropId, { src: string; part: Box; flip?: boolean }> = {
  facecam: { src: "/site/stream.webp", part: { x: 120, y: 20, width: 420, height: 278 } },
  facecam2: { src: "/site/stream-clip.webp", part: { x: 60, y: 6, width: 450, height: 292 }, flip: true },
  gameplay: { src: "/site/stream.webp", part: { x: 0, y: 345, width: 540, height: 560 } },
  ui: { src: "/site/stream.webp", part: GAME_BAR },
  hud: { src: "/site/stream.webp", part: GAME_BAR },
};

const pct = (value: number, total: number) => `${total ? (value / total) * 100 : 0}%`;

/** A layout as a finished clip, with its name under it if `label`. */
export function LayoutTile(props: { layout: StreamLayout; label?: boolean; selected: boolean; onClick: () => void }) {
  const picture = (
    <div class="@container absolute inset-0">
      <For each={thumbnailSlots(props.layout)}>
        {(slot) => {
          const { src, part, flip } = PICTURES[slot.crop];
          const view = slotView(slot, part);
          return (
            <div
              class="absolute"
              style={{
                left: pct(slot.box.x, LAYOUT_WIDTH),
                top: pct(slot.box.y, LAYOUT_HEIGHT),
                width: pct(slot.box.width, LAYOUT_WIDTH),
                height: pct(slot.box.height, LAYOUT_HEIGHT),
                "background-image": `url("${src}")`,
                "background-size": `${pct(PICTURE_WIDTH, view.width)} ${pct(PICTURE_HEIGHT, view.height)}`,
                "background-position": `${pct(view.x, PICTURE_WIDTH - view.width)} ${pct(view.y, PICTURE_HEIGHT - view.height)}`,
                "border-radius": slot.radius ? `${pct(slot.radius, slot.box.width)} / ${pct(slot.radius, slot.box.height)}` : undefined,
                transform: flip ? "scaleX(-1)" : undefined,
                filter: slot.blur ? `blur(${(slot.blur / LAYOUT_WIDTH) * 100}cqw) brightness(0.55)` : undefined,
              }}
            />
          );
        }}
      </For>
    </div>
  );

  return (
    <PresetTile label={props.label ? t(props.layout.label) : undefined} title={t(props.layout.label)} aspect={`${LAYOUT_WIDTH} / ${LAYOUT_HEIGHT}`} selected={props.selected} onClick={() => props.onClick()}>
      {() => picture}
    </PresetTile>
  );
}

type PresetGroupProps = {
  category: LayoutPresetCategory;
  onSelect: (preset: LayoutPreset) => void;
};

function PresetGroup(props: PresetGroupProps) {
  const [open, setOpen] = createSignal(true);

  return (
    <div class="flex flex-col w-full">
      <button
        class="flex items-center text-muted-foreground h-8 w-full px-4 hover:bg-muted/50 transition-transform"
        onClick={() => setOpen(!open())}
      >
        <div classList={{ "-rotate-90": !open() }} class="flex items-center justify-center size-4 overflow-clip">
          <Icon name="chevron-down" class="min-h-6 min-w-6" />
        </div>
        <div class="flex items-center justify-center size-4 overflow-clip ml-0.5">
          <Icon name={props.category.icon} class="min-h-6 min-w-6" />
        </div>
        <span class="text-xs truncate ml-1.5">
          {t(props.category.label)}
        </span>
      </button>
      <Show when={open()}>
        <For each={props.category.items}>
          {(preset) => (
            <button
              class="flex items-center gap-1 h-8 w-full pl-2 pr-4 hover:bg-muted/50"
              onClick={() => props.onSelect(preset)}
            >
              <div class="size-6 shrink-0" />
              <span class="flex-1 text-[11px] text-muted-foreground truncate text-left">
                {t(preset.label)}
              </span>
              <span class="text-[11px] text-muted-foreground/55 shrink-0">
                {preset.width}&times;{preset.height}
              </span>
            </button>
          )}
        </For>
      </Show>
    </div>
  );
}
