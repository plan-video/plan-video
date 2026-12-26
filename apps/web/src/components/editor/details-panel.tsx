/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Match, Show, Switch, createEffect, createMemo, on, onCleanup } from "solid-js";

import { sidebarTab } from "@/agent-chat";
import { Assets } from "@/components/sidebar-left/assets";
import { Inspector } from "@/components/sidebar-right";
import { useAssetSelection, useSelection } from "@/engine/hooks";
import { cropsBeside, layoutTarget } from "@/engine/stream-layout";
import { RULER_HEIGHT } from "@/engine/timeline";
import { captionWordSelection } from "@/engine/timeline/caption-word-selection";
import { msg } from "@/lib/i18n";
import { playTabEnter } from "@/lib/motion";

import { detailsTab, modeOf, showDetails, type DetailsTab } from "./editor-view";
import { Library } from "./library";
import { PanelTabs } from "./panel-tabs";

const TABS: { id: DetailsTab; label: string }[] = [
  { id: "properties", label: msg("Properties") },
  { id: "library", label: msg("Library") },
];
const MEDIA_TABS: typeof TABS = [{ id: "files", label: msg("Files") }, ...TABS];

/** The selected layer's settings, what can be added to the video, and in Media the project's files. */
export function DetailsPanel() {
  const { nodes, keyframes } = useSelection();
  const { id: assetId } = useAssetSelection();
  let panel!: HTMLDivElement;
  let body!: HTMLDivElement;
  let pressedHere = false;
  /** Layers that were clicked in without opening Properties. */
  let waiting = "";
  const layers = () => [...nodes(), ...keyframes()].join();
  const inMedia = () => modeOf(sidebarTab()) === "media";
  const open = () => (detailsTab() === "files" && !inMedia() ? "library" : detailsTab());
  const place = (tab: DetailsTab) => MEDIA_TABS.findIndex((entry) => entry.id === tab);
  createEffect(on(open, (tab, before) => before && playTabEnter(body, place(tab) - place(before))));
  const filesOpened = createMemo<boolean>((was) => was || open() === "files", false);

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as Element;
    pressedHere = panel.contains(target) || (inMedia() && !!target.closest("[data-tour=sidebar]"));
  };
  const onDrop = (event: DragEvent) => {
    const target = event.target as Element;
    pressedHere = panel.contains(target) || !!target.closest?.("[data-line]");
  };
  // Pressing one of those layers doesn't change the selection, but does ask for its settings.
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element;
    const onLayer = target.id === "timeline-canvas" ? event.offsetY > RULER_HEIGHT : !!target.closest("[data-tour=canvas]");
    if (waiting && waiting === layers() && onLayer) showDetails("properties");
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("click", onClick);
  document.addEventListener("drop", onDrop, true);
  onCleanup(() => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("click", onClick);
    document.removeEventListener("drop", onDrop, true);
  });

  // Something clicked in from here or from Media is selected too, but the person is likely picking the next one.
  createEffect(
    on([layers, captionWordSelection, assetId], ([picked, words, asset]) => {
      waiting = pressedHere ? picked : "";
      if (pressedHere) return;
      if (picked || words || (asset && open() !== "files")) showDetails("properties");
      else if (!asset && inMedia() && open() === "properties") {
        // An edit such as a cut lets go of its layer for a moment, and picks the new one before the next frame.
        const frame = requestAnimationFrame(() => showDetails("files"));
        onCleanup(() => cancelAnimationFrame(frame));
      }
    }, { defer: true }),
  );
  createEffect(() => layoutTarget() && !cropsBeside() && showDetails("properties"));

  return (
    <div
      ref={panel}
      class="flex size-full flex-col"
      data-tour="library"
      // Solid also sends this for the panel's menus and dialogs, which are drawn outside it.
      onPointerDown={() => (pressedHere = true)}
    >
      <PanelTabs tabs={inMedia() ? MEDIA_TABS : TABS} value={open()} onChange={showDetails} />
      <div ref={body} class="flex min-h-0 flex-1 flex-col">
        {/* Stays once it's been opened, so its folder and place in the list are still there on coming back. */}
        <Show when={filesOpened()}>
          <div classList={{ contents: open() === "files", hidden: open() !== "files" }}>
            <Assets />
          </div>
        </Show>
        <Switch>
          <Match when={open() === "properties"}>
            <Inspector />
          </Match>
          <Match when={open() === "library"}>
            <Library />
          </Match>
        </Switch>
      </div>
    </div>
  );
}
