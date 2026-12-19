/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the stream's own chat said during a clip, read from its chat replay, to put on the clip.

import { t } from "@/lib/i18n";
import { ClipsRefused, refusal, token } from "@/lib/stream-clips";

/**
 * `t`: broadcast seconds it was typed. `color`: #RRGGBB, or "" where the platform gives none. `badges`: as the chat look
 * names them. `emotes`: the pictures of words that are emotes.
 */
export type StreamChatMessage = { t: number; text: string; name: string; color: string; badges: string[]; emotes?: Record<string, string> };

/**
 * Seconds between a moment on stream and chat typing about it: the stream reaching viewers, then them reacting.
 * Each message shows this much earlier than it was typed, so chat's reaction lands on the moment.
 */
export const CHAT_DELAY = 6;

/** When each message shows, in broadcast seconds: `CHAT_DELAY` before it was typed, those typed in the same second spread across it. */
export function chatTimes(messages: Pick<StreamChatMessage, "t">[]): number[] {
  const bySecond = new Map<number, number[]>();
  messages.forEach((message, index) => {
    const second = Math.floor(message.t);
    bySecond.set(second, [...(bySecond.get(second) ?? []), index]);
  });
  const times = messages.map((message) => message.t - CHAT_DELAY);
  for (const [second, indexes] of bySecond) {
    if (indexes.length < 2 || indexes.some((index) => messages[index]!.t !== second)) continue;
    indexes.forEach((index, i) => (times[index] = Math.round((second - CHAT_DELAY + i / indexes.length) * 100) / 100));
  }
  return times;
}

/** Whether a video is a past broadcast whose chat replay can be read: not a viewer's clip or a file of your own. */
export const hasChatReplay = (id: string) => /^(\d{6,12}|kick:.+|yt:.+)$/.test(id);

/** Chat a little either side of the clip is read with it, so trimming it a bit wider doesn't read chat again. */
const PAD = 15;
/** The most the clips service reads at once. */
const MOST_SECONDS = 180;

/** The stretch of broadcast seconds read for a clip: whole steps of `PAD`, so small trims keep the same stretch. */
export function chatStretch(start: number, end: number): { from: number; to: number } {
  const from = Math.max(0, Math.floor((start - PAD) / PAD) * PAD);
  return { from, to: Math.min(from + MOST_SECONDS, Math.ceil((end + PAD) / PAD) * PAD) };
}

/** Every chat message of [from, to) of a past broadcast, by its id, in order. */
export async function fetchStreamChat(vod: string, from: number, to: number, { signal }: { signal?: AbortSignal } = {}): Promise<StreamChatMessage[]> {
  let response: Response;
  try {
    response = await fetch(`/api/clips/chat?${new URLSearchParams({ vod, start: String(from), end: String(to) })}`, { headers: { Authorization: `Bearer ${await token()}` }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ClipsRefused(t("Couldn't reach plan.video. Try again in a moment."));
  }
  if (!response.ok) throw await refusal(response);
  return ((await response.json()) as { messages: StreamChatMessage[] }).messages;
}

/** A chatter's name colour as text on the page: pulled toward the theme's text colour, so white or navy names still read. */
export const nameColor = (color: string | undefined, dark = 65) =>
  color ? `light-dark(color-mix(in oklab, ${color} 65%, var(--color-foreground)), color-mix(in oklab, ${color} ${dark}%, var(--color-foreground)))` : undefined;

/** Bots streamers commonly run, by name; anything else named "…bot" counts too. */
const BOTS = new Set(["nightbot", "streamelements", "streamlabs", "moobot", "fossabot", "wizebot", "botrix", "botrixoficial", "sery_bot", "kofistreambot", "soundalerts", "pokemoncommunitygame", "kickbot", "blerp", "own3d"]);

/** What Twitch writes into chat for viewers: watch streaks, subs and gifts, in its own words. */
const NOTICES = /^\S+ (watched \d+ consecutive streams|subscribed (at|with)|is gifting|gifted (a|\d+)|converted from|is continuing the gift sub|is paying forward)\b/i;

/** A bot, a "!command", a link, or one of Twitch's notices: chat nobody wants to see on a clip. */
export function isChatNoise(message: Pick<StreamChatMessage, "name" | "text">): boolean {
  const name = message.name.toLowerCase();
  const text = message.text.trim();
  return BOTS.has(name) || /bot$/.test(name) || text.startsWith("!") || /(https?:\/\/|www\.)\S/i.test(text) || NOTICES.test(text);
}

/** The messages that match `search` in what they say or who wrote it, without bots, commands and links when `hideNoise`. */
export function filterStreamChat<T extends Pick<StreamChatMessage, "name" | "text">>(messages: T[], { search, hideNoise }: { search: string; hideNoise: boolean }): T[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return messages.filter((message) => {
    if (hideNoise && isChatNoise(message)) return false;
    const said = `${message.name} ${message.text}`.toLowerCase();
    return words.every((word) => said.includes(word));
  });
}
