/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Check from "lucide-solid/icons/check";
import { For, Show, createEffect, createResource, createSignal, on } from "solid-js";
import { toast } from "somoto";

import { Segmented } from "@/components/publish/controls";
import { PILL_BOX, PILL_BUTTON } from "@/components/vods/vod-title";
import { showPurchaseSuccess } from "@/components/purchase-success";
import { RollingPrice } from "@/components/rolling-price";
import { StartChoiceDialog } from "@/components/start-choice-dialog";
import { StreamsSlider } from "@/components/streams-slider";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { billingAccount, keepPlan, openBillingPortal, startCheckout, type PaidPlan } from "@/lib/billing";
import { creatorLines } from "@/lib/creator-lines";
import { msg, rich, t } from "@/lib/i18n";
import { CREATOR, TRIAL_DAYS, YEARLY_SAVING, creatorWith, formatPrice, planOfLevel, planPrice, priceNote, trialCharge, trialFits, trialLimits, type Billing, type Plan } from "@/lib/plans";
import { zonedFormat } from "@/lib/time-zone";

const BILLING_OPTIONS: readonly { id: Billing; label: string; badge?: string }[] = [
  { id: "monthly", label: msg("Monthly") },
  { id: "yearly", label: msg("Yearly"), badge: YEARLY_SAVING },
];

const FULL_DATE = zonedFormat({ month: "long", day: "numeric", year: "numeric" });
const DAY = zonedFormat({ month: "long", day: "numeric" });

/** PILL_KNOB's surface, a step lighter so it stands out on the slider. */
const KNOB =
  "bg-[linear-gradient(#4a4b50,#36373c)] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_4px_rgb(0_0_0/0.4)] in-data-[dashboard-theme=light]:bg-[linear-gradient(#fff,#f6f6f7)] in-data-[dashboard-theme=light]:text-black/85 in-data-[dashboard-theme=light]:shadow-[inset_0_0_0_1px_rgb(20_22_28/0.1),0_1px_4px_rgb(20_22_28/0.14)]";

type Choice = { plan: Plan; billing: Billing };

const planNamed = (id: PaidPlan) => (id === "creator" ? CREATOR : planOfLevel(id === "pro" ? 3 : 4));

