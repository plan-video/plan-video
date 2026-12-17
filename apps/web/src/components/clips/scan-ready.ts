/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the dashboard needs of a stream scan, kept small: Stream Clipper's own code loads only when a scan
// is there to join.

import { createSignal } from "solid-js";
import { supabase } from "@/lib/supabase";

const [ready, setReady] = createSignal<string | null>(null);

/** A stream whose clips came in while Stream Clipper wasn't open, until the person goes there. */
export const readyStream = ready;
export const setReadyStream = setReady;

const FOUND_KEY = "clips-offer-due:";
const [found, setFound] = createSignal<string | null>(null);

/** The stream a first scan just found clips in, until it's opened and followed by the plan choice. Kept over a reload. */
export function justFoundStream(userId: string) {
  const now = found();
  if (now) return now;
  try {
    return localStorage.getItem(FOUND_KEY + userId);
  } catch {
    return null;
  }
}

export function setJustFoundStream(userId: string | undefined, id: string | null) {
  try {
    if (userId && id) localStorage.setItem(FOUND_KEY + userId, id);
    else if (userId) localStorage.removeItem(FOUND_KEY + userId);
  } catch {
    // Private windows can refuse storage; the choice still holds for now.
  }
  setFound(id);
}

let opener: ((id: string) => void) | null = null;

/** How the "clips are ready" toast and the Clip Studio dot open the stream. */
export function setStreamOpener(open: (id: string) => void) {
  opener = open;
}

export const openReadyStream = (id: string) => opener?.(id);

let resumed: string | undefined;

/** Joins the scan running for the person since before this page opened, shows their queue and collects what finished. Once per person. */
export async function resumeScan(userId: string | undefined) {
  if (!userId || resumed === userId || !supabase) return;
  resumed = userId;
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) return;
  const response = await fetch("/api/clips/scan", { headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => null);
  const scans = response?.ok ? ((await response.json().catch(() => null)) as import("@/lib/stream-clips").ScanQueue | null) : null;
  if (!scans || (!scans.scan && !scans.queue?.length && !scans.found?.length)) return;
  const { followQueue } = await import("./background-scan");
  await followQueue(userId, { scan: scans.scan ?? null, queue: scans.queue ?? [], found: scans.found ?? [] });
}
