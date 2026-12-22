/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// VOD Studio's work goes on on the server: a stream being heard, a part being cut. This tells the person when it
// ends, wherever they are in the dashboard, with a toast and a dot on VOD Studio in the rail.

import { createSignal } from "solid-js";
import { toast } from "somoto";
import { t } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

export type VodPlace = { channel: string; vod: string };

type Facts = { title?: string } | null;
export type NewsStream = { channel_id: string; vod: string; state: string; stream: Facts; error: string | null; finished_at: string | null };
export type NewsPart = NewsStream & { label: string; post: Facts };
export type VodEvent = VodPlace & { kind: "heard" | "unheard" | "cut" | "uncut"; title: string; error: string | null; at: string };

const BUSY_EVERY_MS = 20_000;
const QUIET_EVERY_MS = 5 * 60_000;
/** More news than this at once is one toast. */
const MOST_TOASTS = 3;
const SEEN_KEY = "plan.vod-studio.news-seen:";

const [news, setNews] = createSignal<VodPlace | null>(null);
/** The stream that last had news while VOD Studio wasn't open, until the person goes there. */
export const vodNews = news;
export const seenVodNews = () => setNews(null);

let opener: ((place: VodPlace | null) => void) | null = null;
/** How a toast and the rail's dot open VOD Studio, at the stream when there's one. */
export function setVodOpener(open: (place: VodPlace | null) => void) {
  opener = open;
}
export const openVodNews = (place: VodPlace | null) => opener?.(place);

/** Streams the Assistant started hearing tell their own news, in its chat. */
const toldElsewhere = new Set<string>();
export const toldByAssistant = (vod: string) => void toldElsewhere.add(vod);

const time = (at: string | null) => (at ? Date.parse(at) : NaN);

/**
 * What finished after `since`, oldest first, a stream whose rest couldn't be heard being ready with an `error`; `seen` is the newest finish as the server wrote it (comparing a
 * rounded copy would bring the same row back), and `busy` whether anything is still under way.
 */
export function newsOf(streams: readonly NewsStream[], parts: readonly NewsPart[], since: string) {
  const after = (row: NewsStream) => time(row.finished_at) > time(since);
  const events: VodEvent[] = [
    ...streams
      .filter((row) => (row.state === "ready" || row.state === "failed") && after(row) && !toldElsewhere.has(row.vod))
      .map((row) => ({ kind: row.state === "ready" && !row.error ? ("heard" as const) : ("unheard" as const), row, title: row.stream?.title?.trim() ?? "" })),
    ...parts
      .filter((row) => (row.state === "done" || row.state === "failed") && after(row))
      .map((row) => ({ kind: row.state === "done" ? ("cut" as const) : ("uncut" as const), row, title: row.post?.title?.trim() || row.label.trim() || (row.stream?.title?.trim() ?? "") })),
  ]
    .map(({ kind, row, title }) => ({ kind, channel: row.channel_id, vod: row.vod, title, error: row.error, at: row.finished_at! }))
    .sort((a, b) => time(a.at) - time(b.at));
  const finished = [...streams, ...parts].filter(after).map((row) => row.finished_at!);
  const seen = finished.reduce((newest, at) => (time(at) > time(newest) ? at : newest), since);
  const busy = streams.some((row) => row.state === "waiting" || row.state === "hearing" || row.state === "finding") || parts.some((row) => row.state === "waiting" || row.state === "cutting");
  return { events, seen, busy };
}

function tell(event: VodEvent) {
  const place = { channel: event.channel, vod: event.vod };
  const action = { label: t("Open"), onClick: () => openVodNews(place) };
  const title = event.title || t("Your stream");
  const description = event.error ?? undefined;
  if (event.kind === "heard") toast(t("Finished listening to {title}", { title }), { action });
  else if (event.kind === "unheard") toast.error(t("Couldn't listen to {title}", { title }), { description, action });
  else if (event.kind === "cut") toast(t("{title} is cut and scheduled", { title }), { description: t("It goes to YouTube at its time."), action });
  else toast.error(t("{title} couldn't be cut", { title }), { description, action });
}

function seenSince(userId: string) {
  try {
    return localStorage.getItem(SEEN_KEY + userId);
  } catch {
    return null;
  }
}

function keepSeen(userId: string, at: string) {
  try {
    localStorage.setItem(SEEN_KEY + userId, at);
  } catch {
    // Private windows can refuse storage; this page still remembers it.
  }
}

/** Whether anything is still under way. */
async function check(userId: string, onPage: () => boolean, state: { since: string }) {
  if (!supabase) return false;
  const since = state.since;
  const [streams, parts] = await Promise.all([
    supabase.from("vod_streams").select("channel_id,vod,state,stream,error,finished_at").or(`state.in.(waiting,hearing,finding),finished_at.gt.${since}`).limit(200),
    supabase.from("vod_parts").select("channel_id,vod,state,label,post,stream,error,finished_at").or(`state.in.(waiting,cutting),and(state.in.(done,failed),finished_at.gt.${since})`).limit(200),
  ]);
  if (streams.error || parts.error) return false;
  const found = newsOf((streams.data ?? []) as NewsStream[], (parts.data ?? []) as NewsPart[], since);
  state.since = found.seen;
  keepSeen(userId, found.seen);
  // VOD Studio shows its own news as it comes.
  if (found.events.length && !onPage()) {
    const last = found.events.at(-1)!;
    setNews({ channel: last.channel, vod: last.vod });
    if (found.events.length > MOST_TOASTS) toast(t("{count} updates in VOD Studio", { count: found.events.length }), { action: { label: t("Open"), onClick: () => openVodNews(null) } });
    else found.events.forEach(tell);
  }
  return found.busy;
}

let wake: (() => void) | null = null;
/** VOD Studio says it's in use, so someone who just added their first channel starts hearing its news. */
export const wakeVodNews = () => wake?.();

/** Follows the person's VOD Studio work until the returned stop: often while something is under way, now and then otherwise. */
export function watchVodNews(userId: string, onPage: () => boolean): () => void {
  const state = { since: seenSince(userId) ?? new Date().toISOString() };
  keepSeen(userId, state.since);
  let stopped = false;
  let checking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inUse: boolean | null = null;

  const run = async () => {
    if (stopped || checking) return;
    clearTimeout(timer);
    checking = true;
    let busy = false;
    try {
      // Someone without a channel has nothing to hear about until VOD Studio wakes this.
      inUse ??= !!supabase && ((await supabase.from("vod_channels").select("id").limit(1)).data?.length ?? 0) > 0;
      if (!inUse) return;
      if (document.visibilityState === "visible") busy = await check(userId, onPage, state).catch(() => false);
    } finally {
      checking = false;
      if (!stopped && inUse) timer = setTimeout(() => void run(), busy ? BUSY_EVERY_MS : QUIET_EVERY_MS);
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void run();
  };
  wake = () => {
    if (inUse) return;
    inUse = true;
    void run();
  };
  document.addEventListener("visibilitychange", onVisible);
  void run();
  return () => {
    stopped = true;
    wake = null;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
