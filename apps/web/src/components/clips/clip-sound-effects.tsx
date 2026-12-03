/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SliderRow } from "@/components/ui/slider-row";
import { readSound } from "@/lib/clip-audio";
import { EFFECT_VOLUME, MOST_EFFECT_SECONDS, effectLabel, soundFxSeconds, type ClipSoundEffect, type EffectSound } from "@/lib/clip-sound-effects";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { keepFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { SOUND_FX, type SoundFxId } from "@/lib/sound-fx";

import { tryEffect } from "./effect-sounds";
import { Section } from "./inspector-parts";

type EffectsProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
  onSeek(at: number): void;
};

const MOST_BYTES = 20 * 1024 * 1024;

function pickSound(onPicked: (file: File) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "audio/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onPicked(file);
  };
  input.click();
}

/** Sounds to drop at the playhead, and the ones on the clip, in order. */
export function SoundEffects(props: EffectsProps) {
  const [reading, setReading] = createSignal(false);
  const effects = createMemo(() => [...(props.clip.effects ?? [])].sort((a, b) => a.at - b.at));
  const volume = () => effects()[0]?.volume ?? EFFECT_VOLUME;
  const at = () => Math.round(Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at)) * 100) / 100;

  const add = (effect: EffectSound) =>
    props.update((clip) => {
      const entry: ClipSoundEffect = { ...effect, id: newImageId(), at: at(), volume: clip.effects?.[0]?.volume ?? EFFECT_VOLUME };
      clip.effects = [...(clip.effects ?? []), entry];
    });

  const addMade = (sound: SoundFxId) => {
    tryEffect(sound, volume());
    add({ sound, seconds: soundFxSeconds(sound) });
  };

  const addOwn = () =>
    pickSound(async (file) => {
      if (file.size > MOST_BYTES) return void toast(t("That file is too big"), { description: t("Pick a sound under 20 MB.") });
      setReading(true);
      try {
        const seconds = await readSound(file);
        if (!seconds) return void toast(t("That file can't be used as a sound"), { description: t("Try an MP3, WAV or M4A.") });
        if (seconds > MOST_EFFECT_SECONDS) return void toast(t("That sound is too long"), { description: t("Sound effects can be up to {seconds} seconds. Add longer sounds as music.", { seconds: MOST_EFFECT_SECONDS }) });
        const id = newImageId();
        await keepFile(id, file);
        add({ file: id, name: file.name.replace(/\.[^.]+$/, "").trim() || t("Sound"), seconds: Math.round(seconds * 100) / 100 });
      } catch (error) {
        toast.error(t("The sound couldn't be added"), { description: (error as Error).message });
      } finally {
        setReading(false);
      }
    });

  const remove = (id: string) =>
    props.update((clip) => {
      clip.effects = clip.effects?.filter((effect) => effect.id !== id);
      if (!clip.effects?.length) delete clip.effects;
    });

  const tile =
    "flex h-8 min-w-0 items-center justify-center rounded-md border border-(--plane-border-subtle) bg-input px-2 text-xs text-foreground outline-none transition-colors hover:border-(--plane-border-strong) hover:bg-(--plane-layer-transparent-hover) focus-ring disabled:opacity-60";

  return (
    <Section title={t("Sound effects")} trailing={<span class="text-xxs tabular-nums text-muted-foreground">{t("Adds at {time}", { time: clock(Math.max(0, at() - props.clip.start), true) })}</span>}>
      <div class="grid grid-cols-3 gap-1.5">
        <For each={SOUND_FX}>
          {(entry) => (
            <button type="button" class={tile} title={t("Add at the playhead")} onClick={() => addMade(entry.id)}>
              <span class="truncate">{t(entry.label)}</span>
            </button>
          )}
        </For>
        <button
          type="button"
          class="flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md border border-dashed border-(--plane-border-strong) px-2 text-xs text-muted-foreground outline-none transition-colors hover:border-solid hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:opacity-60"
          disabled={reading()}
          title={t("A short sound of your own, up to {seconds} seconds", { seconds: MOST_EFFECT_SECONDS })}
          onClick={addOwn}
        >
          <Show when={!reading()} fallback={<Icon name="spinner-loader" class="size-3.5 shrink-0 animate-spin" />}>
            <Icon name="plus-add" class="size-3.5 shrink-0" />
          </Show>
          <span class="truncate">{t("Your own")}</span>
        </button>
      </div>
      <Show when={effects().length}>
        <ul class="flex flex-col gap-1">
          <For each={effects()}>
            {(effect) => (
              <li class="flex h-8 items-center gap-2 rounded-md bg-accent pl-1 pr-1">
                <button
                  type="button"
                  class="h-6 shrink-0 rounded px-1.5 text-xs tabular-nums text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                  title={t("Go to it")}
                  onClick={() => props.onSeek(effect.at)}
                >
                  {clock(Math.max(0, effect.at - props.clip.start), true)}
                </button>
                <span class="min-w-0 flex-1 truncate text-xs text-foreground">{"sound" in effect ? t(effectLabel(effect)) : effectLabel(effect)}</span>
                <button
                  type="button"
                  class="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                  aria-label={t("Remove")}
                  title={t("Remove")}
                  onClick={() => remove(effect.id)}
                >
                  <Icon name="trash" class="size-3.5" />
                </button>
              </li>
            )}
          </For>
        </ul>
        <SliderRow
          label={t("Effects volume")}
          value={Math.round(volume() * 100)}
          min={0}
          max={100}
          values={<span class="text-xs tabular-nums text-foreground">{t("{percent}%", { percent: Math.round(volume() * 100) })}</span>}
          onChange={(next) =>
            props.update((clip) => {
              for (const effect of clip.effects ?? []) effect.volume = Math.round(next) / 100;
            })
          }
        />
      </Show>
    </Section>
  );
}
