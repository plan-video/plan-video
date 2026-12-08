/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createResource, createSignal } from "solid-js";
import { toast } from "somoto";

import { Button } from "@/components/ui/button";
import { billingAccount, startPlanNow } from "@/lib/billing";
import { intlLocale, t } from "@/lib/i18n";

/** What ending the free trial now charges, said before the button that does it. Nothing while it's unknown. */
export function ChargedToday() {
  const [account] = createResource(() => billingAccount().catch(() => null));
  const price = () => {
    const summary = account()?.summary;
    if (!summary?.trialEnd) return null;
    return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: summary.currency.toUpperCase() }).format(summary.amount / 100);
  };
  return (
    <Show when={price()}>
      {(amount) => <p class="mt-3 text-[13px] leading-5 text-muted-foreground">{t("Starting now charges {price} to your card today.", { price: amount() })}</p>}
    </Show>
  );
}

/** Ends the free trial now. The plan's level and allowances follow from billing's sync. */
export function StartPlanNowButton(props: { onStarted: () => void }) {
  const [busy, setBusy] = createSignal(false);
  const start = async () => {
    setBusy(true);
    try {
      if (!(await startPlanNow())) return;
      toast.success(t("Your plan has started"));
      props.onStarted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Couldn't start your plan. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" autofocus disabled={busy()} onClick={() => void start()}>
      {t("Start my plan now")}
    </Button>
  );
}
