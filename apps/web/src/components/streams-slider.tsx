/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { t } from "@/lib/i18n";
import { STREAM_STEPS, creatorWith, formatPrice, planPrice, type Billing } from "@/lib/plans";

const LAST = STREAM_STEPS.length - 1;
/** The native thumb is as wide as the drawn one and taller, so a finger finds it. */
const THUMB =
  "[&::-webkit-slider-thumb]:h-11 [&::-webkit-slider-thumb]:w-(--knob-wide) [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:h-11 [&::-moz-range-thumb]:w-(--knob-wide) [&::-moz-range-thumb]:border-0";
const GLIDE = "duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/** Drawn in the text colour around it. */
export function StreamsSlider(props: { streams: number; billing: Billing; onChange: (streams: number) => void; class?: string }) {
  const at = () => Math.max(0, STREAM_STEPS.indexOf(props.streams));
  const left = () => `calc((100% - var(--knob-wide)) * ${at() / LAST})`;
  const label = (streams: number): string =>
    `${t("{count} streams a month", { count: streams })}, ${formatPrice(planPrice(creatorWith(streams), props.billing))}${t("/mo")}`;

  return (
    <div class={`relative h-5 [--knob-wide:20px] ${props.class ?? ""}`}>
      <input
        type="range"
        min={0}
        max={LAST}
        step={1}
        value={at()}
        aria-label={t("Streams a month")}
        aria-valuetext={label(props.streams)}
        class={`peer absolute inset-x-0 -inset-y-3 z-10 h-11 w-full cursor-pointer appearance-none opacity-0 ${THUMB}`}
        onInput={(event) => props.onChange(STREAM_STEPS[event.currentTarget.valueAsNumber]!)}
      />
      <span aria-hidden="true" class="absolute inset-x-0 top-2 h-1 rounded-full bg-current/15" />
      <span aria-hidden="true" class={`absolute top-2 left-0 h-1 rounded-full bg-current transition-[width] ${GLIDE}`} style={{ width: `calc(${left()} + 10px)` }} />
      <span aria-hidden="true" class={`absolute top-0 size-5 rounded-full bg-current outline-offset-3 outline-current transition-[left] peer-focus-visible:outline-2 ${GLIDE}`} style={{ left: left() }} />
    </div>
  );
}
