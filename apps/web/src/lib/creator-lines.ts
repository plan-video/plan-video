/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg } from "./i18n";
import { FREE, FREE_POSTS_PER_MONTH, PAID_NETWORKS, extraAccountPrice, formatPrice, type Plan } from "./plans";
import { PUBLISHING_PLATFORMS } from "./social";

export type PlanLine = { title: string; note: string; values: Record<string, string | number> };

/** What Free has in it, in the order of Creator's first lines. A title's <b> is the amount; `values` fills both. */
export const FREE_LINES: PlanLine[] = [
  { title: msg("<b>{count} stream</b> to try"), note: msg("In each of Clip Studio and VOD Studio"), values: { count: FREE.clipScans } },
  { title: msg("The whole video editor"), note: msg("A small watermark, 1080p downloads"), values: {} },
  { title: msg("<b>{count} minutes</b> of captions a month"), note: msg("In the editor and on your clips"), values: { count: FREE.captionHours * 60 } },
  {
    title: msg("<b>{posts} posts</b> a month to {count} networks"),
    note: msg("Every network but X"),
    values: { posts: FREE_POSTS_PER_MONTH, count: PUBLISHING_PLATFORMS.filter((network) => !PAID_NETWORKS.has(network)).length },
  },
  { title: msg("<b>{count} accounts</b>"), note: msg("And 5 GB of storage"), values: { count: FREE.accounts } },
];

/** What Creator has in it, marked up the same. */
export function creatorLines(plan: Plan): PlanLine[] {
  return [
    { title: msg("<b>{count} streams</b> a month"), note: msg("For Clip Studio and VOD Studio"), values: { count: plan.clipScans } },
    { title: msg("The whole video editor"), note: msg("No watermark, 4K downloads"), values: {} },
    { title: msg("<b>{count} hours</b> of captions a month"), note: msg("In the editor and on your clips"), values: { count: plan.captionHours } },
    { title: msg("<b>Unlimited posts</b> to {count} networks"), note: msg("150 a month to X"), values: { count: PUBLISHING_PLATFORMS.length } },
    { title: msg("<b>{count} accounts</b> and your whole team"), note: msg("More accounts are {price} a month each"), values: { count: plan.accounts, price: formatPrice(extraAccountPrice()) } },
    { title: msg("<b>50 GB</b> of storage"), note: msg("For your videos, clips and pictures"), values: {} },
    { title: msg("Bulk scheduling and templates"), note: msg("Plan weeks of posts in one go"), values: {} },
    { title: msg("Your own caption and hook styles"), note: msg("Save a look and use it on every clip"), values: {} },
    { title: msg("Plugs on Bluesky and X"), note: msg("Repost, or reply with your link, by itself"), values: {} },
    { title: msg("Links for your clients"), note: msg("To connect accounts and comment on posts"), values: {} },
  ];
}
