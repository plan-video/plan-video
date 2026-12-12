/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import type { ScanFind, ScanRange } from "@/lib/stream-clips";

/** The stream someone went to Stripe to clip, picked up when Checkout sends them back to Clip Studio. */
export type HeldScan = { link: string; again: boolean; trial: boolean; find: ScanFind; range?: ScanRange };

const key = (userId: string) => `clips-held-scan:${userId}`;
/** Older than this, it's from a checkout they left, not the one they're back from. */
const FRESH_MS = 3 * 60 * 60_000;

export function holdScan(userId: string, scan: HeldScan, now = Date.now()) {
  try {
    localStorage.setItem(key(userId), JSON.stringify({ ...scan, at: now }));
  } catch {
    // Storage blocked: they land in Clip Studio and paste the link again.
  }
}

/** Reads and forgets it, so one return from Stripe starts one scan. */
export function takeHeldScan(userId: string, now = Date.now()): HeldScan | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key(userId));
    localStorage.removeItem(key(userId));
  } catch {
    return null;
  }
  try {
    const held = JSON.parse(raw ?? "null") as (HeldScan & { at?: unknown }) | null;
    if (!held || typeof held.link !== "string" || typeof held.at !== "number" || now - held.at > FRESH_MS || held.at > now) return null;
    return { link: held.link, again: held.again === true, trial: held.trial === true, find: held.find ?? "both", ...(held.range ? { range: held.range } : {}) };
  } catch {
    return null;
  }
}
