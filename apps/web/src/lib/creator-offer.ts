/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { billingAccount, startCheckout, type CheckoutFrom } from "@/lib/billing";
import { PLANS, TRIAL_DAYS, formatPrice } from "@/lib/plans";

export const CREATOR = PLANS.find((plan) => plan.id === "creator")!;

/** Creator's trial, or Creator paid today, one click from Checkout. `hold` keeps what they were doing for when they're back, and says where that is. */
export function createCreatorOffer(from: () => CheckoutFrom, onChose: (choice: string) => void, hold?: (trial: boolean) => "clips" | undefined) {
  // Also sets the currency prices are shown in, so nothing with a price shows until it answers.
  // Not a resource: reading one holds back the dialog's own effects, and it would sit there unanimated until billing answers.
  const [trialDays, setTrialDays] = createSignal<number>();
  void billingAccount().then(
    (account) => setTrialDays(account.trialDays),
    () => setTrialDays(TRIAL_DAYS),
  );
  const [opening, setOpening] = createSignal(false);
  const trial = () => (trialDays() ?? TRIAL_DAYS) > 0;
  return {
    loading: () => trialDays() === undefined,
    opening,
    /** Whether this person can still start a free trial. */
    trial,
    price: () => formatPrice(CREATOR.price.monthly),
    /** `now` skips the trial; without one left, Creator is always paid today. */
    start: async (now: boolean) => {
      const skip = trial() && now;
      onChose(skip ? "start_now" : trial() ? "start_trial" : "upgrade");
      setOpening(true);
      await startCheckout("creator", "monthly", undefined, from(), hold?.(trial() && !now), skip);
      setOpening(false);
    },
  };
}
