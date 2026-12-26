/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import CaptionsLucide from "lucide-solid/icons/captions";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { TrialSpentDialog } from "@/components/picture-offer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/context/auth";
import { dashboardRoute } from "@/hooks/use-project-route";
import { captionTime, captionsOut, captionsOutMessage, closeCaptionsOut } from "@/lib/caption-allowance";
import { t } from "@/lib/i18n";
import { PLANS, planOfLevel } from "@/lib/plans";

export function CaptionsOutDialog() {
  const auth = useAuth();
  const navigate = useNavigate();
  const next = () => {
    const level = auth.accessLevel();
    return level >= PLANS.length ? null : planOfLevel(level + 1);
  };

  const upgrade = () => {
    closeCaptionsOut();
    navigate(dashboardRoute("billing"));
  };

  const title = () => (captionsOut()?.clip !== undefined ? t("Not enough auto-captions left") : t("You're out of auto-captions"));

  return (
    <Show when={captionsOut()}>
      {(out) => (
        <Show
          // A trial's hour is the same on every plan, so only starting the plan gives more.
          when={!out().trial}
          fallback={<TrialSpentDialog of="captions" reason={title()} text={captionsOutMessage(out())} onStarted={closeCaptionsOut} onClose={closeCaptionsOut} />}
        >
          <Dialog open preventScroll={false} onOpenChange={(open) => !open && closeCaptionsOut()}>
            <DialogPortal>
              <DialogContent showCloseButton={false} class="w-[380px] gap-0 rounded-xl border-border-strong bg-popover p-5">
                <div class="flex items-start justify-between">
                  <div class="grid size-9 place-items-center rounded-lg bg-accent text-foreground ring-1 ring-border-strong">
                    <CaptionsLucide class="size-[18px]" stroke-width={1.75} />
                  </div>
                  <Button type="button" variant="ghost" size="icon-square" class="-mt-1 -mr-1" aria-label={t("Close")} onClick={closeCaptionsOut}>
                    <Icon name="close-remove" class="size-5" />
                  </Button>
                </div>
                <DialogTitle class="mt-4 text-[15px] leading-5 font-medium text-foreground">
                  {title()}
                </DialogTitle>
                <DialogDescription class="mt-1.5 text-[13px] leading-5 text-muted-foreground">{captionsOutMessage(out())}</DialogDescription>
                <Show when={next()}>
                  {(plan) => (
                    <p class="mt-3 text-[13px] leading-5 text-muted-foreground">
                      {t("{plan} comes with {hours} of auto-captions a month.", { plan: t(plan().name), hours: captionTime(plan().captionHours * 3600) })}
                    </p>
                  )}
                </Show>
                <div class="mt-5 flex justify-end gap-1.5">
                  <Show
                    when={next()}
                    fallback={
                      <Button type="button" autofocus onClick={closeCaptionsOut}>
                        {t("OK")}
                      </Button>
                    }
                  >
                    {(plan) => (
                      <>
                        <Button type="button" variant="ghost" onClick={closeCaptionsOut}>
                          {t("Not now")}
                        </Button>
                        <Button type="button" autofocus onClick={upgrade}>
                          {t("Upgrade to {plan}", { plan: t(plan().name) })}
                        </Button>
                      </>
                    )}
                  </Show>
                </div>
              </DialogContent>
            </DialogPortal>
          </Dialog>
        </Show>
      )}
    </Show>
  );
}
