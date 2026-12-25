/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Tells plan.video what happens to the clips Clip Studio finds (watched, made, downloaded, scheduled, removed),
// whose channel they came from and, when none was taken, why, so the finder can learn which ones people want.
// Clips found by plan.video only: not added by hand, viewers' or uploads. Best effort: a failure is dropped, and the next save sends
// what changed again.

import type { ClipEdit, ClipStream } from "@/lib/clip-studio";
import { streamChannelId, streamChannels } from "@/lib/stream-channels";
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
  kind: ClipKind;
  channel: string | null;
  own: boolean;
  watched: number;
  clip_start: number;
  clip_end: number;
  made: boolean;
  downloaded: boolean;
  scheduled: boolean;
  removed: boolean;
  project_key: string | null;
  why: ClipWhy | null;
};

const CHANGING = ["clip_start", "clip_end", "made", "downloaded", "scheduled", "removed", "project_key", "own", "watched", "why"] as const;
type Changing = Pick<FeedbackRow, (typeof CHANGING)[number]>;

/** The person's answer on leaving a stream without taking a clip: the moments, the cuts, someone else's stream, or only looking. */
export type ClipWhy = "moments" | "cut" | "not_mine" | "looking";

export type ClipKind = "command" | "said" | "kills" | "viewers" | "picked";

/** Why the finder picked it: what chat or the streamer asked for, a multi-kill, a moment viewers clipped, or its own pick. */
export const clipKind = (clip: Pick<ClipEdit, "typed" | "said" | "kills" | "parts">): ClipKind =>
  clip.typed ? "command" : clip.said ? "said" : clip.kills ? "kills" : (clip.parts?.viewers?.[0] ?? 0) > 0 ? "viewers" : "picked";

const SAFE_ID = /^[A-Za-z0-9_.-]{1,100}$/;
const SAFE_VIDEO = /^[A-Za-z0-9_-]{1,100}$/;

function videoOf(id: string): { source: FeedbackRow["source"]; video: string } | null {
  const [source, video] = id.startsWith("kick:") ? (["kick", id.slice(5)] as const) : id.startsWith("yt:") ? (["youtube", id.slice(3)] as const) : (["twitch", id] as const);
  return SAFE_VIDEO.test(video) ? { source, video } : null;
}

/** Found in the stream it's listed in: a copy in a project says nothing about a scan. */
const found = (clip: Pick<ClipEdit, "from" | "id"> & { viewer?: unknown; file?: unknown; video?: unknown }) => clip.from === "found" && !clip.viewer && !clip.file && !clip.video && SAFE_ID.test(clip.id);
const round = (value: number) => Math.round(value * 10) / 10;
const scoreOf = (score: number | null) => (typeof score === "number" && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null);

/** What changes as the person works on a clip; `null` for one they removed, which keeps the rest as they were. */
export function changingOf(clip: ClipEdit | null, before?: Changing, own = false, why: ClipWhy | null = null): Changing | null {
  if (!clip) return before ? { ...before, removed: true } : null;
  return {
    clip_start: round(clip.start),
    clip_end: round(Math.max(clip.end, clip.start + 0.1)),
    made: !!clip.project,
    downloaded: !!clip.downloaded,
    scheduled: !!clip.scheduled,
    removed: false,
    project_key: clip.project?.key ?? null,
    own,
    watched: round(clip.watched ?? 0),
    why,
  };
}

/**
 * The stream's found clips as rows, in the finder's order: a clip's place among them when first seen is
 * its rank. `known` holds the rows already sent, so their found stretch and rank stay as they were.
 * `own`: the stream is on one of the person's own channels.
 */
export function feedbackRows(stream: ClipStream, known: ReadonlyMap<string, FeedbackRow>, own = false): FeedbackRow[] {
  const where = videoOf(stream.video.id);
  if (!where) return [];
  const channel = stream.video.login?.trim().toLowerCase().slice(0, 100) || null;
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
        kind: clipKind(clip),
        channel,
      }),
      ...changingOf(clip, undefined, own, stream.why ?? null)!,
    });
  }
  const here = new Set(clips.map((clip) => clip.id));
  for (const had of known.values()) if (!here.has(had.id) && had.video === where.video && !had.removed) rows.push({ ...had, ...changingOf(null, had)!, why: stream.why ?? had.why });
  return rows;
}

/** Worth asking why: the stream has found clips and the person made, downloaded and scheduled none of them. */
export function noneTaken(stream: Pick<ClipStream, "clips">): boolean {
  const clips = stream.clips.filter(found);
  return clips.length > 0 && !clips.some((clip) => clip.project || clip.downloaded || clip.scheduled);
}

const same = (a: FeedbackRow, b: FeedbackRow) => CHANGING.every((key) => a[key] === b[key]);

/** A channel the person said is theirs, or connected for the Twitch chat bot. */
async function ownChannel(stream: ClipStream): Promise<boolean> {
  const where = videoOf(stream.video.id);
  const login = stream.video.login?.trim().toLowerCase();
  if (!where || !login) return false;
  if (streamChannels().some((channel) => channel.own && channel.id === streamChannelId(where.source, login))) return true;
  if (where.source !== "twitch") return false;
  // Loaded here, not at the top: it reads the browser as it loads, and this module is tested in Node.
  const { twitchChannel } = await import("@/lib/twitch-live");
  return twitchChannel()?.login.toLowerCase() === login;
}

const sent = new Map<string, Map<string, FeedbackRow>>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

async function knownFor(userId: string, stream: ClipStream): Promise<Map<string, FeedbackRow>> {
  const key = `${userId}:${stream.video.id}`;
  const had = sent.get(key);
  if (had) return had;
  const where = videoOf(stream.video.id)!;
  const { data, error } = await supabase!
    .from("clip_feedback")
    .select("id, source, video, found_start, found_end, rank, score, marks, kind, channel, own, watched, clip_start, clip_end, made, downloaded, scheduled, removed, project_key, why")
    .eq("user_id", userId)
    .eq("source", where.source)
    .eq("video", where.video);
  if (error) throw error;
  // Rows sent before `own`, `watched` and `why` were have none of them.
  const known = new Map((data as FeedbackRow[]).map((row) => [row.id, { ...row, own: row.own ?? false, watched: row.watched ?? 0, why: row.why ?? null }]));
  sent.set(key, known);
  return known;
}

async function send(userId: string, stream: ClipStream) {
  const known = await knownFor(userId, stream);
  const rows = feedbackRows(stream, known, await ownChannel(stream));
  const fresh = rows.filter((row) => !known.has(row.id));
  const changed = rows.filter((row) => known.has(row.id) && !same(row, known.get(row.id)!));
  const now = new Date().toISOString();
  if (fresh.length) {
    const { error } = await supabase!.from("clip_feedback").upsert(fresh.map((row) => ({ ...row, user_id: userId, updated_at: now })), { onConflict: "user_id,id", ignoreDuplicates: true });
    if (error) throw error;
    for (const row of fresh) known.set(row.id, row);
  }
  for (const row of changed) {
    const change = Object.fromEntries(CHANGING.map((key) => [key, row[key]]));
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
  const copy = {
    video: { ...stream.video },
    why: stream.why,
    clips: stream.clips.filter(found).map(({ id, from, start, end, score, marks, typed, said, kills, parts, project, downloaded, scheduled, watched }) => ({ id, from, start, end, score, marks, typed, said, kills, parts, project, downloaded, scheduled, watched })),
  } as ClipStream;
  waiting.set(
    key,
    setTimeout(() => {
      waiting.delete(key);
      void send(userId, copy).catch(() => {});
    }, WAIT_MS),
  );
}
