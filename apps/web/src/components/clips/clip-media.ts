/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { keepMedia, keptMedia, type KeptMedia } from "@/lib/clip-media-store";
import { uploadedFile } from "@/lib/clip-uploads";
import { fetchStretch, type StreamVideo } from "@/lib/stream-clips";

import type { ClipEdit } from "@/lib/clip-studio";

/** A clip's whole range as a small video; `at(seconds)` turns broadcast time into the file's. */
export type ClipMedia = { url: string; file: File; offset: number; from: number; at(seconds: number): number };

/** Each is the full picture, up to ~100 MB: the open clip, the next two and the one just left stay in memory. */
const KEEP = 4;
const AHEAD = 2;
const STRIP_FRAMES = 24;
/** Twice the trim bar's height, for sharp frames on retina screens. */
const STRIP_HEIGHT = 112;
const media = new Map<string, Promise<ClipMedia>>();
const strips = new Map<string, Promise<ClipStrip>>();

/** Frames in order; null where one couldn't be read. */
export type ClipStrip = (ImageBitmap | null)[];

const keyOf = (video: StreamVideo, clip: ClipEdit) => `${video.id}:${clip.file ?? ""}:${clip.range.start}:${clip.range.end}`;

/** The clip's range as a file, and where in it the range starts. An upload is its own file, on the clip's clock. */
async function stretchOf(video: StreamVideo, clip: ClipEdit, preview = false): Promise<KeptMedia> {
  if (clip.file) return { file: await uploadedFile(clip.file), offset: clip.range.start };
  const key = `${keyOf(video, clip)}${preview ? ":low" : ""}`;
  const kept = await keptMedia(key);
  if (kept) return kept;
  const fetched = await fetchStretch(video, clip.range.start, clip.range.end, { preview });
  void keepMedia(key, video.id, fetched);
  return fetched;
}

export function clipMedia(video: StreamVideo, clip: ClipEdit): Promise<ClipMedia> {
  const key = keyOf(video, clip);
  let pending = media.get(key);
  if (pending) {
    media.delete(key);
    media.set(key, pending);
    return pending;
  }
  const { start } = clip.range;
  pending = stretchOf(video, clip).then(({ file, offset }) => ({
    url: URL.createObjectURL(file),
    file,
    offset,
    from: start,
    at: (seconds: number) => seconds - start + offset,
  }));
  pending.catch(() => media.delete(key));
  media.set(key, pending);
  while (media.size > KEEP) {
    const [oldest, gone] = media.entries().next().value as [string, Promise<ClipMedia>];
    media.delete(oldest);
    const strip = strips.get(oldest);
    strips.delete(oldest);
    void gone.then((old) => URL.revokeObjectURL(old.url), () => {});
    void strip?.then((frames) => frames.forEach((frame) => frame?.close()), () => {});
  }
  return pending;
}

const proxies = new Map<string, Promise<ClipMedia>>();
const PROXIES_KEEP = 3;

/**
 * The clip's range again at 360 lines, for scrubbing: a stream's full picture keeps a key frame only
 * every 2 s or so, and each jump decodes up to that many big frames before it shows one.
 */
export function clipProxy(video: StreamVideo, clip: ClipEdit): Promise<ClipMedia> {
  const key = keyOf(video, clip);
  let pending = proxies.get(key);
  if (pending) return pending;
  // An upload's own file is already at hand: there's nothing lighter to fetch.
  if (clip.file) return Promise.reject(new Error("An upload has no scrub copy."));
  const { start } = clip.range;
  pending = stretchOf(video, clip, true).then(({ file, offset }) => ({
    url: URL.createObjectURL(file),
    file,
    offset,
    from: start,
    at: (seconds: number) => seconds - start + offset,
  }));
  pending.catch(() => proxies.delete(key));
  proxies.set(key, pending);
  while (proxies.size > PROXIES_KEEP) {
    const [oldest, gone] = proxies.entries().next().value as [string, Promise<ClipMedia>];
    proxies.delete(oldest);
    void gone.then((old) => URL.revokeObjectURL(old.url), () => {});
  }
  return pending;
}

let aheadRun = 0;

/** Fetches `next` one by one once `shown` has arrived, so moving on to them is instant; a newer call stops it. */
export async function fetchAhead(videoOf: (clip: ClipEdit) => StreamVideo, shown: ClipEdit, next: ClipEdit[]): Promise<void> {
  const run = ++aheadRun;
  await clipMedia(videoOf(shown), shown).catch(() => {});
  for (const clip of next.slice(0, AHEAD)) {
    if (run !== aheadRun) return;
    await clipMedia(videoOf(clip), clip).catch(() => {});
  }
}

/** Frames decoded for a zoomed-in trim bar, by media key and broadcast second. */
const zoomFrames = new Map<string, ImageBitmap | null>();
const ZOOM_KEEP = 240;

/** The frames at broadcast seconds `times` inside the clip's range, kept for the next ask; null where one couldn't be read. */
export async function clipFramesAt(video: StreamVideo, clip: ClipEdit, times: number[]): Promise<ClipStrip> {
  const key = keyOf(video, clip);
  const slot = (time: number) => `${key}@${time.toFixed(3)}`;
  const missing = times.filter((time) => !zoomFrames.has(slot(time)));
  if (missing.length) {
    const loaded = await clipMedia(video, clip);
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(loaded.file) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) return times.map(() => null);
      const sink = new CanvasSink(track, { width: Math.round((STRIP_HEIGHT * track.displayWidth) / track.displayHeight), height: STRIP_HEIGHT, fit: "fill", poolSize: 1 });
      let i = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(missing.map((time) => loaded.at(time)))) {
        zoomFrames.set(slot(missing[i++]!), wrapped ? await createImageBitmap(wrapped.canvas) : null);
      }
    } finally {
      input.dispose();
    }
  }
  // Newest last, so the ones asked for now are the last to go.
  const frames = times.map((time) => {
    const frame = zoomFrames.get(slot(time)) ?? null;
    zoomFrames.delete(slot(time));
    zoomFrames.set(slot(time), frame);
    return frame;
  });
  for (const [old, frame] of zoomFrames) {
    if (zoomFrames.size <= Math.max(ZOOM_KEEP, times.length)) break;
    zoomFrames.delete(old);
    frame?.close();
  }
  return frames;
}

/** `count` frames spread evenly across the clip's whole range, for the trim bar. */
export function clipStrip(video: StreamVideo, clip: ClipEdit, count = STRIP_FRAMES): Promise<ClipStrip> {
  const key = keyOf(video, clip);
  let pending = strips.get(key);
  if (!pending) {
    pending = clipMedia(video, clip).then(async (loaded) => {
      const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import("mediabunny");
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(loaded.file) });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) return [];
        const height = STRIP_HEIGHT;
        const sink = new CanvasSink(track, { width: Math.round((height * track.displayWidth) / track.displayHeight), height, fit: "fill", poolSize: 1 });
        const from = loaded.at(clip.range.start);
        const span = clip.range.end - clip.range.start;
        const times = Array.from({ length: count }, (_, i) => from + (span * (i + 0.5)) / count);
        const frames: ClipStrip = [];
        for await (const wrapped of sink.canvasesAtTimestamps(times)) frames.push(wrapped ? await createImageBitmap(wrapped.canvas) : null);
        return frames;
      } finally {
        input.dispose();
      }
    });
    pending.catch(() => strips.delete(key));
    strips.set(key, pending);
  }
  return pending;
}
