/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For } from "solid-js";

import { t } from "@/lib/i18n";
import { STREAM_STEPS, creatorWith, formatPrice, planPrice, type Billing } from "@/lib/plans";

const LAST = STREAM_STEPS.length - 1;
/** The native thumb has the knob's size, so what's drawn is always what the pointer holds. */
const THUMB =
  "[&::-webkit-slider-thumb]:h-(--knob) [&::-webkit-slider-thumb]:w-(--knob-wide) [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:h-(--knob) [&::-moz-range-thumb]:w-(--knob-wide) [&::-moz-range-thumb]:border-0";
const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/** Sized by `--knob` and `--knob-wide`; `shape`, `fill` and `knob` are the classes that paint them. The knob says what it counts where it's wide enough to. */
export function StreamsSlider(props: { streams: number; billing: Billing; onChange: (streams: number) => void; fill: string; knob: string; shape?: string; class?: string }) {
  const at = () => Math.max(0, STREAM_STEPS.indexOf(props.streams));
  const left = (index: number) => `calc((100% - var(--knob-wide)) * ${index / LAST})`;
  const label = (streams: number): string =>
    `${t("{count} streams a month", { count: streams })}, ${formatPrice(planPrice(creatorWith(streams), props.billing))}${t("/mo")}`;

  return (
    <div class={`relative h-(--knob) ${props.class ?? ""}`}>
      <input
        type="range"
        min={0}
        max={LAST}
        step={1}
        value={at()}
        aria-label={t("Streams a month")}
        aria-valuetext={label(props.streams)}
        class={`peer absolute inset-0 z-10 size-full cursor-pointer appearance-none opacity-0 ${THUMB}`}
        onInput={(event) => props.onChange(STREAM_STEPS[event.currentTarget.valueAsNumber]!)}
      />
      <span aria-hidden="true" class={`absolute inset-y-0 left-0 transition-[width] ${GLIDE} ${props.shape ?? "rounded-full"} ${props.fill}`} style={{ width: `calc(${left(at())} + var(--knob-wide))` }} />
      <For each={STREAM_STEPS}>
        {(streams, index) => (
          <span
            aria-hidden="true"
            class={`absolute inset-y-0 grid w-(--knob-wide) place-items-center text-current/55 tabular-nums transition-opacity ${GLIDE}`}
            classList={{ "opacity-0": index() === at() }}
            style={{ left: left(index()) }}
          >
            {streams}
          </span>
        )}
      </For>
      <span
        aria-hidden="true"
        class={`absolute inset-y-0 grid w-(--knob-wide) place-items-center font-medium whitespace-nowrap tabular-nums outline-offset-2 outline-current transition-[left] peer-focus-visible:outline-2 ${GLIDE} ${props.shape ?? "rounded-full"} ${props.knob}`}
        style={{ left: left(at()) }}
      >
        <span class="sm:hidden">{props.streams}</span>
        <span class="max-sm:hidden">{t("{count} streams", { count: props.streams })}</span>
      </span>
    </div>
  );
}
