/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The emotes in a Twitch channel's chat, for the editor's library: which channel's, and what it has on Twitch,
// 7TV and BTTV. services/twitch asks them.

import { createSignal } from "solid-js";

import { t } from "@/lib/i18n";
import { loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { fetchBttvPicture, fetchChannelEmotes, loadTwitch, twitchChannel, type ChannelEmotes, type EmoteSource, type TwitchEmote } from "@/lib/twitch-live";
import { workspaceKey } from "@/lib/workspaces";

export type { ChannelEmotes, EmoteSource, TwitchEmote };

export const EMOTE_SOURCES: readonly { id: EmoteSource; label: string }[] = [
  { id: "twitch", label: "Twitch" },
  { id: "7tv", label: "7TV" },
  { id: "bttv", label: "BTTV" },
];

/** Undefined until one is picked, null once it's been taken off. */
const [picked, setPicked] = createSignal<string | null>();
let keptAs: string | undefined;

function readPicked(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Whose emotes this workspace showed last, and which channel is the person's own. */
export async function loadEmoteChannel(userId: string | undefined): Promise<void> {
  loadStreamChannels(userId);
  const key = userId && workspaceKey("plan.video.twitch-emotes", userId);
  if (key !== keptAs) {
    keptAs = key;
    setPicked(key ? readPicked(key) : undefined);
  }
  await loadTwitch(userId);
}

/** The picked channel's name in the address, or the person's own until they pick one. */
export function emoteChannel(): string | null {
  const own = streamChannels().find((channel) => channel.source === "twitch" && channel.own);
  const chosen = picked();
  return chosen === undefined ? (own?.login ?? twitchChannel()?.login ?? null) : chosen;
}

export function pickEmoteChannel(login: string | null): void {
  setPicked(login);
  if (!keptAs) return;
  try {
    if (login) localStorage.setItem(keptAs, login);
    else localStorage.removeItem(keptAs);
  } catch {
    // Storage full or blocked: it holds until the page reloads.
  }
}

const FRESH_MS = 10 * 60_000;
const kept = new Map<string, { answer: Promise<ChannelEmotes>; at: number }>();

export function twitchEmotes(login: string): Promise<ChannelEmotes> {
  const known = kept.get(login);
  if (known && Date.now() - known.at < FRESH_MS) return known.answer;
  const answer = fetchChannelEmotes(login);
  kept.set(login, { answer, at: Date.now() });
  const forget = () => kept.get(login)?.answer === answer && kept.delete(login);
  answer.then(({ away }) => away.length && forget(), forget);
  return answer;
}

/** The biggest there is, 112 or 128 px. Only a moving emote has a still copy; any other's own file is the still. */
export function emoteUrl(emote: TwitchEmote, moving = false): string {
  const id = encodeURIComponent(emote.id);
  const still = emote.moving && !moving;
  if (emote.from === "7tv") return `https://cdn.7tv.app/emote/${id}/4x${still ? "_static" : ""}.webp`;
  if (emote.from === "bttv") return `https://cdn.betterttv.net/emote/${id}/${still ? "static/" : ""}3x.webp`;
  return `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${moving ? "animated" : "static"}/dark/3.0`;
}

/** BTTV's pictures can be shown on a page, but not asked for with crossorigin or read. */
export const emoteCrossOrigin = (emote: TwitchEmote) => (emote.from === "bttv" ? undefined : ("anonymous" as const));

export async function emoteFile(emote: TwitchEmote, moving: boolean): Promise<Blob> {
  if (emote.from === "bttv") return fetchBttvPicture(emote.id, moving);
  const response = await fetch(emoteUrl(emote, moving), { credentials: "omit" }).catch(() => null);
  if (!response?.ok) throw new Error(t("That picture couldn't be loaded"));
  return response.blob();
}

/** The emote someone means: its whole name, or the part after the channel's own prefix, in any case. */
export function emoteNamed(emotes: TwitchEmote[], name: string): TwitchEmote | undefined {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return undefined;
  const ending = emotes.filter((emote) => emote.name.toLowerCase().endsWith(wanted));
  return emotes.find((emote) => emote.name === name.trim()) ?? emotes.find((emote) => emote.name.toLowerCase() === wanted) ?? (ending.length === 1 ? ending[0] : undefined);
}
