/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Clip Studio for the Assistant: the same scan, saved streams and renders as the page, so what it finds and
// makes is there when the person opens Clip Studio.

import { DapiError } from "@plan.video/dapi";

import { clock, loadStreams, saveStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { loadClipTemplates, styledLook } from "@/lib/clip-templates";
import { chatCommands, listenedFor, loadClipWords } from "@/lib/clip-words";
import { findStreamLook } from "@/lib/facecam-find";
import { clipsOut, clipsOutTitle } from "@/lib/clips-allowance";
import { addToLibrary } from "@/lib/media-library";
import { exportProjectVideo } from "@/projects/post-export";

import { runningScan, scanFailure, scanStarting, startScan } from "./background-scan";
import { clipExportSettings, clipProject } from "./clip-actions";
import { clipMedia } from "./clip-media";
import { templateForNewClips } from "./clip-templates";
import { vodOf } from "./sources";

const round = (value: number) => Math.round(value * 10) / 10;

function streamOf(stream: ClipStream) {
  const { video } = stream;
  return {
    id: video.id,
    title: video.title,
    channel: video.channel,
    ...(video.source ? { source: video.source } : {}),
    seconds: Math.round(video.seconds),
    game: video.game,
  };
}

function clipOf(clip: ClipEdit) {
  return {
    id: clip.id,
    title: clip.title,
    at: clock(clip.start),
    seconds: round(clip.end - clip.start),
    ...(typeof clip.score === "number" ? { virality: Math.round(clip.score) } : {}),
    caption: clip.caption,
    ...(clip.reason ? { reason: clip.reason } : {}),
  };
}

const found = (stream: ClipStream) => ({
  status: "done" as const,
  stream: streamOf(stream),
  clips: stream.clips.map(clipOf),
  ...(stream.note ? { note: stream.note } : {}),
});

export async function findClips(userId: string, link: string) {
  const known = vodOf(link);
  const saved = known ? (await loadStreams(userId)).find((stream) => stream.video.id === known) : undefined;
  if (saved) return found(saved);

  const now = runningScan();
  if (now && now.link.trim() !== link.trim() && !(known && now.video?.id === known)) {
    const what = now.video ? `"${now.video.title}"` : now.link;
    throw new DapiError("busy", `Clip Studio is already finding clips in ${what}. Wait for it to finish, then ask again.`);
  }
  if (!now && scanStarting()) throw new DapiError("busy", "Clip Studio is starting another scan. Wait for it, then ask again.");
  loadClipWords(userId);
  const stream = await startScan(userId, { link, clipWords: listenedFor(), chatCommands: chatCommands().map((command) => command.text) });
  if (!stream) {
    const out = clipsOut();
    throw new Error(scanFailure() || (out ? clipsOutTitle(out) : "Finding clips was stopped."));
  }
  return found(stream);
}

export async function listClips(userId: string, { search = "", limit = 5 }: { search?: string; limit?: number }) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const streams = (await loadStreams(userId))
    .filter((stream) => stream.clips.length && words.every((word) => `${stream.video.title} ${stream.video.channel}`.toLowerCase().includes(word)))
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    streams: streams.slice(0, limit).map((stream) => ({
      ...streamOf(stream),
      found: new Date(stream.createdAt).toISOString(),
      clips: stream.clips.map((clip) => ({ ...clipOf(clip), posted: Boolean(clip.scheduled || clip.downloaded) })),
    })),
  };
}

/** Writes what changed onto the clip as it's saved now, so edits made on the page meanwhile stay. */
async function patchClip(userId: string, vod: string, id: string, change: (clip: ClipEdit) => void) {
  const stream = (await loadStreams(userId)).find((entry) => entry.video.id === vod);
  const clip = stream?.clips.find((entry) => entry.id === id);
  if (!stream || !clip) return;
  change(clip);
  stream.updatedAt = Date.now();
  await saveStream(userId, stream);
}

export async function exportClip(userId: string, id: string, signal: AbortSignal) {
  const stream = (await loadStreams(userId)).find((entry) => entry.clips.some((clip) => clip.id === id));
  const clip = stream?.clips.find((entry) => entry.id === id);
  if (!stream || !clip) throw new DapiError("not-found", "There's no clip with that id in Clip Studio. Find it with list_clips.");
  const { video } = stream;

  // As opening the clip in Clip Studio would: look for the facecam first, so the layout fits the stream.
  if (!clip.looked) {
    loadClipTemplates(userId);
    const template = templateForNewClips();
    const looked: Partial<ClipEdit> & { looked: true } = { looked: true };
    try {
      const media = await clipMedia(video, clip);
      const look = styledLook(await findStreamLook(media.file, media.at(clip.start), media.at(clip.end), { category: video.game, signal }), template?.layout, template?.crops);
      Object.assign(looked, { layout: look.layout, crops: look.crops, ...(look.picture ? { picture: look.picture } : {}) });
    } catch (error) {
      signal.throwIfAborted();
      console.warn("[clips] facecam not found", error);
    }
    Object.assign(clip, looked);
    await patchClip(userId, video.id, id, (saved) => Object.assign(saved, looked));
  }
  signal.throwIfAborted();

  let remembered: ClipEdit["project"];
  const made = await clipProject(video, clip, (project) => (remembered = project), signal);
  if (remembered) {
    const project = remembered;
    await patchClip(userId, video.id, id, (saved) => (saved.project = project));
  }
  const { file } = await exportProjectVideo(made.project, { settings: clipExportSettings(made.fps), signal });
  const name = `${clip.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Clip"}.mp4`;
  const { added, existing, problems } = await addToLibrary([new File([file], name, { type: file.type || "video/mp4" })]);
  const item = added[0] ?? existing[0];
  if (!item) throw new Error(problems[0] || "The clip's video couldn't be added to the media library.");
  return { id: item.id, name: item.name, seconds: round(item.duration), caption: clip.caption };
}
