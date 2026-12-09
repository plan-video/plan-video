/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Play from "lucide-solid/icons/play";
import { For, Show, createMemo, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SliderRow } from "@/components/ui/slider-row";
import { readSound } from "@/lib/clip-audio";
import { EFFECT_VOLUME, MOST_EFFECT_SECONDS, effectLabel, isVoiceover, soundFxSeconds, type ClipSoundEffect, type EffectSound } from "@/lib/clip-sound-effects";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { keepFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { SOUND_FX, renderSoundFx, type SoundFxId } from "@/lib/sound-fx";

import { tryEffect } from "./effect-sounds";
import { FieldGroup } from "@/components/publish/controls";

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

const BARS = 28;
const shapes = new Map<SoundFxId, number[]>();

/** The loudest moment in each of `BARS` stretches of a made sound, 0–1. */
function soundShape(id: SoundFxId): number[] {
  let shape = shapes.get(id);
  if (!shape) {
    const [left] = renderSoundFx(id);
    const size = left.length / BARS;
    shape = Array.from({ length: BARS }, (_, bar) => {
      let peak = 0;
      for (let i = Math.floor(bar * size); i < Math.floor((bar + 1) * size); i++) peak = Math.max(peak, Math.abs(left[i]!));
      return peak;
    });
    const most = Math.max(...shape) || 1;
    shape = shape.map((peak) => peak / most);
    shapes.set(id, shape);
  }
  return shape;
}

function SoundShape(props: { id: SoundFxId }) {
  return (
    <svg viewBox={`0 0 ${BARS} 20`} preserveAspectRatio="none" class="size-full" aria-hidden="true">
      <For each={soundShape(props.id)}>
        {(peak, bar) => {
          const height = Math.max(1, peak * 16);
          return <rect x={bar() + 0.25} width={0.5} y={10 - height / 2} height={height} rx={0.25} fill="currentColor" />;
        }}
      </For>
    </svg>
  );
}

/** Sounds to drop at the playhead, and the ones on the clip, in order. */
export function SoundEffects(props: EffectsProps) {
  const [reading, setReading] = createSignal(false);
  // Voiceovers have their own section and volume.
  const effects = createMemo(() => (props.clip.effects ?? []).filter((effect) => !isVoiceover(effect)).sort((a, b) => a.at - b.at));
  const volume = () => effects()[0]?.volume ?? EFFECT_VOLUME;
  const at = () => Math.round(Math.min(props.clip.end - 0.05, Math.max(props.clip.start, props.at)) * 100) / 100;

  const add = (effect: EffectSound) =>
    props.update((clip) => {
      const entry: ClipSoundEffect = { ...effect, id: newImageId(), at: at(), volume: clip.effects?.find((other) => !isVoiceover(other))?.volume ?? EFFECT_VOLUME };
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

  return (
    <Section title={t("Sound effects")}>
      <Show when={effects().length}>
        <FieldGroup label={t("On this clip")} class="gap-2">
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
        </FieldGroup>
        <SliderRow
          label={t("Effects volume")}
          value={Math.round(volume() * 100)}
          min={0}
          max={100}
          values={<span class="text-xs tabular-nums text-foreground">{t("{percent}%", { percent: Math.round(volume() * 100) })}</span>}
          onChange={(next) =>
            props.update((clip) => {
              for (const effect of clip.effects ?? []) if (!isVoiceover(effect)) effect.volume = Math.round(next) / 100;
            })
          }
        />
      </Show>
      <div class="grid grid-cols-3 gap-x-2 gap-y-3">
        <For each={SOUND_FX}>
          {(entry) => (
            <div class="group relative flex min-w-0 flex-col items-center gap-1.5">
              <button
                type="button"
                class="flex w-full min-w-0 flex-col items-center gap-1.5 rounded-lg text-xxs outline-none focus-ring"
                title={t("Add at the playhead")}
                onClick={() => addMade(entry.id)}
              >
                <span class="flex h-12 w-full items-center rounded-md bg-(--plane-layer-1) px-2.5 text-muted-foreground ring-offset-2 ring-offset-(--plane-surface-1) transition-[box-shadow,color] group-hover:text-foreground group-hover:ring-1 group-hover:ring-(--plane-border-strong)">
                  <span class="h-7 w-full">
                    <SoundShape id={entry.id} />
                  </span>
                </span>
                <span class="w-full truncate text-center text-muted-foreground group-hover:text-foreground">{t(entry.label)}</span>
              </button>
              <button
                type="button"
                class="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-background/80 text-foreground opacity-0 shadow-xs outline-none transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-ring [@media(hover:none)]:opacity-100"
                aria-label={t("Play")}
                title={t("Play")}
                onClick={() => tryEffect(entry.id, volume())}
              >
                <Play class="size-2.5 fill-current" aria-hidden="true" />
              </button>
            </div>
          )}
        </For>
        <button
          type="button"
          class="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg text-xxs outline-none focus-ring disabled:opacity-60"
          disabled={reading()}
          title={t("A short sound of your own, up to {seconds} seconds", { seconds: MOST_EFFECT_SECONDS })}
          onClick={addOwn}
        >
          <span class="grid h-12 w-full place-items-center rounded-md border border-dashed border-(--plane-border-strong) text-muted-foreground transition-colors group-hover:border-solid group-hover:text-foreground">
            <Show when={!reading()} fallback={<Icon name="spinner-loader" class="size-4 animate-spin" />}>
              <Icon name="plus-add" class="size-4" />
            </Show>
          </span>
          <span class="w-full truncate text-center text-muted-foreground group-hover:text-foreground">{t("Your own")}</span>
        </button>
      </div>
    </Section>
  );
}
