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
  t("5 GB storage"),
];

export const creatorLines = (plan: Plan): string[] => [
  t(STUDIOS),
  t("Video editor, 4K with no watermark"),
  t("{count} hours of captions a month", { count: plan.captionHours }),
  t("Unlimited posts, 150 a month to Twitter (X)"),
  t("{count} social accounts and your whole team", { count: plan.accounts }),
  t("50 GB storage"),
];
