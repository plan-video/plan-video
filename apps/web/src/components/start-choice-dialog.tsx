/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { TrialChoice, type TrialPick } from "@/components/trial-choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import type { Billing, Plan } from "@/lib/plans";

export type StartChoice = { plan: Plan; billing: Billing; accounts?: number };

/** After "Start free trial" on a plan card: the trial, or the plan paid today for more streams, as Clip Studio offers it. */
export function StartChoiceDialog(props: { choice: StartChoice | undefined; busy?: boolean; onClose(): void; onContinue(now: boolean): void }) {
  // Kept while the dialog fades out, so its words don't empty.
  const [shown, setShown] = createSignal<StartChoice>();
  const [pick, setPick] = createSignal<TrialPick>("trial");
  createEffect(() => {
    if (!props.choice) return;
    setShown(props.choice);
    setPick("trial");
  });
  return (
    <Dialog open={!!props.choice} preventScroll={false} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          class="w-[min(420px,calc(100%-2rem))] gap-0 rounded-xl border-border-strong bg-popover p-5 outline-none"
        >
          <Show when={shown()}>
            {(choice) => (
              <>
                <div class="flex items-start justify-between gap-3">
                  <DialogTitle class="text-[15px] leading-5 font-medium text-foreground">{t("Start {plan}", { plan: t(choice().plan.name) })}</DialogTitle>
                  <Button type="button" variant="ghost" size="icon-square" class="-mt-1.5 -mr-1.5" aria-label={t("Close")} onClick={() => props.onClose()}>
                    <Icon name="close-remove" class="size-5" />
                  </Button>
                </div>
                <DialogDescription class="sr-only">{t("Start with the free trial, or start now with more streams.")}</DialogDescription>
                <TrialChoice class="mt-4" tone="panel" plan={choice().plan} billing={choice().billing} accounts={choice().accounts} pick={pick()} onPick={setPick} />
                <div class="mt-5 flex justify-end gap-1.5">
                  <Button type="button" variant="ghost" onClick={() => props.onClose()}>
                    {t("Cancel")}
                  </Button>
                  <Button type="button" autofocus disabled={props.busy} aria-busy={props.busy} onClick={() => props.onContinue(pick() === "now")}>
                    {pick() === "now" ? t("Start {plan} now", { plan: t(choice().plan.name) }) : t("Start free trial")}
                  </Button>
                </div>
              </>
            )}
          </Show>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
