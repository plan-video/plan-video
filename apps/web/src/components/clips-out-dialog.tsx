/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import ScissorsLucide from "lucide-solid/icons/scissors";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { ChargedToday, StartPlanNowButton } from "@/components/start-plan-now";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { dashboardRoute } from "@/hooks/use-project-route";
import { clipsOut, clipsOutTitle, closeClipsOut } from "@/lib/clips-allowance";
import { intlLocale, t } from "@/lib/i18n";
import { TRIAL_DAYS } from "@/lib/plans";

export function ClipsOutDialog() {
  const navigate = useNavigate();
  const seePlans = () => {
    closeClipsOut();
    navigate(dashboardRoute("billing"));
  };
  const spent = () => {
    const now = clipsOut();
    return now?.code === "clips_trial_spent" ? now : null;
  };
  const freeSpent = () => {
    const now = clipsOut();
    return now?.code === "clips_free_spent" ? now : null;
  };
  const trialEnds = (until: string) => new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric" }).format(new Date(until));

  return (
    <Show when={clipsOut()}>
      <Dialog open preventScroll={false} onOpenChange={(open) => !open && closeClipsOut()}>
        <DialogPortal>
          <DialogContent showCloseButton={false} class="w-[380px] gap-0 rounded-xl border-border-strong bg-popover p-5">
            <div class="flex items-start justify-between">
              <div class="grid size-9 place-items-center rounded-lg bg-accent text-foreground ring-1 ring-border-strong">
                <ScissorsLucide class="size-[18px]" stroke-width={1.75} />
              </div>
              <Button type="button" variant="ghost" size="icon-square" class="-mt-1 -mr-1" aria-label={t("Close")} onClick={closeClipsOut}>
                <Icon name="close-remove" class="size-5" />
              </Button>
            </div>
            <Show
              when={spent()}
              fallback={
                <>
                  <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">{clipsOutTitle(clipsOut()!)}</DialogTitle>
                  <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                    {freeSpent() ? t("Start a {days}-day free trial to find clips in {count} more streams.", { days: TRIAL_DAYS, count: freeSpent()!.allowance }) : t("Find the best moments of your streams on Creator and up.")}
                  </DialogDescription>
                  <div class="mt-5 flex justify-end gap-1.5">
                    <Button type="button" variant="ghost" onClick={closeClipsOut}>
                      {t("Not now")}
                    </Button>
                    <Button type="button" autofocus onClick={seePlans}>
                      {freeSpent() ? t("Start free trial") : t("See plans")}
                    </Button>
                  </div>
                </>
              }
            >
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
                    <Button type="button" variant="ghost" onClick={closeClipsOut}>
                      {t("Not now")}
                    </Button>
                    <StartPlanNowButton onStarted={closeClipsOut} />
                  </div>
                </>
              )}
            </Show>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </Show>
  );
}
