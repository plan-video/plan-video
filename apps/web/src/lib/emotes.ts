/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { openDB, type IDBPDatabase } from "idb";

import { encodeGif } from "@/lib/gif-encode";

export type EmoteTarget = "twitch" | "7tv" | "bttv";

/** What each chat takes for an animated emote: a square GIF under its size limit. Twitch also caps it at 60 frames. */
export const EMOTE_TARGETS: Record<EmoteTarget, { name: string; size: number; maxBytes: number }> = {
  twitch: { name: "Twitch", size: 112, maxBytes: 1_000_000 },
  "7tv": { name: "7TV", size: 128, maxBytes: 2_500_000 },
  bttv: { name: "BTTV", size: 112, maxBytes: 1_000_000 },
};

/** A Twitch or Kick clip's id as the clips service knows it ("twclip:" or "kickclip:" and the clip's own), or null. */
export function clipOfLink(input: string): string | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const twitch = (slug: string | undefined) => (slug && /^[A-Za-z0-9_-]{4,100}$/.test(slug) ? `twclip:${slug}` : null);
  if (host === "clips.twitch.tv") return parts[0] === "embed" ? twitch(url.searchParams.get("clip") ?? undefined) : twitch(parts[0]);
  if (host === "twitch.tv") return parts[1] === "clip" ? twitch(parts[2]) : null;
  if (host === "kick.com") {
    const id = parts[1] === "clips" ? parts[2] : url.searchParams.get("clip");
    return id && /^clip_[0-9A-Z]{26}$/.test(id) ? `kickclip:${id}` : null;
  }
  return null;
}

export const MOST_FRAMES = 60;
export const TOP_FPS = 20;
export const LONGEST_EMOTE = MOST_FRAMES / TOP_FPS;
export const SHORTEST_EMOTE = 0.5;
export const EMOTE_LENGTH = 2.5;

/** Tried in turn until the file fits: fewer frames first, then fewer colours. */
export const EMOTE_TRIES: readonly { fps: number; colors: number }[] = [
  { fps: 20, colors: 256 },
  { fps: 15, colors: 256 },
  { fps: 15, colors: 128 },
  { fps: 12, colors: 64 },
  { fps: 10, colors: 32 },
];

/** When to take each frame of a moment; never more than MOST_FRAMES. */
export function frameTimes(start: number, end: number, fps: number): number[] {
  const count = Math.max(1, Math.min(MOST_FRAMES, Math.round((end - start) * fps)));
  return Array.from({ length: count }, (_, i) => start + (i * (end - start)) / count);
}

/** Hundredths of a second per frame, carrying the rounding over so the loop keeps the moment's length. */
export function frameDelays(count: number, seconds: number): number[] {
  const delays: number[] = [];
  let shown = 0;
  for (let i = 1; i <= count; i++) {
    const until = Math.round((seconds * 100 * i) / count);
    delays.push(until - shown);
    shown = until;
  }
  return delays;
}

/** Frames taken at TOP_FPS, thinned to `fps` by picking the nearest one. */
export function thinned<T>(frames: T[], fps: number): T[] {
  if (fps >= TOP_FPS) return frames;
  const count = Math.max(1, Math.round((frames.length * fps) / TOP_FPS));
  return Array.from({ length: count }, (_, i) => frames[Math.min(frames.length - 1, Math.round((i * frames.length) / count))]!);
}

export type MadeEmote = { blob: Blob; fits: boolean };

/** The best-looking GIF that fits the chat's limit; the smallest try when none does. */
export function emoteGif(frames: Uint8ClampedArray[], seconds: number, target: EmoteTarget): MadeEmote {
  const { size, maxBytes } = EMOTE_TARGETS[target];
  let bytes: Uint8Array = new Uint8Array();
  for (const { fps, colors } of EMOTE_TRIES) {
    const picked = thinned(frames, fps);
    bytes = encodeGif(size, size, picked, frameDelays(picked.length, seconds), colors);
    if (bytes.length <= maxBytes) return { blob: new Blob([bytes as BlobPart], { type: "image/gif" }), fits: true };
  }
  return { blob: new Blob([bytes as BlobPart], { type: "image/gif" }), fits: false };
}

export type RecentEmote = { id: string; target: EmoteTarget; blob: Blob; createdAt: number };

const MOST_RECENT = 10;

type EmotesDB = IDBPDatabase<{ recent: { key: string; value: RecentEmote } }>;
const databases = new Map<string, Promise<EmotesDB>>();
/** A guest's emotes, for this visit only. */
const held: RecentEmote[] = [];

function database(userId: string): Promise<EmotesDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-emotes.${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("recent", { keyPath: "id" });
      },
    }) as Promise<EmotesDB>;
    databases.set(userId, open);
  }
  return open;
}

export async function recentEmotes(userId: string | undefined): Promise<RecentEmote[]> {
  const rows = userId ? await (await database(userId)).getAll("recent") : [...held];
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

/** Keeps the newest MOST_RECENT; an emote made again for the same chat replaces its older copy. */
export async function keepEmote(userId: string | undefined, emote: RecentEmote): Promise<void> {
  if (!userId) {
    const at = held.findIndex((row) => row.id === emote.id);
    if (at >= 0) held.splice(at, 1);
    held.unshift(emote);
    held.splice(MOST_RECENT);
    return;
  }
  const db = await database(userId);
  await db.put("recent", emote);
  const rows = (await db.getAll("recent")).sort((a, b) => b.createdAt - a.createdAt);
  for (const old of rows.slice(MOST_RECENT)) await db.delete("recent", old.id);
}

export async function forgetEmote(userId: string | undefined, id: string): Promise<void> {
  if (!userId) {
    const at = held.findIndex((row) => row.id === id);
    if (at >= 0) held.splice(at, 1);
    return;
  }
  await (await database(userId)).delete("recent", id);
}
