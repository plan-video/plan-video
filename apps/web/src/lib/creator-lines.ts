/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg, t } from "./i18n";
import { extraAccountPrice, formatPrice, type Plan } from "./plans";
import { PUBLISHING_PLATFORMS } from "./social";

export type PlanLine = { title: string; values: Record<string, string | number> };

/** What Creator has in it, with the part that matters in <b>. */
export function creatorLines(plan: Plan): PlanLine[] {
  return [
    { title: msg("<b>{count} streams</b> a month"), values: { count: plan.clipScans } },
    { title: msg("<b>The whole video editor</b> in 4K, no watermark"), values: {} },
    { title: msg("<b>{count} hours</b> of captions a month"), values: { count: plan.captionHours } },
    { title: msg("<b>Unlimited posts</b> to {count} networks"), values: { count: PUBLISHING_PLATFORMS.length } },
    { title: msg("<b>{count} accounts</b> and your whole team"), values: { count: plan.accounts } },
    { title: msg("<b>50 GB</b> of storage"), values: {} },
  ];
}

/** The two limits those lines leave out. */
export const creatorLimits = () => t("Up to 150 posts a month to X. More accounts are {price} a month each.", { price: formatPrice(extraAccountPrice()) });
