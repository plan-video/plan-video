/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { analyticsAccounts, analyticsAnswer, analyticsSpan, type AnalyticsArgs } from "@/lib/analytics-answer";
import { analyticsSynced, countedIn, loadCounted, syncState } from "@/lib/analytics-sync";
import { socialConnections } from "@/lib/social-connections";

export async function readAnalytics(args: AnalyticsArgs, userId: string) {
  const accounts = analyticsAccounts(args, socialConnections());
  const span = analyticsSpan(args);
  await Promise.all([analyticsSynced(userId, accounts), ...accounts.filter((account) => account.youtube).map((account) => loadCounted(userId, account.id, span))]);
  return analyticsAnswer(args, accounts, syncState, (key) => (key.startsWith("youtube:") ? countedIn(key.slice("youtube:".length), span)?.found : undefined));
}
