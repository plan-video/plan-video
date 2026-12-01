/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { t } from "@/lib/i18n";

/** As services/clips answers a 402: no plan that finds clips, or a free trial's streams all used. */
export type ClipsOut = { code: "clips_plan" } | { code: "clips_trial_spent"; allowance: number; until: string };

const [out, setOut] = createSignal<ClipsOut | null>(null);

/** Drawn as a dialog by ClipsOutDialog. */
export const clipsOut = out;
export const closeClipsOut = () => setOut(null);

export const clipsOutTitle = (info: ClipsOut) => (info.code === "clips_plan" ? t("Finding clips comes with Creator") : t("You've used your trial's stream scans"));

/** Opens the dialog when `body` is one of the refusals it explains, and returns what it opened. */
export function showClipsOut(body: unknown): ClipsOut | null {
  const refusal = body as { code?: unknown; allowance?: unknown; until?: unknown } | null;
  let next: ClipsOut | null = null;
  if (refusal?.code === "clips_plan") next = { code: "clips_plan" };
  else if (refusal?.code === "clips_trial_spent" && typeof refusal.allowance === "number" && typeof refusal.until === "string") {
    next = { code: "clips_trial_spent", allowance: refusal.allowance, until: refusal.until };
  }
  if (next) setOut(next);
  return next;
}