export function DashboardPlansView() {
  const auth = useAuth();
  const [billing, setBilling] = createSignal<Billing>("monthly");
  const [streams, setStreams] = createSignal(CREATOR.clipScans);
  const plan = () => creatorWith(streams());
  // The trial whose button was pressed, asked whether to start now instead.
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
  // Read through `latest`, so the plan stays on screen while it's read again.
  const loaded = () => account.state === "ready" || account.state === "refreshing";
  const summary = () => (auth.accessLevel() > 1 && loaded() ? account.latest?.summary ?? undefined : undefined);
  // A guest, or billing not answering, is shown the trial a new account gets.
  const trialDays = () => (auth.accessLevel() > 1 ? 0 : account.latest?.trialDays ?? TRIAL_DAYS);
  const trialEnd = () => summary()?.trialEnd ?? undefined;
  const comeback = () => (auth.accessLevel() > 1 ? undefined : account.latest?.comeback ?? undefined);
  const currentBilling = (): Billing | undefined => {
    const period = summary()?.billingPeriod;
    return period === "year" ? "yearly" : period === "month" ? "monthly" : undefined;
  };
  const renewal = () => summary()?.currentPeriodEnd;

  const onCreator = () => auth.accessLevel() === 2;
  /** Pro or Agency, kept by whoever had one when Creator became the only plan on sale. */
  const kept = () => (auth.accessLevel() > 2 ? planOfLevel(auth.accessLevel()) : undefined);
  const ownPlan = () => planOfLevel(auth.accessLevel());
  const ownStreams = () => (onCreator() ? summary()?.streams ?? ownPlan().clipScans : undefined);
  const currentName = () => t(ownPlan().name);
  const accountsFor = (plan: Plan) => (plan.extraAccounts ? plan.extraAccounts.included + (summary()?.extraAccounts ?? auth.extraAccounts()) : undefined);

  createEffect(on(ownStreams, (own) => own && setStreams(creatorWith(own).clipScans)));
  createEffect(on(currentBilling, (own) => own && onCreator() && setBilling(own)));

  const sameStreams = () => streams() === ownStreams();
  const isCurrent = () => sameStreams() && (!currentBilling() || billing() === currentBilling());
  const downgrade = () => !!kept() || (onCreator() && (streams() < ownStreams()! || (sameStreams() && billing() === "monthly" && currentBilling() === "yearly")));
  const starts = () => {
    const next = summary()?.scheduled;
    return next?.plan === "creator" && next.billing === billing() && (next.streams ?? ownStreams()) === streams() ? next.at : undefined;
  };
  const label = () => {
    if (isCurrent()) return t("Current plan");
    const at = starts();
    if (at !== undefined) return t("Starts {date}", { date: DAY.format(at) });
    if (kept()) return t("Switch to {plan}", { plan: t(CREATOR.name) });
    if (onCreator()) return !sameStreams() ? t("Switch to {count} streams", { count: streams() }) : billing() === "yearly" ? t("Switch to yearly") : t("Switch to monthly");
    if (trialDays() > 0 && trialFits(plan(), billing())) return t("Start free trial");
    return t("Upgrade to {plan}", { plan: t(CREATOR.name) });
  };
  const disabled = () => isCurrent() || starts() !== undefined || !!leaving() || (downgrade() && !renewal());
  const note = () => (trialDays() > 0 && trialFits(plan(), billing()) ? trialCharge(plan(), billing()) : priceNote(plan(), billing()));
  /** What they pay, which for a plan bought before the prices changed isn't what it costs now. */
  const amount = () => {
    const paid = isCurrent() ? summary() : undefined;
    return paid?.amount ? paid.amount / 100 / (paid.billingPeriod === "year" ? 12 : 1) : planPrice(plan(), billing());
  };

  const go = async (id: string, run: () => Promise<unknown>) => {
    if (leaving()) return;
    setLeaving(id);
    try {
      await run();
    } finally {
      setLeaving(undefined);
    }
  };

  const checkout = (choice: Choice, now?: boolean) =>
    startCheckout(choice.plan.id as PaidPlan, choice.billing, accountsFor(choice.plan), "plans", undefined, now, choice.plan.id === "creator" ? choice.plan.clipScans : undefined);

  const ask = (choice: Choice, charged: boolean) => {
    setConfirming(choice);
    setTrialSwitch(!!trialEnd());
    setChargeNow(!trialEnd() && charged);
    setConfirmOpen(true);
  };

  const choose = () => {
    const choice = { plan: plan(), billing: billing() };
    if (trialEnd() || downgrade()) return ask(choice, false);
    if (trialDays() > 0 && trialFits(choice.plan, choice.billing)) return setStarting(choice);
    void go("creator", () => checkout(choice));
  };

  /** Stripe's confirm page moves one line only, so Agency with extra accounts is charged and confirmed here. */
  const goYearly = (plan: Plan) => {
    const choice: Choice = { plan, billing: "yearly" };
    if (trialEnd() || (summary()?.extraAccounts ?? 0) > 0) return ask(choice, true);
    void go("yearly", () => checkout(choice));
  };

  const samePlan = (choice: Choice) => choice.plan.id === summary()?.plan && (choice.plan.id !== "creator" || choice.plan.clipScans === ownStreams());
  const switched = (choice: Choice) =>
    samePlan(choice)
      ? choice.billing === "yearly"
        ? t("Switched to yearly billing")
        : t("Switched to monthly billing")
      : onCreator()
        ? t("Switched to {count} streams a month", { count: choice.plan.clipScans })
        : t("Switched to {plan}", { plan: t(choice.plan.name) });

  const confirmSwitch = () => {
    const choice = confirming();
    if (!choice) return;
    void go("confirm", async () => {
      const done = await checkout(choice);
      if (!done) return;
      const upgraded = !!done.updated && !samePlan(choice) && chargeNow();
      if (done.updated && !upgraded) toast.success(switched(choice));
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
      const next = now.scheduled;
      const date = FULL_DATE.format(next.at);
      if (next.plan !== now.plan) return { text: t("Switches to {plan} on {date}.", { plan: t(planNamed(next.plan).name), date }), keep: t("Keep {plan}", { plan: currentName() }) };
      if (next.streams && next.streams !== ownStreams()) return { text: t("Switches to {count} streams a month on {date}.", { count: next.streams, date }), keep: t("Keep it") };
      return { text: t("Switches to monthly billing on {date}.", { date }), keep: t("Keep yearly billing") };
    }
    if (now.cancelAtPeriodEnd) return { text: t("Your plan ends on {date}.", { date: FULL_DATE.format(now.currentPeriodEnd) }), keep: t("Keep it") };
    return undefined;
  };

  return (
    <div class="@container mx-auto flex w-full max-w-[1040px] flex-col gap-4">
      <Show when={pending()}>
        {(line) => (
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
        )}
      </Show>
      <Show when={!pending() && billing() === "monthly" && comeback()}>
        {(offer) => (
          <span class="text-xs text-muted-foreground">
            <span class="font-medium text-foreground">{t("{percent}% off your first month", { percent: offer().percent })}</span>{" "}
            {t("comes off at checkout, until {date}.", { date: DAY.format(offer().until) })}
          </span>
        )}
      </Show>

      <Show when={kept()}>
        {(own) => (
          <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl bg-(--plane-layer-1) px-6 py-4">
            <div class="min-w-0">
              <p class="text-[15px] leading-6 font-medium text-(--plane-text-primary)">{t("You're on {plan}", { plan: t(own().name) })}</p>
              <p class="text-[13px] leading-5 text-pretty text-(--plane-text-secondary)">{t("It's yours for as long as you like, with everything in it.")}</p>
            </div>
            <Show when={currentBilling() === "monthly" && !summary()?.scheduled}>
              <Button variant="secondary" disabled={!!leaving()} aria-busy={leaving() === "yearly"} onClick={() => goYearly(own())}>
                {t("Switch to yearly")}
              </Button>
            </Show>
          </div>
        )}
      </Show>

      <section class="rounded-xl bg-(--plane-layer-1) p-6 text-(--plane-text-primary) @3xl:p-9">
        <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h2 class="text-[15px] leading-6 font-medium">{t(CREATOR.name)}</h2>
          <Segmented label={t("Billing")} options={BILLING_OPTIONS} value={billing()} onChange={setBilling} class="w-fit" />
        </div>
        <p class="mt-6 flex flex-wrap items-baseline gap-x-2.5">
          <span class="text-[72px] leading-[0.94] font-medium tracking-[-0.055em] @3xl:text-[88px]">
            <RollingPrice amount={amount()} />
          </span>
          <span class="text-[17px] text-(--plane-text-tertiary)">{t("a month")}</span>
        </p>
        <p class="mt-3 text-[14px] leading-5 text-(--plane-text-secondary)">{note()}</p>
        <div class={`mt-7 h-auto! max-sm:flex-col max-sm:items-stretch max-sm:rounded-[28px] ${PILL_BOX}`}>
          <div class="min-w-0 flex-1">
            <StreamsSlider
              streams={streams()}
              billing={billing()}
              onChange={setStreams}
              fill="bg-current/6"
              knob={KNOB}
              class="text-[14px] [--knob-wide:44px] [--knob:44px] sm:[--knob-wide:112px]"
            />
          </div>
          <button
            type="button"
            class={`h-11! justify-center @3xl:min-w-44 ${PILL_BUTTON}`}
            classList={{ "animate-pulse motion-reduce:animate-none": !loaded() }}
            disabled={disabled() || !loaded()}
            aria-busy={!loaded() || leaving() === "creator"}
            onClick={choose}
          >
            {label()}
          </button>
        </div>
        <ul class="mt-8 grid gap-x-8 gap-y-4 border-t border-(--plane-text-primary)/8 pt-8 @xl:grid-flow-col @xl:grid-cols-2 @xl:grid-rows-[repeat(5,auto)]">
          <For each={creatorLines(plan())}>
            {(line) => (
              <li class="flex gap-3">
                <Check class="mt-1 size-4 shrink-0" />
                <span class="min-w-0 text-[15px] leading-6">
                  {rich(line.title, { ...line.values, b: (words: string) => <span class="font-medium">{words}</span> })}
                  <span class="block text-[13px] leading-5 text-(--plane-text-secondary)">{t(line.note, line.values)}</span>
                </span>
              </li>
            )}
          </For>
        </ul>
      </section>

      <p class="pt-1 text-center text-xs leading-5 text-balance text-muted-foreground">
        <Show when={auth.accessLevel() > 1} fallback={trialDays() > 0 ? trialLimits() : t("Cancel anytime.")}>
          <Show when={!summary()?.cancelAtPeriodEnd}>
            <button type="button" class="hover:text-foreground hover:underline focus-ring disabled:opacity-50" disabled={!!leaving() || !summary()} onClick={() => void go("free", () => openBillingPortal("cancel"))}>
              {t("Downgrade to Free")}
            </button>
          </Show>
        </Show>
      </p>

      <StartChoiceDialog
        choice={starting()}
        busy={!!leaving()}
        onClose={() => setStarting(undefined)}
        onContinue={(now) => {
          const choice = starting();
          if (choice) void go("creator", () => checkout(choice, now));
        }}
      />

      <AlertDialog open={confirmOpen()} onOpenChange={(open) => !leaving() && setConfirmOpen(open)}>
        <AlertDialogContent>
          <Show when={confirming()}>
            {(choice) => {
              const name = () => t(choice().plan.name);
              const yearly = () => choice().billing === "yearly";
              const count = () => choice().plan.clipScans;
              const moreOrFewer = () => onCreator() && !samePlan(choice());
              const date = () => (renewal() ? FULL_DATE.format(renewal()!) : "");
              const price = () => formatPrice(planPrice(choice().plan, choice().billing, accountsFor(choice().plan)));
              const title = () => {
                if (moreOrFewer()) return t("Switch to {count} streams a month?", { count: count() });
                if (!samePlan(choice())) return t("Switch to {plan}?", { plan: name() });
                return yearly() ? t("Switch to yearly billing?") : t("Switch to monthly billing?");
              };
              const words = () => {
                if (trialSwitch()) {
                  const values = { date: trialEnd() ? FULL_DATE.format(trialEnd()!) : "", plan: name(), price: price() };
                  return yearly()
                    ? t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo, billed yearly.", values)
                    : t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo.", values);
                }
                if (chargeNow()) {
                  return t("Agency and your {count} extra social accounts move to yearly billing now. You're charged for the year today, less what's left of this month.", { count: summary()?.extraAccounts ?? 0 });
                }
                if (moreOrFewer()) {
                  const values = { current: ownStreams() ?? 0, date: date(), count: count(), price: price() };
                  return yearly()
                    ? t("You keep {current} streams a month until {date}. Then it's {count}, at {price}/mo, billed yearly.", values)
                    : t("You keep {current} streams a month until {date}. Then it's {count}, at {price}/mo.", values);
                }
                if (samePlan(choice())) return t("You keep yearly billing until {date}. {plan} then costs {price}/mo, billed monthly.", { date: date(), plan: name(), price: price() });
                const values = { current: currentName(), date: date(), plan: name(), price: price() };
                return yearly()
                  ? t("You keep {current} until {date}. {plan} starts then at {price}/mo, billed yearly.", values)
                  : t("You keep {current} until {date}. {plan} starts then at {price}/mo.", values);
              };
              const confirm = () => {
                if (!trialSwitch() && !chargeNow()) return t("Switch on {date}", { date: renewal() ? DAY.format(renewal()!) : "" });
                if (moreOrFewer()) return t("Switch to {count} streams", { count: count() });
                if (!samePlan(choice())) return t("Switch to {plan}", { plan: name() });
                return yearly() ? t("Switch to yearly") : t("Switch to monthly");
              };
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{title()}</AlertDialogTitle>
                    <AlertDialogDescription>{words()}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <Button variant="secondary" disabled={!!leaving()} onClick={() => setConfirmOpen(false)}>
                      {t("Cancel")}
                    </Button>
                    <Button disabled={!!leaving()} aria-busy={leaving() === "confirm"} onClick={confirmSwitch}>
                      {confirm()}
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
