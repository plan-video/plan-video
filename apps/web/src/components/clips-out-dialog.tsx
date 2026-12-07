/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Match, Show, Switch, createResource, createSignal } from "solid-js";
import ScissorsLucide from "lucide-solid/icons/scissors";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { ChargedToday, StartPlanNowButton } from "@/components/start-plan-now";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { dashboardRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { billingAccount, startCheckout } from "@/lib/billing";
import { clipsOut, clipsOutTitle, closeClipsOut } from "@/lib/clips-allowance";
import { intlLocale, t } from "@/lib/i18n";
import { PLANS, TRIAL_CLIP_SCANS, TRIAL_DAYS, formatPrice } from "@/lib/plans";

const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

export function ClipsOutDialog() {
  const navigate = useNavigate();
  const chose = (choice: string) => {
    const code = clipsOut()?.code;
    if (code) track("clips_limit_chosen", { code, choice });
  };
  const seePlans = (choice: string) => {
    chose(choice);
    closeClipsOut();
    navigate(dashboardRoute("billing"));
  };
  const dismiss = () => {
    chose("not_now");
    closeClipsOut();
  };
  const spent = () => {
    const now = clipsOut();
    return now?.code === "clips_trial_spent" ? now : null;
  };
  const freeSpent = () => clipsOut()?.code === "clips_free_spent";
  const watermark = () => clipsOut()?.code === "clips_watermark";
  const monthSpent = () => {
    const now = clipsOut();
    return now?.code === "clips_month_spent" ? now : null;
  };
  /** The next plan up that finds clips in more streams, if there is one. */
  const bigger = () => {
    const now = monthSpent();
    return now ? PLANS.find((plan) => plan.price.monthly > 0 && plan.clipScans > now.allowance) : undefined;
  };
  const description = () => {
    const month = monthSpent();
    if (!month) return t("Find the best moments of your streams on Creator and up.");
    const back = t("Your plan finds clips in {count} streams a month. They come back on {date}.", { count: month.allowance, date: resetsOn(month.resets) });
    const next = bigger();
    return next ? `${back} ${t("{plan} finds clips in {count} streams a month.", { plan: t(next.name), count: next.clipScans })}` : back;
  };
  const resetsOn = (at: string) => new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(at));
  const trialEnds = (until: string) => new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric" }).format(new Date(until));

  return (
    <Show when={clipsOut()}>
      <Dialog open preventScroll={false} onOpenChange={(open) => !open && dismiss()}>
        <DialogPortal>
          <DialogContent
            showCloseButton={false}
            // Focusing a button on open draws its ring, since nothing has been clicked yet.
            onOpenAutoFocus={(event: Event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            class="w-[380px] gap-0 rounded-xl border-border-strong bg-popover p-5 outline-none"
          >
            <div class="flex items-start justify-between">
              <div class="grid size-9 place-items-center rounded-lg bg-accent text-foreground ring-1 ring-border-strong">
                <ScissorsLucide class="size-[18px]" stroke-width={1.75} />
              </div>
              <Button type="button" variant="ghost" size="icon-square" class="-mt-1 -mr-1" aria-label={t("Close")} onClick={dismiss}>
                <Icon name="close-remove" class="size-5" />
              </Button>
            </div>
            <Switch
              fallback={
                <>
                  <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{clipsOutTitle(clipsOut()!)}</DialogTitle>
                  <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">{description()}</DialogDescription>
                  <div class="mt-5 flex justify-end gap-1.5">
                    <Show
                      when={!monthSpent() || bigger()}
                      fallback={
                        <Button type="button" autofocus onClick={dismiss}>
                          {t("Got it")}
                        </Button>
                      }
                    >
                      <Button type="button" variant="ghost" onClick={dismiss}>
                        {t("Not now")}
                      </Button>
                      <Button type="button" autofocus onClick={() => seePlans("see_plans")}>
                        {t("See plans")}
                      </Button>
                    </Show>
                  </div>
                </>
              }
            >
              <Match when={freeSpent() || watermark()}>
                <TrialOffer watermark={watermark()} onChose={chose} onComparePlans={() => seePlans("compare_plans")} />
              </Match>
              <Match when={spent()}>
                {(trial) => (
                  <>
                    <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{clipsOutTitle(trial())}</DialogTitle>
                    <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                      {t("Your free trial finds clips in {count} streams. Start your plan now to keep going, or wait until the trial ends on {date}.", {
                        count: trial().allowance,
                        date: trialEnds(trial().until),
                      })}
                    </DialogDescription>
                    <ChargedToday />
                    <div class="mt-5 flex justify-end gap-1.5">
                      <Button type="button" variant="ghost" onClick={dismiss}>
                        {t("Not now")}
                      </Button>
                      <StartPlanNowButton
                        onStarted={() => {
                          chose("plan_started");
                          closeClipsOut();
                        }}
                      />
                    </div>
                  </>
                )}
              </Match>
            </Switch>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </Show>
  );
}

/** Free's scan is used, or its clips carry the watermark: Creator's trial in one step, the other plans one click away. */
function TrialOffer(props: { watermark: boolean; onChose(choice: string): void; onComparePlans(): void }) {
  // Before it answers, the trial a new account gets, as on the plans page. Also sets the currency prices are shown in.
  const [account] = createResource(() => billingAccount().catch(() => null));
  const trial = () => (account.loading ? true : (account()?.trialDays ?? TRIAL_DAYS) > 0);
  const [opening, setOpening] = createSignal(false);
  const price = () => formatPrice(CREATOR.price.monthly);
  const start = async () => {
    props.onChose(trial() ? "start_trial" : "upgrade");
    setOpening(true);
    await startCheckout("creator", "monthly", undefined, props.watermark ? "watermark" : "clips_limit");
    setOpening(false);
  };
  return (
    <>
      <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{props.watermark ? t("Export clips without the watermark") : t("You've used your free stream scan")}</DialogTitle>
      <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">
        <Show
          when={trial()}
          fallback={
            props.watermark
              ? t("Creator exports your clips clean and finds clips in {count} streams a month, for {price} a month.", { count: CREATOR.clipScans, price: price() })
              : t("Creator finds clips in {count} streams a month, for {price} a month.", { count: CREATOR.clipScans, price: price() })
          }
        >
          {props.watermark
            ? t("Try Creator free for {days} days: your clips export clean, and you can find clips in {count} more streams. Then {price} a month.", { days: TRIAL_DAYS, count: TRIAL_CLIP_SCANS, price: price() })
            : t("Try Creator free for {days} days to find clips in {count} more streams. Then {price} a month.", { days: TRIAL_DAYS, count: TRIAL_CLIP_SCANS, price: price() })}
        </Show>
      </DialogDescription>
      <div class="mt-5 flex items-center gap-1.5">
        <Button type="button" variant="ghost" class="-ml-2.5 text-muted-foreground" onClick={props.onComparePlans}>
          {t("Compare plans")}
        </Button>
        <Button type="button" class="ml-auto" autofocus disabled={opening()} onClick={() => void start()}>
          {trial() ? t("Start free trial") : t("Upgrade to {plan}", { plan: t(CREATOR.name) })}
        </Button>
      </div>
    </>
  );
}
