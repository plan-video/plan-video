/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal } from "solid-js";

import { PictureDialog, type PictureMoment } from "@/components/picture-dialog";
import type { StartChoice } from "@/components/start-choice-dialog";
import { createPlanStart, trialEndCharge } from "@/lib/start-plan-now";
import { Button } from "@/components/ui/button";
import type { CheckoutFrom } from "@/lib/billing";
import { CREATOR, createCreatorOffer } from "@/lib/creator-offer";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { START_BONUS_SCANS, TRIAL_CLIP_SCANS, TRIAL_DAYS, TRIAL_VOD_STREAMS, currency, formatPrice, planPrice, trialChargeDate } from "@/lib/plans";

export type PictureOfferOf = "watermark" | "timeline" | "styles" | "clips" | "vods";

/** `bonus`: what paying today adds, on the offers that are about streams. */
const OFFERS: Record<PictureOfferOf, { moment?: PictureMoment; title: string; text(trial: boolean): string; bonus?(): string; from: CheckoutFrom }> = {
  watermark: {
    moment: "watermark",
    title: msg("Lose the watermark"),
    text: (trial) =>
      trial
        ? t("Plus 4K downloads, unlimited posts, {accounts} social accounts, and clips from {count} streams a month ({trial} during the trial).", { accounts: CREATOR.accounts, count: CREATOR.clipScans, trial: TRIAL_CLIP_SCANS })
        : t("Plus 4K downloads, unlimited posts, {accounts} social accounts, and clips from {count} streams a month.", { accounts: CREATOR.accounts, count: CREATOR.clipScans }),
    from: "watermark",
  },
  timeline: { title: msg("Finish it in Premiere or Resolve"), text: () => t("With Creator, your clips and cuts come along. Text and effects don't."), from: "timeline_export" },
  styles: { moment: "styles", title: msg("Create your own styles"), text: () => t("For captions and hooks, kept for every video, with Creator."), from: "own_styles" },
  clips: {
    moment: "clips",
    title: msg("Find clips in more streams"),
    text: (trial) =>
      trial
        ? t("{trial} streams during the trial, then {count} a month with Creator.", { trial: TRIAL_CLIP_SCANS, count: CREATOR.clipScans })
        : t("{plan} finds clips in {count} streams a month.", { plan: t(CREATOR.name), count: CREATOR.clipScans }),
    bonus: () => startBonus(),
    from: "clips_limit",
  },
  vods: {
    moment: "youtube",
    title: msg("Send more streams to YouTube"),
    text: (trial) =>
      trial
        ? t("{trial} streams during the trial, then {count} a month with Creator.", { trial: TRIAL_VOD_STREAMS, count: CREATOR.vodStreams })
        : t("{plan} sends {count} streams a month to YouTube.", { plan: t(CREATOR.name), count: CREATOR.vodStreams }),
    // The streams that come with starting now are for finding clips.
    bonus: () => t("All {count} streams a month right away", { count: CREATOR.vodStreams }),
    from: "vods_limit",
  },
};

const startBonus = () => t("Clip {count} more streams a month", { count: START_BONUS_SCANS });

/** Creator's trial in one step, for something Free doesn't have or has run out of. `reason`: what ran out. */
export function PictureOffer(props: { of: PictureOfferOf; reason?: string; onChose(choice: string): void; onHold?(trial: boolean): "clips" | undefined; onComparePlans(): void; onClose(): void }) {
  const about = OFFERS[props.of];
  const offer = createCreatorOffer(() => about.from, (choice) => props.onChose(choice), (trial) => props.onHold?.(trial));
  return (
    <PictureDialog moment={about.moment} reason={props.reason} title={t(about.title)} text={about.text(offer.trial())} onClose={props.onClose}>
      {(upright) => (
        <StartButtons
          upright={upright}
          plan={CREATOR}
          billing="monthly"
          trial={offer.trial()}
          bonus={about.bonus?.()}
          loading={offer.loading()}
          busy={offer.opening()}
          onStart={(now) => void offer.start(now)}
          // Every paid plan has the rest; only the streams differ.
          onComparePlans={about.bonus && props.onComparePlans}
        />
      )}
    </PictureDialog>
  );
}

/** A plan picked on its card. */
export function StartOffer(props: { choice: StartChoice; busy?: boolean; onClose(): void; onContinue(now: boolean): void }) {
  return (
    <PictureDialog
      moment="networks"
      title={t("Start {plan}", { plan: t(props.choice.plan.name) })}
      text={t("Post to every network, and find clips in {trial} streams during the trial, then {count} a month.", { trial: TRIAL_CLIP_SCANS, count: props.choice.plan.clipScans })}
      onClose={props.onClose}
    >
      {(upright) => <StartButtons upright={upright} {...props.choice} trial bonus={startBonus()} busy={props.busy} onStart={props.onContinue} />}
    </PictureDialog>
  );
}

