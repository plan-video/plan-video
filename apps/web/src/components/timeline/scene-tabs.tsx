/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Name, getActiveEntity, getSceneAncestor, isScene } from "@plan.video/runtime";
import { For } from "solid-js";

import { useDerived, useEditor } from "@/engine/hooks";
import { projectScenes } from "@/engine/scene-list";
import { SCENE_TABS_HEIGHT } from "@/engine/timeline";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

const same = (a: Entity[], b: Entity[]) => a.length === b.length && a.every((entity, index) => entity === b[index]);

/** The project's scenes, each with a timeline of its own. */
export function useScenes() {
  const world = useWorld();
  return useDerived(() => projectScenes(world), same);
}

/** Shown once there's more than one scene to choose between. */
export function SceneTabs() {
  const world = useWorld();
  const editor = useEditor();
  const scenes = useScenes();
  const active = useDerived(() => {
    const entity = getActiveEntity(world);
    return entity && (isScene(entity) ? entity : getSceneAncestor(entity));
  });

  const open = (scene: Entity) => {
    editor.clearSelection();
    editor.activate(scene);
  };

  return (
    <div class="flex shrink-0 items-end gap-0.5 overflow-x-auto px-1.5 [scrollbar-width:none]" style={{ height: `${SCENE_TABS_HEIGHT}px` }} role="tablist" aria-label={t("Scenes")}>
      <For each={scenes()}>{(scene) => <SceneTab scene={scene} active={active() === scene} onOpen={() => open(scene)} />}</For>
    </div>
  );
}

function SceneTab(props: { scene: Entity; active: boolean; onOpen(): void }) {
  const name = useTrait(() => props.scene, Name);

  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.active}
      class="h-6 max-w-44 min-w-0 shrink-0 truncate rounded-md px-2 text-xs font-medium outline-none transition-colors focus-ring"
      classList={{
        "bg-secondary text-foreground": props.active,
        "text-muted-foreground hover:text-foreground": !props.active,
      }}
      onClick={props.onOpen}
    >
      {name()?.value || t("Scene")}
    </button>
  );
}
