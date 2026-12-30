/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, Playback, setPlayhead, togglePlayback } from "@plan.video/runtime";

import { VolumeRow } from "@/components/clips/inspector-parts";
import { OpeningTile } from "@/components/editor/shot-tile";
import { FieldGroup } from "@/components/publish/controls";
import { sceneOf, setShare, shareOf } from "@/engine/clip-sound";
import { HOOK_CAMERAS, hasFootage, putHookCamera, sceneHookCamera, tryHookCamera, type HookCamera } from "@/engine/hook-camera";
import { useDerived, useSettled, useTryOut } from "@/engine/hooks";
import { openingSoundLayers } from "@/engine/opening-files";
import { useOwnShots } from "@/engine/own-shots";
import { endTryOut, playTryOut } from "@/engine/try-out";
import { t } from "@/lib/i18n";

let putting = false;

export function useHookCamera() {
  const world = useWorld();
  return async (camera: HookCamera | null) => {
    if (putting) return;
    endTryOut(world);
    if (camera && !hasFootage(world)) return void toast(t("Add a clip first."));
    putting = true;
    try {
      const layer = await putHookCamera(world, camera);
      const scene = sceneOf(world);
      if (!layer || !scene) return;
      const start = camera?.opening?.rewind ? 0 : (layer.get(Computed)?.start ?? 0) - (scene.get(Computed)?.origin ?? 0);
      setPlayhead(world, scene, start);
      if (!scene.get(Playback)?.playing) togglePlayback(world, scene);
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: camera ? t(camera.label) : "" }), { description: (error as Error).message });
    } finally {
      putting = false;
    }
  };
}

/** How the video opens. Pointing at one shows it on the video; picking one plays it with its sounds. */
export function HookCameraField() {
  const world = useWorld();
  const put = useHookCamera();
  const shots = useOwnShots();
  const worn = useSettled(() => sceneHookCamera(world)?.id ?? null);
  // One volume for them all, as an opening plays its sounds equally loud.
  const volume = useDerived(() => {
    const [sound] = openingSoundLayers(world);
    return sound ? shareOf(sound) : null;
  });
  const [busy, setBusy] = createSignal<string | null>(null);

  const point = useTryOut<HookCamera>((camera) => {
    if (busy() || !hasFootage(world)) return null;
    return playTryOut(world, () => {
      const span = tryHookCamera(world, camera)?.get(Computed);
      const origin = sceneOf(world)?.get(Computed)?.origin ?? 0;
      return span ? { start: span.start - origin, end: span.end - origin } : null;
    });
  });

  const pick = async (camera: HookCamera) => {
    if (busy()) return;
    setBusy(camera.id);
    await put(camera).finally(() => setBusy(null));
  };

  return (
    <FieldGroup
      label={t("Opening")}
      class="@container"
      trailing={
        <Show when={worn()}>
          <button type="button" class="rounded-sm text-xs text-muted-foreground transition-colors hover:text-foreground focus-ring" onClick={() => void put(null)}>
            {t("Remove")}
          </button>
        </Show>
      }
    >
      <div class="grid grid-cols-3 gap-1.5 @[420px]:grid-cols-5" aria-busy={busy() !== null}>
        <For each={HOOK_CAMERAS}>
          {(camera) => <OpeningTile camera={camera} shots={shots()} selected={(busy() ?? worn()) === camera.id} onPoint={(on) => point(camera, on)} onClick={() => void pick(camera)} />}
        </For>
      </div>
      <Show when={volume() !== null}>
        <VolumeRow
          label={t("Volume")}
          value={volume() ?? 0}
          muted={t("Muted")}
          onChange={(share) => {
            for (const sound of openingSoundLayers(world)) setShare(world, sound, share);
          }}
        />
      </Show>
    </FieldGroup>
  );
}
