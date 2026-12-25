/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { getActiveEntity, isScene } from "@plan.video/runtime";

import { TransitionPreview } from "@/components/editor/transition-preview";
import { TRANSITION_GROUPS, TRANSITION_OPTIONS, transitionOption } from "@/components/sidebar-right/inspector/transition-types";
import { PresetGrid, PresetSection, PresetTile } from "@/components/ui/preset-tile";
import { clipsInStep } from "@/engine/clips-in-step";
import { getDocumentEditor } from "@/engine/editor";
import { useDerived, useSelection, useSettled, useTryOut } from "@/engine/hooks";
import { tryTransition } from "@/engine/try-effects";
import { endTryOut } from "@/engine/try-out";
import {
  TRANSITION_DRAG_TYPE,
  applyTransition,
  applyTransitionEverywhere,
  clearTransition,
  clipAtPlayhead,
  clipSpots,
  pickedTransition,
  requestTransitionEnd,
  sceneJoins,
  setPickedTransition,
  spotTransition,
  takesTransition,
} from "@/engine/transitions";
import { t } from "@/lib/i18n";
import { AddButton } from "./extension-ui";

import type { TransitionOption } from "@/components/sidebar-right/inspector/transition-types";
import type { Spot } from "@/engine/transitions";
import type { Entity, World } from "koota";

/** On the clips given, or the one at the playhead. */
export function putTransition(world: World, nodes: Entity[], option: TransitionOption): void {
  endTryOut(world);
  setPickedTransition(option.name);
  let spots: Spot[] = clipSpots(world, nodes);
  let clips = nodes.filter(takesTransition);
  const atPlayhead = !spots.length;
  if (atPlayhead) {
    const clip = clipAtPlayhead(world);
    if (!clip) {
      toast(t("No clip here"), { description: t("Select a clip, or move the playhead over one.") });
      return;
    }
    clips = clipsInStep(world, clip);
    getDocumentEditor(world).select(clips);
    spots = clipSpots(world, clips);
  }
  applyTransition(world, spots, option.name);
  if (clips.length === 1 || atPlayhead) requestTransitionEnd({ clip: clips[0]!, edge: "out" });
}

export function TransitionsPanel() {
  const world = useWorld();
  const selection = useSelection();

  const selectedSpots = useDerived(
    () => clipSpots(world, selection.nodes()),
    (a, b) =>
      a.length === b.length &&
      a.every((spot, index) => spot.clip === b[index]!.clip && spot.prop === b[index]!.prop && spot.partner === b[index]!.partner),
  );

  const current = useSettled(() => {
    for (const spot of selectedSpots()) {
      const type = spotTransition(spot)?.type;
      if (type !== undefined) return transitionOption(type).name;
    }
    return null;
  });

  const cuts = useDerived(() => {
    const scene = getActiveEntity(world);
    return scene && isScene(scene) ? sceneJoins(world, scene).length : 0;
  });

  // With clips selected the lit tile is what they play: it never claims a transition that is not there.
  const picked = createMemo(() => (selectedSpots().length > 0 ? current() : pickedTransition()));
  const pickedLabel = createMemo(() => TRANSITION_OPTIONS.find((option) => option.name === pickedTransition())?.label ?? "");

  const { point, missed } = useTryOut<TransitionOption["name"]>((name) => tryTransition(world, name));

  const handlePick = (option: TransitionOption) => putTransition(world, selection.nodes(), option);

  const handleRemove = () => {
    for (const spot of selectedSpots()) {
      if (spotTransition(spot)) clearTransition(world, spot);
    }
  };

  return (
    <div class="relative flex min-h-0 flex-1 flex-col text-sm text-foreground">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <div class="flex flex-col gap-4 px-2 pt-1 pb-3">
          <For each={TRANSITION_GROUPS}>
            {(group) => (
              <PresetSection title={t(group.label)}>
                <PresetGrid>
                  <For each={group.options}>
                    {(option) => (
                      <PresetTile
                        label={t(option.label)}
                        selected={picked() === option.name}
                        drag={{ type: TRANSITION_DRAG_TYPE, data: option.name }}
                        still={missed() !== option.name}
                        onPoint={(on) => point(option.name, on)}
                        onClick={() => handlePick(option)}
                      >
                        {() => <TransitionPreview type={option.name} />}
                      </PresetTile>
                    )}
                  </For>
                </PresetGrid>
              </PresetSection>
            )}
          </For>
        </div>
      </div>

      <Show
        when={current() === null}
        fallback={
          <div class="shrink-0 border-t border-border p-2">
            <button
              type="button"
              class="flex h-7 w-full min-w-0 items-center justify-center rounded-md bg-secondary px-2 text-xs font-450 text-secondary-foreground transition-colors hover:bg-secondary-hover focus-ring"
              onClick={handleRemove}
            >
              <span class="min-w-0 truncate">{t("Remove transitions")}</span>
            </button>
          </div>
        }
      >
        <Show when={cuts() > 0}>
          <AddButton
            class="px-3"
            label={t("Add {name} to every cut", { name: t(pickedLabel()) })}
            onClick={() => applyTransitionEverywhere(world, pickedTransition())}
          />
        </Show>
      </Show>
    </div>
  );
}
