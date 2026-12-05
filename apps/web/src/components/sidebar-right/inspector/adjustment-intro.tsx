/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";

import { setSidebarTab } from "@/agent-chat";
import { Button } from "@/components/ui/button";
import { PanelSection } from "@/components/ui/panel-section";
import { selectedHost } from "@/engine/effects";
import { useDerived } from "@/engine/hooks";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

export function AdjustmentIntro(props: { selection: Entity[] }) {
  const world = useWorld();
  const layer = useDerived(() => (props.selection.length === 1 && selectedHost(world) === props.selection[0] ? props.selection[0] : null));

  return (
    <Show when={layer()}>
      <PanelSection title={t("Adjustment layer")}>
        <p class="text-xs text-muted-foreground">
          {t("Changes every clip under it, for as long as it lasts. Drag it up or down to choose which.")}
        </p>
        <Button variant="secondary" class="w-full" onClick={() => setSidebarTab("effects")}>
          {t("Browse effects")}
        </Button>
      </PanelSection>
    </Show>
  );
}
