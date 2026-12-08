/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The voices to read words aloud with, for the editor and Clip Studio: a tap picks one and plays it.

import ChevronDown from "lucide-solid/icons/chevron-down";
import ChevronUp from "lucide-solid/icons/chevron-up";
import Play from "lucide-solid/icons/play";
import Square from "lucide-solid/icons/square";
import { For, Show, createSignal, onCleanup } from "solid-js";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { VOICES, stopVoiceSample, toggleVoiceSample, voiceOf, voiceSampling, type Voice } from "@/lib/voiceover";

function PlayDot(props: { active: boolean; playing: boolean }) {
  return (
    <span
      class="grid size-6 shrink-0 place-items-center rounded-full"
      classList={{ "bg-primary text-primary-foreground": props.active, "bg-accent text-muted-foreground": !props.active }}
      aria-hidden="true"
    >
      <Show when={props.playing} fallback={<Play class="size-3 translate-x-px" fill="currentColor" />}>
        <Square class="size-2.5" fill="currentColor" />
      </Show>
    </span>
  );
}

function VoiceName(props: { voice: Voice }) {
  return (
    <span class="flex min-w-0 flex-1 items-baseline gap-2">
      <span class="shrink-0 text-xs font-medium text-foreground">{props.voice.name}</span>
      <span class="min-w-0 truncate text-xs text-muted-foreground">{t(props.voice.description)}</span>
    </span>
  );
}

/** `compact`: only the picked voice shows until **Change** opens the list, for panels with more below. */
export function VoicePicker(props: { value: string; onChange(voice: string): void; compact?: boolean; class?: string }) {
  const [open, setOpen] = createSignal(!props.compact);
  onCleanup(stopVoiceSample);
  const pick = (voice: string) => {
    if (voice !== props.value) props.onChange(voice);
    toggleVoiceSample(voice);
  };
  const row = "flex h-10 min-w-0 items-center gap-2.5 rounded-md border px-2 text-left outline-none transition-colors focus-ring";
  return (
    <Show
      when={open()}
      fallback={
        <div class={cx(row, "border-border pr-1", props.class)}>
          <button type="button" class="flex min-w-0 flex-1 items-center gap-2.5 rounded outline-none focus-ring" title={t("Pick and hear {name}", { name: voiceOf(props.value).name })} onClick={() => toggleVoiceSample(props.value)}>
            <PlayDot active playing={voiceSampling() === props.value} />
            <VoiceName voice={voiceOf(props.value)} />
          </button>
          <button type="button" class="flex h-7 shrink-0 items-center gap-0.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring" onClick={() => setOpen(true)}>
            {t("Change")}
            <ChevronDown class="size-3.5" aria-hidden="true" />
          </button>
        </div>
      }
    >
      <div role="radiogroup" aria-label={t("Voice")} class={cx("flex flex-col gap-1", props.class)}>
        <For each={VOICES}>
          {(voice) => (
            <button
              type="button"
              role="radio"
              aria-checked={props.value === voice.id}
              title={t("Pick and hear {name}", { name: voice.name })}
              class={row}
              classList={{
                "border-primary bg-primary/10": props.value === voice.id,
                "border-border hover:bg-accent": props.value !== voice.id,
              }}
              onClick={() => pick(voice.id)}
            >
              <PlayDot active={props.value === voice.id} playing={voiceSampling() === voice.id} />
              <VoiceName voice={voice} />
            </button>
          )}
        </For>
        <Show when={props.compact}>
          <button type="button" class="flex h-7 items-center justify-center gap-0.5 rounded-md text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring" onClick={() => setOpen(false)}>
            {t("Done")}
            <ChevronUp class="size-3.5" aria-hidden="true" />
          </button>
        </Show>
      </div>
    </Show>
  );
}
