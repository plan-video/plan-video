/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, Suspense, lazy } from "solid-js";

import type { Billing, Plan } from "@/lib/plans";

// The website's pricing page has it too, and most people there never open it.
const StartOffer = lazy(() => import("./picture-offer").then((module) => ({ default: module.StartOffer })));

export type StartChoice = { plan: Plan; billing: Billing; accounts?: number };

/** After "Start free trial" on a plan card: the trial, or the plan paid today for more streams, as Clip Studio offers it. */
export function StartChoiceDialog(props: { choice: StartChoice | undefined; busy?: boolean; onClose(): void; onContinue(now: boolean): void }) {
  return (
    <Show when={props.choice}>
      {(choice) => (
        <Suspense>
          <StartOffer choice={choice()} busy={props.busy} onClose={props.onClose} onContinue={props.onContinue} />
        </Suspense>
      )}
    </Show>
  );
}
