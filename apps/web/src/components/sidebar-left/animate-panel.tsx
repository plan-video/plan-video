/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";
import { isAdjustmentLayer, isAudio, isScene } from "@plan.video/runtime";

import { AnimationsSettings } from "@/components/sidebar-right/inspector/animations";
import { useSelection } from "@/engine/hooks";
import { t } from "@/lib/i18n";

import { CameraMoves } from "./effects-panel";

export function AnimatePanel() {
  const { nodes } = useSelection();
  const animated = () => nodes().length > 0 && nodes().every((entity) => entity.isAlive() && !isScene(entity) && !isAudio(entity) && !isAdjustmentLayer(entity));

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto text-sm text-foreground">
      <CameraMoves />
      <Show
        when={animated() && nodes()[0]}
        keyed
        fallback={<p class="border-t border-border px-6 py-5 text-center text-xs text-balance text-muted-foreground">{t("Select a text, picture or clip to choose how it comes in and goes out.")}</p>}
      >
        <AnimationsSettings selection={nodes()} />
      </Show>
    </div>
  );
}
