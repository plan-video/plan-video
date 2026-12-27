/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person's scans live here rather than on Stream Clipper's page: the server runs their queue one stream
// at a time and carries on when the page closes, a page opened later joins the running one and collects what
// the others found, and the clips are saved wherever the person is.

import { createSignal } from "solid-js";
import { toast } from "somoto";
import { track } from "@/lib/analytics";
import { clipFromMoment, foundAgain, heardOf, loadStreams, mergeHeard, saveStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { applyLook, applyStylePicks, loadClipTemplates, scanSettings } from "@/lib/clip-templates";
import { t } from "@/lib/i18n";
import { learnPace } from "@/lib/scan-pace";
import { ClipsRefused, readScans, removeScan, scanStream, stopScanning, type EarlyClip, type QueuedScan, type ScanFind, type ScanQueue, type ScanRange, type ScanResult, type ScanShown, type ScanStep, type ScanStyles, type ScanWriting, type StreamMoment, type StreamVideo } from "@/lib/stream-clips";
import { templateForNewClips } from "./clip-templates";
import { openReadyStream, setJustFoundStream, setReadyStream } from "./scan-ready";

export type { QueuedScan, ScanShown };
/**
 * `since` is when the current step began; `shown` is what the person picked, until the server names the stream.
 * `styles` and `writing` are what it was asked with; `clips` are the ones it has found so far, in the order they came.
 */
export type Scan = { id?: string; link: string; video: StreamVideo | null; shown: ScanShown | null; step: ScanStep | null; clips: EarlyClip[]; whole: boolean; find: ScanFind; since: number; styles?: ScanStyles; writing?: ScanWriting };
/** `writing` and `styles` are how this stream's clips are written and styled: they go with the scan, so a later choice never reaches a stream already queued. */
export type ScanRequest = { link: string; again?: boolean; clipWords: string[]; chatCommands: string[]; find?: ScanFind; range?: ScanRange; shown?: ScanShown; writing?: ScanWriting; styles?: ScanStyles };

const [scan, setScan] = createSignal<Scan | null>(null);
const [starting, setStarting] = createSignal(false);
const [failure, setFailure] = createSignal("");
const [queue, setQueue] = createSignal<QueuedScan[]>([]);

/** The scan under way, if any. */
export const runningScan = scan;
/** Sent and waiting for the server to take it: a refused scan never shows as running. */
export const scanStarting = starting;
/** Why the last scan failed, until another starts. */
export const scanFailure = failure;
/** The person's scans waiting their turn behind the running one, oldest first. */
export const queuedScans = queue;
export const seenReadyStream = () => setReadyStream(null);

let abort: AbortController | null = null;
let page: { take(stream: ClipStream, found: boolean): void; save(): void } | null = null;
let person: string | undefined;

/**
 * Stream Clipper's page, while open, takes the found streams itself; `found` is whether the scan found clips, and
 * `save` saves what it hasn't yet, so clips edited while the scan ran are kept as they are. Returns the way to stop.
 */
export function takeFoundStreams(take: (stream: ClipStream, found: boolean) => void, save: () => void) {
  const own = (page = { take, save });
  return () => {
    if (page === own) page = null;
  };
}

/** A step, and listening's part: how long the scan has been at it is timed from when this changes. */
const stage = (step: ScanStep | null) => (step?.step === "listening" ? `listening:${step.part ?? ""}` : (step?.step ?? ""));

/** What a scan asked for now goes out with; `own` when they said whether it's their channel. A language and notes saved while Find clips asked for them are no longer sent. */
export function scanChoices(userId: string | undefined, own?: boolean): Pick<ScanRequest, "writing" | "styles"> {
  loadClipTemplates(userId);
  const settings = scanSettings();
  return {
    writing: {
      ...(settings.streamer ? { streamer: settings.streamer } : {}),
      ...(own === undefined ? {} : { own }),
    },
    // A template picked for new clips brings its own styles.
    ...(templateForNewClips() ? {} : { styles: { captions: settings.captions, title: settings.title } }),
  };
}

/** Finds clips in a stream, or queues it behind the person's scan already under way. */
export async function startScan(userId: string | undefined, request: ScanRequest) {
  person = userId;
  if (starting()) return;
  if (scan()) {
    await queueScan(userId, request);
    return;
  }
  setFailure("");
  setStarting(true);
  const controller = new AbortController();
  abort = controller;
  // When each step first began, to learn how long scans take; the waiting line isn't part of the scan.
  const began: Partial<Record<ScanStep["step"] | "open", number>> = { open: Date.now() };
  let stretches = 0;
  let slowListening = false;
  try {
    const result = await scanStream(request.link, {
      again: request.again,
      clipWords: request.clipWords,
      chatCommands: request.chatCommands,
      find: request.find,
      range: request.range,
      shown: request.shown,
      writing: request.writing,
      styles: request.styles,
      signal: controller.signal,
      onQueued: () => toast(t("Added to your queue"), { description: request.shown?.title }),
      onAccepted: () => {
        setStarting(false);
        setScan({ link: request.link, video: null, shown: request.shown ?? null, step: null, clips: [], whole: request.clipWords.length > 0, find: request.find ?? "both", since: Date.now(), styles: request.styles, writing: request.writing });
      },
      onScan: (id) => setScan((now) => now && { ...now, id }),
      onVideo: (video) => setScan((now) => now && { ...now, video }),
      onClip: (clip) => setScan((now) => now && { ...now, clips: [...now.clips, clip] }),
      onWords: (better) => setScan((now) => now && { ...now, clips: now.clips.map((clip) => (clip.start === better.start ? { ...clip, ...better } : clip)) }),
      onStep: (step) => {
        if (step.step === "waiting") began.open = Date.now();
        else began[step.step] ??= Date.now();
        if (step.step === "transcribing") stretches = step.of ? step.of / 60 : step.total;
        if (step.step === "listening" && (step.part === "sound" || step.part === "loudness")) slowListening = true;
        setScan((now) => now && { ...now, step, since: stage(now.step) === stage(step) ? now.since : Date.now() });
      },
    });
    if (!result) return;
    const { open, listening, transcribing, picking } = began;
    // Listening is only learned from chat: a whole stream's sound or download grows with its length.
    if (open && listening && transcribing && picking && stretches)
      learnPace({
        open: (listening - open) / 1000,
        ...(slowListening ? {} : { listening: (transcribing - listening) / 1000 }),
        stretch: (picking - transcribing) / 1000 / stretches,
        picking: (Date.now() - picking) / 1000,
      });
    await keepFound(userId, request, result);
    // Waited for, so the queue read that follows no longer lists this scan as found.
    if (result.id) await removeScan(result.id).catch(() => {});
  } catch (error) {
    // A plan limit is explained by ClipsOutDialog, and the line under the link box keeps the way on.
    if (controller.signal.aborted || (error instanceof ClipsRefused && error.out)) return;
    const said = error instanceof ClipsRefused ? error.message : t("Finding clips failed. Try again.");
    setFailure(said);
    if (!page) toast.error(said);
    if (error instanceof ClipsRefused && error.id) await removeScan(error.id).catch(() => {});
  } finally {
    if (abort === controller) {
      abort = null;
      setStarting(false);
      setScan(null);
      void followQueue(userId);
    }
  }
}

/** Adds a stream to the queue behind the running scan. */
async function queueScan(userId: string | undefined, request: ScanRequest) {
  try {
    await scanStream(request.link, {
      again: request.again,
      clipWords: request.clipWords,
      chatCommands: request.chatCommands,
      find: request.find,
      range: request.range,
      shown: request.shown,
      writing: request.writing,
      styles: request.styles,
      onQueued: () => toast(t("Added to your queue"), { description: request.shown?.title }),
    });
  } catch (error) {
    if (error instanceof ClipsRefused && error.out) return;
    toast.error(error instanceof ClipsRefused ? error.message : t("Finding clips failed. Try again."));
  }
  await followQueue(userId);
}

/** A clip a scan found, in the look new clips get: the template picked for them, or else the styles the scan was asked with. */
export function foundClip(moment: StreamMoment, video: StreamVideo, styles: Partial<ScanStyles> = {}): ClipEdit {
  const template = templateForNewClips();
  const clip = clipFromMoment(moment, video);
  return applyStylePicks(template ? applyLook(clip, template) : clip, styles);
}

/** Saves what a scan found to the person's Clip Studio, and shows it. */
async function keepFound(userId: string | undefined, request: Pick<ScanRequest, "clipWords" | "chatCommands" | "again" | "find" | "range" | "styles">, result: ScanResult) {
  loadClipTemplates(userId);
  page?.save();
  const before = (await loadStreams(userId)).find((entry) => entry.video.id === result.video.id);
  const heard = result.heard && before ? mergeHeard(heardOf(before), result.heard) : result.heard;
  const listened = result.listened ?? before?.listened;
  const chatAsked = result.chatAsked ?? before?.chatAsked;
  const chatPace = result.chatPace ?? before?.chatPace;
  const scanned = before && !before.unscanned;
  const now = Date.now();
  const stream: ClipStream = {
    video: result.video,
    ...(result.note ? { note: result.note } : {}),
    ...(listened ? { listened } : {}),
    ...(chatAsked ? { chatAsked } : {}),
    ...(heard ? { heard } : {}),
    ...(chatPace ? { chatPace } : {}),
    clips: foundAgain(
      before?.clips ?? [],
      result.moments.map((moment) => foundClip(moment, result.video, request.styles)),
      request,
    ),
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  };
  await saveStream(userId, stream).catch(() => {});
  track("clips_found", { count: stream.clips.filter((clip) => !before?.clips.includes(clip)).length, ...(result.listened ? { said: result.listened.found } : {}), ...(result.chatAsked ? { typed: result.chatAsked } : {}) });
  if (scanned && !result.moments.length) toast(t("No new clips were found"), { description: stream.video.title });
  // A scan joined after a reload no longer knows it was a rescan, but a rescanned stream was saved before.
  if (!scanned && result.moments.length) setJustFoundStream(userId, stream.video.id);
  if (page) page.take(stream, result.moments.length > 0);
  else if (result.moments.length) {
    setReadyStream(stream.video.id);
    toast(t("Your clips are ready"), { description: stream.video.title, action: { label: t("Open"), onClick: () => openReadyStream(stream.video.id) } });
  }
}

let following: Promise<void> | null = null;
let poll: ReturnType<typeof setTimeout> | undefined;
/** How often the queue is looked at while a scan waits to start and none is followed. */
const QUEUE_POLL_MS = 5000;

/**
 * Reads the person's scans from the server: saves what finished while no page followed it, shows the queue,
 * and follows the running scan. Looks again a little later while scans wait but none has started yet.
 */
export function followQueue(userId: string | undefined, known?: ScanQueue | null): Promise<void> {
  person = userId ?? person;
  following ??= (async () => {
    clearTimeout(poll);
    const now = known ?? (await readScans().catch(() => null));
    if (!now) return;
    setQueue(now.queue);
    for (const finished of now.found) {
      if (finished.result) await keepFound(person, finished, finished.result);
      else if (finished.error) toast.error(finished.error.error, { description: finished.shown?.title });
      await removeScan(finished.id).catch(() => {});
    }
    if (now.scan && !scan() && !starting()) {
      const running = now.scan;
      void startScan(person, { link: running.link, clipWords: running.clipWords, chatCommands: running.chatCommands, find: running.find, ...(running.range ? { range: running.range } : {}), ...(running.styles ? { styles: running.styles } : {}), ...(running.writing ? { writing: running.writing } : {}), ...(running.shown ? { shown: running.shown } : {}) });
    } else if (now.queue.length && !now.scan) poll = setTimeout(() => void followQueue(person), QUEUE_POLL_MS);
  })().finally(() => (following = null));
  return following;
}

/** Takes a waiting stream out of the queue. */
export async function unqueueScan(id: string) {
  setQueue((list) => list.filter((entry) => entry.id !== id));
  await removeScan(id).catch((error) => toast.error(error instanceof ClipsRefused ? error.message : t("Finding clips failed. Try again.")));
  await followQueue(person);
}

/** Stops the running scan on the server too, which moves on to the next in the queue: closing the page leaves it running. */
export function stopScan() {
  const id = scan()?.id;
  abort?.abort();
  abort = null;
  setStarting(false);
  setScan(null);
  void stopScanning(id)
    .catch(() => {})
    .then(() => followQueue(person));
}
