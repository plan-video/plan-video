/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, Playback, setPlayhead, togglePlayback } from "@plan.video/runtime";

import { FieldGroup, Segmented } from "@/components/publish/controls";
import { sceneOf } from "@/engine/clip-sound";
import { HOOK_CAMERAS, hasFootage, sceneHookCamera, setHookCamera, type HookCamera } from "@/engine/hook-camera";
import { useDerived } from "@/engine/hooks";
import { msg, t } from "@/lib/i18n";

const CHOICES = [{ id: "none", label: msg("None") }, ...HOOK_CAMERAS];

export function useHookCamera() {
  const world = useWorld();
  return (camera: HookCamera | null) => {
    if (camera && !hasFootage(world)) return void toast(t("Add a clip first."));
    const layer = setHookCamera(world, camera);
    const scene = sceneOf(world);
    if (!layer || !scene) return;
    setPlayhead(world, scene, (layer.get(Computed)?.start ?? 0) - (scene.get(Computed)?.origin ?? 0));
    if (!scene.get(Playback)?.playing) togglePlayback(world, scene);
  };
}

/** How the picture moves behind the hook's words. Picking one plays it. */
export function HookCameraField() {
  const world = useWorld();
  const put = useHookCamera();
  const worn = useDerived(() => sceneHookCamera(world)?.id ?? "none");

  return (
    <FieldGroup label={t("Camera")}>
      <Segmented options={CHOICES} value={worn()} label={t("Camera")} onChange={(id) => put(HOOK_CAMERAS.find((camera) => camera.id === id) ?? null)} />
    </FieldGroup>
  );
}
