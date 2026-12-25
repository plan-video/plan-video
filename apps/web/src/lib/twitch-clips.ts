/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Twitch's most viewed clips, for the editor's media panel, and the streamers a name being typed could be.
// The clips service reads the platforms; nothing here talks to them directly.

import { t } from "@/lib/i18n";
import { ClipsRefused, refusal, token, type ChannelClip, type ChannelListing, type StreamSource } from "@/lib/stream-clips";

export type TopClip = ChannelClip & { category: string };
export type TopClips = { channel: ChannelListing["channel"] | null; clips: TopClip[] };
/** `login` as `fetchChannel` takes it. `game`: what they last streamed, on Twitch only. */
export type Streamer = ChannelListing["channel"] & { live: boolean; game: string; followers: number | null };
export type TwitchCategory = { id: string; name: string; picture: string | null };

export type TopPeriod = "day" | "week" | "month" | "all";
/** The languages Twitch's clips can be narrowed to; `TOP_LANGUAGES` in services/clips/twitch.mjs is the same list. */
export const TOP_LANGUAGES = ["en", "es", "fr", "de", "it", "pt", "nl", "pl", "tr", "ja", "ko", "zh", "ru"] as const;

export type TopQuery = { channel?: string; category?: string; period: TopPeriod; language?: string };

const FRESH_MS = 10 * 60_000;
const MOST_KEPT = 60;
const kept = new Map<string, { answer: Promise<unknown>; at: number }>();

function read<T>(path: string, asked: Record<string, string | undefined>): Promise<T> {
  const query = new URLSearchParams(Object.entries(asked).filter((entry): entry is [string, string] => !!entry[1]));
  const url = `/api/clips/${path}?${query}`;
  const known = kept.get(url);
  if (known && Date.now() - known.at < FRESH_MS) return known.answer as Promise<T>;
  const answer = (async () => {
    const headers = { Authorization: `Bearer ${await token()}` };
    const response = await fetch(url, { headers }).catch(() => {
      throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
    });
    if (!response.ok) throw await refusal(response);
    return (await response.json()) as T;
  })();
  kept.delete(url);
  kept.set(url, { answer, at: Date.now() });
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  answer.catch(() => kept.get(url)?.answer === answer && kept.delete(url));
  return answer;
}

export const fetchTopClips = (query: TopQuery): Promise<TopClips> => read("top", query);

/** Categories whose name matches, or the most watched ones for an empty `text`. */
export const fetchCategories = async (text: string): Promise<TwitchCategory[]> => (await read<{ categories: TwitchCategory[] }>("categories", { q: text.trim() })).categories;

/** Channels a name being typed could be, the likeliest first. */
export const fetchStreamers = async (source: StreamSource, text: string): Promise<Streamer[]> => (await read<{ streamers: Streamer[] }>("streamers", { source, q: text.trim() })).streamers;

/** A streamer's name as Twitch has it in the address, from what was typed or pasted; null when it can't be one. */
export function twitchLogin(text: string): string | null {
  const typed = text.trim();
  const linked = /^(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([^/?#]+)/i.exec(typed)?.[1];
  const name = (linked ?? typed.replace(/^@/, "").replace(/\s+/g, "")).toLowerCase();
  return /^[a-z0-9_]{2,25}$/.test(name) ? name : null;
}
