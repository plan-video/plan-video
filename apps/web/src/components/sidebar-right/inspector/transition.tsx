/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  FloatingInspector,
  FloatingInspectorContent,
  FloatingInspectorHeader,
  FloatingInspectorSeparator,
  FloatingInspectorTitle,
} from "@/components/ui/floating-inspector";
import { Icon } from "@/components/ui/icon";
import { ItemRow } from "@/components/ui/item-row";
import { PanelSection } from "@/components/ui/panel-section";
import { PresetGrid } from "@/components/ui/preset-tile";
import { useOwnShots } from "@/engine/own-shots";
import { TransitionTile } from "@/components/editor/shot-tile";
import { useTrait, useWorld } from "@plan.video/koota-solid";
import { FrameRate, framesToSeconds } from "@plan.video/runtime";
import { clipsInStep } from "@/engine/clips-in-step";
import { useSettled } from "@/engine/hooks";
import { clearTransition, requestTransitionEnd, spotAt, spotTransition, transitionEndRequest, writeTransition } from "@/engine/transitions";
import { t } from "@/lib/i18n";
import { TransitionControls } from "./transition-controls";
import { DEFAULT_TRANSITION_DURATION, TRANSITION_OPTIONS, transitionOption } from "./transition-types";

import type { TransitionOption } from "./transition-types";
import type { ClipEdge, Spot } from "@/engine/transitions";
import type { Entity } from "koota";

type TransitionSettingsProps = {
  selection: Entity[];
};

type End = {
  spot: Spot;
  type: number | undefined;
  frames: number;
};

const sameEnd = (a: End, b: End) =>
  a.spot.clip === b.spot.clip &&
  a.spot.prop === b.spot.prop &&
  a.spot.partner === b.spot.partner &&
  a.type === b.type &&
  a.frames === b.frames;

/** Apart, so the clip's pictures are only made once it's open. */
function TransitionTiles(props: { current: TransitionOption | null; onPick(option: TransitionOption): void }) {
  const shots = useOwnShots();
  return (
    <PresetGrid dense columns={3}>
      <For each={TRANSITION_OPTIONS}>
        {(option) => <TransitionTile option={option} shots={shots()} selected={props.current === option} onClick={() => props.onPick(option)} />}
      </For>
    </PresetGrid>
  );
}

// The prop is written whole every time (see `writeTransition`): the document merges a partial into the set
// transition while the file spells only what it was handed, so a partial write would leave the two disagreeing.
export function TransitionSettings(props: TransitionSettingsProps) {
  const world = useWorld();
  const entity = () => props.selection[0]!;

  let anchorRef!: HTMLDivElement;

  const [open, setOpen] = createSignal<ClipEdge | null>(null);
  const frameRate = useTrait(world, FrameRate);

  createEffect(() => {
    const request = transitionEndRequest();
    if (!request) return;
    requestTransitionEnd(null);
    if (request.clip === entity()) anchorRef?.scrollIntoView({ block: "start" });
  });

  const readEnd = (edge: ClipEdge): End => {
    const spot = spotAt(world, entity(), edge);
    const current = spotTransition(spot);
    return { spot, type: current?.type, frames: current?.duration ?? 0 };
  };
  const ends = {
    in: useSettled(() => readEnd("in"), sameEnd),
    out: useSettled(() => readEnd("out"), sameEnd),
  };

  /** With a facecam and its gameplay both selected, a cut in them is one cut. */
  const together = (spot: Spot, edge: ClipEdge): Spot[] => {
    const others = clipsInStep(world, entity()).filter((clip) => clip !== entity() && props.selection.includes(clip));
    return [spot, ...others.map((clip) => spotAt(world, clip, edge))];
  };

  const [adding, setAdding] = createSignal(false);
  const empty = () => !adding() && ends.in().type === undefined && ends.out().type === undefined;

  const openEnd = createMemo(() => {
    const edge = open();
    return edge ? ends[edge]() : null;
  });
  const option = createMemo(() => transitionOption(openEnd()?.type));
  const duration = createMemo(() => framesToSeconds(openEnd()?.frames ?? 0, frameRate()?.value ?? 30));

  const handleTypeChange = (next: TransitionOption) => {
    const end = openEnd();
    if (!end || (end.type !== undefined && next.name === option().name)) return;
    const seconds = duration();
    for (const spot of together(end.spot, open()!)) {
      if (end.type === undefined) writeTransition(world, spot, next.name, DEFAULT_TRANSITION_DURATION, {});
      else writeTransition(world, spot, next.name, seconds);
    }
  };

  const handleRemove = (edge: ClipEdge) => {
    for (const spot of together(ends[edge]().spot, edge)) clearTransition(world, spot);
    if (open() === edge) setOpen(null);
  };

  const row = (edge: ClipEdge, label: string) => {
    const end = ends[edge];
    return (
      <ItemRow
        label={label}
        value={end().type === undefined ? t("None") : t(transitionOption(end().type).label)}
        icon={<Icon name="video-transition" />}
        onClick={() => setOpen(edge)}
      >
        <Show when={end().type !== undefined}>
          <Tooltip>
            <TooltipTrigger
              as={Button}
              size="icon"
              variant="ghost"
              class="text-muted-foreground"
              onClick={() => handleRemove(edge)}
            >
              <Icon name="close-remove-small" />
            </TooltipTrigger>
            <TooltipContent>{t("Remove transition")}</TooltipContent>
          </Tooltip>
        </Show>
      </ItemRow>
    );
  };

  return (
    <>
      <PanelSection
        title={t("Transition")}
        onWanted={() => setOpen(open() ?? (ends.in().type !== undefined ? "in" : ends.out().type !== undefined ? "out" : null))}
        ref={anchorRef}
        empty={empty()}
        actions={
          <Show when={empty()}>
            <Tooltip>
              <TooltipTrigger
                as={Button}
                size="icon"
                variant="ghost"
                class="text-muted-foreground"
                onClick={() => setAdding(true)}
              >
                <Icon name="plus-add" />
              </TooltipTrigger>
              <TooltipContent>{t("Add transition")}</TooltipContent>
            </Tooltip>
          </Show>
        }
      >
        <Show when={!empty()}>
          {row("in", t("In"))}
          {row("out", t("Out"))}
        </Show>
      </PanelSection>

      <Show when={openEnd()}>
        {(end) => (
          <FloatingInspector open anchorRef={anchorRef} width={328}>
            <FloatingInspectorHeader class="items-center justify-between">
              <FloatingInspectorTitle>
                {open() === "in" ? t("In") : t("Out")}
                <Show when={end().type !== undefined}>{` · ${t(option().label)}`}</Show>
              </FloatingInspectorTitle>
              <Tooltip>
                <TooltipTrigger
                  as={Button}
                  size="icon"
                  variant="ghost"
                  class="text-muted-foreground"
                  onClick={() => setOpen(null)}
                >
                  <Icon name="close-remove" />
                </TooltipTrigger>
                <TooltipContent>{t("Close")}</TooltipContent>
              </Tooltip>
            </FloatingInspectorHeader>
            <FloatingInspectorSeparator />
            <FloatingInspectorContent class="flex flex-col gap-3 p-3">
              <div class="max-h-[352px] overflow-y-auto">
                <TransitionTiles current={end().type === undefined ? null : option()} onPick={handleTypeChange} />
              </div>
              <Show when={end().type !== undefined}>
                <TransitionControls spots={together(end().spot, open()!)} />
              </Show>
            </FloatingInspectorContent>
          </FloatingInspector>
        )}
      </Show>
    </>
  );
}
