/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// How many more streams Clip Studio can find clips in, counted as services/clips and services/transcribe count them.

import { PLANS, TRIAL_CLIP_SCANS, planOfLevel } from "@/lib/plans";
import { supabase } from "@/lib/supabase";

/** What one scan hears at most before paying, and what each paid stream adds to the month's listening; SCAN_MINUTES in services/transcribe. */
const SCAN_SECONDS = 36 * 60;

/**
 * `monthly`: a paid plan's streams this month; otherwise Free's one stream, or a free trial's on top of it,
 * which never come back. `shared`: with VOD Studio. `listenLeft` of `listenMost` is the stream listening left, in seconds, which clip words use up faster.
 */
export type ClipScans = { allowance: number; left: number; trial: boolean; monthly: boolean; shared: boolean; listenLeft: number; listenMost: number };

/** UTC months, as clip_scans and scan_usage key them. */
const thisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;

/**
 * The streams a month a paid plan has: `shared` by Clip Studio and VOD Studio, or its own number in each for a plan
 * from before they were. Each read apart, so a database without the newer columns still gives the plan's own.
 */
export async function planStreams(userId: string, level: number): Promise<{ streams: number; bonus: number; shared: boolean }> {
  const [bonus, bought] = await Promise.all([
    supabase!.from("user_data").select("bonus_scans").eq("id", userId).maybeSingle(),
    level === 2 ? supabase!.from("user_data").select("streams").eq("id", userId).maybeSingle() : undefined,
  ]);
  const streams = Number((bought?.data as { streams?: number | null } | null | undefined)?.streams) || 0;
  return {
    streams: streams || planOfLevel(level).clipScans,
    bonus: Math.max(0, Number((bonus.data as { bonus_scans?: number } | null)?.bonus_scans) || 0),
    shared: streams > 0,
  };
}

/** What this month's shared streams went on, in either studio, each once. Null when it can't be read. */
export async function sharedStreamsUsed(userId: string): Promise<string[] | null> {
  const [scans, sent] = await Promise.all([
    supabase!.from("clip_scans").select("stream").eq("user_id", userId).eq("month", thisMonth()),
    supabase!.from("vod_usage").select("vod").eq("user_id", userId).eq("month", thisMonth()),
  ]);
  if (scans.error || sent.error) return null;
  return [...new Set([...(scans.data as { stream: string }[]).map((row) => row.stream), ...(sent.data as { vod: string }[]).map((row) => row.vod)])];
}

/** Null when it can't be read. */
export async function clipScans(userId: string, level: number): Promise<ClipScans | null> {
  if (!supabase) return null;
  const plan = await supabase.from("user_data").select("trial_until").eq("id", userId).maybeSingle();
  const trial = !plan.error && Date.parse((plan.data as { trial_until?: string | null } | null)?.trial_until ?? "") > Date.now();
  const free = PLANS[0]!.clipScans;
  if (level >= 2 && !trial) {
    const { streams, bonus, shared } = await planStreams(userId, level);
    const allowance = streams + bonus;
    const [used, heard] = await Promise.all([
      shared
        ? sharedStreamsUsed(userId).then((counted) => counted?.length)
        : supabase.from("clip_scans").select("stream", { count: "exact", head: true }).eq("user_id", userId).eq("month", thisMonth()).then((scans) => (scans.error ? undefined : scans.count ?? 0)),
      supabase.from("scan_usage").select("seconds").eq("user_id", userId).eq("month", thisMonth()).maybeSingle(),
    ]);
    if (used === undefined || heard.error) return null;
    const listenLeft = Math.max(0, allowance * SCAN_SECONDS - Number(heard.data?.seconds ?? 0));
    return { allowance, left: Math.max(0, allowance - used), trial, monthly: true, shared, listenLeft, listenMost: allowance * SCAN_SECONDS };
  }
  const allowance = trial ? free + TRIAL_CLIP_SCANS : free;
  const [scans, heard] = await Promise.all([
    supabase.from("trial_clip_scans").select("stream", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("trial_scan_seconds").select("seconds").eq("user_id", userId).maybeSingle(),
  ]);
  if (scans.error || heard.error) return null;
  const listenLeft = Math.max(0, allowance * SCAN_SECONDS - Number(heard.data?.seconds ?? 0));
  return { allowance, left: Math.max(0, allowance - (scans.count ?? 0)), trial, monthly: false, shared: false, listenLeft, listenMost: allowance * SCAN_SECONDS };
}
