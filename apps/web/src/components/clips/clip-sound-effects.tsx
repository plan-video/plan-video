/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Play from "lucide-solid/icons/play";
import { For, Show, createSignal, onCleanup } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { readSound } from "@/lib/clip-audio";
import { EFFECT_VOLUME, MOST_EFFECT_SECONDS, isSpoken, nextEffectAt, soundFxSeconds, type ClipSoundEffect, type EffectSound } from "@/lib/clip-sound-effects";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { keepFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { SOUND_FX, renderSoundFx, type SoundFxId } from "@/lib/sound-fx";

import { tryEffect } from "./effect-sounds";
import { VolumeRow } from "./inspector-parts";

type EffectsProps = {
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** The playhead, in broadcast seconds. */
  at: number;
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

/** Sounds to drop at the playhead, after any already there: a click adds one and plays it; its shape plays it without adding. */
export function SoundEffectsPage(props: EffectsProps) {
  const [reading, setReading] = createSignal(false);
  const [added, setAdded] = createSignal<string | null>(null);
  let shown: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(shown));
  const volume = () => props.clip.effects?.find((effect) => !isSpoken(effect))?.volume ?? EFFECT_VOLUME;

  const add = (effect: EffectSound, key: string) => {
    props.update((clip) => {
      const entry: ClipSoundEffect = { ...effect, id: newImageId(), at: nextEffectAt(clip, props.at), volume: clip.effects?.find((other) => !isSpoken(other))?.volume ?? EFFECT_VOLUME };
      clip.effects = [...(clip.effects ?? []), entry];
    });
    setAdded(key);
    clearTimeout(shown);
    shown = setTimeout(() => setAdded(null), 1200);
  };

  const addMade = (sound: SoundFxId) => {
    tryEffect(sound, volume());
    add({ sound, seconds: soundFxSeconds(sound) }, sound);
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
        add({ file: id, name: file.name.replace(/\.[^.]+$/, "").trim() || t("Sound"), seconds: Math.round(seconds * 100) / 100 }, "own");
      } catch (error) {
        toast.error(t("The sound couldn't be added"), { description: (error as Error).message });
      } finally {
        setReading(false);
      }
    });

  const chip = "flex h-8 min-w-0 items-center gap-2 rounded-md text-xs outline-none transition-colors focus-ring";
  return (
    <div class="flex flex-col gap-2">
      <p class="text-xs text-muted-foreground">{t("Click one to add it at {time}.", { time: clock(Math.max(0, nextEffectAt(props.clip, props.at) - props.clip.start), true) })}</p>
      <div class="grid grid-cols-2 gap-1.5">
        <For each={SOUND_FX}>
          {(entry) => (
            <div class="group flex min-w-0 items-center rounded-md bg-(--plane-layer-1) transition-colors hover:bg-accent">
              <button
                type="button"
                class="group/play grid h-8 w-9 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-ring"
                aria-label={t("Play {name}", { name: t(entry.label) })}
                title={t("Play")}
                onClick={() => tryEffect(entry.id, volume())}
              >
                <span class="h-3.5 w-5 group-hover:hidden group-focus-visible/play:hidden">
                  <SoundShape id={entry.id} />
                </span>
                <Play class="hidden size-3 fill-current group-hover:block group-focus-visible/play:block" aria-hidden="true" />
              </button>
              <button type="button" class={`${chip} flex-1 pr-2 text-left text-foreground`} title={t("Add at the playhead")} onClick={() => addMade(entry.id)}>
                <span class="min-w-0 flex-1 truncate">{t(entry.label)}</span>
                <Show when={added() === entry.id}>
                  <Icon name="confirm-check" class="size-3.5 shrink-0 text-muted-foreground" />
                </Show>
              </button>
            </div>
          )}
        </For>
        <button
          type="button"
          class={`${chip} justify-center border border-dashed border-(--plane-border-strong) px-2 text-muted-foreground hover:border-solid hover:text-foreground disabled:opacity-60`}
          disabled={reading()}
          title={t("A short sound of your own, up to {seconds} seconds", { seconds: MOST_EFFECT_SECONDS })}
          onClick={addOwn}
        >
          <Show when={!reading()} fallback={<Icon name="spinner-loader" class="size-3.5 animate-spin" />}>
            <Icon name={added() === "own" ? "confirm-check" : "plus-add"} class="size-3.5" />
          </Show>
          {t("Your own")}
        </button>
      </div>
      <Show when={props.clip.effects?.some((effect) => !isSpoken(effect))}>
        <div class="mt-3">
          <VolumeRow
            label={t("Volume")}
            value={volume()}
            onChange={(share) =>
              props.update((clip) => {
                for (const effect of clip.effects ?? []) if (!isSpoken(effect)) effect.volume = share;
              })
            }
          />
        </div>
      </Show>
    </div>
  );
}
