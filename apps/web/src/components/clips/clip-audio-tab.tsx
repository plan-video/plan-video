/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip's sound in one place: what's added to it, how loud each kind plays, and how clean the stream itself is.

import Mic from "lucide-solid/icons/mic";
import Music from "lucide-solid/icons/sixteenth-notes";
import PartyPopper from "lucide-solid/icons/party-popper";
import Speech from "lucide-solid/icons/speech";
import { For, Index, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, SwitchRow } from "@/components/publish/controls";
import { SliderRow } from "@/components/ui/slider-row";
import { clipLength, toBroadcast } from "@/lib/clip-cuts";
import { EFFECT_VOLUME, VOICEOVER_VOLUME, effectLabel, effectPlays, isSpoken, isVoiceover, type ClipSoundEffect } from "@/lib/clip-sound-effects";
import { clock, musicFade, musicSeconds, soundOf, soundTracksOf, type ClipEdit } from "@/lib/clip-studio";
import { uploadedFile } from "@/lib/clip-uploads";
import { msg, t } from "@/lib/i18n";
import { voiceOf } from "@/lib/voiceover";

import { MusicPage } from "./clip-music";
import { RecordVoice } from "./clip-record-voice";
import { SoundEffectsPage } from "./clip-sound-effects";
import { AiVoicePage } from "./clip-voiceover";
import { Section, VolumeRow } from "./inspector-parts";

type AudioProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The clip file's audio tracks, by the names they were recorded under. */
  audioTracks: (string | null)[];
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
  /** The preview is playing; a recording plays it along. */
  playing: boolean;
  onPlay(play: boolean): void;
};

type AudioPage = "home" | "music" | "effects" | "voice";
const [page, setPage] = createSignal<AudioPage>("home");

/** Opens a page of the Audio tab, as a click on its lane does. */
export const openAudioPage = setPage;
/** The clip the open page is for: another clip opens on the Audio tab's first page. */
let pageClip: string | undefined;

const percent = (share: number) => Math.round(share * 100);
const shown = (text: string) => <span class="text-xs tabular-nums text-foreground">{text}</span>;

const PAGES: { id: Exclude<AudioPage, "home">; title: string }[] = [
  { id: "music", title: msg("Music") },
  { id: "effects", title: msg("Sound effects") },
  { id: "voice", title: msg("Voiceover") },
];

export function AudioTab(props: AudioProps) {
  createEffect(() => {
    if (pageClip !== undefined && pageClip !== props.clip.id) setPage("home");
    pageClip = props.clip.id;
  });
  const opened = () => PAGES.find((entry) => entry.id === page());
  return (
    <Show when={opened()} keyed fallback={<AudioHome {...props} />}>
      {(entry) => (
        <>
          <div class="-mb-1 -ml-1 flex min-w-0 items-center gap-1">
            <button
              type="button"
              aria-label={t("Back to audio")}
              title={t("Back to audio")}
              class="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
              onClick={() => setPage("home")}
            >
              <Icon name="chevron-left" />
            </button>
            <span class="min-w-0 truncate text-[13px] font-medium text-foreground">{t(entry.title)}</span>
          </div>
          <div class="flex flex-col gap-5">
            <Switch>
              <Match when={entry.id === "music"}>
                <MusicPage clip={props.clip} update={props.update} />
              </Match>
              <Match when={entry.id === "effects"}>
                <SoundEffectsPage clip={props.clip} update={props.update} at={props.at} />
              </Match>
              <Match when={entry.id === "voice"}>
                <AiVoicePage clip={props.clip} update={props.update} at={props.at} onSeek={props.onSeek} onAdded={() => setPage("home")} />
              </Match>
            </Switch>
          </div>
        </>
      )}
    </Show>
  );
}

const addButton = "flex h-9 min-w-0 items-center gap-2 rounded-md bg-(--plane-layer-1) px-2.5 text-xs font-medium text-foreground outline-none transition-colors hover:bg-accent focus-ring disabled:opacity-60";

function AddButton(props: { icon: JSX.Element; label: string; onClick(): void }) {
  return (
    <button type="button" class={addButton} onClick={props.onClick}>
      <span class="shrink-0 text-muted-foreground">{props.icon}</span>
      <span class="truncate">{props.label}</span>
    </button>
  );
}

