/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Match, Show, Switch } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PictureOffer, TrialSpentDialog, type PictureOfferOf } from "@/components/picture-offer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/context/auth";
import { dashboardRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { clipsOut, clipsOutTitle, closeClipsOut, wantedScan, type ClipsOut } from "@/lib/clips-allowance";
import { holdScan } from "@/lib/held-scan";
import { intlLocale, t } from "@/lib/i18n";
import { PLANS } from "@/lib/plans";

const TITLE = "pr-9 text-[17px] leading-6 font-semibold tracking-[-0.01em] text-pretty text-foreground";

export function ClipsOutDialog() {
  const navigate = useNavigate();
  const auth = useAuth();
  const chose = (choice: string) => {
    const code = clipsOut()?.code;
    if (code) track("clips_limit_chosen", { code, choice, ...(wantedScan() ? { at: "find" } : {}) });
  };
  const hold = (trial: boolean) => {
    const scan = wantedScan();
    const userId = auth.user()?.id;
    if (!scan || !userId) return undefined;
    holdScan(userId, { ...scan, trial });
    return "clips" as const;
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
  const offered = () => {
    const now = clipsOut();
    return now ? OFFERED[now.code] : undefined;
  };
  /** Said over the offer when something ran out or was refused; what was asked for in the editor needs no reason. */
  const reason = () => {
    const now = clipsOut();
    return now && "allowance" in now ? clipsOutTitle(now) : undefined;
  };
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
      <Switch
        fallback={
          <Dialog open preventScroll={false} onOpenChange={(open) => !open && dismiss()}>
            <DialogPortal>
              <DialogContent
                showCloseButton={false}
                // Focusing a button on open draws its ring, since nothing has been clicked yet.
                onOpenAutoFocus={(event: Event) => {
                  event.preventDefault();
                  (event.currentTarget as HTMLElement).focus();
                }}
                class="w-[420px] gap-0 rounded-xl border-border-strong bg-popover p-5 outline-none"
              >
                <Button type="button" variant="ghost" size="icon-square" class="absolute top-4 right-4 text-muted-foreground" aria-label={t("Close")} onClick={dismiss}>
                  <Icon name="close-remove" class="size-5" />
                </Button>
                <DialogTitle class={TITLE}>{clipsOutTitle(clipsOut()!)}</DialogTitle>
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
              </DialogContent>
            </DialogPortal>
          </Dialog>
        }
      >
        <Match when={offered()}>
          {(of) => <PictureOffer of={of()} reason={reason()} onChose={chose} onHold={hold} onComparePlans={() => seePlans("compare_plans")} onClose={dismiss} />}
        </Match>
        <Match when={spent()}>
          {(trial) => (
            <TrialSpentDialog
              of={vods() ? "vods" : "clips"}
              reason={clipsOutTitle(trial())}
              text={t("Start your plan now to keep going, or wait until the trial ends on {date}.", { date: trialEnds(trial().until) })}
              onStarted={() => {
                chose("plan_started");
                closeClipsOut();
              }}
              onClose={dismiss}
            />
          )}
        </Match>
      </Switch>
    </Show>
  );
}

/** Everything answered with Creator's trial. */
const OFFERED: Partial<Record<ClipsOut["code"], PictureOfferOf>> = {
  clips_watermark: "watermark",
  timeline_export: "timeline",
  own_styles: "styles",
  clips_free_spent: "clips",
  clips_free_email: "clips",
  clips_free_network: "clips",
  vods_free_spent: "vods",
};
