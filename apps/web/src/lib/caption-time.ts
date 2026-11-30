/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How much of this month's auto-captions a person has left, counted as services/transcribe counts it.

import { TRIAL_CAPTION_HOURS, planOfLevel } from "@/lib/plans";
import { supabase } from "@/lib/supabase";

export type CaptionTime = { allowance: number; used: number; left: number; trial: boolean };

/** UTC months, as services/transcribe keys caption_usage. */
const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

/** Seconds; null when it can't be read. */
export async function captionTime(userId: string, level: number): Promise<CaptionTime | null> {
  if (!supabase) return null;
  const [usage, plan] = await Promise.all([
    supabase.from("caption_usage").select("seconds").eq("user_id", userId).eq("month", thisMonth()).maybeSingle(),
    // A database from before free trials has no trial_until: that reads as no trial.
    supabase.from("user_data").select("trial_until").eq("id", userId).maybeSingle(),
  ]);
  if (usage.error) return null;
  const trial = !plan.error && Date.parse((plan.data as { trial_until?: string | null } | null)?.trial_until ?? "") > Date.now();
  const hours = planOfLevel(level).captionHours;
  const allowance = (trial ? Math.min(hours, TRIAL_CAPTION_HOURS) : hours) * 3600;
  const used = Number(usage.data?.seconds ?? 0);
  return { allowance, used, left: Math.max(0, allowance - used), trial };
}
