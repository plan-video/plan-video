/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Stream clips' videos kept on this device, so a reload or a clip opened again doesn't fetch the cut a second time.

import { openDB, type IDBPDatabase } from "idb";

import { supabase } from "@/lib/supabase";

/** Up to ~100 MB a clip: about a stream's worth of clips. The least recently opened go first. */
export const MOST_KEPT_BYTES = 2 * 1024 ** 3;

export type KeptMedia = { file: File; offset: number };
/** Rows are small, so drops can be picked without reading any video. */
export type KeptRow = { key: string; vod: string; bytes: number; usedAt: number };

// Videos sit apart from their rows: marking a video used would otherwise write it again.
type MediaDB = IDBPDatabase<{
  videos: { key: string; value: { key: string; file: File; offset: number } };
  rows: { key: string; value: KeptRow };
}>;
const databases = new Map<string, Promise<MediaDB>>();

async function owner(): Promise<string | undefined> {
  return supabase ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
}

function database(userId: string): Promise<MediaDB> {
  let open = databases.get(userId);
  if (!open) {
    open = openDB(`plan-video-clip-media.${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("videos", { keyPath: "key" });
        db.createObjectStore("rows", { keyPath: "key" });
      },
    }) as Promise<MediaDB>;
    databases.set(userId, open);
  }
  return open;
}

/** The keys to drop, least recently used first, so what's left fits in `most` bytes. */
export function overflow(rows: KeptRow[], most = MOST_KEPT_BYTES): string[] {
  let total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const drop: string[] = [];
  for (const row of [...rows].sort((a, b) => a.usedAt - b.usedAt)) {
    if (total <= most) break;
    drop.push(row.key);
    total -= row.bytes;
  }
  return drop;
}

async function drop(db: MediaDB, keys: string[]) {
  if (!keys.length) return;
  const tx = db.transaction(["videos", "rows"], "readwrite");
  // Every request is awaited: one that fails rejects the others with AbortError, unhandled if left floating.
  await Promise.all([
    ...keys.flatMap((key) => [tx.objectStore("videos").delete(key), tx.objectStore("rows").delete(key)]),
    tx.done,
  ]);
}

/** A guest, a private window or a full disk just goes without. */
export async function keptMedia(key: string): Promise<KeptMedia | null> {
  try {
    const userId = await owner();
    if (!userId) return null;
    const db = await database(userId);
    const kept = await db.get("videos", key);
    if (!kept) return null;
    const row = await db.get("rows", key);
    if (row) await db.put("rows", { ...row, usedAt: Date.now() });
    return { file: kept.file, offset: kept.offset };
  } catch {
    return null;
  }
}

/** Whether `key`'s video is on this device, without counting as opening it. */
export async function isKept(key: string): Promise<boolean> {
  try {
    const userId = await owner();
    return !!userId && (await (await database(userId)).getKey("rows", key)) !== undefined;
  } catch {
    return false;
  }
}

/** Whether the video was kept. */
export async function keepMedia(key: string, vod: string, media: KeptMedia): Promise<boolean> {
  try {
    const userId = await owner();
    if (!userId) return false;
    const db = await database(userId);
    const tx = db.transaction(["videos", "rows"], "readwrite");
    await Promise.all([
      tx.objectStore("videos").put({ key, ...media }),
      tx.objectStore("rows").put({ key, vod, bytes: media.file.size, usedAt: Date.now() }),
      tx.done,
    ]);
    await drop(db, overflow(await db.getAll("rows")));
    return true;
  } catch {
    // Kept or not, the clip opens: it's fetched again next time.
    return false;
  }
}

/** Drops videos of streams no longer saved: run as the page opens, so a removal can still be undone until then. */
export async function forgetUnusedMedia(userId: string | undefined, vods: string[]): Promise<void> {
  if (!userId) return;
  const used = new Set(vods);
  const db = await database(userId);
  await drop(db, (await db.getAll("rows")).filter((row) => !used.has(row.vod)).map((row) => row.key));
}
