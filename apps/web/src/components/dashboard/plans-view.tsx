/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Clapperboard from "lucide-solid/icons/clapperboard";
import MonitorPlay from "lucide-solid/icons/monitor-play";
import Scissors from "lucide-solid/icons/scissors";
import { For, Show, createResource, createSignal, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { toast } from "somoto";

import { Segmented } from "@/components/publish/controls";
import { CARD_COLORS, CARD_DEEP, cardColor, type CardColor } from "@/lib/card-colors";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { showPurchaseSuccess } from "@/components/purchase-success";
import { useAuth } from "@/context/auth";
import { billingAccount, keepPlan, openBillingPortal, startCheckout, type PaidPlan } from "@/lib/billing";
import { dashboardTheme } from "@/lib/dashboard-theme";
import { msg, t } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";
import { PLANS, TRIAL_DAYS, YEARLY_SAVING, formatPrice, planOfLevel, planPrice, planWords, priceNote, trialFits, trialCharge, trialLimits, type Billing, type Plan } from "@/lib/plans";
import { StartChoiceDialog } from "@/components/start-choice-dialog";
import { zonedFormat } from "@/lib/time-zone";

const BILLING_OPTIONS: readonly { id: Billing; label: string; badge?: string }[] = [
  { id: "monthly", label: msg("Monthly") },
  { id: "yearly", label: msg("Yearly"), badge: YEARLY_SAVING },
];

/** Same order as PLANS. */
const PLAN_COLORS: CardColor[] = ["sky", "lavender", "peach", "green"];

const AGENCY = PLANS.find((plan) => plan.extraAccounts)!;
const INCLUDED = AGENCY.extraAccounts!.included;

const FULL_DATE = zonedFormat({ month: "long", day: "numeric", year: "numeric" });
const DAY = zonedFormat({ month: "long", day: "numeric" });

type Choice = { plan: Plan; billing: Billing };

export function DashboardPlansView() {
  const auth = useAuth();
  const [billing, setBilling] = createSignal<Billing>("monthly");
  // The plan whose trial button was pressed, asked whether to start now instead.
  const [starting, setStarting] = createSignal<Choice>();
  // Which button is busy, so a second click doesn't start another checkout.
  const [leaving, setLeaving] = createSignal<string>();
  // Kept while the dialog fades out, so its words don't empty.
  const [confirming, setConfirming] = createSignal<Choice>();
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  // Frozen as asked, so the words hold while the dialog closes.
  const [chargeNow, setChargeNow] = createSignal(false);
  const [trialSwitch, setTrialSwitch] = createSignal(false);

  // On Free too, to know whether a trial is still open to them.
  const [account, { refetch }] = createResource(
    () => auth.accessLevel(),
    () => billingAccount().catch(() => null),
  );
  // Read through `latest`, so the cards stay on screen while it's read again.
  const loaded = () => account.state === "ready" || account.state === "refreshing";
  const summary = () => (auth.accessLevel() > 1 && loaded() ? account.latest?.summary ?? undefined : undefined);
  const waiting = () => !loaded();
  // A guest, or billing not answering, is shown the trial a new account gets.
  const trialDays = () => (auth.accessLevel() > 1 ? 0 : account.latest?.trialDays ?? TRIAL_DAYS);
  const trialEnd = () => summary()?.trialEnd ?? undefined;
  const comeback = () => (auth.accessLevel() > 1 ? undefined : account.latest?.comeback ?? undefined);
  const currentBilling = (): Billing | undefined => {
    const period = summary()?.billingPeriod;
    return period === "year" ? "yearly" : period === "month" ? "monthly" : undefined;
  };
  const currentName = () => t(planOfLevel(auth.accessLevel()).name);
  const renewal = () => summary()?.currentPeriodEnd;

  const onAgency = () => auth.accessLevel() >= 4;
  const ownAccounts = () => INCLUDED + (summary()?.extraAccounts ?? auth.extraAccounts());
  // Agency's extra accounts are changed in Settings → Billing, and kept when its billing changes here.
  const accounts = () => (onAgency() ? ownAccounts() : INCLUDED);
  const accountsFor = (plan: Plan) => (plan.extraAccounts ? accounts() : undefined);

  const go = async (id: string, run: () => Promise<unknown>) => {
    if (leaving()) return;
    setLeaving(id);
    try {
      await run();
    } finally {
      setLeaving(undefined);
    }
  };

  /** Stripe's confirm page moves one line only, so Agency with extra accounts is charged and confirmed here. */
  const chargedHere = (choice: Choice) => !!summary() && !!choice.plan.extraAccounts && (accounts() > INCLUDED || (summary()?.extraAccounts ?? 0) > 0);

  const choose = (choice: Choice, downgrade: boolean) => {
    if (choice.plan.id === "free") return void go("free", () => openBillingPortal("cancel"));
    if (trialEnd() || downgrade || chargedHere(choice)) {
      setConfirming(choice);
      setTrialSwitch(!!trialEnd());
      setChargeNow(!trialEnd() && !downgrade);
      setConfirmOpen(true);
      return;
    }
    if (trialDays() > 0 && trialFits(choice.plan, choice.billing, accountsFor(choice.plan))) return setStarting(choice);
    void go(choice.plan.id, () => startCheckout(choice.plan.id as PaidPlan, choice.billing, accountsFor(choice.plan), "plans"));
  };

  const confirmSwitch = () => {
    const choice = confirming();
    if (!choice) return;
    void go("confirm", async () => {
      const done = await startCheckout(choice.plan.id as PaidPlan, choice.billing, accountsFor(choice.plan), "plans");
      if (!done) return;
      const sameBilling = choice.plan.id === summary()?.plan;
      const upgraded = !!done.updated && !sameBilling && chargeNow();
      if (done.updated && !upgraded) {
        toast.success(sameBilling ? (choice.billing === "yearly" ? t("Switched to yearly billing") : t("Switched to monthly billing")) : t("Switched to {plan}", { plan: t(choice.plan.name) }));
      }
      await refetch();
      setConfirmOpen(false);
      if (upgraded) showPurchaseSuccess();
    });
  };

  const keep = () =>
    void go("keep", async () => {
      try {
        await keepPlan();
        await refetch();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("Couldn't keep your plan. Try again in a moment."));
      }
    });

  const pending = (): { text: string; keep?: string } | undefined => {
    const now = summary();
    if (!now) return undefined;
    if (now.trialEnd) {
      const date = FULL_DATE.format(now.trialEnd);
      if (now.cancelAtPeriodEnd) return { text: t("Your free trial ends on {date}, then you move to Free.", { date }), keep: t("Keep {plan}", { plan: currentName() }) };
      return { text: t("Your free trial ends on {date}.", { date }) };
    }
    if (now.scheduled) {
      const date = FULL_DATE.format(now.scheduled.at);
      if (now.scheduled.plan === now.plan) return { text: t("Switches to monthly billing on {date}.", { date }), keep: t("Keep yearly billing") };
      const next = PLANS.find((plan) => plan.id === now.scheduled!.plan);
      return { text: t("Switches to {plan} on {date}.", { plan: t(next?.name ?? now.scheduled.plan), date }), keep: t("Keep {plan}", { plan: currentName() }) };
    }
    if (now.cancelAtPeriodEnd) return { text: t("Your plan ends on {date}.", { date: FULL_DATE.format(now.currentPeriodEnd) }), keep: t("Keep it") };
    return undefined;
  };

  return (
    <div class="@container flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Segmented label={t("Billing")} options={BILLING_OPTIONS} value={billing()} onChange={setBilling} class="w-fit" />
        <Show when={pending()}>
          {(line) => (
            <>
              <span class="flex-1" />
              <span class="text-xs text-muted-foreground">
                {line().text}
                <Show when={line().keep}>
                  {(keepLabel) => (
                    <>
                      {" "}
                      <button type="button" class="text-primary hover:underline focus-ring disabled:opacity-50" disabled={!!leaving()} onClick={keep}>
                        {keepLabel()}
                      </button>
                    </>
                  )}
                </Show>
              </span>
            </>
          )}
        </Show>
        <Show when={!pending() && billing() === "monthly" && comeback()}>
          {(offer) => (
            <>
              <span class="flex-1" />
              <span class="text-xs text-muted-foreground">
                <span class="font-medium text-foreground">{t("{percent}% off your first month", { percent: offer().percent })}</span>{" "}
                {t("comes off at checkout, until {date}.", { date: DAY.format(offer().until) })}
              </span>
            </>
          )}
        </Show>
      </div>

      <div class="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-4">
        <For each={PLANS}>
          {(plan, index) => {
            const level = index() + 1;
            const current = () => auth.accessLevel();
            const samePlan = () => level === current() && (level === 1 || !currentBilling() || billing() === currentBilling());
            const isCurrent = samePlan;
            const downgrade = () => level < current() || (level === current() && level > 1 && billing() === "monthly" && currentBilling() === "yearly");
            const starts = () => {
              const now = summary();
              if (!now) return undefined;
              if (level === 1) return now.cancelAtPeriodEnd ? now.currentPeriodEnd : undefined;
              return now.scheduled && now.scheduled.plan === plan.id && now.scheduled.billing === billing() ? now.scheduled.at : undefined;
            };
            const label = () => {
              if (isCurrent()) return t("Current plan");
              const at = starts();
              if (at !== undefined) return t("Starts {date}", { date: DAY.format(at) });
              if (level === current()) return billing() === "yearly" ? t("Switch to yearly") : t("Switch to monthly");
              if (level === 1) return t("Downgrade to Free");
              if (trialDays() > 0 && trialFits(plan, billing(), accountsFor(plan))) return t("Start free trial");
              const name = t(plan.name);
              if (trialEnd()) return t("Switch to {plan}", { plan: name });
              return level > current() ? t("Upgrade to {plan}", { plan: name }) : t("Downgrade to {plan}", { plan: name });
            };
            const disabled = () => isCurrent() || starts() !== undefined || !!leaving() || (downgrade() && level > 1 && !renewal());

            return (
              <PlanCard
                plan={plan}
                billing={billing()}
                label={label()}
                color={PLAN_COLORS[index()]!}
                recommended={!!plan.recommended && level > current()}
                filled={level > current()}
                disabled={disabled()}
                loading={waiting() && (level <= current() || current() === 1)}
                trialDays={level > 1 ? trialDays() : 0}
                pending={leaving() === plan.id || (level === 1 && leaving() === "free")}
                onChoose={() => choose({ plan, billing: billing() }, downgrade())}
                accounts={accountsFor(plan)}
              />
            );
          }}
        </For>
      </div>

      <Show when={trialDays() > 0 || trialEnd()}>
        <p class="pt-2 text-center text-xs leading-5 text-balance text-muted-foreground">{trialLimits()}</p>
      </Show>

      <StartChoiceDialog
        choice={starting() && { plan: starting()!.plan, billing: starting()!.billing, accounts: accountsFor(starting()!.plan) }}
        busy={!!leaving()}
        onClose={() => setStarting(undefined)}
        onContinue={(now) => {
          const choice = starting();
          if (!choice) return;
          void go(choice.plan.id, () => startCheckout(choice.plan.id as PaidPlan, choice.billing, accountsFor(choice.plan), "plans", undefined, now));
        }}
      />

      <AlertDialog open={confirmOpen()} onOpenChange={(open) => !leaving() && setConfirmOpen(open)}>
        <AlertDialogContent>
          <Show when={confirming()}>
            {(choice) => {
              const sameBilling = () => choice().plan.id === summary()?.plan;
              const charged = chargeNow;
              const trialDate = () => (trialEnd() ? FULL_DATE.format(trialEnd()!) : "");
              const date = () => (renewal() ? FULL_DATE.format(renewal()!) : "");
              const price = () => formatPrice(planPrice(choice().plan, choice().billing, accountsFor(choice().plan)));
              const movingUp = () => charged() && choice().plan.id !== summary()?.plan;
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {trialSwitch() && sameBilling()
                        ? choice().billing === "yearly"
                          ? t("Switch to yearly billing?")
                          : t("Switch to monthly billing?")
                        : trialSwitch()
                        ? t("Switch to {plan}?", { plan: t(choice().plan.name) })
                        : movingUp() ? t("Switch to {plan}?", { plan: t(choice().plan.name) }) : charged() ? t("Switch to yearly billing?") : sameBilling() ? t("Switch to monthly billing?") : t("Switch to {plan}?", { plan: t(choice().plan.name) })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {trialSwitch()
                        ? choice().billing === "yearly"
                          ? t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo, billed yearly.", { date: trialDate(), plan: t(choice().plan.name), price: price() })
                          : t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo.", { date: trialDate(), plan: t(choice().plan.name), price: price() })
                        : movingUp()
                        ? choice().billing === "yearly"
                          ? t("You move to {plan} with {count} social accounts now, at {price}/mo, billed yearly. You're charged today, less what's left of {current}.", { plan: t(choice().plan.name), count: accounts(), price: price(), current: currentName() })
                          : t("You move to {plan} with {count} social accounts now, at {price}/mo. You're charged today, less what's left of {current}.", { plan: t(choice().plan.name), count: accounts(), price: price(), current: currentName() })
                        : charged()
                        ? t("Agency and your {count} extra social accounts move to yearly billing now. You're charged for the year today, less what's left of this month.", { count: accounts() - INCLUDED })
                        : sameBilling()
                        ? t("You keep yearly billing until {date}. {plan} then costs {price}/mo, billed monthly.", { date: date(), plan: t(choice().plan.name), price: price() })
                        : choice().billing === "yearly"
                          ? t("You keep {current} until {date}. {plan} starts then at {price}/mo, billed yearly.", { current: currentName(), date: date(), plan: t(choice().plan.name), price: price() })
                          : t("You keep {current} until {date}. {plan} starts then at {price}/mo.", { current: currentName(), date: date(), plan: t(choice().plan.name), price: price() })}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <Button variant="secondary" disabled={!!leaving()} onClick={() => setConfirmOpen(false)}>
                      {t("Cancel")}
                    </Button>
                    <Button disabled={!!leaving()} aria-busy={leaving() === "confirm"} onClick={confirmSwitch}>
                      {trialSwitch()
                        ? sameBilling()
                          ? choice().billing === "yearly"
                            ? t("Switch to yearly")
                            : t("Switch to monthly")
                          : t("Switch to {plan}", { plan: t(choice().plan.name) })
                        : movingUp() ? t("Upgrade to {plan}", { plan: t(choice().plan.name) }) : charged() ? t("Switch to yearly") : t("Switch on {date}", { date: renewal() ? DAY.format(renewal()!) : "" })}
                    </Button>
                  </AlertDialogFooter>
                </>
              );
            }}
          </Show>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Check(props: { class?: string }) {
  return (
    <svg viewBox="0 0 16 16" class={`size-3.5 shrink-0 ${props.class ?? ""}`} aria-hidden="true">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/** Monthly's price and yearly's in one place: one rolls out as the other rolls in, as on the pricing page. */
function Price(props: { plan: Plan; billing: Billing; accounts?: number }) {
  const periods: Billing[] = ["monthly", "yearly"];
  const style = (period: Billing): JSX.CSSProperties => {
    const still = props.billing === period || prefersLessMotion();
    return {
      opacity: props.billing === period ? 1 : 0,
      transform: still ? "none" : `translateY(${period === "monthly" ? -0.3 : 0.3}em)`,
      filter: still ? "none" : "blur(6px)",
      transition: ["opacity", "transform", "filter"].map((property) => `${property} 450ms cubic-bezier(0.4,0,0.2,1)`).join(", "),
    };
  };
  return (
    <span class="relative text-[36px] leading-none font-medium tracking-[-0.04em] tabular-nums">
      <For each={periods}>
        {(period) => (
          <span class="top-0 left-0 inline-block" classList={{ absolute: props.billing !== period }} aria-hidden={props.billing !== period} style={style(period)}>
            {formatPrice(planPrice(props.plan, period, props.accounts))}
          </span>
        )}
      </For>
    </span>
  );
}

/** The three things people come for, by the first words of their line in lib/plans.ts. */
const TOOLS: [string, typeof Scissors][] = [
  ["Clip Studio", Scissors],
  ["VOD Studio", MonitorPlay],
  ["Video editor", Clapperboard],
];

function Feature(props: { words: string }) {
  const tool = () => TOOLS.find(([name]) => props.words.startsWith(name))?.[1];
  return (
    <li
      class="flex items-start gap-2 py-1 text-[13px] leading-5 text-pretty"
      classList={{ "text-(--plane-text-primary)": !!tool(), "text-(--plane-text-secondary)": !tool() }}
    >
      <span class="grid h-5 w-4 shrink-0 place-items-center">
        <Show when={tool()} fallback={<Check class="text-(--plan-ink)" />}>
          {(icon) => <Dynamic component={icon()} aria-hidden="true" class="size-4 text-(--plan-ink)" stroke-width={1.75} />}
        </Show>
      </span>
      {planWords(props.words)}
    </li>
  );
}

function PlanCard(props: {
  plan: Plan;
  color: CardColor;
  billing: Billing;
  label: string;
  /** Only while it's a step up from their own plan. */
  recommended: boolean;
  filled: boolean;
  disabled: boolean;
  loading: boolean;
  pending: boolean;
  onChoose: () => void;
  /** Days free before the first charge, for someone who can still start a trial. */
  trialDays: number;
  accounts?: number;
}) {
  const ink = (): JSX.CSSProperties => ({ "--plan-ink": dashboardTheme() === "light" ? CARD_DEEP[props.color] : CARD_COLORS[props.color] });

  return (
    // Subgrid keeps the tops level; each feature list flows on its own, so a wrapped line leaves no hole in the others.
    <article
      class="row-span-2 grid grid-rows-subgrid gap-y-0 rounded-xl border border-(--plane-border-subtle-1) bg-(--plane-layer-1) p-1.5"
      style={ink()}
    >
      <div class="flex flex-col rounded-lg p-4 text-[#0a0a0a]" style={cardColor(props.color)}>
        <div class="flex h-6 items-center justify-between gap-3">
          <h2 class="text-[15px] leading-6 font-medium">{t(props.plan.name)}</h2>
          <Show when={props.recommended}>
            <span class="rounded-[5px] bg-[#000]/[0.08] px-1.5 text-[11px] leading-5 text-[#000]/70">{t("Recommended")}</span>
          </Show>
        </div>
        <p class="mt-0.5 min-h-10 text-[13px] leading-5 text-[#000]/65">{t(props.plan.text)}</p>

        <p class="mt-5 flex items-baseline gap-1">
          <Price plan={props.plan} billing={props.billing} accounts={props.accounts} />
          <span class="text-[13px] text-[#000]/55">{t("/mo")}</span>
        </p>
        <div class="mt-5">
          <button
            type="button"
            class="press inline-flex h-8 w-full items-center justify-center rounded-md px-2 text-[13px] font-medium transition-colors focus-ring disabled:pointer-events-none"
            classList={{
              "bg-[#0a0a0a] text-[#fff] hover:bg-[#000]/80 disabled:bg-[#000]/45": props.filled && !props.loading,
              "bg-[#000]/[0.08] text-[#0a0a0a] hover:bg-[#000]/[0.14] disabled:text-[#000]/45": !props.filled || props.loading,
              "animate-pulse motion-reduce:animate-none": props.loading,
            }}
            disabled={props.disabled || props.loading}
            aria-busy={props.pending || props.loading}
            onClick={props.onChoose}
          >
            <span class="truncate" classList={{ invisible: props.loading }}>
              {props.label}
            </span>
          </button>
        </div>
        <p class="mt-3 text-center text-xs leading-4 text-balance text-[#000]/60">
          {props.trialDays > 0 && trialFits(props.plan, props.billing, props.accounts)
            ? trialCharge(props.plan, props.billing, props.accounts)
            : priceNote(props.plan, props.billing, props.accounts)}
        </p>
      </div>

      <ul class="px-4 pt-4 pb-3">
        <li class="pb-1 text-xs leading-5 text-(--plane-text-tertiary)">
          {props.plan.builds ? t("Everything in {plan}, plus:", { plan: t(props.plan.builds) }) : t("Includes:")}
        </li>
        <For each={props.plan.features}>{(feature) => <Feature words={feature} />}</For>
      </ul>
    </article>
  );
}
