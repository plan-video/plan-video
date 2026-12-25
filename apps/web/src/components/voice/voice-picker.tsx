/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The voices to read words aloud with, for the editor and Clip Studio: a tap picks one and plays it.

import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import ChevronUp from "lucide-solid/icons/chevron-up";
import Play from "lucide-solid/icons/play";
import Square from "lucide-solid/icons/square";
import { For, Show, createSignal, onCleanup, type JSX } from "solid-js";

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
      <span class="min-w-0 truncate text-xs text-muted-foreground">{t(props.voice.description).replace(/[.。]$/, "")}</span>
    </span>
  );
}

type VoiceChoice = { value: string; onChange(voice: string): void; class?: string };

/** Every voice, each a radio button that also plays it. */
function VoiceChoices(props: VoiceChoice & { row(picked: boolean): string; children(voice: Voice): JSX.Element }) {
  onCleanup(stopVoiceSample);
  const pick = (voice: string) => {
    if (voice !== props.value) props.onChange(voice);
    toggleVoiceSample(voice);
  };
  return (
    <div role="radiogroup" aria-label={t("Voice")} class={props.class}>
      <For each={VOICES}>
        {(voice) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === voice.id}
            title={t("Pick and hear {name}", { name: voice.name })}
            class={props.row(props.value === voice.id)}
            onClick={() => pick(voice.id)}
          >
            {props.children(voice)}
          </button>
        )}
      </For>
    </div>
  );
}

/** All of them at once, two across where they fit. */
export function VoiceList(props: VoiceChoice) {
  return (
    <VoiceChoices
      {...props}
      class={cx("grid grid-cols-[repeat(auto-fill,minmax(max(220px,40%),1fr))] gap-x-2 gap-y-0.5", props.class)}
      row={(picked) => cx("group/voice flex h-11 min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-left outline-none transition-colors focus-ring", picked ? "bg-secondary" : "hover:bg-accent")}
    >
      {(voice) => (
        <>
          <span class="grid size-3.5 shrink-0 place-items-center transition-colors group-hover/voice:text-foreground" classList={{ "text-foreground": props.value === voice.id, "text-muted-foreground": props.value !== voice.id }} aria-hidden="true">
            <Show when={voiceSampling() === voice.id} fallback={<Play class="size-3" fill="currentColor" />}>
              <Square class="size-2.5" fill="currentColor" />
            </Show>
          </span>
          <VoiceName voice={voice} />
          <Show when={props.value === voice.id}>
            <Check class="size-3.5 shrink-0" stroke-width={2.4} aria-hidden="true" />
          </Show>
        </>
      )}
    </VoiceChoices>
  );
}

/** Only the picked voice until **Change** opens the list, for panels with more below. */
export function VoicePicker(props: VoiceChoice) {
  const [open, setOpen] = createSignal(false);
  onCleanup(stopVoiceSample);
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
      <div class={cx("flex flex-col gap-1", props.class)}>
        <VoiceChoices value={props.value} onChange={props.onChange} class="flex flex-col gap-1" row={(picked) => cx(row, picked ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}>
          {(voice) => (
            <>
              <PlayDot active={props.value === voice.id} playing={voiceSampling() === voice.id} />
              <VoiceName voice={voice} />
            </>
          )}
        </VoiceChoices>
        <button type="button" class="flex h-7 items-center justify-center gap-0.5 rounded-md text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring" onClick={() => setOpen(false)}>
          {t("Done")}
          <ChevronUp class="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </Show>
  );
}
