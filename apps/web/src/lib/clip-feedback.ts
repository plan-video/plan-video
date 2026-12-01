/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Tells plan.video what happens to the clips Clip Studio finds (made, downloaded, scheduled, removed), so
// the finder can learn which ones people want. Clips found by plan.video only: not added by hand, viewers'
// or uploads. Best effort: a failure is dropped, and the next save sends what changed again.

import type { ClipEdit, ClipStream } from "@/lib/clip-studio";
import { supabase } from "@/lib/supabase";

const WAIT_MS = 10_000;

export type FeedbackRow = {
  id: string;
  source: "twitch" | "kick" | "youtube";
  video: string;
  found_start: number;
  found_end: number;
  rank: number;
  score: number | null;
  marks: ClipEdit["marks"] | null;
  clip_start: number;
  clip_end: number;
  made: boolean;
  downloaded: boolean;
  scheduled: boolean;
  removed: boolean;
  project_key: string | null;
};

type Changing = Pick<FeedbackRow, "clip_start" | "clip_end" | "made" | "downloaded" | "scheduled" | "removed" | "project_key">;

const SAFE_ID = /^[A-Za-z0-9_.-]{1,100}$/;
const SAFE_VIDEO = /^[A-Za-z0-9_-]{1,100}$/;

function videoOf(id: string): { source: FeedbackRow["source"]; video: string } | null {
  const [source, video] = id.startsWith("kick:") ? (["kick", id.slice(5)] as const) : id.startsWith("yt:") ? (["youtube", id.slice(3)] as const) : (["twitch", id] as const);
  return SAFE_VIDEO.test(video) ? { source, video } : null;
}

const found = (clip: Pick<ClipEdit, "from" | "id"> & { viewer?: unknown; file?: unknown }) => clip.from === "found" && !clip.viewer && !clip.file && SAFE_ID.test(clip.id);
const round = (value: number) => Math.round(value * 10) / 10;
const scoreOf = (score: number | null) => (typeof score === "number" && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null);

/** What changes as the person works on a clip; `null` for one they removed, which keeps the rest as they were. */
export function changingOf(clip: ClipEdit | null, before?: Changing): Changing | null {
  if (!clip) return before ? { ...before, removed: true } : null;
  return {
    clip_start: round(clip.start),
    clip_end: round(Math.max(clip.end, clip.start + 0.1)),
    made: !!clip.project,
    downloaded: !!clip.downloaded,
    scheduled: !!clip.scheduled,
    removed: false,
    project_key: clip.project?.key ?? null,
  };
}

/**
 * The stream's found clips as rows, in the finder's order: a clip's place among them when first seen is
 * its rank. `known` holds the rows already sent, so their found stretch and rank stay as they were.
 */
export function feedbackRows(stream: ClipStream, known: ReadonlyMap<string, FeedbackRow>): FeedbackRow[] {
  const where = videoOf(stream.video.id);
  if (!where) return [];
  const clips = stream.clips.filter(found);
  const rows: FeedbackRow[] = [];
  let next = known.size;
  for (const [index, clip] of clips.entries()) {
    const had = known.get(clip.id);
    rows.push({
      ...(had ?? {
        id: clip.id,
        ...where,
        found_start: round(clip.start),
        found_end: round(Math.max(clip.end, clip.start + 0.1)),
        rank: known.size ? next++ : index,
        score: scoreOf(clip.score),
        marks: clip.marks ?? null,
      }),
      ...changingOf(clip)!,
    });
  }
  const here = new Set(clips.map((clip) => clip.id));
  for (const had of known.values()) if (!here.has(had.id) && had.video === where.video && !had.removed) rows.push({ ...had, ...changingOf(null, had)! });
  return rows;
}

const same = (a: FeedbackRow, b: FeedbackRow) =>
  a.clip_start === b.clip_start && a.clip_end === b.clip_end && a.made === b.made && a.downloaded === b.downloaded && a.scheduled === b.scheduled && a.removed === b.removed && a.project_key === b.project_key;

const sent = new Map<string, Map<string, FeedbackRow>>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

async function knownFor(userId: string, stream: ClipStream): Promise<Map<string, FeedbackRow>> {
  const key = `${userId}:${stream.video.id}`;
  const had = sent.get(key);
  if (had) return had;
  const where = videoOf(stream.video.id)!;
  const { data, error } = await supabase!
    .from("clip_feedback")
    .select("id, source, video, found_start, found_end, rank, score, marks, clip_start, clip_end, made, downloaded, scheduled, removed, project_key")
    .eq("user_id", userId)
    .eq("source", where.source)
    .eq("video", where.video);
  if (error) throw error;
  const known = new Map((data as FeedbackRow[]).map((row) => [row.id, row]));
  sent.set(key, known);
  return known;
}

async function send(userId: string, stream: ClipStream) {
  const known = await knownFor(userId, stream);
  const rows = feedbackRows(stream, known);
  const fresh = rows.filter((row) => !known.has(row.id));
  const changed = rows.filter((row) => known.has(row.id) && !same(row, known.get(row.id)!));
  const now = new Date().toISOString();
  if (fresh.length) {
    const { error } = await supabase!.from("clip_feedback").upsert(fresh.map((row) => ({ ...row, user_id: userId, updated_at: now })), { onConflict: "user_id,id", ignoreDuplicates: true });
    if (error) throw error;
    for (const row of fresh) known.set(row.id, row);
  }
  for (const row of changed) {
    const { id: _id, source: _s, video: _v, found_start: _a, found_end: _b, rank: _r, score: _sc, marks: _m, ...change } = row;
    const { error } = await supabase!.from("clip_feedback").update({ ...change, updated_at: now }).eq("user_id", userId).eq("id", row.id);
    if (error) throw error;
    known.set(row.id, row);
  }
}

/** Called with every save of a stream; sends once it has been still for a few seconds. */
export function reportClips(userId: string | undefined, stream: ClipStream): void {
  if (!userId || !supabase || !videoOf(stream.video.id)) return;
  const key = `${userId}:${stream.video.id}`;
  clearTimeout(waiting.get(key));
  const copy = { video: { ...stream.video }, clips: stream.clips.filter(found).map(({ id, from, start, end, score, marks, project, downloaded, scheduled }) => ({ id, from, start, end, score, marks, project, downloaded, scheduled })) } as ClipStream;
  waiting.set(
    key,
    setTimeout(() => {
      waiting.delete(key);
      void send(userId, copy).catch(() => {});
    }, WAIT_MS),
  );
}
