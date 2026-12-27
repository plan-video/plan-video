/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import PlusIcon from "lucide-solid/icons/plus";
import { For, onCleanup } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";

import { stopEffects, tryEffect } from "@/components/clips/effect-sounds";
import { SoundShape } from "@/components/clips/sound-shape";
import { keptAsset } from "@/engine/generated-asset";
import { insertAsset } from "@/engine/insert-asset";
import { useLibrary } from "@/engine/library";
import { insertTarget } from "@/engine/new-scene";
import { t } from "@/lib/i18n";
import { SOUND_FX_GROUPS, soundFxFile, type SoundFx } from "@/lib/sound-fx";

export function useAddSoundEffect() {
  const world = useWorld();
  const library = useLibrary();
  let adding = false;

  return async (sound: SoundFx) => {
    const lib = library();
    if (adding) return;
    if (!lib) return void toast(t("Open a project first."));
    adding = true;
    try {
      const target = insertTarget(world);
      const asset = await keptAsset(lib, JSON.stringify({ type: "sound-effect", recording: sound.id }), async () => new File([await soundFxFile(sound.id)], `${t(sound.label)}.wav`, { type: "audio/wav" }));
      const scene = target.scene();
      if (scene) insertAsset(world, asset, { parent: scene, start: target.start });
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: t(sound.label) }), { description: (error as Error).message });
    } finally {
      adding = false;
    }
  };
}

/** One line each: press it to hear it, + to add it. */
export function SoundEffectsPanel() {
  const add = useAddSoundEffect();
  onCleanup(stopEffects);

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-xs text-foreground">
      <For each={SOUND_FX_GROUPS}>
        {(group) => (
          <section class="pb-3">
            <h3 class="px-2 pt-1 pb-1.5 text-muted-foreground">{t(group.label)}</h3>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-3 gap-y-0.5">
              <For each={group.sounds}>
                {(sound) => (
                  <div class="group flex min-w-0 items-center rounded-md transition-colors hover:bg-accent">
                    <button
                      type="button"
                      aria-label={t("Play {name}", { name: t(sound.label) })}
                      class="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md pl-2 text-left outline-none focus-ring"
                      onClick={() => tryEffect(sound.id)}
                    >
                      <span class="h-5 w-14 shrink-0 text-muted-foreground transition-colors group-hover:text-primary">
                        <SoundShape sound={sound} />
                      </span>
                      <span class="min-w-0 truncate">{t(sound.label)}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`${t("Add to timeline")}: ${t(sound.label)}`}
                      title={t("Add to timeline")}
                      class="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-secondary-pressing hover:text-foreground focus-ring"
                      onClick={() => void add(sound)}
                    >
                      <PlusIcon class="size-3.5" stroke-width={2} />
                    </button>
                  </div>
                )}
              </For>
            </div>
          </section>
        )}
      </For>
    </div>
  );
}
