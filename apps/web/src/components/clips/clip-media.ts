/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { isKept, keepMedia, keptMedia, MOST_KEPT_BYTES, type KeptMedia } from "@/lib/clip-media-store";
import { needsVideo, uploadedFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";
import { ClipsRefused, fetchStretch, readyStretch, type StreamVideo } from "@/lib/stream-clips";

import type { ClipEdit } from "@/lib/clip-studio";

/** Where a player reads a clip's range; `at(seconds)` turns broadcast time into the video's. */
export type ClipPlay = { url: string; offset: number; from: number; at(seconds: number): number };
/** A clip's whole range as a file. */
export type ClipMedia = ClipPlay & { file: File };

/** Each is the full picture, up to ~100 MB: the open clip and the two just left stay in memory; the rest wait on the device. */
const KEEP = 3;
/** Clips saved ahead of being opened: within half the device's room, so they never push each other out. */
const SAVE_AHEAD = 20;
const SAVE_AHEAD_BYTES = MOST_KEPT_BYTES / 2;
/** With data saver on, only the next ones. */
const SAVE_AHEAD_SAVING_DATA = 2;
/** Clips the server cuts before they're clicked, so they play at once: as many as it keeps for one person. */
const READY_AHEAD = 8;
const STRIP_FRAMES = 24;
/** Twice the trim bar's height, for sharp frames on retina screens. */
const STRIP_HEIGHT = 112;
/**
 * A clip's video, and the download behind it: stopped once nothing waits on it any more, so the open clip isn't kept
 * waiting. `holders` asked with a signal and can let go; `held` once anything asked without one.
 */
type Loading = { media: Promise<ClipMedia>; play: Promise<ClipPlay>; stop: AbortController; settled: boolean; holders: number; held: boolean };
const media = new Map<string, Loading>();
const strips = new Map<string, Promise<ClipStrip>>();

/** Frames in order; null where one couldn't be read. */
export type ClipStrip = (ImageBitmap | null)[];

const keyOf = (video: StreamVideo, clip: ClipEdit) => `${video.id}:${clip.file ?? ""}:${clip.range.start}:${clip.range.end}`;
const savedKeyOf = (video: StreamVideo, clip: ClipEdit, preview = false) => `${keyOf(video, clip)}${preview ? ":low" : ""}`;

/** How much of each full picture on its way to an open clip is here, in whole hundredths. */
const [arriving, setArriving] = createSignal<Readonly<Record<string, number>>>({});
function arrived(key: string, share: number) {
  const whole = Math.floor(share * 100) / 100;
  setArriving((now) => (now[key] === whole ? now : { ...now, [key]: whole }));
}
const landed = (key: string) => setArriving((now) => (key in now ? Object.fromEntries(Object.entries(now).filter(([other]) => other !== key)) : now));
/** From 0 to 1 while the clip's video downloads; undefined when it isn't, such as once it's on the device. */
export const clipShare = (video: StreamVideo, clip: ClipEdit): number | undefined => arriving()[keyOf(video, clip)];

/** A download saving a clip to the device before it's opened; `joined` once an opened clip waits on it. */
type Saving = { key: string; stop: AbortController; done: Promise<KeptMedia>; joined: boolean; share: number };
/** A save this far along finishes rather than starting over: the rest costs the open clip less than all of it would again. */
const MOSTLY_SAVED = 0.8;
const PAUSED = new Error("Paused for the open clip.");
let saving: Saving | null = null;
/** Full pictures being fetched for a clip that's open: saving waits until there are none. */
let opening = 0;
let idle: (() => void)[] = [];
let saveRun = 0;
let runHold = new AbortController();

const busy = () => opening > 0 || saving !== null;
const whenIdle = () => (busy() ? new Promise<void>((resolve) => idle.push(resolve)) : Promise.resolve());
function wake() {
  if (busy()) return;
  const waiting = idle;
  idle = [];
  waiting.forEach((resolve) => resolve());
}

/** The clip's range as a file, and where in it the range starts. An upload is its own file, on the clip's clock. */
async function stretchOf(video: StreamVideo, clip: ClipEdit, signal: AbortSignal, preview = false, onPlay?: (url: string, offset: number) => void): Promise<KeptMedia> {
  if (clip.file) return { file: await uploadedFile(clip.file), offset: clip.range.start };
  if (needsVideo(video, clip)) throw new Error(t("Add a video to this project first."));
  const key = savedKeyOf(video, clip, preview);
  // Looked for on both sides of the read: a save can finish, or start, while it runs.
  let joined = joinSaving(key);
  if (!joined) {
    const kept = await keptMedia(key);
    if (kept) return kept;
    joined = joinSaving(key);
  }
  if (joined) {
    // Once the clip that joined it is left, it's an ordinary save again and gives way to the one open now.
    const leave = () => {
      if (saving?.key !== key) return;
      saving.joined = false;
      if (opening && saving.share < MOSTLY_SAVED) saving.stop.abort(PAUSED);
    };
    signal.addEventListener("abort", leave, { once: true });
    const left = new Promise<null>((resolve) => signal.addEventListener("abort", () => resolve(null), { once: true }));
    const got = await Promise.race([joined.catch(() => null), left]);
    signal.removeEventListener("abort", leave);
    if (got) return got;
  }
  signal.throwIfAborted();
  // The scrub copy only helps scrubbing: the open clip already plays without it.
  if (!preview) {
    arrived(key, 0);
    opening += 1;
    if (saving && !saving.joined && saving.share < MOSTLY_SAVED) saving.stop.abort(PAUSED);
  }
  try {
    const fetched = await fetchStretch(video, clip.range.start, clip.range.end, { preview, signal, onPlay, onProgress: preview ? undefined : (received, total) => arrived(key, total ? received / total : 0) });
    void keepMedia(key, video.id, fetched);
    return fetched;
  } finally {
    if (!preview) {
      opening -= 1;
      wake();
    }
  }
}

function joinSaving(key: string): Promise<KeptMedia> | null {
  if (saving?.key !== key) return null;
  saving.joined = true;
  arrived(key, saving.share);
  return saving.done;
}

function load(cache: Map<string, Loading>, key: string, video: StreamVideo, clip: ClipEdit, preview: boolean): Loading {
  const stop = new AbortController();
  const { start } = clip.range;
  const timing = (url: string, offset: number): ClipPlay => ({ url, offset, from: start, at: (seconds: number) => seconds - start + offset });
  let playable!: (play: ClipPlay) => void;
  const early = new Promise<ClipPlay>((resolve) => (playable = resolve));
  const media = stretchOf(video, clip, stop.signal, preview, preview ? undefined : (url, offset) => playable(timing(url, offset))).then(({ file, offset }) => ({
    ...timing(URL.createObjectURL(file), offset),
    file,
  }));
  const entry: Loading = { stop, settled: false, holders: 0, held: false, media, play: Promise.race([early, media]) };
  entry.play.catch(() => {});
  const settle = () => {
    entry.settled = true;
    // Dropped and opened again, it's the newer download that's on its way.
    if ((cache.get(key) ?? entry) === entry && !preview) landed(key);
  };
  entry.media.then(
    settle,
    () => {
      settle();
      if (cache.get(key) === entry) cache.delete(key);
    },
  );
  cache.set(key, entry);
  return entry;
}

function hold(cache: Map<string, Loading>, key: string, entry: Loading, signal: AbortSignal | undefined) {
  if (!signal) {
    entry.held = true;
    return;
  }
  if (signal.aborted) return;
  entry.holders += 1;
  signal.addEventListener(
    "abort",
    () => {
      entry.holders -= 1;
      if (!entry.held && !entry.holders && !entry.settled && cache.get(key) === entry) forget(cache, key);
    },
    { once: true },
  );
}

function forget(cache: Map<string, Loading>, key: string) {
  const entry = cache.get(key);
  if (!entry) return;
  cache.delete(key);
  if (!entry.settled) entry.stop.abort();
  void entry.media.then((old) => URL.revokeObjectURL(old.url), () => {});
  if (cache !== media) return;
  const strip = strips.get(key);
  strips.delete(key);
  void strip?.then((frames) => frames.forEach((frame) => frame?.close()), () => {});
}

function opened(video: StreamVideo, clip: ClipEdit, signal: AbortSignal | undefined): Loading {
  const key = keyOf(video, clip);
  let entry = media.get(key);
  if (entry) {
    media.delete(key);
    media.set(key, entry);
  } else {
    entry = load(media, key, video, clip, false);
    while (media.size > KEEP) forget(media, media.keys().next().value as string);
  }
  hold(media, key, entry, signal);
  return entry;
}

/** The clip's video. With `signal`, its download stops when that aborts and nothing else is waiting on it. */
export function clipMedia(video: StreamVideo, clip: ClipEdit, signal?: AbortSignal): Promise<ClipMedia> {
  return opened(video, clip, signal).media;
}

/**
 * Where to play the clip from soonest: the cut on the server, read by range while the whole file comes, or the
 * file itself when it's already on the device. Shares `clipMedia`'s download.
 */
export function clipPlay(video: StreamVideo, clip: ClipEdit, signal?: AbortSignal): Promise<ClipPlay> {
  return opened(video, clip, signal).play;
}

const proxies = new Map<string, Loading>();
const PROXIES_KEEP = 3;

/**
 * The clip's range again at 720 lines, for scrubbing: a stream's full picture keeps a key frame only
 * every 2 s or so, and each jump decodes up to that many big frames before it shows one.
 */
export function clipProxy(video: StreamVideo, clip: ClipEdit, signal?: AbortSignal): Promise<ClipMedia> {
  const key = keyOf(video, clip);
  let entry = proxies.get(key);
  if (!entry) {
    // An upload's own file is already at hand: there's nothing lighter to fetch.
    if (clip.file) return Promise.reject(new Error("An upload has no scrub copy."));
    entry = load(proxies, key, video, clip, true);
    while (proxies.size > PROXIES_KEEP) forget(proxies, proxies.keys().next().value as string);
  }
  hold(proxies, key, entry, signal);
  return entry.media;
}

const savingData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

/** Has the server cut the first few of `clips` not on the device yet, one at a time, until a newer run starts. */
async function readyAhead(run: number, videoOf: (clip: ClipEdit) => StreamVideo, clips: ClipEdit[]) {
  let asked = 0;
  for (const clip of clips) {
    if (run !== saveRun || asked >= READY_AHEAD) return;
    const video = videoOf(clip);
    if (await isKept(savedKeyOf(video, clip))) continue;
    if (run !== saveRun) return;
    asked += 1;
    try {
      await readyStretch(video, clip.range.start, clip.range.end);
    } catch (error) {
      if (error instanceof ClipsRefused && (error.status === 400 || error.status === 416)) continue;
      return;
    }
  }
}

/**
 * Saves `next` to the device one at a time, in order, after `open` has arrived, so opening any of them is instant.
 * The clip being opened always goes first: a save under way stops for it, unless it's mostly done, and starts again
 * after. Meanwhile the server cuts the first of them, so those play at once even before they're saved. A newer
 * call replaces this one.
 */
export async function saveAhead(videoOf: (clip: ClipEdit) => StreamVideo, open: ClipEdit | null, next: ClipEdit[]): Promise<void> {
  const run = ++saveRun;
  runHold.abort();
  runHold = new AbortController();
  const holding = runHold.signal;
  const wanted = next.filter((clip) => !clip.file).slice(0, savingData() ? SAVE_AHEAD_SAVING_DATA : SAVE_AHEAD);
  const keep = [open, ...wanted].flatMap((clip) => (clip ? [savedKeyOf(videoOf(clip), clip)] : []));
  if (saving && !saving.joined && !keep.includes(saving.key)) saving.stop.abort();
  // After the open clip's own cut, so the server makes that one first.
  if (open) await clipPlay(videoOf(open), open, holding).catch(() => {});
  if (run !== saveRun) return;
  void readyAhead(run, videoOf, next.filter((clip) => !clip.file));
  if (open) await clipMedia(videoOf(open), open, holding).catch(() => {});
  let bytes = 0;
  for (const clip of wanted) {
    const video = videoOf(clip);
    const key = savedKeyOf(video, clip);
    for (;;) {
      await whenIdle();
      if (run !== saveRun) return;
      if (await isKept(key)) break;
      if (run !== saveRun) return;
      if (busy()) continue;
      const stop = new AbortController();
      let kept = true;
      let entry!: Saving;
      const onProgress = (received: number, total: number) => {
        entry.share = total ? received / total : 0;
        if (entry.joined) arrived(key, entry.share);
      };
      const done = fetchStretch(video, clip.range.start, clip.range.end, { signal: stop.signal, onProgress }).then(async (fetched) => {
        kept = await keepMedia(key, video.id, fetched);
        return fetched;
      });
      entry = { key, stop, done, joined: false, share: 0 };
      saving = entry;
      try {
        bytes += (await done).file.size;
        if (!kept) return;
        break;
      } catch (error) {
        if (stop.signal.reason === PAUSED) continue;
        // A stretch that can't be read is this clip's alone; anything else, such as the hourly limit, holds for the rest too.
        if (error instanceof ClipsRefused && (error.status === 400 || error.status === 416)) break;
        return;
      } finally {
        if (saving === entry) saving = null;
        wake();
      }
    }
    if (bytes >= SAVE_AHEAD_BYTES) return;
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
