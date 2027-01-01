/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Check from "lucide-solid/icons/check";
import { For, Show, createEffect, createResource, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Segmented } from "@/components/publish/controls";
import { showPurchaseSuccess } from "@/components/purchase-success";
import { RollingPrice } from "@/components/rolling-price";
import { StartChoiceDialog } from "@/components/start-choice-dialog";
import { StreamsSlider } from "@/components/streams-slider";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { billingAccount, keepPlan, openBillingPortal, startCheckout, type PaidPlan } from "@/lib/billing";
import { creatorLines, freeLines } from "@/lib/creator-lines";
import { msg, t } from "@/lib/i18n";
import { CREATOR, FREE, PLANS, STREAM_STEPS, TRIAL_DAYS, YEARLY_PERCENT, creatorWith, formatPrice, planOfLevel, planPrice, priceNote, trialFits, trialLimits, trialNote, type Billing, type Plan } from "@/lib/plans";
import { zonedFormat } from "@/lib/time-zone";

const BILLING_OPTIONS: readonly { id: Billing; label: string; badge?: string }[] = [
  { id: "monthly", label: msg("Monthly") },
  { id: "yearly", label: msg("Yearly"), badge: `-${YEARLY_PERCENT}` },
];

const FULL_DATE = zonedFormat({ month: "long", day: "numeric", year: "numeric" });
const DAY = zonedFormat({ month: "long", day: "numeric" });

/** What the slider starts on for someone who has fewer. */
const MORE_STREAMS = 50;

/** Creator as bought before streams were picked, with its own number in each studio. */
const OLD_CREATOR = PLANS[1]!;

type Choice = { plan: Plan; billing: Billing };

const planNamed = (id: PaidPlan) => (id === "creator" ? CREATOR : planOfLevel(id === "pro" ? 3 : 4));

type CardAction = { label: string; busy?: boolean; disabled?: boolean; primary?: boolean; onClick: () => void };

