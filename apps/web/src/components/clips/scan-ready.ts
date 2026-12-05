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

let opener: ((id: string) => void) | null = null;

/** How the "clips are ready" toast and the Clip Studio dot open the stream. */
export function setStreamOpener(open: (id: string) => void) {
  opener = open;
}

export const openReadyStream = (id: string) => opener?.(id);

let resumed: string | undefined;
let lookedAt = 0;
/** Looking again is one request, at most this often. */
const AGAIN_MS = 30_000;

/**
 * Joins a scan the person started before this page opened, or collects what it found. Once per person, then
 * again when they come back to the tab or open Clip Studio: an agent may have found clips meanwhile.
 */
export async function resumeScan(userId: string | undefined) {
  if (!userId || resumed === userId || !supabase) return;
  if (!resumed) document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void lookAgain());
  resumed = userId;
  await collect(userId);
}

export async function lookAgain() {
  if (resumed && Date.now() - lookedAt >= AGAIN_MS) await collect(resumed);
}

async function collect(userId: string) {
  if (!supabase) return;
  lookedAt = Date.now();
  const session = (await supabase.auth.getSession()).data.session;
  if (!session) return;
  const response = await fetch("/api/clips/scan", { headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => null);
  const found = response?.ok ? ((await response.json().catch(() => null)) as { scan?: { link: string; clipWords: string[]; chatCommands: string[] } | null } | null)?.scan : null;
  if (!found) return;
  const { runningScan, startScan } = await import("./background-scan");
  if (!runningScan()) void startScan(userId, { link: found.link, clipWords: found.clipWords, chatCommands: found.chatCommands });
}
