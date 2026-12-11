/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Index, Show, createResource } from "solid-js";
import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Caption, getSceneAncestor } from "@plan.video/runtime";
import { PanelSection } from "@/components/ui/panel-section";
import { useEditor } from "@/engine/hooks";
import { rememberCaptionTrack } from "@/lib/caption-track";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { sceneAudioTracks } from "@/lib/scene-audio";

import type { Entity } from "koota";

type CaptionAudioTrackProps = {
  selection: Entity[];
};

/** Recordings with several audio tracks (OBS's mic on a track of its own) pick the one the captions listen to. */
export function CaptionAudioTrack(props: CaptionAudioTrackProps) {
  const world = useWorld();
  const editor = useEditor();
  const entity = () => props.selection[0]!;
  const caption = useTrait(entity, Caption);

  const [tracks] = createResource(entity, (current) => {
    const scene = getSceneAncestor(current);
    return scene ? sceneAudioTracks(world, scene) : [];
  });

  const chosen = () => Math.max(1, caption()?.audioTrack ?? 0);
  const choose = (track: number) => {
    if (track === chosen()) return;
    rememberCaptionTrack(track);
    // Track 1 is the main one, written as no choice at all, so it keeps the transcript it had.
    editor.editProperty(entity(), "audioTrack", track === 1 ? false : track);
  };

  return (
    <Show when={(tracks() ?? []).length > 1}>
      <PanelSection title={t("Audio track")}>
        <div class="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("Audio track")}>
          <Index each={tracks()}>
            {(name, index) => (
              <button
                type="button"
                role="radio"
                aria-checked={index + 1 === chosen()}
                title={name() ?? undefined}
                class={cx(
                  "h-8 truncate rounded-md px-2 text-xs transition-colors focus-ring",
                  index + 1 === chosen()
                    ? "bg-foreground/16 text-foreground"
                    : "bg-accent text-muted-foreground hover:bg-secondary-hover hover:text-foreground",
                )}
                onClick={() => choose(index + 1)}
              >
                {name() ?? t("Track {number}", { number: index + 1 })}
              </button>
            )}
          </Index>
        </div>
      </PanelSection>
    </Show>
  );
}