/** One plan, `lit` when it's the one that stands out. Without an action, `state` says why there's nothing to press. */
function PlanCard(props: { name: string; price: number; note: string; lit: boolean; loading: boolean; state: string; action?: CardAction; streams: string; lines: string[]; children?: JSX.Element }) {
  return (
    <section
      aria-label={t(props.name)}
      class="flex flex-col rounded-xl p-6 text-(--plane-text-primary) @5xl:p-7"
      classList={{ "bg-(--plane-layer-2) inset-ring inset-ring-(--plane-border-strong)": props.lit, "bg-(--plane-layer-1)": !props.lit }}
    >
      <h2 class="text-[17px] leading-6 font-medium">{t(props.name)}</h2>
      <p class="mt-5 flex flex-wrap items-baseline gap-x-2">
        <span class="text-[48px] leading-none font-medium tracking-[-0.045em]">
          <RollingPrice amount={props.price} />
        </span>
        <span class="text-[15px] text-(--plane-text-secondary)">{t("a month")}</span>
      </p>
      <p class="mt-3 text-[13px] leading-5 text-(--plane-text-secondary)">{props.note}</p>
      <Show
        when={!props.loading && props.action}
        fallback={
          <p
            aria-busy={props.loading}
            class="mt-6 grid h-10 place-items-center rounded-md bg-(--plane-layer-transparent-hover) px-3 text-[13px] font-medium text-(--plane-text-secondary)"
            classList={{ "animate-pulse motion-reduce:animate-none": props.loading }}
          >
            {props.loading ? "" : props.state}
          </p>
        }
      >
        {(action) => (
          <Button class="mt-6 h-10 w-full text-[13px]" variant={action().primary ? "default" : "secondary"} disabled={action().disabled} aria-busy={action().busy} onClick={() => action().onClick()}>
            {action().label}
          </Button>
        )}
      </Show>
      <p class="mt-7 text-[15px] leading-6 font-medium tabular-nums">{props.streams}</p>
      {props.children}
      <ul class="mt-4 grid gap-y-3">
        <For each={props.lines}>
          {(line) => (
            <li class="flex gap-2.5 text-[14px] leading-5 text-pretty text-(--plane-text-secondary)">
              <Check class="mt-0.5 size-4 shrink-0 text-(--plane-text-tertiary)" />
              {line}
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

export function DashboardPlansView() {
  const auth = useAuth();
  const [billing, setBilling] = createSignal<Billing>("monthly");
  const [streams, setStreams] = createSignal(MORE_STREAMS);
  // The trial whose button was pressed, asked whether to start now instead.
  const [starting, setStarting] = createSignal<Choice>();
  // Which button is busy, so a second click doesn't start another checkout.
  const [leaving, setLeaving] = createSignal<string>();
  // Kept while the dialog fades out, so its words don't empty.
  const [confirming, setConfirming] = createSignal<Choice>();
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  // When the asked switch happens, frozen so the words hold while the dialog closes: with the trial's end, charged here now, after Stripe's own page, or at the renewal.
  const [when, setWhen] = createSignal<"trial" | "now" | "stripe" | "renewal">("renewal");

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
  /** Once billing has answered, so Creator as it's sold doesn't show as the older one while loading. */
  const onOldCreator = () => onCreator() && !!account.latest && !summary()?.streams;
  const creator = () => (onOldCreator() ? OLD_CREATOR : CREATOR);
  /** Past the 20 on Creator's card, or without the 30 that are less than an older Creator has in each studio. */
  const steps = () => STREAM_STEPS.filter((count) => count !== creator().clipScans);
  const currentName = () => t(ownPlan().name);
  const extraAccounts = () => summary()?.extraAccounts ?? auth.extraAccounts();
  /** Extra accounts stay with the plan they were bought on. */
  const accountsFor = (plan: Plan) => (plan.id === ownPlan().id && extraAccounts() > 0 ? plan.accounts + extraAccounts() : undefined);

  createEffect(on(() => summary()?.streams, (own) => own && own > CREATOR.clipScans && setStreams(creatorWith(own).clipScans)));
  createEffect(on(currentBilling, (own) => own && setBilling(own)));

  const choiceOf = (plan: Plan): Choice => ({ plan, billing: billing() });
  const samePlan = (choice: Choice) => choice.plan.id === ownPlan().id && (choice.plan.id !== "creator" || (onOldCreator() ? choice.plan === OLD_CREATOR : choice.plan.clipScans === ownStreams()));
  const isCurrent = (choice: Choice) => samePlan(choice) && (!currentBilling() || choice.billing === currentBilling());
  const downgrade = (choice: Choice) =>
    samePlan(choice) ? choice.billing === "monthly" && currentBilling() === "yearly" : !!kept() || (onCreator() && choice.plan.clipScans < ownStreams()!);
  const starts = (choice: Choice) => {
    const next = summary()?.scheduled;
    return next?.plan === choice.plan.id && next.billing === choice.billing && (next.plan !== "creator" || (next.streams ? next.streams === choice.plan.clipScans && choice.plan !== OLD_CREATOR : choice.plan === OLD_CREATOR)) ? next.at : undefined;
  };
  const onTrial = (choice: Choice) => trialDays() > 0 && trialFits(choice.plan, choice.billing);
  /** On a paid plan nothing is billed for, so there's no date a smaller plan could start on. */
  const unbilled = () => auth.accessLevel() > 1 && !summary();

  const stateOf = (choice: Choice) => {
    if (isCurrent(choice)) return t("Current plan");
    const at = starts(choice);
    return at === undefined ? t("Included in {plan}", { plan: currentName() }) : t("Starts {date}", { date: DAY.format(at) });
  };
  const labelOf = (choice: Choice) => {
    if (samePlan(choice)) return choice.billing === "yearly" ? t("Switch to yearly") : t("Switch to monthly");
    const more = choice.plan.clipScans > CREATOR.clipScans;
    if (onCreator() || (kept() && more)) return t("Switch to {count} streams", { count: choice.plan.clipScans });
    if (kept()) return t("Switch to {plan}", { plan: t(CREATOR.name) });
    if (onTrial(choice)) return t("Start free trial");
    return more ? t("Upgrade") : t("Upgrade to {plan}", { plan: t(CREATOR.name) });
  };
  /** Billing answered, and has nothing for the plan they're on. */
  const given = () => unbilled() && loaded() && !!account.latest;
  const noteOf = (choice: Choice) => {
    if (isCurrent(choice) && given()) return t("No active subscription");
    return choice.plan !== FREE && onTrial(choice) ? trialNote(choice.plan, choice.billing) : priceNote(choice.plan, choice.billing, accountsFor(choice.plan));
  };
  /** What they pay, which for a plan bought before the prices changed isn't what it costs now. */
  const amountOf = (choice: Choice) => {
    if (isCurrent(choice) && given()) return 0;
    const paid = isCurrent(choice) ? summary() : undefined;
    return paid?.amount ? paid.amount / 100 / (paid.billingPeriod === "year" ? 12 : 1) : planPrice(choice.plan, choice.billing, accountsFor(choice.plan));
  };

  /** The parts of a card for a plan they can pick or already have. */
  const card = (id: string, plan: Plan, primary: boolean) => {
    const choice = choiceOf(plan);
    const fixed = isCurrent(choice) || starts(choice) !== undefined || (unbilled() && downgrade(choice));
    return {
      price: amountOf(choice),
      note: noteOf(choice),
      loading: !loaded(),
      state: stateOf(choice),
      action: fixed ? undefined : { label: labelOf(choice), busy: leaving() === id, disabled: !!leaving(), primary: primary && !downgrade(choice), onClick: () => choose(id, choice) },
    };
  };
  const toFree = (): CardAction | undefined =>
    summary() && !summary()!.cancelAtPeriodEnd ? { label: t("Downgrade to Free"), busy: leaving() === "free", disabled: !!leaving(), onClick: cancel } : undefined;
  const cancel = () => void go("free", () => openBillingPortal("cancel"));
  const more = () => creatorWith(streams());
  const moreIsOwn = () => (summary()?.streams ?? 0) > CREATOR.clipScans;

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
    startCheckout(choice.plan.id as PaidPlan, choice.billing, accountsFor(choice.plan), "plans", undefined, now, choice.plan.id === "creator" && choice.plan !== OLD_CREATOR ? choice.plan.clipScans : undefined);

  /** Theirs can't be bought any more, so there's no way back to it. */
  const leavesForGood = (choice: Choice) => (!!kept() || onOldCreator()) && !samePlan(choice);

  const ask = (choice: Choice, how: "now" | "stripe" | "renewal") => {
    setConfirming(choice);
    setWhen(trialEnd() ? "trial" : how);
    setConfirmOpen(true);
  };

  const choose = (id: string, choice: Choice) => {
    if (trialEnd() || downgrade(choice)) return ask(choice, "renewal");
    // Stripe's confirm page moves one line only, so a plan with extra accounts is charged and confirmed here.
    if (accountsFor(choice.plan)) return ask(choice, "now");
    if (leavesForGood(choice)) return ask(choice, "stripe");
    if (onTrial(choice)) return setStarting(choice);
    void go(id, () => checkout(choice));
  };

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
      const upgraded = !!done.updated && !samePlan(choice) && when() === "now";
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
    <div class="@container mx-auto flex w-full max-w-[1180px] flex-col gap-4">
      <Show when={pending()}>
        {(line) => (
          <p class="text-center text-[13px] leading-5 text-balance text-muted-foreground">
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
          </p>
        )}
      </Show>
      <Show when={!pending() && billing() === "monthly" && comeback()}>
        {(offer) => (
          <p class="text-center text-[13px] leading-5 text-balance text-muted-foreground">
            <span class="font-medium text-foreground">{t("{percent}% off your first month", { percent: offer().percent })}</span>{" "}
            {t("comes off at checkout, until {date}.", { date: DAY.format(offer().until) })}
          </p>
        )}
      </Show>

      <Segmented label={t("Billing")} options={BILLING_OPTIONS} value={billing()} onChange={setBilling} class="mx-auto mb-2 w-fit [&>button]:h-8 [&>button]:px-4 [&>button]:text-[13px]" />

      <div class="mx-auto grid w-full gap-4 @max-3xl:max-w-[520px] @3xl:grid-cols-3">
        <Show
          when={kept()}
          fallback={
            <PlanCard
              name={FREE.name}
              price={0}
              note={priceNote(FREE, billing())}
              lit={false}
              loading={!loaded()}
              state={auth.accessLevel() > 1 ? (summary() ? t("Starts {date}", { date: DAY.format(renewal()!) }) : t("Included in {plan}", { plan: currentName() })) : t("Current plan")}
              action={toFree()}
              streams={t("{count} stream to try", { count: FREE.clipScans })}
              lines={freeLines()}
            />
          }
        >
          {(own) => <PlanCard name={own().name} {...card("own", own(), true)} lit streams={t("{count} streams in each studio", { count: own().clipScans })} lines={creatorLines(own(), accountsFor(own()))} />}
        </Show>
        <PlanCard
          name={creator().name}
          {...card("creator", creator(), true)}
          lit={!kept() && !moreIsOwn()}
          streams={onOldCreator() ? t("{count} streams in each studio", { count: OLD_CREATOR.clipScans }) : t("{count} streams a month", { count: CREATOR.clipScans })}
          lines={creatorLines(creator(), accountsFor(creator()))}
        />
        <PlanCard
          name={onOldCreator() ? msg("Streams a month") : msg("More streams")}
          {...card("more", more(), onCreator())}
          lit={moreIsOwn()}
          streams={t("{count} streams a month", { count: streams() })}
          lines={[t("Everything in Creator"), t("Shared by both studios"), t("Change or cancel any time")]}
        >
          <StreamsSlider streams={streams()} billing={billing()} onChange={setStreams} steps={steps()} marks class="mt-5 mb-2" />
        </PlanCard>
      </div>

      <p class="mx-auto max-w-[640px] pt-1 text-center text-xs leading-5 text-balance text-muted-foreground">
        <Show when={auth.accessLevel() > 1} fallback={trialDays() > 0 ? trialLimits() : t("Cancel anytime.")}>
          <Show when={kept()}>
            {t("Your {plan} plan stays as it is for as long as you keep it.", { plan: currentName() })}{" "}
            <Show when={toFree()}>
              <button type="button" class="text-foreground hover:underline focus-ring disabled:opacity-50" disabled={!!leaving()} onClick={cancel}>
                {t("Downgrade to Free")}
              </button>
            </Show>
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
                if (when() === "trial") {
                  const values = { date: trialEnd() ? FULL_DATE.format(trialEnd()!) : "", plan: name(), price: price() };
                  return yearly()
                    ? t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo, billed yearly.", values)
                    : t("Nothing is charged now. Your free trial still ends on {date}, then {plan} costs {price}/mo.", values);
                }
                if (when() === "stripe") return t("You get {count} streams a month, shared by both studios, instead of {own} in each.", { count: count(), own: OLD_CREATOR.clipScans });
                if (when() === "now" && samePlan(choice())) {
                  return t("{plan} and your {count} extra social accounts move to yearly billing now. You're charged for the year today, less what's left of this month.", { plan: name(), count: extraAccounts() });
                }
                if (when() === "now") {
                  const values = { count: count(), price: price() };
                  return yearly()
                    ? t("You get {count} streams a month from today, at {price}/mo, billed yearly. You're charged now, less what's left of what you've paid.", values)
                    : t("You get {count} streams a month from today, at {price}/mo. You're charged now, less what's left of what you've paid.", values);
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
                if (when() === "stripe") return t("Continue");
                if (when() === "renewal") return t("Switch on {date}", { date: renewal() ? DAY.format(renewal()!) : "" });
                if (moreOrFewer()) return t("Switch to {count} streams", { count: count() });
                if (!samePlan(choice())) return t("Switch to {plan}", { plan: name() });
                return yearly() ? t("Switch to yearly") : t("Switch to monthly");
              };
              return (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{title()}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {words()}
                      <Show when={leavesForGood(choice())}> {t("The plan you have now isn't sold any more, so you can't switch back to it.")}</Show>
                    </AlertDialogDescription>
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
