/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect } from "solid-js";
import { Captions, authoredElement } from "@plan.video/reconciler";
import { Caption, getEntityTree } from "@plan.video/runtime";
import { useWorld } from "@plan.video/koota-solid";
import { useAuth } from "@/context/auth";
import { useEditor } from "@/engine/hooks";
import { captionsSpent, showCaptionsOut } from "@/lib/caption-allowance";
import { nextCaptionLook } from "@/components/sidebar-left/scene-captions";
import { captionBrandStyle, loadCaptionStyles } from "@/lib/caption-brand";
import { applyCaptionLook } from "@/lib/caption-look";
import type { CaptionTemplate } from "@/lib/caption-templates";
import { chooseCaptionTracks } from "@/lib/caption-track";
import { inGuestMode } from "@/lib/guest";
import { sceneAudioTracks } from "@/lib/scene-audio";
import { newCaptionWords } from "@/components/sidebar-right/inspector/caption-types";
import { t } from "@/lib/i18n";
import { toast } from "somoto";

import type { Entity } from "koota";

export function useAutoCaptions() {
  const world = useWorld();
  const editor = useEditor();
  const auth = useAuth();

  createEffect(() => loadCaptionStyles(auth.ownerId()));

  /** A template picked in the Captions tab wins over the saved brand style. */
  const insertFresh = (scene: Entity, template: CaptionTemplate | undefined, tracks: number[]): boolean => {
    // Track 1 is written as no choice, so it shares the transcript captions made before tracks could be picked.
    const heard = tracks.length > 1 ? { audioTrack: tracks } : tracks[0]! > 1 ? { audioTrack: tracks[0] } : {};
    const [entity] = editor.insertElement(scene, () =>
      template ? (
        <Captions
          seed={Date.now()}
          {...heard}
          look={template.look}
          preset={template.preset}
          colors={template.colors}
          words={newCaptionWords(template.preset)}
        />
      ) : (
        <Captions seed={Date.now()} {...heard} look="commentary" words={newCaptionWords(undefined)} />
      ),
    );
    if (!entity) {
      toast.error(t("Could not add captions"), {
        description: t("Open a project first."),
      });
      return false;
    }
    const brand = template ? null : (nextCaptionLook(world) ?? captionBrandStyle());
    if (!brand) return true;
    // A style saved before the words setting existed would put one word at a time back.
    const words = "words" in brand.props ? undefined : newCaptionWords(brand.props.preset as string | undefined);
    applyCaptionLook(world, editor, entity, words === undefined ? brand : { ...brand, props: { ...brand.props, words } });
    return true;
  };

  const captionSceneNow = async (scene: Entity, template?: CaptionTemplate): Promise<boolean> => {
    const existing = getEntityTree(world, scene).find(
      (entity) => entity !== scene && entity.has(Caption),
    );

    // A new take: a fresh seed re-transcribes the scene, on the track it was heard on.
    if (existing && authoredElement(existing)?.props.src === undefined) {
      editor.editProperty(existing, "seed", Date.now());
      editor.select(existing);
      return true;
    }

    // Asked before anything is heard, so the hours aren't spent on the wrong track first.
    const tracks = await chooseCaptionTracks(await sceneAudioTracks(world, scene).catch(() => []));
    if (tracks === null) return false;
    // A subtitle-bound caption shows its file; auto-captions transcribe, so the element is replaced by one that does.
    if (existing?.isAlive()) editor.remove(existing);
    return insertFresh(scene, template, tracks);
  };

  let checking = false;
  /** Told before an empty caption element goes in. A failed read lets it through to the server. */
  const whenHoursLeft = async (run: () => Promise<boolean>): Promise<boolean> => {
    const userId = auth.user()?.id;
    if (!userId || inGuestMode()) return run();
    if (checking) return false;
    checking = true;
    try {
      const out = await captionsSpent(userId, auth.accessLevel()).catch(() => null);
      if (out) {
        showCaptionsOut(out);
        return false;
      }
    } finally {
      checking = false;
    }
    return run();
  };

  /** Adds captions, or takes the words again if the scene has some. False when it didn't: no hours left, or the person backed out. */
  const captionScene = (scene: Entity, template?: CaptionTemplate): Promise<boolean> =>
    whenHoursLeft(() => captionSceneNow(scene, template));

  return { captionScene };
}
