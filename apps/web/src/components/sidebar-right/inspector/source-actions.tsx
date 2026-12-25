/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { RemoveBackgroundDialog } from "@/components/genai/remove-background-dialog";
import { useMediaSelection } from "@/components/genai/selection";
import { useTransforms } from "@/components/genai/use-transforms";
import { Button } from "@/components/ui/button";
import { PanelSection } from "@/components/ui/panel-section";
import { getDocumentEditor } from "@/engine/editor";
import { useDerived, useSelection } from "@/engine/hooks";
import { undoEdit } from "@/engine/input/shortcuts";
import { fitSceneToClip, sceneFitFor } from "@/engine/scene-size";
import { canAdjustFraming, openStreamLayout } from "@/engine/stream-layout";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

export function useSourceActions() {
  const world = useWorld();
  const { nodes } = useSelection();
  const { imageNodes } = useMediaSelection();
  const isImage = createMemo(() => imageNodes().length > 0);
  const canFit = useDerived(() => {
    const selected = nodes();
    return selected.length === 1 && !!sceneFitFor(world, selected[0]!);
  });
  return { imageNodes, isImage, canFit, any: () => isImage() || canFit() };
}

/** Opens the facecam and gameplay boxes of the selected video, or of the one in the selected scene or group. */
export function FramingSettings(props: { selection: Entity[] }) {
  const world = useWorld();
  const canFrame = useDerived(() => props.selection.length === 1 && canAdjustFraming(world, props.selection[0]!));

  return (
    <Show when={canFrame()}>
      <PanelSection title={t("Framing")}>
        <Button variant="secondary" class="w-full" onClick={() => openStreamLayout(world)}>
          {t("Adjust framing")}
        </Button>
      </PanelSection>
    </Show>
  );
}

/** What can be done to the selected picture or video itself. */
export function SourceActions(props: { actions: ReturnType<typeof useSourceActions> }) {
  const world = useWorld();
  const { nodes } = useSelection();
  const { isOn, toggle } = useTransforms();
  const [cutoutFor, setCutoutFor] = createSignal<Entity | null>(null);

  const fitScene = () => {
    const clip = nodes()[0];
    const fit = clip ? fitSceneToClip(world, clip) : null;
    if (!fit) return;
    // The scene, not the clip, so the size shown is the scene's, before and after an undo.
    getDocumentEditor(world).select(fit.scene);
    toast(t("Frame resized to {width} × {height}", { width: fit.width, height: fit.height }), {
      action: { label: t("Undo"), onClick: () => undoEdit(world) },
    });
  };

  const removeBackground = () => {
    const images = props.actions.imageNodes();
    if (images.length === 1 && !isOn("removeBackground")) setCutoutFor(images[0]!);
    else toggle("removeBackground");
  };

  return (
    <>
      <Show when={props.actions.isImage()}>
        <Button variant="secondary" class="w-full" onClick={removeBackground}>
          {isOn("removeBackground") ? t("Restore background") : t("Remove background")}
        </Button>
      </Show>
      <Show when={props.actions.canFit()}>
        <Button variant="secondary" class="w-full" onClick={fitScene}>
          {t("Fit frame to video")}
        </Button>
      </Show>
      <Show when={cutoutFor()} keyed>
        {(entity) => <RemoveBackgroundDialog entity={entity} onClose={() => setCutoutFor(null)} />}
      </Show>
    </>
  );
}