function AudioHome(props: AudioProps) {
  const effects = createMemo(() => (props.clip.effects ?? []).filter((effect) => !isSpoken(effect)));
  const spoken = createMemo(() => (props.clip.effects ?? []).filter(isSpoken));
  const setVolumes = (pick: (effect: ClipSoundEffect) => boolean, next: number) =>
    props.update((clip) => {
      for (const effect of clip.effects ?? []) if (pick(effect)) effect.volume = next;
    });

  return (
    <>
      <Section title={t("Add")}>
        <div class="grid grid-cols-2 gap-1.5">
          <AddButton icon={<Music class="size-4" aria-hidden="true" />} label={t("Music")} onClick={() => setPage("music")} />
          <AddButton icon={<PartyPopper class="size-4" aria-hidden="true" />} label={t("Sound effect")} onClick={() => setPage("effects")} />
          <RecordVoice clip={props.clip} update={props.update} at={props.at} playing={props.playing} onPlay={props.onPlay} class={addButton} />
          <AddButton icon={<Speech class="size-4" aria-hidden="true" />} label={t("Voiceover")} onClick={() => setPage("voice")} />
        </div>
      </Section>
      <OnThisClip {...props} />
      <Section title={t("Mix")}>
        <SliderRow
          label={t("Original audio")}
          value={percent(soundOf(props.clip))}
          min={0}
          max={100}
          values={shown(soundOf(props.clip) === 0 ? t("Muted") : t("{percent}%", { percent: percent(soundOf(props.clip)) }))}
          onChange={(next) =>
            props.update((clip) => {
              const share = Math.round(next) / 100;
              if (share === 1) delete clip.sound;
              else clip.sound = share;
            })
          }
        />
        <Show when={props.audioTracks.length > 1}>
          <TracksYouHear {...props} />
        </Show>
        <Show when={props.clip.music}>
          {(music) => (
            <VolumeRow
              label={t("Music")}
              value={music().volume}
              onChange={(volume) =>
                props.update((clip) => {
                  if (clip.music) clip.music = { ...clip.music, volume };
                })
              }
            />
          )}
        </Show>
        <Show when={spoken().length}>
          <VolumeRow label={t("Voices")} value={spoken()[0]?.volume ?? VOICEOVER_VOLUME} onChange={(share) => setVolumes(isSpoken, share)} />
        </Show>
        <Show when={effects().length}>
          <VolumeRow label={t("Sound effects")} value={effects()[0]?.volume ?? EFFECT_VOLUME} onChange={(share) => setVolumes((effect) => !isSpoken(effect), share)} />
        </Show>
        <SwitchRow
          label={t("Reduce noise")}
          checked={!!props.clip.reduceNoise}
          disabled={soundOf(props.clip) === 0}
          onChange={(on) =>
            props.update((clip) => {
              if (on) clip.reduceNoise = true;
              else delete clip.reduceNoise;
            })
          }
        />
        <SwitchRow
          label={t("Even out loudness")}
          checked={!!props.clip.evenLoudness}
          disabled={soundOf(props.clip) === 0}
          onChange={(on) =>
            props.update((clip) => {
              if (on) clip.evenLoudness = true;
              else delete clip.evenLoudness;
            })
          }
        />
      </Section>
    </>
  );
}

type Entry = { key: string; icon: JSX.Element; at: number; name: string; detail: string; open(): void; seek: number; remove(): void };

/** Everything added to the clip, in the order it plays. */
function OnThisClip(props: AudioProps) {
  const entries = createMemo<Entry[]>(() => {
    const clip = props.clip;
    const list: Entry[] = [];
    if (clip.music) {
      list.push({
        key: "music",
        icon: <Music class="size-3.5" aria-hidden="true" />,
        at: clip.music.at ?? 0,
        name: clip.music.name,
        detail: clock(musicSeconds(clip.music, clipLength(clip))),
        seek: toBroadcast(clip, clip.music.at ?? 0),
        open: () => setPage("music"),
        remove: () =>
          props.update((next) => {
            delete next.music;
          }),
      });
    }
    for (const effect of clip.effects ?? []) {
      const spoken = isSpoken(effect);
      list.push({
        key: effect.id,
        icon: isVoiceover(effect) ? <Speech class="size-3.5" aria-hidden="true" /> : spoken ? <Mic class="size-3.5" aria-hidden="true" /> : <PartyPopper class="size-3.5" aria-hidden="true" />,
        at: Math.max(0, effect.at - clip.start),
        seek: effect.at,
        name: isVoiceover(effect) ? effect.voice.text : spoken ? t("Your voice") : "sound" in effect ? t(effectLabel(effect)) : effectLabel(effect),
        detail: isVoiceover(effect) ? voiceOf(effect.voice.voice).name : clock(effectPlays(effect), !spoken),
        open: () => props.onSeek(effect.at),
        remove: () =>
          props.update((next) => {
            next.effects = next.effects?.filter((other) => other.id !== effect.id);
            if (!next.effects?.length) delete next.effects;
          }),
      });
    }
    return list.sort((a, b) => a.at - b.at);
  });
  const row = "flex min-w-0 items-center gap-2 rounded px-1 outline-none focus-ring";
  return (
    <Show when={entries().length}>
      <Section title={t("On this clip")}>
        <ul class="flex flex-col gap-1">
          <For each={entries()}>
            {(entry) => (
              <li class="flex h-8 items-center gap-1 rounded-md bg-(--plane-layer-1) pr-1 pl-1.5 text-xs">
                <span class="grid size-5 shrink-0 place-items-center text-muted-foreground">{entry.icon}</span>
                <button
                  type="button"
                  class={`${row} h-6 shrink-0 tabular-nums text-muted-foreground hover:text-foreground`}
                  title={t("Go to it")}
                  onClick={() => props.onSeek(entry.seek)}
                >
                  {clock(entry.at, true)}
                </button>
                <button type="button" class={`${row} h-6 flex-1 text-left text-foreground hover:underline`} title={entry.name} onClick={entry.open}>
                  <span class="truncate">{entry.name}</span>
                </button>
                <span class="shrink-0 tabular-nums text-muted-foreground">{entry.detail}</span>
                <button
                  type="button"
                  class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                  aria-label={t("Remove")}
                  title={t("Remove")}
                  onClick={entry.remove}
                >
                  <Icon name="trash" class="size-3.5" />
                </button>
              </li>
            )}
          </For>
        </ul>
      </Section>
    </Show>
  );
}

