/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createResource, createSignal } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import { Computed, FrameRate, getSceneAncestor, setPlayhead, store } from "@plan.video/runtime";
import { PanelSection } from "@/components/ui/panel-section";
import { Switch, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { useLibrary } from "@/engine/library";
import { bringVoiceBack, listVoices, setVoicesAside, type Voice } from "@/lib/caption-voices";
import { listWords } from "@/lib/caption-edit";
import { captionWordSelection, clearCaptionWordSelection, setCaptionWordSelection } from "@/engine/timeline/caption-word-selection";
import { t } from "@/lib/i18n";
import { sceneAudioTracks } from "@/lib/scene-audio";
import { voiceTrack } from "@/lib/track-words";
import { useCaptionTranscript } from "./use-caption-transcript";

import type { TranscriptWord } from "@plan.video/assets";
import type { Entity } from "koota";

type CaptionVoicesProps = {
  selection: Entity[];
};

/** Game sound and teammates are heard as voices of their own. One switched off keeps its words aside, out of the captions. */
export function CaptionVoices(props: CaptionVoicesProps) {
  const world = useWorld();
  const library = useLibrary();
  const entity = () => props.selection[0]!;
  const { asset, transcript, loaded, commit } = useCaptionTranscript(entity);

  // The asset is changed in place, so its words aside are followed here.
  const [aside, setAside] = createSignal<TranscriptWord[]>([]);
  createEffect(() => {
    const current = asset();
    setAside(current?.type === "TRANSCRIPT" ? current.aside ?? [] : []);
  });

  const voices = createMemo(() => listVoices(transcript() ?? [], aside()));
  // Heard on several tracks, a voice is named by its track: "Mic · Voice 1".
  const [trackNames] = createResource(
    () => voices().some((voice) => voiceTrack(voice.speaker) !== undefined) && getSceneAncestor(entity()),
    (scene) => sceneAudioTracks(world, scene),
  );
  const voiceName = (voice: Voice, number: number) => {
    const track = voiceTrack(voice.speaker);
    const name = t("Voice {number}", { number });
    return track === undefined ? name : `${trackNames()?.[track - 1] ?? t("Track {number}", { number: track })} · ${name}`;
  };
  const picked = (voice: Voice) => {
    const selection = captionWordSelection();
    return !voice.off
      && selection?.entity === entity()
      && selection.indices.size === voice.positions.length
      && voice.positions.every((position) => selection.indices.has(position));
  };

  const pick = (voice: Voice) => {
    if (voice.off) return;
    setCaptionWordSelection(entity(), voice.positions);
    const first = listWords(transcript() ?? [])[voice.positions[0]!];
    const scene = getSceneAncestor(entity());
    if (!first || !scene) return;
    const fps = world.get(FrameRate)?.value ?? 30;
    const origin = store(world, Computed).origin[entity().id()] ?? 0;
    setPlayhead(world, scene, origin + first.start * fps);
  };

  const turn = (voice: Voice, on: boolean) => {
    const current = transcript();
    const file = asset();
    const lib = library();
    if (!current || !file || file.type !== "TRANSCRIPT" || !lib) return;
    clearCaptionWordSelection();
    if (on) {
      commit(bringVoiceBack(current, aside(), voice.speaker), true);
      return;
    }
    const next = setVoicesAside(current, aside(), new Set([voice.speaker]));
    lib.update(file, { aside: next.aside });
    setAside(next.aside);
    commit(next.transcript, true);
  };

  return (
    <Show when={loaded() && voices().length > 1}>
      <PanelSection title={t("Voices")}>
        <div class="flex flex-col gap-1">
          <For each={voices()}>
            {(voice, index) => (
              <div class="flex items-center gap-2 rounded-md" classList={{ "bg-accent": picked(voice) }}>
                <button
                  type="button"
                  class="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left focus-ring"
                  classList={{ "hover:bg-accent": !voice.off, "cursor-default": voice.off }}
                  title={voice.off ? undefined : t("Select this voice's words")}
                  onClick={() => pick(voice)}
                >
                  <span class="text-xs" classList={{ "text-foreground": !voice.off, "text-muted-foreground": voice.off }}>
                    {voiceName(voice, index() + 1)}
                    <span class="text-muted-foreground"> · {t("{count, plural, one {# word} other {# words}}", { count: voice.words })}</span>
                  </span>
                  <span class="w-full truncate text-xxs text-muted-foreground" classList={{ "opacity-60": voice.off }}>
                    {voice.opening}
                  </span>
                </button>
                <Switch checked={!voice.off} onChange={(on) => turn(voice, on)} class="flex shrink-0 items-center pr-2">
                  <SwitchInput aria-label={t("Show captions for {voice}", { voice: voiceName(voice, index() + 1) })} />
                  <SwitchControl variant="compact">
                    <SwitchThumb variant="compact" />
                  </SwitchControl>
                </Switch>
              </div>
            )}
          </For>
        </div>
      </PanelSection>
    </Show>
  );
}
