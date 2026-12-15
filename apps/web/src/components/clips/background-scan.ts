/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person's scan of a stream lives here rather than on Stream Clipper's page: the server carries on when the
// page closes, a page opened later joins it, and the clips it finds are saved wherever the person is.

import { createSignal } from "solid-js";
import { toast } from "somoto";
import { track } from "@/lib/analytics";
import { clipFromMoment, foundAgain, heardOf, loadStreams, mergeHeard, saveStream, type ClipStream } from "@/lib/clip-studio";
import { applyLook, loadClipTemplates } from "@/lib/clip-templates";
import { t } from "@/lib/i18n";
import { learnPace } from "@/lib/scan-pace";
import { ClipsRefused, scanStream, stopScanning, type ScanFind, type ScanRange, type ScanStep, type StreamVideo } from "@/lib/stream-clips";
import { templateForNewClips } from "./clip-templates";
import { openReadyStream, setJustFoundStream, setReadyStream } from "./scan-ready";

/** `since` is when the current step began; `shown` is what the person picked, until the server names the stream. */
export type Scan = { link: string; video: StreamVideo | null; shown: ScanShown | null; step: ScanStep | null; whole: boolean; find: ScanFind; since: number };
export type ScanShown = { title: string; poster?: string | null; channel?: string };
export type ScanRequest = { link: string; again?: boolean; clipWords: string[]; chatCommands: string[]; find?: ScanFind; range?: ScanRange; shown?: ScanShown };

const [scan, setScan] = createSignal<Scan | null>(null);
const [starting, setStarting] = createSignal(false);
const [failure, setFailure] = createSignal("");

/** The scan under way, if any. */
export const runningScan = scan;
/** Sent and waiting for the server to take it: a refused scan never shows as running. */
export const scanStarting = starting;
/** Why the last scan failed, until another starts. */
export const scanFailure = failure;
export const seenReadyStream = () => setReadyStream(null);

let abort: AbortController | null = null;
let page: ((stream: ClipStream) => void) | null = null;

/** Stream Clipper's page, while open, takes the found streams itself. Returns the way to stop. */
export function takeFoundStreams(take: (stream: ClipStream) => void) {
  page = take;
  return () => {
    if (page === take) page = null;
  };
}

/** A step, and listening's part: how long the scan has been at it is timed from when this changes. */
const stage = (step: ScanStep | null) => (step?.step === "listening" ? `listening:${step.part ?? ""}` : (step?.step ?? ""));

export async function startScan(userId: string | undefined, request: ScanRequest) {
  if (scan() || starting()) return;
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
      signal: controller.signal,
      onAccepted: () => {
        setStarting(false);
        setScan({ link: request.link, video: null, shown: request.shown ?? null, step: null, whole: request.clipWords.length > 0, find: request.find ?? "both", since: Date.now() });
      },
      onVideo: (video) => setScan((now) => now && { ...now, video }),
      onStep: (step) => {
        if (step.step === "waiting") began.open = Date.now();
        else began[step.step] ??= Date.now();
        if (step.step === "transcribing") stretches = step.of ? step.of / 60 : step.total;
        if (step.step === "listening" && (step.part === "sound" || step.part === "loudness")) slowListening = true;
        setScan((now) => now && { ...now, step, since: stage(now.step) === stage(step) ? now.since : Date.now() });
      },
    });
    const { open, listening, transcribing, picking } = began;
    // Listening is only learned from chat: a whole stream's sound or download grows with its length.
    if (open && listening && transcribing && picking && stretches)
      learnPace({
        open: (listening - open) / 1000,
        ...(slowListening ? {} : { listening: (transcribing - listening) / 1000 }),
        stretch: (picking - transcribing) / 1000 / stretches,
        picking: (Date.now() - picking) / 1000,
      });
    loadClipTemplates(userId);
    const template = templateForNewClips();
    const before = (await loadStreams(userId)).find((entry) => entry.video.id === result.video.id);
    const heard = result.heard && before ? mergeHeard(heardOf(before), result.heard) : result.heard;
    const listened = result.listened ?? before?.listened;
    const chatAsked = result.chatAsked ?? before?.chatAsked;
    const now = Date.now();
    const stream: ClipStream = {
      video: result.video,
      ...(result.note ? { note: result.note } : {}),
      ...(listened ? { listened } : {}),
      ...(chatAsked ? { chatAsked } : {}),
      ...(heard ? { heard } : {}),
      clips: foundAgain(
        before?.clips ?? [],
        result.moments.map((moment) => {
          const clip = clipFromMoment(moment, result.video);
          return template ? applyLook(clip, template) : clip;
        }),
        request,
      ),
      createdAt: before?.createdAt ?? now,
      updatedAt: now,
    };
    await saveStream(userId, stream).catch(() => {});
    track("clips_found", { count: stream.clips.filter((clip) => !before?.clips.includes(clip)).length, ...(result.listened ? { said: result.listened.found } : {}), ...(result.chatAsked ? { typed: result.chatAsked } : {}) });
    if (before && !result.moments.length) toast(t("No new clips were found"), { description: stream.video.title });
    // A scan joined after a reload no longer knows it was a rescan, but a rescanned stream was saved before.
    if (!before && result.moments.length) setJustFoundStream(userId, stream.video.id);
    if (page) page(stream);
    else if (result.moments.length) {
      setReadyStream(stream.video.id);
      toast(t("Your clips are ready"), { description: stream.video.title, action: { label: t("Open"), onClick: () => openReadyStream(stream.video.id) } });
    }
  } catch (error) {
    // A plan limit is explained by ClipsOutDialog, and the line under the link box keeps the way on.
    if (controller.signal.aborted || (error instanceof ClipsRefused && error.out)) return;
    const said = error instanceof ClipsRefused ? error.message : t("Finding clips failed. Try again.");
    setFailure(said);
    if (!page) toast.error(said);
  } finally {
    if (abort === controller) {
      abort = null;
      setStarting(false);
      setScan(null);
    }
  }
}

/** Stops the scan on the server too: closing the page leaves it running. */
export function stopScan() {
  abort?.abort();
  abort = null;
  setStarting(false);
  setScan(null);
  void stopScanning().catch(() => {});
}