const SPENT = {
  clips: { moment: "clips", title: msg("Keep finding clips") },
  vods: { moment: "youtube", title: msg("Keep sending streams") },
  captions: { moment: "captions", title: msg("Keep the captions coming") },
} as const;

/** What the trial comes with is used: the plan can start before the trial ends. */
export function TrialSpentDialog(props: { of: keyof typeof SPENT; reason: string; text: string; onStarted(): void; onClose(): void }) {
  const [charge, setCharge] = createSignal<string | null>(null);
  void trialEndCharge().then(setCharge);
  const plan = createPlanStart(() => props.onStarted());
  return (
    <PictureDialog moment={SPENT[props.of].moment} reason={props.reason} title={t(SPENT[props.of].title)} text={props.text} onClose={props.onClose}>
      {() => (
        <Button type="button" class={cx(PRICED, "mt-5")} disabled={plan.busy()} onClick={() => void plan.start()}>
          <span class={NAME}>{t("Start my plan now")}</span>
          <Show when={charge()}>{(price) => <span class={COST}>{t("{price} today", { price: price() })}</span>}</Show>
        </Button>
      )}
    </PictureDialog>
  );
}

const PRICED = "h-auto min-h-[46px] w-full justify-between gap-3 rounded-[10px] px-4 py-2 text-left whitespace-normal";
const NAME = "text-[15px] leading-5 font-semibold tracking-[-0.01em]";
const NOTE = "text-[13px] leading-[18px] font-normal text-pretty opacity-80";
const COST = "shrink-0 text-[14px] leading-5 font-medium opacity-85 tabular-nums";

/** The trial, or the plan paid today, each one press from Checkout. */
function StartButtons(props: StartChoice & { upright: boolean; trial: boolean; bonus?: string; loading?: boolean; busy?: boolean; onStart(now: boolean): void; onComparePlans?(): void }) {
  const yearly = () => props.billing === "yearly";
  const price = () => formatPrice(planPrice(props.plan, props.billing, props.accounts) * (yearly() ? 12 : 1));
  const terms = () => {
    if (!props.trial) return t("{price} a month. Cancel anytime.", { price: price() });
    const charge = { price: price(), date: trialChargeDate() };
    if (yearly()) return t("The trial needs a card. {price} a year from {date} unless you cancel.", charge);
    return currency() === "inr"
      ? t("The trial needs a card or UPI. {price} a month from {date} unless you cancel.", charge)
      : t("The trial needs a card. {price} a month from {date} unless you cancel.", charge);
  };
  return (
    // Laid out while the account loads, so the dialog doesn't grow under the pointer.
    <div class="transition-[opacity,visibility] duration-200" classList={{ "invisible opacity-0": props.loading }}>
      <div class={cx("mt-5 grid gap-2", !props.upright && props.trial && "sm:grid-cols-2")}>
        <Button type="button" class={PRICED} disabled={props.busy || props.loading} onClick={() => props.onStart(false)}>
          <span class="flex min-w-0 flex-col">
            <span class={NAME}>{props.trial ? t("Try free for {days} days", { days: TRIAL_DAYS }) : t("Upgrade to {plan}", { plan: t(props.plan.name) })}</span>
            <Show when={props.trial && props.bonus}>
              <span class={NOTE}>{t("Nothing to pay until {date}", { date: trialChargeDate() })}</span>
            </Show>
          </span>
          <span class={COST}>{t("{price} today", { price: props.trial ? formatPrice(0) : price() })}</span>
        </Button>
        <Show when={props.trial}>
          <Button
            type="button"
            variant="ghost"
            class={cx(PRICED, "bg-[#fff]/14 text-[#fff] hover:bg-[#fff]/22 hover:text-[#fff] active:bg-[#fff]/18")}
            disabled={props.busy || props.loading}
            onClick={() => props.onStart(true)}
          >
            <span class="flex min-w-0 flex-col">
              <span class={NAME}>{t("Skip the trial")}</span>
              <Show when={props.bonus}>
                <span class={NOTE}>{props.bonus}</span>
              </Show>
            </span>
            <span class={COST}>{t("{price} today", { price: price() })}</span>
          </Button>
        </Show>
      </div>
      <p class="mt-3.5 text-center text-xs leading-[18px] text-balance text-[#fff]/65">
        {terms()}
        <Show when={props.onComparePlans}>
          {" "}
          <button type="button" class={cx("rounded-[2px] font-medium text-[#fff]/90 underline-offset-2 outline-none hover:underline focus-ring", props.upright && "mx-auto mt-1 block")} onClick={() => props.onComparePlans!()}>
            {t("Compare plans")}
          </button>
        </Show>
      </p>
    </div>
  );
}
