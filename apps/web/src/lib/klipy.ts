/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// GIFs, memes and stickers from KLIPY, for the editor's library. Off without VITE_KLIPY_KEY.
// KLIPY wants its API and files asked for by the visitor's own browser, and its results shown in the order it gives them.

import { t } from "@/lib/i18n";

const KEY: string = import.meta.env.VITE_KLIPY_KEY?.trim() ?? "";
const API = "https://api.klipy.com/api/v1";

export const klipyOn = !!KEY;

export type KlipyKind = "gifs" | "memes" | "stickers";

const PATHS: Record<KlipyKind, string> = { gifs: "gifs", memes: "static-memes", stickers: "stickers" };

/** `still` and `moving` are small copies to show in a list, `moving` only for one that moves; `file` is the one to add. */
export type KlipyItem = { kind: KlipyKind; slug: string; title: string; width: number; height: number; still: string; moving?: string; file: string };
export type KlipyPage = { items: KlipyItem[]; more: boolean };

type Rendition = { url: string; width: number; height: number };
type Size = Partial<Record<"gif" | "webp" | "jpg" | "png" | "mp4" | "webm", Rendition>>;
type Entry = { slug?: string; title?: string; file?: Partial<Record<"hd" | "md" | "sm" | "xs", Size>> };

function readItem(kind: KlipyKind, entry: Entry): KlipyItem | null {
  const big = entry.file?.hd ?? entry.file?.md;
  const small = entry.file?.sm ?? entry.file?.xs ?? big;
  // A GIF is far smaller as a video, and the timeline plays that; a sticker's see-through parts only survive in its GIF.
  const file = kind === "gifs" ? big?.mp4 : kind === "stickers" ? (big?.gif ?? big?.png) : (big?.png ?? big?.webp);
  const still = kind === "gifs" ? small?.jpg : (small?.png ?? small?.webp);
  if (!entry.slug || !file?.url || !still?.url || !(file.width > 0) || !(file.height > 0)) return null;
  return { kind, slug: entry.slug, title: entry.title?.trim() || entry.slug, width: file.width, height: file.height, still: still.url, ...(kind !== "memes" && small?.webp ? { moving: small.webp.url } : {}), file: file.url };
}

/** KLIPY's answer as items, leaving out any without the files needed here. */
export function readKlipyPage(kind: KlipyKind, body: unknown): KlipyPage {
  const page = (body as { data?: { data?: Entry[]; has_next?: boolean } } | null)?.data;
  if (!Array.isArray(page?.data)) throw new Error("KLIPY sent something else than a page");
  return { items: page.data.flatMap((entry) => readItem(kind, entry) ?? []), more: page.has_next === true };
}

const FRESH_MS = 10 * 60_000;
const MOST_KEPT = 80;
const kept = new Map<string, { page: Promise<KlipyPage>; at: number }>();

/** What's popular now, or what matches `search`; pages count from 1. */
export function klipyPage(kind: KlipyKind, search: string, page: number): Promise<KlipyPage> {
  const words = search.trim();
  const query = new URLSearchParams({ ...(words ? { q: words } : {}), page: String(page), per_page: "24", content_filter: "medium" });
  const url = `${API}/${encodeURIComponent(KEY)}/${PATHS[kind]}/${words ? "search" : "trending"}?${query}`;
  const known = kept.get(url);
  if (known && Date.now() - known.at < FRESH_MS) return known.page;
  const answer = (async () => {
    const response = await fetch(url, { credentials: "omit" });
    if (!response.ok) throw new Error(`KLIPY answered ${response.status}`);
    return readKlipyPage(kind, await response.json());
  })();
  kept.delete(url);
  kept.set(url, { page: answer, at: Date.now() });
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  answer.catch(() => kept.get(url)?.page === answer && kept.delete(url));
  return answer;
}

/** Tells KLIPY one was used, which it ranks its results by. Says nothing about who. */
export function klipyUsed(item: KlipyItem, search: string): void {
  void fetch(`${API}/${encodeURIComponent(KEY)}/${PATHS[item.kind]}/share/${encodeURIComponent(item.slug)}`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(search.trim() ? { q: search.trim() } : {}),
  }).catch(() => {});
}

export async function klipyFile(item: KlipyItem): Promise<Blob> {
  const response = await fetch(item.file, { credentials: "omit" }).catch(() => null);
  if (!response?.ok) throw new Error(t("That picture couldn't be loaded"));
  return response.blob();
}
