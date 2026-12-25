/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, type JSX } from "solid-js";

import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { PLANS, START_BONUS_SCANS, TRIAL_CLIP_SCANS, TRIAL_DAYS, TRIAL_VOD_STREAMS, currency, formatPrice, planPrice, trialChargeDate, type Billing, type Plan } from "@/lib/plans";

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

/** A plan's free trial, or the plan paid today for START_BONUS_SCANS more streams a month (services/billing's `now`). */
export type TrialPick = "trial" | "now";

/**
 * The two ways into Creator as picked rows, for one button below to act on. `card` sits on a plan card's
 * pastel colour, which is the same in both themes; `panel` on the dashboard's own surfaces.
 */
export function TrialChoice(props: { pick: TrialPick; onPick(pick: TrialPick): void; plan?: Plan; billing?: Billing; accounts?: number; twitch?: boolean; vods?: boolean; tone: "card" | "panel"; class?: string }) {
  const plan = () => props.plan ?? CREATOR;
  const billing = () => props.billing ?? "monthly";
  const price = () => formatPrice(planPrice(plan(), billing(), props.accounts) * (billing() === "yearly" ? 12 : 1));
  // VOD Studio's streams: a trial sends fewer than the plan, and starting now adds no bonus to them.
  const streams = () => (props.vods ? plan().vodStreams : plan().clipScans + START_BONUS_SCANS);
  const trialStreams = () => (props.vods ? TRIAL_VOD_STREAMS : TRIAL_CLIP_SCANS);
  const rows = (): { pick: TrialPick; title: string; badge?: string; cost: string; text: string }[] => [
    {
      pick: "trial",
      title: t("Try free for {days} days", { days: TRIAL_DAYS }),
      cost: t("{price} today", { price: formatPrice(0) }),
      text:
        billing() === "yearly"
          ? t("{count} streams to try it out. Card needed, charged {price} a year from {date} unless you cancel.", { count: trialStreams(), price: price(), date: trialChargeDate() })
          : currency() === "inr"
            ? t("{count} streams to try it out. Card or UPI needed, charged {price} a month from {date} unless you cancel.", { count: trialStreams(), price: price(), date: trialChargeDate() })
            : t("{count} streams to try it out. Card needed, charged {price} a month from {date} unless you cancel.", { count: trialStreams(), price: price(), date: trialChargeDate() }),
    },
    {
      pick: "now",
      title: t("Start now"),
      badge: props.vods ? undefined : t("+{count} streams", { count: START_BONUS_SCANS }),
      cost: t("{price} today", { price: price() }),
      text: props.twitch
        ? t("{count} streams a month, to clip past streams before Twitch deletes them.", { count: streams() })
        : t("{count} streams every month, for as long as you stay.", { count: streams() }),
    },
  ];
  const card = () => props.tone === "card";
  return (
    <div role="radiogroup" class={cx("@container flex flex-col gap-1.5", props.class)}>
      <For each={rows()}>
        {(row) => {
          const on = () => props.pick === row.pick;
          const ring = (): JSX.CSSProperties | undefined => (on() ? { "box-shadow": `inset 0 0 0 1.5px ${card() ? "#0a0a0a" : "var(--color-primary)"}` } : undefined);
          return (
            <button
              type="button"
              role="radio"
              aria-checked={on()}
              class={cx(
                "flex w-full items-start gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors outline-none focus-ring",
                card()
                  ? on()
                    ? "bg-[#fff]/75 text-[#0a0a0a]"
                    : "bg-[#fff]/35 text-[#0a0a0a] hover:bg-[#fff]/55"
                  : on()
                    ? "border border-transparent bg-primary/[0.07] text-foreground"
                    : "border border-border text-foreground hover:bg-accent/60",
              )}
              style={ring()}
              onClick={() => props.onPick(row.pick)}
            >
              <span
                class={cx(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors",
                  card() ? (on() ? "border-[#0a0a0a] bg-[#0a0a0a]" : "border-[#000]/30") : on() ? "border-primary bg-primary" : "border-border-strong",
                )}
                aria-hidden="true"
              >
                <span class={cx("size-1.5 rounded-full transition-opacity", card() ? "bg-[#fff]" : "bg-primary-foreground", !on() && "opacity-0")} />
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex flex-wrap items-center gap-x-2">
                  <span class="text-[13px] leading-5 font-medium">{row.title}</span>
                  {row.badge && (
                    <span
                      class={cx(
                        "rounded-[5px] px-1.5 text-[11px] leading-[18px] font-medium whitespace-nowrap tabular-nums @max-[280px]:order-last",
                        card() ? "bg-[#0a0a0a] text-[#fff]" : "bg-primary/15 text-[color-mix(in_oklab,var(--primary)_70%,var(--foreground))]",
                      )}
                    >
                      {row.badge}
                    </span>
                  )}
                  <span class="ml-auto shrink-0 text-[13px] leading-5 font-medium tabular-nums">{row.cost}</span>
                </span>
                <span class={cx("text-xs leading-[18px] text-pretty", card() ? "text-[#000]/60" : "text-muted-foreground")}>{row.text}</span>
              </span>
            </button>
          );
        }}
      </For>
    </div>
  );
}
