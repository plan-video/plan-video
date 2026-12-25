/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import { Caption, getActiveEntity, getSceneAncestor, isScene } from "@plan.video/runtime";

import { useDerived } from "@/engine/hooks";

import type { CaptionTemplate } from "@/lib/caption-templates";
import type { CaptionLook } from "@/lib/caption-brand";
import type { Entity, World } from "koota";

/** Picked before there are captions, for the next ones made; without one they get the saved style. */
export const [pickedCaptionStyle, setPickedCaptionStyle] = createSignal<CaptionTemplate | null>(null);

const [captionLook, setCaptionLook] = createSignal<{ world: World; look: CaptionLook } | null>(null);
/** From a template put on a video before it had captions, for the next ones made in it. */
export const nextCaptionLook = (world: World): CaptionLook | null => (captionLook()?.world === world ? captionLook()!.look : null);
export const setNextCaptionLook = setCaptionLook;

/** The scene on screen and its captions. */
export function useSceneCaptions() {
  const world = useWorld();
  const scene = useDerived((): Entity | null => {
    const active = getActiveEntity(world);
    if (!active) return null;
    return isScene(active) ? active : getSceneAncestor(active);
  });
  const captions = useDerived((): Entity | null => {
    const active = scene();
    if (!active) return null;
    for (const entity of world.query(Caption)) {
      if (getSceneAncestor(entity) === active) return entity;
    }
    return null;
  });
  return { scene, captions };
}
