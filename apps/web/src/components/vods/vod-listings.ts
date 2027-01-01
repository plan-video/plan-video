/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { t } from "@/lib/i18n";
import { twitchChannelInfo, type TwitchBroadcast } from "@/lib/vod-studio";

/** A streamer's past streams on Twitch: `loading` until there's a first answer. */
export type Listing = { loading: boolean; error: string | null; streams: TwitchBroadcast[] };
const UNREAD: Listing = { loading: true, error: null, streams: [] };

/** Who's live is read again this often while the page is looked at. */
const LISTING_MS = 5 * 60_000;
const listingsRead = new Map<string, { at: number; streams: TwitchBroadcast[] }>();

/** Each streamer's listing by itself, so one Twitch is slow or fails with holds up nobody else's. */
export function createListings(logins: () => string[]) {
  const [listings, setListings] = createSignal<Record<string, Listing>>({});
  const put = (login: string, listing: Listing) => setListings((all) => ({ ...all, [login]: listing }));
  const asking = new Set<string>();
  const read = async (login: string, again = false) => {
    const kept = listingsRead.get(login);
    if (kept) put(login, { loading: false, error: null, streams: kept.streams });
    if (asking.has(login) || (kept && !again && Date.now() - kept.at < LISTING_MS)) return;
    if (!kept) put(login, UNREAD);
    asking.add(login);
    try {
      const { streams } = await twitchChannelInfo(login);
      listingsRead.set(login, { at: Date.now(), streams });
      put(login, { loading: false, error: null, streams });
    } catch (error) {
      put(login, { loading: false, error: error instanceof Error ? error.message : t("Twitch didn't answer. Try again in a moment."), streams: kept?.streams ?? [] });
    } finally {
      asking.delete(login);
    }
  };
  const wanted = createMemo(logins, undefined, { equals: (a, b) => a.join() === b.join() });
  createEffect(
    on(wanted, (all) => {
      for (const login of all) void read(login);
      const timer = setInterval(() => document.visibilityState === "visible" && all.forEach((login) => void read(login)), 60_000);
      onCleanup(() => clearInterval(timer));
    }),
  );
  return {
    of: (login: string | undefined): Listing => (login && listings()[login]) || UNREAD,
    retry: (login: string) => void read(login, true),
  };
}
export type Listings = ReturnType<typeof createListings>;
