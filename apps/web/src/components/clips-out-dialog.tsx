/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Match, Show, Switch, createResource, createSignal } from "solid-js";
import ScissorsLucide from "lucide-solid/icons/scissors";
import TvMinimalPlayLucide from "lucide-solid/icons/tv-minimal-play";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { TrialChoice, type TrialPick } from "@/components/trial-choice";
import { ChargedToday, StartPlanNowButton } from "@/components/start-plan-now";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { dashboardRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { billingAccount, startCheckout } from "@/lib/billing";
import { clipsOut, clipsOutTitle, closeClipsOut } from "@/lib/clips-allowance";
import { intlLocale, t } from "@/lib/i18n";
import { PLANS, TRIAL_DAYS, formatPrice } from "@/lib/plans";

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
  /** VOD Studio's streams to YouTube ran out, rather than Clip Studio's. */
  const vods = () => clipsOut()?.code.startsWith("vods_") ?? false;
  const spent = () => {
    const now = clipsOut();
    return now?.code === "clips_trial_spent" || now?.code === "vods_trial_spent" ? now : null;
  };
  const freeSpent = () => ["clips_free_spent", "clips_free_email", "clips_free_network", "vods_free_spent"].includes(clipsOut()?.code ?? "");
  const watermark = () => clipsOut()?.code === "clips_watermark";
  const monthSpent = () => {
    const now = clipsOut();
    return now?.code === "clips_month_spent" || now?.code === "vods_month_spent" ? now : null;
  };
  const streamsOf = (plan: (typeof PLANS)[number]) => (vods() ? plan.vodStreams : plan.clipScans);
  /** The next plan up with more streams, if there is one. */
  const bigger = () => {
    const now = monthSpent();
    return now ? PLANS.find((plan) => plan.price.monthly > 0 && streamsOf(plan) > now.allowance) : undefined;
  };
  const description = () => {
    const month = monthSpent();
    if (!month) return t("Find the best moments of your streams on Creator and up.");
    const date = resetsOn(month.resets);
    const back = vods()
      ? t("Your plan sends {count} streams a month to YouTube. They come back on {date}.", { count: month.allowance, date })
      : t("Your plan finds clips in {count} streams a month. They come back on {date}.", { count: month.allowance, date });
    const next = bigger();
    if (!next) return back;
    const more = { plan: t(next.name), count: streamsOf(next) };
    return `${back} ${vods() ? t("{plan} sends {count} streams a month to YouTube.", more) : t("{plan} finds clips in {count} streams a month.", more)}`;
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
            class="w-[400px] gap-0 rounded-xl border-border-strong bg-popover p-5 outline-none"
          >
            <div class="flex items-start justify-between">
              <div class="grid size-9 place-items-center rounded-lg bg-accent text-foreground ring-1 ring-border-strong">
                <Show when={vods()} fallback={<ScissorsLucide class="size-[18px]" stroke-width={1.75} />}>
                  <TvMinimalPlayLucide class="size-[18px]" stroke-width={1.75} />
                </Show>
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
                <TrialOffer title={clipsOutTitle(clipsOut()!)} reason={watermark() ? "watermark" : vods() ? "vods" : "clips"} onChose={chose} onComparePlans={() => seePlans("compare_plans")} />
              </Match>
              <Match when={spent()}>
                {(trial) => (
                  <>
                    <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{clipsOutTitle(trial())}</DialogTitle>
                    <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                      {(vods()
                        ? t("Your free trial sends {count} streams to YouTube. Start your plan now to keep going, or wait until the trial ends on {date}.", {
                            count: trial().allowance,
                            date: trialEnds(trial().until),
                          })
                        : t("Your free trial finds clips in {count} streams. Start your plan now to keep going, or wait until the trial ends on {date}.", {
                            count: trial().allowance,
                            date: trialEnds(trial().until),
                          }))}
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

/** Free's scan or month of VOD Studio streams is used, the scan is refused, or clips carry the watermark: Creator's trial in one step, the other plans one click away. */
function TrialOffer(props: { title: string; reason: "clips" | "watermark" | "vods"; onChose(choice: string): void; onComparePlans(): void }) {
  // Also sets the currency prices are shown in, so nothing below shows until it answers.
  const [account] = createResource(() => billingAccount().catch(() => null));
  const trial = () => (account()?.trialDays ?? TRIAL_DAYS) > 0;
  const [opening, setOpening] = createSignal(false);
  const [pick, setPick] = createSignal<TrialPick>("trial");
  const price = () => formatPrice(CREATOR.price.monthly);
  const start = async () => {
    const now = trial() && pick() === "now";
    props.onChose(now ? "start_now" : trial() ? "start_trial" : "upgrade");
    setOpening(true);
    await startCheckout("creator", "monthly", undefined, props.reason === "watermark" ? "watermark" : props.reason === "vods" ? "vods_limit" : "clips_limit", undefined, now);
    setOpening(false);
  };
  return (
    <>
      <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{props.title}</DialogTitle>
      <DialogDescription class="mt-1.5 min-h-5 text-[13px] leading-5 text-muted-foreground">
        <Show when={!account.loading}>
          {props.reason === "watermark"
            ? t("Your clips export clean on Creator.")
            : props.reason === "vods"
              ? t("Creator sends {count} streams a month to YouTube, for {price} a month.", { count: CREATOR.vodStreams, price: price() })
              : t("Creator finds clips in {count} streams a month, for {price} a month.", { count: CREATOR.clipScans, price: price() })}
        </Show>
      </DialogDescription>
      <Show when={!account.loading && trial()}>
        <TrialChoice class="mt-4" tone="panel" vods={props.reason === "vods"} pick={pick()} onPick={setPick} />
      </Show>
      <div class="mt-5 flex items-center gap-1.5">
        <Button type="button" variant="ghost" class="-ml-2.5 text-muted-foreground" onClick={props.onComparePlans}>
          {t("Compare plans")}
        </Button>
        <Button type="button" class="ml-auto" autofocus disabled={opening() || account.loading} onClick={() => void start()}>
          <span classList={{ invisible: account.loading }}>
            {trial() && pick() === "trial" ? t("Start free trial") : trial() ? t("Start {plan} now", { plan: t(CREATOR.name) }) : t("Upgrade to {plan}", { plan: t(CREATOR.name) })}
          </span>
        </Button>
      </div>
    </>
  );
}
