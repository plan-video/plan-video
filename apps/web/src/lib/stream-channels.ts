/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Stream Clipper's channels belong to the person, like their clips, and sync with the account.

import { createSignal } from "solid-js";

import { queueAccountSync } from "@/lib/account-sync-bus";

import type { StreamSource } from "@/lib/stream-clips";

export type StreamChannel = {
  /** `source:login`, so the same channel added on two devices is one. */
  id: string;
  source: StreamSource;
  /** Twitch's and Kick's name in the address, or YouTube's path such as "@name". */
  login: string;
  name: string;
  picture: string | null;
  createdAt: string;
  /** The person said it's theirs: titles and captions from its streams are written as them. */
  own?: boolean;
};

export const MOST_CHANNELS = 10;
const SOURCES: StreamSource[] = ["twitch", "kick", "youtube"];

export const streamChannelsKey = (userId: string) => `plan.video.stream-channels.${userId}`;
export const streamChannelId = (source: StreamSource, login: string) => `${source}:${login.toLowerCase()}`;

const [channels, setChannels] = createSignal<StreamChannel[]>([]);
let loadedKey: string | undefined;

/** In the order they were added. */
export const streamChannels = () => [...channels()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export function isStreamChannel(value: unknown): value is StreamChannel {
  if (!value || typeof value !== "object") return false;
  const row = value as StreamChannel;
  return (
    typeof row.id === "string" &&
    SOURCES.includes(row.source) &&
    typeof row.login === "string" &&
    row.id === streamChannelId(row.source, row.login) &&
    typeof row.name === "string" &&
    (row.picture === null || (typeof row.picture === "string" && row.picture.startsWith("https://"))) &&
    typeof row.createdAt === "string" &&
    (row.own === undefined || typeof row.own === "boolean")
  );
}

/** `loadStreamChannels` does nothing when this person's are already loaded. */
export function reloadStreamChannels(userId: string | undefined) {
  loadedKey = undefined;
  loadStreamChannels(userId);
}

/** A guest has none: finding anything in a stream needs an account. */
export function loadStreamChannels(userId: string | undefined) {
  if (!userId) {
    loadedKey = undefined;
    setChannels([]);
    return;
  }
  const key = streamChannelsKey(userId);
  if (loadedKey === key) return;
  loadedKey = key;
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    setChannels(Array.isArray(parsed) ? parsed.filter(isStreamChannel) : []);
  } catch {
    setChannels([]);
  }
}

function write(update: (current: StreamChannel[]) => StreamChannel[]) {
  if (!loadedKey) return;
  setChannels(update);
  try {
    localStorage.setItem(loadedKey, JSON.stringify(channels()));
  } catch {
    // Storage full or blocked: the change holds until the page reloads.
    return;
  }
  queueAccountSync();
}

/** Adds it, or brings a known one's name and picture up to date. A person's own channel is let in past the limit. */
export function saveStreamChannel(channel: Omit<StreamChannel, "id" | "createdAt">): StreamChannel | undefined {
  if (!loadedKey) return;
  const id = streamChannelId(channel.source, channel.login);
  const known = channels().find((entry) => entry.id === id);
  if (!known && !channel.own && channels().length >= MOST_CHANNELS) return;
  const own = channel.own ?? known?.own;
  const next: StreamChannel = { ...channel, id, createdAt: known?.createdAt ?? new Date().toISOString(), ...(own === undefined ? {} : { own }) };
  if (known && known.name === next.name && known.picture === next.picture && !!known.own === !!next.own) return known;
  write((current) => [...current.filter((entry) => entry.id !== id), next]);
  return next;
}

/** The channel a stream is on, as Clip Studio's channels would hold it; its picture comes when the channel's tab first loads. */
export function channelOfStream(video: { id?: string; source?: StreamSource; login: string; channel: string }): Omit<StreamChannel, "id" | "createdAt"> | null {
  const source: StreamSource = video.source ?? (video.id?.startsWith("kick:") ? "kick" : video.id?.startsWith("yt:") ? "youtube" : "twitch");
  const login = video.login.trim();
  // A YouTube video can name its channel by id; only an @name reads back as the same channel.
  if (!login || (source === "youtube" && !login.startsWith("@"))) return null;
  return { source, login: source === "youtube" ? login : login.toLowerCase(), name: video.channel.trim() || login, picture: null };
}

/** Brings a saved channel's name and picture up to date; one removed meanwhile stays removed. */
export function refreshStreamChannel(channel: Omit<StreamChannel, "id" | "createdAt">) {
  const id = streamChannelId(channel.source, channel.login);
  const known = channels().find((entry) => entry.id === id);
  if (!known || (known.name === channel.name && known.picture === channel.picture)) return;
  write((current) => current.map((entry) => (entry.id === id ? { ...entry, name: channel.name, picture: channel.picture } : entry)));
}

/** Whether the stream is on a channel the person said is theirs; undefined when its channel can't be told. */
export function isOwnStream(video: Parameters<typeof channelOfStream>[0]): boolean | undefined {
  const found = channelOfStream(video);
  return found ? channels().some((entry) => entry.own && entry.id === streamChannelId(found.source, found.login)) : undefined;
}

/** Says a saved channel is the person's, or no longer is; it stays among their channels either way. */
export function setOwnStreamChannel(id: string, own: boolean) {
  const known = channels().find((entry) => entry.id === id);
  if (!known || !!known.own === own) return;
  write((current) => current.map((entry) => (entry.id === id ? { ...entry, own } : entry)));
}

export function removeStreamChannel(id: string) {
  write((current) => current.filter((entry) => entry.id !== id));
}

/** Puts back one that was just removed, where it was. */
export function restoreStreamChannel(channel: StreamChannel) {
  write((current) => [...current.filter((entry) => entry.id !== channel.id), channel]);
}
