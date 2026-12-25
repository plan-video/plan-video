/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useWorld } from "@plan.video/koota-solid";
import { SoundCleanup, SoundFade } from "@plan.video/runtime";

import { SwitchRow } from "@/components/publish/controls";
import { SliderRow } from "@/components/ui/slider-row";
import { LONGEST_CLEANED_SECONDS, isCleaningSound, soundOf } from "@/engine/clip-sound";
import { useDerived, useEditor } from "@/engine/hooks";
import { MOST_FADE_SECONDS } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";

import type { Entity } from "koota";

export function FadeControls(props: { clip: Entity }) {
  const editor = useEditor();
  const fadeIn = useDerived(() => props.clip.get(SoundFade)?.in ?? 0);
  const fadeOut = useDerived(() => props.clip.get(SoundFade)?.out ?? 0);

  return (
    <div class="grid grid-cols-2 gap-4">
      <FadeRow label={t("Fade in")} value={fadeIn()} onChange={(seconds) => editor.editProperty(props.clip, "fadeIn", seconds || false)} />
      <FadeRow label={t("Fade out")} value={fadeOut()} onChange={(seconds) => editor.editProperty(props.clip, "fadeOut", seconds || false)} />
    </div>
  );
}

function FadeRow(props: { label: string; value: number; onChange(seconds: number): void }) {
  return (
    <SliderRow
      label={props.label}
      value={props.value}
      min={0}
      max={MOST_FADE_SECONDS}
      step={0.1}
      values={<span class="text-xs tabular-nums text-foreground">{props.value ? t("{seconds} s", { seconds: props.value.toFixed(1) }) : t("Off")}</span>}
      onChange={(next) => props.onChange(Math.round(next * 10) / 10)}
    />
  );
}

/** What is done to the clips' own sound, the same for all of them. */
export function CleanupControls(props: { clips: Entity[] }) {
  const world = useWorld();
  const editor = useEditor();
  const on = (key: "noise" | "loudness") => props.clips.length > 0 && props.clips.every((clip) => clip.get(SoundCleanup)?.[key]);
  const noise = useDerived(() => on("noise"));
  const loudness = useDerived(() => on("loudness"));
  const tooLong = useDerived(() => props.clips.some((clip) => (soundOf(world, clip)?.duration ?? 0) > LONGEST_CLEANED_SECONDS));

  const locked = (checked: boolean) => tooLong() && !checked;
  const set = (prop: "reduceNoise" | "evenLoudness", checked: boolean) => {
    for (const clip of props.clips) editor.editProperty(clip, prop, checked);
  };

  return (
    <div class="flex flex-col gap-3">
      <SwitchRow label={t("Reduce noise")} description={t("Takes out hum and hiss.")} checked={noise()} disabled={locked(noise())} onChange={(checked) => set("reduceNoise", checked)} />
      <SwitchRow label={t("Even out loudness")} description={t("As loud as other videos.")} checked={loudness()} disabled={locked(loudness())} onChange={(checked) => set("evenLoudness", checked)} />
      <p class="text-xs text-muted-foreground empty:hidden" aria-live="polite">
        {tooLong() ? t("Works on files up to {minutes} minutes long.", { minutes: LONGEST_CLEANED_SECONDS / 60 }) : isCleaningSound() ? t("Cleaning up the sound…") : null}
      </p>
    </div>
  );
}
