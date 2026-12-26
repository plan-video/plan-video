/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { toast } from "somoto";

import { billingAccount, startPlanNow } from "@/lib/billing";
import { intlLocale, t } from "@/lib/i18n";

/** What ending the free trial now charges, or null when it can't be told. */
export async function trialEndCharge(): Promise<string | null> {
  const summary = (await billingAccount().catch(() => null))?.summary;
  if (!summary?.trialEnd) return null;
  return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: summary.currency.toUpperCase(), trailingZeroDisplay: "stripIfInteger" }).format(summary.amount / 100);
}

/** Ends the free trial now. The plan's level and allowances follow from billing's sync. */
export function createPlanStart(onStarted: () => void) {
  const [busy, setBusy] = createSignal(false);
  const start = async () => {
    setBusy(true);
    try {
      if (!(await startPlanNow())) return;
      toast.success(t("Your plan has started"));
      onStarted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Couldn't start your plan. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };
  return { busy, start };
}