function TracksYouHear(props: AudioProps) {
  return (
    <FieldGroup label={t("Tracks you hear")}>
      <div class="grid gap-1.5" style={{ "grid-template-columns": `repeat(${props.audioTracks.length}, minmax(0, 1fr))` }} role="group" aria-label={t("Tracks you hear")}>
        <Index each={props.audioTracks}>
          {(name, index) => {
            const on = () => soundTracksOf(props.clip).includes(index + 1);
            return (
              <button
                type="button"
                aria-pressed={on()}
                class="h-7 truncate rounded-md px-1 text-xs font-medium outline-none transition-colors focus-ring"
                classList={{ "bg-primary text-primary-foreground": on(), "bg-(--plane-layer-1) text-muted-foreground hover:text-foreground": !on() }}
                title={on() && soundTracksOf(props.clip).length === 1 ? t("One track stays on. Turn the volume down to mute the clip.") : undefined}
                onClick={() =>
                  props.update((clip) => {
                    const now = soundTracksOf(clip);
                    const next = on() ? now.filter((track) => track !== index + 1) : [...now, index + 1].sort((a, b) => a - b);
                    if (!next.length) return;
                    if (next.length === 1 && next[0] === 1) delete clip.soundTracks;
                    else clip.soundTracks = next;
                  })
                }
              >
                {name() ?? t("Track {number}", { number: index + 1 })}
              </button>
            );
          }}
        </Index>
      </div>
    </FieldGroup>
  );
}

/** Plays the clip's music with the preview, from where the playhead is, as loud as the post will. */
export function useMusicPreview(props: { clip(): ClipEdit; time(): number; playing(): boolean; length(): number; speed(): number; volume(): number }) {
  const audio = new Audio();
  audio.preload = "auto";
  const [src, setSrc] = createSignal<string | null>(null);

  createEffect(
    on(
      createMemo(() => props.clip().music?.file),
      (id) => {
        setSrc(null);
        if (!id) return;
        let gone = false;
        let url: string | null = null;
        onCleanup(() => {
          gone = true;
          if (url) URL.revokeObjectURL(url);
        });
        void uploadedFile(id)
          .then((file) => {
            if (gone) return;
            url = URL.createObjectURL(file);
            audio.src = url;
            setSrc(url);
          })
          .catch(() => {});
      },
    ),
  );

  createEffect(() => {
    const music = props.clip().music;
    const at = props.time() - (music?.at ?? 0);
    if (!music || !src() || !props.playing() || at < 0 || at >= musicSeconds(music, props.length())) {
      if (!audio.paused) audio.pause();
      return;
    }
    audio.volume = Math.max(0, Math.min(1, music.volume * musicFade(music, at, props.length()) * props.volume()));
    audio.defaultPlaybackRate = audio.playbackRate = props.speed();
    const wanted = music.from + at;
    // The picture leads: the music only jumps when it's audibly off, as after a seek.
    if (Math.abs(audio.currentTime - wanted) > 0.2) audio.currentTime = wanted;
    if (audio.paused) void audio.play().catch(() => {});
  });

  onCleanup(() => {
    audio.pause();
    audio.removeAttribute("src");
  });
}
