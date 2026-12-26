/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { track } from "@/lib/analytics";
import type { HeldScan } from "@/lib/held-scan";
import { t } from "@/lib/i18n";

/**
 * As services/clips answers a 402: no plan that finds clips, Free's one scan used or refused (an email address at no big provider, or an inbox or connection
 * whose free scan another account had this week), a free trial's streams all used,
 * or a paid plan's for the month. Or, asked for on the page, what else comes with a paid plan: downloads without
 * the watermark, the timeline for another editor, and styles of one's own.
 * The vods_ codes are VOD Studio's streams sent to YouTube running out, on Free, a trial or a paid plan.
 */
export type ClipsOut =
  | { code: "clips_plan" }
  | { code: "clips_watermark" }
  | { code: "timeline_export" }
  | { code: "own_styles" }
  | { code: "clips_free_spent"; allowance: number }
  | { code: "clips_free_email"; allowance: number }
  | { code: "clips_free_network"; allowance: number }
  | { code: "clips_trial_spent"; allowance: number; until: string }
  | { code: "clips_month_spent"; allowance: number; resets: string }
  | { code: "vods_free_spent"; allowance: number }
  | { code: "vods_trial_spent"; allowance: number; until: string }
  | { code: "vods_month_spent"; allowance: number; resets: string };

const [out, setOut] = createSignal<ClipsOut | null>(null);
/** The stream they were about to scan, scanned once they're back from Checkout. */
export type WantedScan = Omit<HeldScan, "trial">;
let wanted: WantedScan | undefined;

/** Drawn as a dialog by ClipsOutDialog. */
export const clipsOut = out;
export const closeClipsOut = () => setOut(null);
export const wantedScan = () => wanted;

export function clipsOutTitle(info: ClipsOut) {
  if (info.code === "clips_plan") return t("Finding clips comes with Creator");
  if (info.code === "clips_free_spent") return t("You've used your free stream scan");
  if (info.code === "clips_free_email") return t("Free scans need an address like Gmail or Outlook, or Google Workspace");
  if (info.code === "clips_free_network") return t("This connection has had its free scan this week");
  if (info.code === "clips_watermark") return t("Download without the watermark");
  if (info.code === "timeline_export") return t("Open in Premiere Pro or Resolve");
  if (info.code === "own_styles") return t("Create your own styles");
  if (info.code === "clips_month_spent") return t("You've used this month's stream scans");
  if (info.code === "vods_free_spent") return t("You've sent your free stream to YouTube");
  if (info.code === "vods_month_spent") return t("You've sent this month's streams to YouTube");
  if (info.code === "vods_trial_spent") return t("You've sent your trial's streams to YouTube");
  return t("You've used your trial's stream scans");
}

/** Opens the dialog when `body` is one of the refusals it explains, and returns what it opened. */
export function showClipsOut(body: unknown, scan?: WantedScan): ClipsOut | null {
  const refusal = body as { code?: unknown; allowance?: unknown; until?: unknown; resets?: unknown } | null;
  let next: ClipsOut | null = null;
  if (refusal?.code === "clips_plan") next = { code: "clips_plan" };
  else if (refusal?.code === "clips_watermark" || refusal?.code === "timeline_export" || refusal?.code === "own_styles") next = { code: refusal.code };
  else if ((refusal?.code === "clips_free_spent" || refusal?.code === "clips_free_email" || refusal?.code === "clips_free_network") && typeof refusal.allowance === "number") next = { code: refusal.code, allowance: refusal.allowance };
  else if (refusal?.code === "clips_trial_spent" && typeof refusal.allowance === "number" && typeof refusal.until === "string") {
    next = { code: "clips_trial_spent", allowance: refusal.allowance, until: refusal.until };
  } else if (refusal?.code === "clips_month_spent" && typeof refusal.allowance === "number" && typeof refusal.resets === "string") {
    next = { code: "clips_month_spent", allowance: refusal.allowance, resets: refusal.resets };
  }
  else if (refusal?.code === "vods_free_spent" && typeof refusal.allowance === "number") next = { code: "vods_free_spent", allowance: refusal.allowance };
  else if (refusal?.code === "vods_trial_spent" && typeof refusal.allowance === "number" && typeof refusal.until === "string") {
    next = { code: "vods_trial_spent", allowance: refusal.allowance, until: refusal.until };
  } else if (refusal?.code === "vods_month_spent" && typeof refusal.allowance === "number" && typeof refusal.resets === "string") {
    next = { code: "vods_month_spent", allowance: refusal.allowance, resets: refusal.resets };
  }
  if (next) {
    wanted = scan;
    setOut(next);
    track("clips_limit_shown", { code: next.code, ...(scan ? { at: "find" } : {}) });
  }
  return next;
}
