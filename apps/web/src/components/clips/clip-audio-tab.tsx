/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip's sound: how loud the stream is, and music of the person's own under it.

import Music from "lucide-solid/icons/eighth-notes";
import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup, SwitchRow } from "@/components/publish/controls";
import { SliderRow } from "@/components/ui/slider-row";
import { readSound } from "@/lib/clip-audio";
import { clipLength } from "@/lib/clip-cuts";
import { MOST_FADE_SECONDS, MUSIC_FADES, MUSIC_VOLUME, clock, musicFade, musicSeconds, newImageId, soundOf, type ClipEdit, type ClipMusic } from "@/lib/clip-studio";
import { keepFile, uploadedFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";

import { SoundEffects } from "./clip-sound-effects";
import { Section } from "./inspector-parts";
import { SongPart } from "./song-part";

/** A long WAV is about this; anything bigger is rarely music for a short clip. */
const MOST_BYTES = 100 * 1024 * 1024;

type AudioProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
};

const percent = (share: number) => Math.round(share * 100);
const value = (text: string) => <span class="text-xs tabular-nums text-foreground">{text}</span>;

function pickMusic(onPicked: (file: File) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "audio/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onPicked(file);
  };
  input.click();
}

export function AudioTab(props: AudioProps) {
  const [reading, setReading] = createSignal(false);
  const music = () => props.clip.music;
  const setMusic = (change: Partial<ClipMusic>) =>
    props.update((clip) => {
      if (clip.music) clip.music = { ...clip.music, ...change };
    });

  const add = () =>
    pickMusic(async (file) => {
      if (file.size > MOST_BYTES) return void toast(t("That file is too big"), { description: t("Pick one under 100 MB.") });
      setReading(true);
      try {
        const seconds = await readSound(file);
        if (!seconds) return void toast(t("That file can't be used as music"), { description: t("Try an MP3, WAV or M4A.") });
        const id = newImageId();
        await keepFile(id, file);
        const name = file.name.replace(/\.[^.]+$/, "").trim() || t("Music");
        props.update((clip) => {
          clip.music = { file: id, name, seconds: Math.round(seconds * 100) / 100, from: 0, volume: clip.music?.volume ?? MUSIC_VOLUME, fadeIn: clip.music?.fadeIn ?? MUSIC_FADES.fadeIn, fadeOut: clip.music?.fadeOut ?? MUSIC_FADES.fadeOut, ...(clip.music?.at ? { at: clip.music.at } : {}) };
        });
      } catch (error) {
        toast.error(t("The music couldn't be added"), { description: (error as Error).message });
      } finally {
        setReading(false);
      }
    });

  return (
    <>
      <SoundEffects {...props} />
      <Section title={t("Sound")}>
        <SliderRow
          label={t("Original audio")}
          value={percent(soundOf(props.clip))}
          min={0}
          max={100}
          values={value(soundOf(props.clip) === 0 ? t("Muted") : t("{percent}%", { percent: percent(soundOf(props.clip)) }))}
          onChange={(next) =>
            props.update((clip) => {
              const share = Math.round(next) / 100;
              if (share === 1) delete clip.sound;
              else clip.sound = share;
            })
          }
        />
        <SwitchRow
          label={t("Reduce noise")}
          description={t("Takes out hum, fan noise and hiss.")}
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
          description={t("As loud as other videos in the feed, without distortion.")}
          checked={!!props.clip.evenLoudness}
          disabled={soundOf(props.clip) === 0}
          onChange={(on) =>
            props.update((clip) => {
              if (on) clip.evenLoudness = true;
              else delete clip.evenLoudness;
            })
          }
        />
        <FieldGroup label={t("Your own sound")}>
          <div class="flex h-9 items-center rounded-md border border-(--border-input) bg-input transition-colors focus-within:border-primary hover:border-(--plane-border-strong)">
            <button
              type="button"
              disabled={reading()}
              class="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-1.5 pr-2 text-left text-xs outline-none disabled:opacity-60"
              title={music() ? t("Replace") : undefined}
              onClick={add}
            >
              <span class="grid size-6 shrink-0 place-items-center text-muted-foreground">
                <Show when={!reading()} fallback={<Icon name="spinner-loader" class="size-4 animate-spin" />}>
                  <Music class="size-4" aria-hidden="true" />
                </Show>
              </span>
              <Show when={music()} fallback={<span class="text-muted-foreground">{t("Add music")}</span>}>
                {(shown) => (
                  <>
                    <span class="min-w-0 flex-1 truncate text-foreground">{shown().name}</span>
                    <span class="shrink-0 tabular-nums text-muted-foreground">{clock(shown().seconds)}</span>
                  </>
                )}
              </Show>
            </button>
            <Show when={music()}>
              <button
                type="button"
                class="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                aria-label={t("Remove music")}
                title={t("Remove music")}
                onClick={() =>
                  props.update((clip) => {
                    delete clip.music;
                  })
                }
              >
                <Icon name="trash" class="size-4" />
              </button>
            </Show>
          </div>
        </FieldGroup>
        <Show when={music()}>
          {(shown) => (
            <>
              <SongPart music={shown()} length={Math.min(shown().length ?? Infinity, clipLength(props.clip) - (shown().at ?? 0))} onFrom={(from) => setMusic({ from })} />
              <SliderRow
                label={t("Music volume")}
                value={percent(shown().volume)}
                min={0}
                max={100}
                values={value(t("{percent}%", { percent: percent(shown().volume) }))}
                onChange={(next) => setMusic({ volume: Math.round(next) / 100 })}
              />
              <FadeSlider label={t("Fade in")} value={shown().fadeIn ?? 0} onChange={(fadeIn) => setMusic({ fadeIn })} />
              <FadeSlider label={t("Fade out")} value={shown().fadeOut ?? 0} onChange={(fadeOut) => setMusic({ fadeOut })} />
            </>
          )}
        </Show>
      </Section>
    </>
  );
}

function FadeSlider(props: { label: string; value: number; onChange(seconds: number): void }) {
  return (
    <SliderRow
      label={props.label}
      value={props.value}
      min={0}
      max={MOST_FADE_SECONDS}
      step={0.1}
      values={value(props.value ? t("{seconds} s", { seconds: props.value.toFixed(1) }) : t("Off"))}
      onChange={(next) => props.onChange(Math.round(next * 10) / 10)}
    />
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
