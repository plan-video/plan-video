/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";

import { t } from "@/lib/i18n";
import { STREAM_STEPS, creatorWith, formatPrice, planPrice, type Billing } from "@/lib/plans";

/** The native thumb is as wide as the drawn one and taller, so a finger finds it. */
const THUMB =
  "[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-(--knob-wide) [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-(--knob-wide) [&::-moz-range-thumb]:border-0";
const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/** Drawn in the text colour around it. `steps` are the amounts to pick from, `marks` writes them under the line. */
export function StreamsSlider(props: { streams: number; billing: Billing; onChange: (streams: number) => void; steps?: readonly number[]; marks?: boolean; class?: string }) {
  const steps = () => props.steps ?? STREAM_STEPS;
  const last = () => steps().length - 1;
  const at = () => Math.max(0, steps().indexOf(props.streams));
  const left = (index = at()) => `calc((100% - var(--knob-wide)) * ${index / last()})`;
  const label = (streams: number): string =>
    `${t("{count} streams a month", { count: streams })}, ${formatPrice(planPrice(creatorWith(streams), props.billing))}${t("/mo")}`;

  return (
    <div class={`relative [--knob-wide:20px] ${props.marks ? "h-12" : "h-5"} ${props.class ?? ""}`}>
      <input
        type="range"
        min={0}
        max={last()}
        step={1}
        value={at()}
        aria-label={t("Streams a month")}
        aria-valuetext={label(props.streams)}
        class={`peer absolute inset-x-0 -top-3 z-10 h-11 w-full cursor-pointer appearance-none opacity-0 ${THUMB}`}
        onInput={(event) => props.onChange(steps()[event.currentTarget.valueAsNumber]!)}
      />
      <span aria-hidden="true" class="absolute inset-x-0 top-2 h-1 rounded-full bg-current/15" />
      <span aria-hidden="true" class={`absolute top-2 left-0 h-1 rounded-full bg-current transition-[width] ${GLIDE}`} style={{ width: `calc(${left()} + 10px)` }} />
      <span aria-hidden="true" class={`absolute top-0 size-5 rounded-full bg-current outline-offset-3 outline-current transition-[left] peer-focus-visible:outline-2 ${GLIDE}`} style={{ left: left() }} />
      <Show when={props.marks}>
        <For each={steps()}>
          {(streams, index) => (
            <span
              aria-hidden="true"
              class="absolute bottom-0 text-[13px] leading-5 transition-opacity duration-300"
              classList={{ "opacity-45": index() !== at(), "left-0": index() === 0, "right-0": index() === last(), "-translate-x-1/2": index() > 0 && index() < last() }}
              style={index() > 0 && index() < last() ? { left: `calc(${left(index())} + var(--knob-wide) / 2)` } : undefined}
            >
              {streams}
            </span>
          )}
        </For>
      </Show>
    </div>
  );
}
