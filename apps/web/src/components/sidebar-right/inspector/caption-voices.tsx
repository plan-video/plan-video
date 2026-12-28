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
  const entity = () => props.selection[0]!;
  const captions = useCaptionTranscript(entity);
  const voices = useCaptionVoices(entity, captions);

  return (
    <Show when={captions.loaded() && voices.voices().length > 1}>
      <PanelSection title={t("Voices")}>
        <VoiceList voices={voices} />
      </PanelSection>
    </Show>
  );
}

// Renamed in one panel, a voice is renamed in the other: the asset is changed in place, which nothing sees.
const [renames, setRenames] = createSignal(0);

export function useCaptionVoices(entity: () => Entity, { asset, transcript, commit }: ReturnType<typeof useCaptionTranscript>) {
  const world = useWorld();
  const library = useLibrary();

  // The asset is changed in place, also from the other panel that lists voices, so its words aside are read again with each edit.
  const [aside, setAside] = createSignal<TranscriptWord[]>([]);
  createEffect(() => {
    transcript();
    const current = asset();
    setAside(current?.type === "TRANSCRIPT" ? current.aside ?? [] : []);
  });

  const voices = createMemo(() => listVoices(transcript() ?? [], aside()));
  // Heard on several tracks, a voice is named by its track: "Mic · Voice 1".
  const [trackNames] = createResource(
    () => voices().some((voice) => voiceTrack(voice.speaker) !== undefined) && getSceneAncestor(entity()),
    (scene) => sceneAudioTracks(world, scene),
  );
  // Read before it's there, a resource blanks the whole editor: its nearest Suspense is around it.
  const trackName = (track: number) => (trackNames.state === "ready" || trackNames.state === "refreshing" ? trackNames.latest[track - 1] : undefined);
  const names = createMemo(() => {
    renames();
    const current = asset();
    return { ...(current?.type === "TRANSCRIPT" ? current.voiceNames : undefined) };
  });
  /** Without a name, they go by their numbers again. */
  const rename = (renamed: Voice[], name: string) => {
    const file = asset();
    const lib = library();
    if (file?.type !== "TRANSCRIPT" || !lib) return;
    const wanted = name.trim().replace(/\s+/g, " ").slice(0, 40);
    const next = { ...names() };
    for (const { speaker } of renamed) {
      if (wanted) next[speaker] = wanted;
      else delete next[speaker];
    }
    lib.update(file, { voiceNames: next });
    setRenames((count) => count + 1);
  };
  const voiceName = (voice: Voice, number: number) => {
    const own = names()[voice.speaker];
    if (own) return own;
    const track = voiceTrack(voice.speaker);
    const name = t("Voice {number}", { number });
    return track === undefined ? name : `${trackName(track) ?? t("Track {number}", { number: track })} · ${name}`;
  };
  /** Where there's little room: the track says enough when one voice talks on it, and the number when several do. */
  const shortName = (voice: Voice, number: number) => {
    const own = names()[voice.speaker];
    if (own) return own;
    const track = voiceTrack(voice.speaker);
    const alone = track !== undefined && voices().filter((other) => !other.off && voiceTrack(other.speaker) === track).length === 1;
    return alone ? trackName(track) ?? t("Track {number}", { number: track }) : t("Voice {number}", { number });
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

  return { voices, voiceName, shortName, rename, picked, pick, turn };
}

export function VoiceList(props: { voices: ReturnType<typeof useCaptionVoices> }) {
  return (
    <div class="flex flex-col gap-1">
      <For each={props.voices.voices()}>
        {(voice, index) => (
          <div class="flex items-center gap-2 rounded-md" classList={{ "bg-accent": props.voices.picked(voice) }}>
            <button
              type="button"
              class="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left focus-ring"
              classList={{ "hover:bg-accent": !voice.off, "cursor-default": voice.off }}
              title={voice.off ? undefined : t("Select this voice's words")}
              onClick={() => props.voices.pick(voice)}
            >
              <span class="text-xs" classList={{ "text-foreground": !voice.off, "text-muted-foreground": voice.off }}>
                {props.voices.voiceName(voice, index() + 1)}
                <span class="text-muted-foreground"> · {t("{count, plural, one {# word} other {# words}}", { count: voice.words })}</span>
              </span>
              <span class="w-full truncate text-xxs text-muted-foreground" classList={{ "opacity-60": voice.off }}>
                {voice.opening}
              </span>
            </button>
            <Switch checked={!voice.off} onChange={(on) => props.voices.turn(voice, on)} class="flex shrink-0 items-center pr-2">
              <SwitchInput aria-label={t("Show captions for {voice}", { voice: props.voices.voiceName(voice, index() + 1) })} />
              <SwitchControl variant="compact">
                <SwitchThumb variant="compact" />
              </SwitchControl>
            </Switch>
          </div>
        )}
      </For>
    </div>
  );
}
