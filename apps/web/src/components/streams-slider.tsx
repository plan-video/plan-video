/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, type JSX } from "solid-js";

import { t } from "@/lib/i18n";
import { STREAM_STEPS, creatorWith, formatPrice, planPrice, type Billing } from "@/lib/plans";

const LAST = STREAM_STEPS.length - 1;
/** Shares the native thumb's size and travel, so the knob is always under the pointer. */
const THUMB =
  "[&::-webkit-slider-thumb]:size-(--knob) [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:size-(--knob) [&::-moz-range-thumb]:border-0";
const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/** How many streams a month Creator has. `--knob` sets its size. */
export function StreamsSlider(props: { streams: number; billing: Billing; onChange: (streams: number) => void; class?: string }) {
  const at = () => Math.max(0, STREAM_STEPS.indexOf(props.streams));
  const left = (index: number) => `calc(4px + (100% - var(--knob) - 8px) * ${index / LAST})`;
  const label = (streams: number): string =>
    `${t("{count} streams a month", { count: streams })}, ${formatPrice(planPrice(creatorWith(streams), props.billing))}${t("/mo")}`;

  return (
    <div class={`relative h-[calc(var(--knob)+8px)] rounded-full bg-current/8 ${props.class ?? ""}`}>
      <input
        type="range"
        min={0}
        max={LAST}
        step={1}
        value={at()}
        aria-label={t("Streams a month")}
        aria-valuetext={label(props.streams)}
        class={`peer absolute inset-1 z-10 h-(--knob) w-[calc(100%-8px)] cursor-pointer appearance-none opacity-0 ${THUMB}`}
        onInput={(event) => props.onChange(STREAM_STEPS[event.currentTarget.valueAsNumber]!)}
      />
      <span aria-hidden="true" class={`absolute inset-y-0 left-0 rounded-full bg-[#2f6ff0] transition-[width] ${GLIDE}`} style={{ width: `calc(${left(at())} + var(--knob) + 4px)` }} />
      <For each={STREAM_STEPS}>
        {(streams, index) => (
          <span
            aria-hidden="true"
            class={`absolute inset-y-0 grid w-(--knob) place-items-center tabular-nums transition-colors ${GLIDE}`}
            classList={{ "text-[#fff]/80": index() < at(), "text-current/55": index() > at(), "opacity-0": index() === at() }}
            style={{ left: left(index()) }}
          >
            {streams}
          </span>
        )}
      </For>
      <span
        aria-hidden="true"
        class={`absolute top-1 grid size-(--knob) place-items-center rounded-full bg-[#fff] font-semibold text-[#0a0a0a] tabular-nums shadow-[0_1px_3px_rgb(0_0_0/0.25)] outline-offset-3 outline-[#2f6ff0] transition-[left] peer-focus-visible:outline-2 ${GLIDE}`}
        style={{ left: left(at()) } satisfies JSX.CSSProperties}
      >
        {props.streams}
      </span>
    </div>
  );
}
