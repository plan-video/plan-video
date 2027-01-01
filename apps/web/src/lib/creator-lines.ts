/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg, t } from "./i18n";
import { FREE, FREE_POSTS_PER_MONTH, type Plan } from "./plans";

const STUDIOS = msg("Clip Studio and VOD Studio");

/** What each plan has beside its streams, a short line each. Both go in the same order, so the two read across. */
export const freeLines = (): string[] => [
  t(STUDIOS),
  t("Video editor, with a watermark"),
  t("{count} minutes of captions a month", { count: FREE.captionHours * 60 }),
  t("{count} posts a month, not on Twitter (X)", { count: FREE_POSTS_PER_MONTH }),
  t("{count} social accounts", { count: FREE.accounts }),
  t("{count} GB storage", { count: STORAGE_GB.free }),
];

/** X_POSTS_BY_LEVEL in services/publisher/plans.mjs and QUOTAS in services/storage/server.mjs must match. */
const X_POSTS: Record<Plan["id"], number> = { free: 0, creator: 150, pro: 400, agency: 800 };
const STORAGE_GB: Record<Plan["id"], number> = { free: 5, creator: 50, pro: 150, agency: 250 };

export const creatorLines = (plan: Plan, accounts = plan.accounts): string[] => [
  t(STUDIOS),
  t("Video editor, 4K with no watermark"),
  t("{count} hours of captions a month", { count: plan.captionHours }),
  t("Unlimited posts, {count} a month to Twitter (X)", { count: X_POSTS[plan.id] }),
  t("{count} social accounts and your whole team", { count: accounts }),
  t("{count} GB storage", { count: STORAGE_GB[plan.id] }),
];
