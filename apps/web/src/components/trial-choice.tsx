/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, type JSX } from "solid-js";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { PLANS, START_BONUS_SCANS, TRIAL_CLIP_SCANS, TRIAL_DAYS, currency, formatPrice, trialChargeDate } from "@/lib/plans";

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

/** Creator's free trial, or Creator paid today for START_BONUS_SCANS more streams a month (services/billing's `now`). */
export type TrialPick = "trial" | "now";

/**
 * The two ways into Creator as picked rows, for one button below to act on. On a plan card's pastel colour,
 * which is the same in both themes.
 */
export function TrialChoice(props: { pick: TrialPick; onPick(pick: TrialPick): void; twitch?: boolean; class?: string }) {
  const price = () => formatPrice(CREATOR.price.monthly);
  const streams = CREATOR.clipScans + START_BONUS_SCANS;
  const rows = (): { pick: TrialPick; title: string; badge?: string; cost: string; text: string }[] => [
    {
      pick: "trial",
      title: t("Try free for {days} days", { days: TRIAL_DAYS }),
      cost: t("{price} today", { price: formatPrice(0) }),
      text:
        currency() === "inr"
          ? t("{count} streams to try it out. Card or UPI needed, charged {price} a month from {date} unless you cancel.", { count: TRIAL_CLIP_SCANS, price: price(), date: trialChargeDate() })
          : t("{count} streams to try it out. Card needed, charged {price} a month from {date} unless you cancel.", { count: TRIAL_CLIP_SCANS, price: price(), date: trialChargeDate() }),
    },
    {
      pick: "now",
      title: t("Start now"),
      badge: t("+{count} streams", { count: START_BONUS_SCANS }),
      cost: t("{price} today", { price: price() }),
      text: props.twitch
        ? t("{count} streams a month, to clip past streams before Twitch deletes them.", { count: streams })
        : t("{count} streams every month, for as long as you stay.", { count: streams }),
    },
  ];
  return (
    <div role="radiogroup" class={cx("@container flex flex-col gap-1.5", props.class)}>
      <For each={rows()}>
        {(row) => {
          const on = () => props.pick === row.pick;
          const ring = (): JSX.CSSProperties | undefined => (on() ? { "box-shadow": "inset 0 0 0 1.5px #0a0a0a" } : undefined);
          return (
            <button
              type="button"
              role="radio"
              aria-checked={on()}
              class={cx(
                "flex w-full items-start gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors outline-none focus-ring",
                on() ? "bg-[#fff]/75 text-[#0a0a0a]" : "bg-[#fff]/35 text-[#0a0a0a] hover:bg-[#fff]/55",
              )}
              style={ring()}
              onClick={() => props.onPick(row.pick)}
            >
              <span
                class={cx(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors",
                  on() ? "border-[#0a0a0a] bg-[#0a0a0a]" : "border-[#000]/30",
                )}
                aria-hidden="true"
              >
                <span class={cx("size-1.5 rounded-full bg-[#fff] transition-opacity", !on() && "opacity-0")} />
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex flex-wrap items-center gap-x-2">
                  <span class="text-[13px] leading-5 font-medium">{row.title}</span>
                  {row.badge && (
                    <span class="rounded-[5px] bg-[#0a0a0a] px-1.5 text-[11px] leading-[18px] font-medium whitespace-nowrap text-[#fff] tabular-nums @max-[280px]:order-last">
                      {row.badge}
                    </span>
                  )}
                  <span class="ml-auto shrink-0 text-[13px] leading-5 font-medium tabular-nums">{row.cost}</span>
                </span>
                <span class="text-xs leading-[18px] text-pretty text-[#000]/60">{row.text}</span>
              </span>
            </button>
          );
        }}
      </For>
    </div>
  );
}
