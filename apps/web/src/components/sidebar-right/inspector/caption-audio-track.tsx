/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Index, Show, createResource } from "solid-js";
import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Caption, getSceneAncestor, unpackTracks } from "@plan.video/runtime";
import { PanelSection } from "@/components/ui/panel-section";
import { useEditor } from "@/engine/hooks";
import { rememberCaptionTracks, toggledTracks } from "@/lib/caption-track";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { sceneAudioTracks } from "@/lib/scene-audio";

import type { Entity } from "koota";

type CaptionAudioTrackProps = {
  selection: Entity[];
};

/** Recordings with several audio tracks (OBS's mic on a track of its own) pick the ones the captions listen to. */
export function CaptionAudioTrack(props: CaptionAudioTrackProps) {
  const world = useWorld();
  const editor = useEditor();
  const entity = () => props.selection[0]!;
  const caption = useTrait(entity, Caption);

  const [tracks] = createResource(entity, (current) => {
    const scene = getSceneAncestor(current);
    return scene ? sceneAudioTracks(world, scene) : [];
  });
  // Read before it's there, a resource blanks the whole editor: its nearest Suspense is around it.
  const found = () => (tracks.state === "ready" || tracks.state === "refreshing" ? tracks.latest : []);

  const chosen = () => {
    const tracks = unpackTracks(caption()?.audioTracks ?? "");
    return tracks.length ? tracks : [1];
  };
  const toggle = (track: number) => {
    const next = toggledTracks(chosen(), track).sort((a, b) => a - b);
    if (next.join() === chosen().join()) return;
    rememberCaptionTracks(next);
    // Track 1 alone is the main one, written as no choice at all, so it keeps the transcript it had.
    editor.editProperty(entity(), "audioTrack", next.length > 1 ? next : next[0] === 1 ? false : next[0]);
  };

  return (
    <Show when={found().length > 1}>
      <PanelSection title={t("Audio tracks")}>
        <div class="grid grid-cols-3 gap-1.5" role="group" aria-label={t("Audio tracks")}>
          <Index each={found()}>
            {(name, index) => (
              <button
                type="button"
                aria-pressed={chosen().includes(index + 1)}
                title={name() ?? undefined}
                class={cx(
                  "h-8 truncate rounded-md px-2 text-xs transition-colors focus-ring",
                  chosen().includes(index + 1)
                    ? "bg-foreground/16 text-foreground"
                    : "bg-accent text-muted-foreground hover:bg-secondary-hover hover:text-foreground",
                )}
                onClick={() => toggle(index + 1)}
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
