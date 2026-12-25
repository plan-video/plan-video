/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Only YouTube sends daily numbers; the others send post totals, counted on the day the post went out.
// On LinkedIn only company Pages have numbers so far.

import { createSignal } from "solid-js";

import { t } from "@/lib/i18n";
import { isMetaNetwork, type MetaNetwork } from "@/lib/meta";
import { askMeta, askNetwork } from "@/lib/publishing";
import type { Audience, Found } from "@/lib/analytics-audience";
import { DAY_MS, HISTORY_DAYS, dayKeyOf, postingDayNumbers, setSyncedNumbers, youtubeNumbers, type AnalyticsPost, type PostTotals, type Span, type Totals } from "@/lib/social-analytics";
import { socialConnections, type SocialConnection } from "@/lib/social-connections";
import { loadTikTokVideos, tiktokAllows } from "@/lib/tiktok";
import { loadYouTubeAnalytics, loadYouTubeCounted } from "@/lib/youtube";

/** Asked again when the account reconnects with other permissions, so that clears without a reload. */
const asked = new Map<string, { scope: string; run: Promise<void> }>();
/** Gone once they arrive. */
const [pending, setPending] = createSignal<ReadonlyMap<string, string>>(new Map());

export function syncState(key: string) {
  return pending().get(key);
}

function mark(key: string, state: string | null) {
  setPending((current) => {
    const next = new Map(current);
    if (state) next.set(key, state);
    else next.delete(key);
    return next;
  });
}

/** UTC is close enough to the Pacific days YouTube counts in. */
function isoDay(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

async function syncYouTube(account: SocialConnection) {
  const now = Date.now();
  setSyncedNumbers(`youtube:${account.id}`, youtubeNumbers(await loadYouTubeAnalytics(account.id, isoDay(now - HISTORY_DAYS * DAY_MS), isoDay(now))));
}

/** TikTok only reports each video's totals, so they count on the day it went out. */
async function syncTikTok(account: SocialConnection, session: NonNullable<SocialConnection["tiktok"]>) {
  if (!tiktokAllows(session.scope, "video.list")) {
    throw new Error(t("Disconnect TikTok in Connections and connect it again, so plan.video can read its numbers."));
  }
  const videos = await loadTikTokVideos(account.id);
  setSyncedNumbers(`tiktok:${account.id}`, { days: postingDayNumbers(videos), posts: videos });
}

type PostNumbers = { followers?: number | null; videos?: PostTotals[] };

function keepPostNumbers(key: string, found: PostNumbers) {
  const posts = (found.videos ?? []).filter((post) => post.postedAt > 0);
  setSyncedNumbers(key, { days: postingDayNumbers(posts), posts, followers: found.followers ?? null });
}

/** Read by the publisher. */
async function syncMeta(account: SocialConnection, network: MetaNetwork) {
  keepPostNumbers(`${network}:${account.id}`, await askMeta<PostNumbers>(network, "analytics", { connectionId: account.id }, t("Couldn't load its numbers. Try again later.")));
}

async function syncLinkedInPage(account: SocialConnection) {
  keepPostNumbers(`linkedin:${account.id}`, await askNetwork<PostNumbers>("linkedin/analytics", account.id, t("Couldn't load its numbers. Try again later.")));
}

/** Only YouTube counts a post's days, and says who watched. No audience from a publisher too old to ask for it. */
export async function loadPostDays(userId: string | undefined, post: AnalyticsPost): Promise<{ days: ReadonlyMap<number, Totals>; audience?: Audience }> {
  const account = socialConnections().find((item) => `${item.platform}:${item.id}` === post.source);
  if (!userId || !account?.youtube || !post.networkId) throw new Error(t("This post's account isn't connected anymore."));
  const answer = await loadYouTubeAnalytics(account.id, isoDay(post.postedAt), isoDay(Date.now()), post.networkId);
  return { days: youtubeNumbers(answer).days, audience: answer.audience };
}

type Counted = { videos: ReadonlyMap<string, Totals & { watched?: number | null }>; found: Found };
const [counted, setCounted] = createSignal<ReadonlyMap<string, Counted>>(new Map());
const countedAsked = new Map<string, Promise<void>>();
const countedKey = (account: string, span: Span) => `${account}:${dayKeyOf(span.start)}:${dayKeyOf(span.end - 1)}`;

/** What a YouTube account's videos drew in these days by video id, older ones included, and how people found them. Undefined until it's in. */
export function countedIn(account: string, span: Span) {
  return counted().get(countedKey(account, span));
}

const NOTHING_COUNTED: Counted = { videos: new Map(), found: { sources: [], searches: [] } };

/** Once each. When it fails, the page does without. */
export function loadCounted(userId: string | undefined, account: string, span: Span): Promise<void> | undefined {
  const key = countedKey(account, span);
  if (!userId || countedAsked.has(key)) return countedAsked.get(key);
  const keep = (answer: Counted) => void setCounted((current) => new Map(current).set(key, answer));
  const run = loadYouTubeCounted(account, dayKeyOf(span.start), dayKeyOf(span.end - 1)).then(
    (answer) => keep(answer ? { videos: new Map(answer.counted.map(({ id, ...row }) => [id, row])), found: answer.found } : NOTHING_COUNTED),
    () => {
      countedAsked.delete(key);
      keep(NOTHING_COUNTED);
    },
  );
  countedAsked.set(key, run);
  return run;
}

/** Once each. */
export function syncAnalytics(userId: string | undefined, accounts: readonly SocialConnection[]) {
  if (!userId) return;
  for (const account of accounts) {
    const key = `${account.platform}:${account.id}`;
    const platform = account.platform;
    const meta = isMetaNetwork(platform) ? account[platform] : undefined;
    const scope = account.youtube?.scope ?? account.tiktok?.scope ?? meta?.scope ?? account.linkedin?.scope ?? "";
    if (asked.get(key)?.scope === scope) continue;
    const run =
      account.platform === "youtube" && account.youtube
        ? syncYouTube(account)
        : account.platform === "tiktok" && account.tiktok
          ? syncTikTok(account, account.tiktok)
          : isMetaNetwork(platform) && meta
            ? syncMeta(account, platform)
            : account.platform === "linkedin" && account.linkedin?.organizationId
              ? syncLinkedInPage(account)
              : null;
    if (!run) continue;
    mark(key, "loading");
    asked.set(key, {
      scope,
      run: run.then(
        () => mark(key, null),
        (error: unknown) => mark(key, error instanceof Error && error.message ? error.message : t("Couldn't load its numbers. Try again later.")),
      ),
    });
  }
}

export async function analyticsSynced(userId: string | undefined, accounts: readonly SocialConnection[]) {
  syncAnalytics(userId, accounts);
  await Promise.all(accounts.map((account) => asked.get(`${account.platform}:${account.id}`)?.run));
}
