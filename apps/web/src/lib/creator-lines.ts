/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg } from "./i18n";
import { extraAccountPrice, formatPrice, type Plan } from "./plans";
import { PUBLISHING_PLATFORMS } from "./social";

export type PlanLine = { about: "streams" | "editor" | "captions" | "posts" | "accounts" | "storage"; title: string; note: string; values: Record<string, string | number> };

/** What Creator has in it. A title's <b> is the amount; `values` fills both. */
export function creatorLines(plan: Plan): PlanLine[] {
  return [
    { about: "streams", title: msg("<b>{count} streams</b> a month"), note: msg("For Clip Studio and VOD Studio"), values: { count: plan.clipScans } },
    { about: "editor", title: msg("The whole video editor"), note: msg("No watermark, 4K downloads"), values: {} },
    { about: "posts", title: msg("<b>Unlimited posts</b> to {count} networks"), note: msg("150 a month to X"), values: { count: PUBLISHING_PLATFORMS.length } },
    { about: "captions", title: msg("<b>{count} hours</b> of captions a month"), note: msg("In the editor and on your clips"), values: { count: plan.captionHours } },
    { about: "accounts", title: msg("<b>{count} accounts</b> and your whole team"), note: msg("More accounts are {price} a month each"), values: { count: plan.accounts, price: formatPrice(extraAccountPrice()) } },
    { about: "storage", title: msg("<b>50 GB</b> of storage"), note: msg("For your videos, clips and pictures"), values: {} },
  ];
}
