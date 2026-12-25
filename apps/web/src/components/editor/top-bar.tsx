/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useLocation, useNavigate } from "@solidjs/router";
import AudioLinesIcon from "lucide-solid/icons/audio-lines";
import CaptionsIcon from "lucide-solid/icons/captions";
import ChevronRightIcon from "lucide-solid/icons/chevron-right";
import FilmIcon from "lucide-solid/icons/film";
import SparklesIcon from "lucide-solid/icons/sparkles";
import { useWorld } from "@plan.video/koota-solid";
import { For, type Component } from "solid-js";
import { Dynamic } from "solid-js/web";

import { setSidebarTab, sidebarTab } from "@/agent-chat";
import { ProjectNameInput } from "@/components/sidebar-left";
import { ProjectMenu } from "@/components/sidebar-left/project-menu";
import { useLayout } from "@/context/layout";
import { cropsBeside, keepStreamLayout, layoutTarget } from "@/engine/stream-layout";
import { appRoute, type ProjectRouteState } from "@/hooks/use-project-route";
import { t } from "@/lib/i18n";

import { EDITOR_MODES, modeOf, type EditorMode } from "./editor-view";
import { ExportButton } from "./export-button";
import { SchedulePostButton } from "./schedule-post-button";
import { EditorSearchField } from "./search/editor-search";

export const TOP_BAR_HEIGHT = 44;

const MODE_ICONS: Record<EditorMode, Component<{ class?: string; "aria-hidden"?: "true" }>> = {
  media: FilmIcon,
  text: CaptionsIcon,
  effects: SparklesIcon,
  audio: AudioLinesIcon,
};

/** Each mode opens on the tab it was left on. */
const lastTab: Partial<Record<EditorMode, ReturnType<typeof sidebarTab>>> = {};

export function TopBar() {
  const layout = useLayout();
  const world = useWorld();
  const mode = () => modeOf(sidebarTab());
  // The layout's boxes can cover the panel these open.
  const shown = () => (layoutTarget() && cropsBeside() ? null : mode());

  const openMode = (next: EditorMode) => {
    layout.showSection("assets");
    keepStreamLayout(world);
    if (next === mode()) return;
    lastTab[mode()] = sidebarTab();
    setSidebarTab(next === "media" ? "assets" : lastTab[next] ?? EDITOR_MODES.find((entry) => entry.id === next)!.tabs[0]!);
  };

  return (
    <header
      class="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-2"
      style={{ height: `${TOP_BAR_HEIGHT}px` }}
    >
      <div class="flex min-w-0 items-center gap-0.5">
        <ProjectMenu compact />
        <Whereabouts />
        <ChevronRightIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <ProjectNameInput class="ml-0 h-7 max-w-64 min-w-0 rounded-md px-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent focus:bg-input" />
      </div>
      <div class="flex items-center gap-2 max-lg:gap-0" role="tablist" aria-label={t("Tools")} data-tour="modes">
        <For each={EDITOR_MODES}>
          {(entry) => (
            <button
              type="button"
              role="tab"
              aria-selected={shown() === entry.id}
              class="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap outline-none transition-colors focus-ring max-lg:px-2"
              classList={{
                "text-foreground": shown() === entry.id,
                "text-muted-foreground hover:text-foreground": shown() !== entry.id,
              }}
              onClick={() => openMode(entry.id)}
            >
              <Dynamic component={MODE_ICONS[entry.id]} class="size-3.5 shrink-0 max-lg:hidden" aria-hidden="true" />
              {t(entry.label)}
            </button>
          )}
        </For>
      </div>
      <div class="flex min-w-0 items-center justify-end gap-1">
        <EditorSearchField />
        <div class="ml-2 flex shrink-0 items-center gap-1.5">
          <ExportButton />
          <SchedulePostButton />
        </div>
      </div>
    </header>
  );
}

/** Where the video is kept, and the way back there. */
function Whereabouts() {
  const navigate = useNavigate();
  const location = useLocation<ProjectRouteState>();
  const from = () => location.state?.returnTo;
  const clip = () => !!from()?.includes("dashboard=clips");

  return (
    <button
      type="button"
      class="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring"
      onClick={() => navigate(clip() ? from()! : appRoute("projects"))}
    >
      {clip() ? "Clip Studio" : t("Projects")}
    </button>
  );
}
