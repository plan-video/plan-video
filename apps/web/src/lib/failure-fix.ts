/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { Delivery } from "@/components/calendar/types";
import { msg } from "@/lib/i18n";

// Word for word OVER_MONTH in services/publisher/plans.mjs (plans.test.mjs checks), so it shows translated.
export const OVER_PLAN = msg(
  "On the Free plan, plan.video sends 10 posts a month across your accounts, and this month's are used, so this one wasn't sent. Upgrade for unlimited posts.",
);
export const overPlan = (delivery: Delivery) => delivery.state === "failed" && delivery.error === OVER_PLAN;

/** What fixes a failed post: connecting the account again, changing the post, or sending it again as it is. */
export type FailureFix = "reconnect" | "edit" | "retry";

// Read from the publisher's English (services/publisher/network-words.mjs and its networks): a login problem
// sends people to Connections, and a problem with the post says what to change in it.
const RECONNECT = /\bConnections\b|\bconnect (it|the account|the channel|the Page) again\b/i;
const CHANGE =
  /\b(too (large|long|short|small)|can be [\d,]+|characters|Shorten|Attach|Add an? |Write something|Pick (who|which|a cover|another)|Crop|Trim|Export (it|the)|Change (the|it)|Remove some|isn't right|has nothing|needs? (a|pictures)|Check its format|leave \w+ off|Use (a smaller|pictures))/;

export function failureFix(delivery: Delivery): FailureFix {
  const words = delivery.state === "failed" && !overPlan(delivery) ? (delivery.error ?? "") : "";
  if (RECONNECT.test(words)) return "reconnect";
  return CHANGE.test(words) ? "edit" : "retry";
}
