/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { intlLocale, t } from "@/lib/i18n";
import { TRIAL_CAPTION_HOURS, planOfLevel } from "@/lib/plans";
import { supabase } from "@/lib/supabase";

/** UTC months, as services/transcribe keys caption_usage. */
export const captionMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

/** When this month's hours come back. */
export function captionsResetDay(): string {
  const now = new Date();
  return new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
}

export function captionTime(seconds: number): string {
  const [value, unit] = seconds < 60 ? [Math.max(1, Math.round(seconds)), "second"] : seconds < 3600 ? [Math.round(seconds / 60), "minute"] : [Math.round(seconds / 360) / 10, "hour"];
  return new Intl.NumberFormat(intlLocale(), { style: "unit", unit, unitDisplay: "long", maximumFractionDigits: 1 }).format(value);
}

export async function captionSecondsUsed(userId: string): Promise<number> {
  if (!supabase) return 0;
  const { data, error } = await supabase.from("caption_usage").select("seconds").eq("user_id", userId).eq("month", captionMonth()).maybeSingle();
  if (error) throw error;
  return Number(data?.seconds ?? 0);
}

/** As services/transcribe answers a refusal: seconds, and `clip`/`left` when a clip didn't fit. */
export type CaptionsOut = { trial: boolean; allowance: number; clip?: number; left?: number };

const [out, setOut] = createSignal<CaptionsOut | null>(null);

export function captionsOutMessage(info: CaptionsOut): string {
  if (info.clip !== undefined && info.left !== undefined) {
    return t("This clip is {clip} long, and {left} of auto-captions are left. Shorten it, or wait until {date}.", { clip: captionTime(info.clip), left: captionTime(info.left), date: captionsResetDay() });
  }
  if (info.trial) return t("You've used the {hours} of auto-captions in your free trial. Your plan's full hours start when the trial ends.", { hours: captionTime(info.allowance) });
  return t("You've used this month's {hours} of auto-captions. They come back on {date}.", { hours: captionTime(info.allowance), date: captionsResetDay() });
}

/** Drawn as a dialog by CaptionsOutDialog. */
export const captionsOut = out;
export const showCaptionsOut = (next: CaptionsOut) => setOut(next);
export const closeCaptionsOut = () => setOut(null);

/** Null when there's time left or it can't be told: services/transcribe still has the last word. */
export async function captionsSpent(userId: string, level: number): Promise<CaptionsOut | null> {
  if (!supabase) return null;
  const [used, trialUntil] = await Promise.all([
    captionSecondsUsed(userId),
    supabase.from("user_data").select("trial_until").eq("id", userId).maybeSingle().then(({ data }) => (data as { trial_until?: string | null } | null)?.trial_until),
  ]);
  const trial = Date.parse(trialUntil ?? "") > Date.now();
  const allowance = Math.min(planOfLevel(level).captionHours, trial ? TRIAL_CAPTION_HOURS : Infinity) * 3600;
  return used >= allowance ? { trial, allowance } : null;
}
