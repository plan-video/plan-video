/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { Button } from "@/components/ui/button";
import { projectRoute, type ProjectRouteState } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { clipLook } from "@/lib/clip-analytics";
import { SHORT_PARTS, USUAL_PARTS, undoShort, type ShortParts } from "@/lib/clip-short";
import { pictureMoment } from "@/lib/clip-studio";
import { isUploads, needsVideo } from "@/lib/clip-uploads";
import { cameraIsTheStream, warmFacecamFinder } from "@/lib/facecam-find";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { eraseOldDrafts, keepDraft } from "@/projects";

import { AutoEditParts, type AutoEditPartsAsk } from "./auto-edit-parts";
import { clipProject, joinClips } from "./clip-actions";
import { Still } from "./clip-card";
import { StoryboardThumb } from "./clip-list";
import { clipMedia, clipPlay, clipShare } from "./clip-media";
import { firstLook } from "./first-look";

import type { ClipEdit } from "@/lib/clip-studio";
import type { StreamVideo } from "@/lib/stream-clips";

/** The facecam found while the whole file is still on its way: the server's cut can be looked at before it's here. */
async function lookedAt(video: StreamVideo, clip: ClipEdit, signal: AbortSignal) {
  warmFacecamFinder();
  const whole = clipMedia(video, clip, signal);
  whole.catch(() => {});
  const change = await firstLook(video, clip, await clipPlay(video, clip, signal));
  await whole;
  signal.throwIfAborted();
  return change;
}

/** The bar's part for the downloads; the rest is for making the project. */
const FETCHED = 0.92;
/** Where the bar waits while the server cuts the clip, before any of it comes. */
const CUTTING = 0.08;
/** A short's part of the bar for getting the clip; the rest is for reading it. */
const FETCHING = 0.4;
/** Most clips open sooner, and Cancel would only flash by. */
const SLOW_MS = 3000;

function OpeningScreen(props: {
  video: StreamVideo;
  clip: ClipEdit;
  title: string;
  doing: string;
  /** How much of the video is here, from 0 to 1; undefined once it all is and the project is being made. */
  share: number | undefined;
  failed: string | null;
  onBack(): void;
  onRetry(): void;
}) {
  const moment = () => pictureMoment(props.clip);
  // A download that starts over doesn't take it back, but a clip opened before is only then found to need one.
  const filled = createMemo<number>((last) => {
    if (props.failed) return 0;
    return props.share === undefined ? 1 : Math.max(last < 1 ? last : 0, CUTTING + (FETCHED - CUTTING) * props.share);
  }, 0);
  /** With nothing to measure, it moves slowly towards where it waits. */
  const pace = () => (props.share === undefined ? "4s" : props.share ? "400ms" : "6s");
  let bar: HTMLDivElement | undefined;
  const [begun, setBegun] = createSignal(false);
  const [slow, setSlow] = createSignal(false);
  const wait = setTimeout(() => setSlow(true), SLOW_MS);
  onCleanup(() => clearTimeout(wait));
  onMount(() => {
    // Laid out empty first, so it moves from there.
    void bar?.offsetWidth;
    setBegun(true);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && props.onBack();
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  return (
    <Portal>
      <div class="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-(--plane-canvas) p-6 text-foreground animate-in fade-in-0 duration-200 motion-reduce:animate-none">
        <div class="relative w-[min(32rem,100%,max(16rem,calc((100dvh-13rem)*16/9)))]">
          <Show when={!needsVideo(props.video, props.clip)}>
            <div class="relative mb-4 aspect-video w-full overflow-hidden rounded-lg bg-(--plane-layer-2)">
              <StoryboardThumb board={props.clip.thumb ? null : props.video.storyboard} seconds={moment()} still={props.clip.thumb} class="size-full rounded-none" />
              <Show when={!props.clip.file && (!props.clip.thumb || props.clip.thumb.startsWith("data:"))}>
                <Still vod={props.video.id} seconds={moment()} />
              </Show>
            </div>
          </Show>
          <Show
            when={props.failed}
            fallback={
              <>
                <div class="flex items-baseline justify-between gap-6">
                  <h1 class="min-w-0 truncate text-sm font-medium">{props.title}</h1>
                  <p class="shrink-0 text-xs text-muted-foreground tabular-nums">
                    <span role="status">{props.doing}</span>
                    <Show when={props.share}>
                      <span aria-hidden="true"> {Math.round(filled() * 100)}%</span>
                    </Show>
                  </p>
                </div>
                <div role="progressbar" aria-label={props.doing} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(filled() * 100)} class="mt-3 h-1 overflow-hidden rounded-full bg-foreground/10">
                  <div ref={bar} class="h-full origin-left rounded-full bg-primary transition-transform ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${begun() ? filled() : 0})`, "transition-duration": pace() }} />
                </div>
                {/* Hangs off the rest, which stays put as it comes. */}
                <Show when={slow()}>
                  <div class="absolute inset-x-0 top-full flex justify-center pt-5 animate-in fade-in-0 duration-300 motion-reduce:animate-none">
                    <Button variant="ghost" class="px-3" onClick={() => props.onBack()}>
                      {t("Cancel")}
                    </Button>
                  </div>
                </Show>
              </>
            }
          >
            {(message) => (
              <div class="flex items-start justify-between gap-6">
                <div class="min-w-0">
                  <h1 class="truncate text-sm font-medium">{props.title}</h1>
                  <p role="alert" class="mt-1 text-xs text-pretty text-muted-foreground">
                    {message()}
                  </p>
                </div>
                <div class="flex shrink-0 gap-2">
                  <Button variant="secondary" class="px-3" onClick={() => props.onBack()}>
                    {t("Back")}
                  </Button>
                  <Button class="px-3" onClick={() => props.onRetry()}>
                    {t("Try again")}
                  </Button>
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
    </Portal>
  );
}

/** Over the whole page while a clip becomes a project, which then opens in the editor. */
export function ClipOpening(props: {
  video: StreamVideo;
  clip: ClipEdit;
  /** First makes it a finished short, or takes one back to the clip it was. */
  make?: "short" | "clip";
  /** Where the full editor doesn't run: called instead of opening it, once the clip is ready. */
  onReady?(): void;
  update(change: (clip: ClipEdit) => void): void;
  /** Where the editor goes back to. */
  returnTo: string;
  onBack(): void;
}) {
  const navigate = useNavigate();
  const [failed, setFailed] = createSignal<string | null>(null);
  const [got, setGot] = createSignal(false);
  /** How far the short is made, from 0 to 1. */
  const [making, setMaking] = createSignal<number>();
  const empty = () => needsVideo(props.video, props.clip);
  /** A clip opened before may still have to be fetched again to make its project. */
  const share = () => {
    if (making() !== undefined) return FETCHING + (1 - FETCHING) * making()!;
    const fetched = clipShare(props.video, props.clip) ?? (got() ? undefined : 0);
    return fetched !== undefined && props.make === "short" && !inEditor() ? FETCHING * fetched : fetched;
  };
  /** The editor makes it, where it's watched being made. */
  const inEditor = () => props.make === "short" && !props.onReady && !props.clip.short;
  let work: AbortController | undefined;
  /** What to make it with, asked first; the editor asks for itself. */
  const [asking, setAsking] = createSignal<AutoEditPartsAsk | null>(null);
  const [begun, setBegun] = createSignal(false);
  let parts: ShortParts | undefined;
  const ask = async () => {
    const { mayBeValorant } = await import("./make-short");
    const { video, clip } = props;
    const source = clip.video ?? video;
    const valorant = mayBeValorant(isUploads(video.id) ? null : source);
    const titled = clip.hook.on && !clip.short?.hook;
    const offer = SHORT_PARTS.filter((part) => {
      if (part === "layout") return false;
      if (part === "cuts") return valorant || cameraIsTheStream(source.game ?? "");
      if (part === "title") return valorant && !titled;
      return valorant || part === "opening" || part === "captions" || part === "shake";
    });
    setAsking({ offer, locked: clip.heard || !inGuestMode() ? [] : ["captions", "cuts"] });
  };

  const open = async () => {
    work = new AbortController();
    const { signal } = work;
    setFailed(null);
    setMaking(undefined);
    setGot(empty() || props.clip.looked);
    try {
      if (!empty() && !props.clip.looked) props.update(await lookedAt(props.video, props.clip, signal));
      signal.throwIfAborted();
      if (props.make === "clip") props.update(undoShort);
      if (props.make === "short" && !inEditor() && !empty()) {
        setMaking(0);
        const { shortOf } = await import("./make-short");
        const change = await shortOf(props.video, props.clip, parts ?? USUAL_PARTS, setMaking, signal);
        props.update(change);
        track("clip_made_short", { kills: props.clip.killfeed?.kills.length ?? 0, talkers: props.clip.images?.filter((image) => image.on === "free").length ?? 0, ...clipLook(props.clip) });
      }
      setMaking(undefined);
      setGot(true);
      if (props.onReady) return props.onReady();
      const made = await clipProject(props.video, props.clip, (project) => props.update((clip) => void (clip.project = project)), signal, "right", true);
      // Someone's own video was put here to be edited, so it's listed from the start.
      if (isUploads(props.video.id) || props.clip.file) await keepDraft(made.project.dir);
      signal.throwIfAborted();
      track("clip_opened_in_editor", clipLook(props.clip));
      const state: ProjectRouteState = { returnTo: props.returnTo, ...(inEditor() ? { makeShort: true } : {}) };
      // In place of this address, which would only open the editor again on the way back.
      navigate(projectRoute(made.key), { replace: true, state });
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      track("clip_failed", { action: "open", stage: got() ? "making" : "loading", error: `${(error as Error)?.name ?? "Error"}: ${message}`.slice(0, 200), ...clipLook(props.clip) });
      setFailed(message);
    }
  };

  onMount(() => {
    track("clip_opened", { source: clipLook(props.clip).source, score: props.clip.score ?? undefined });
    void eraseOldDrafts().catch((error: unknown) => console.warn("[projects] couldn't erase old drafts", error));
    if (props.make === "short" && !inEditor() && !empty()) return void ask();
    setBegun(true);
    void open();
  });
  onCleanup(() => work?.abort());

  const go = (chosen: ShortParts) => {
    parts = chosen;
    setAsking(null);
    setBegun(true);
    void open();
  };

  return (
    <>
      <AutoEditParts ask={asking()} onGo={go} onClose={props.onBack} />
      <Show when={begun()}>
        <OpeningScreen
          video={props.video}
          clip={props.clip}
          title={props.clip.title || (empty() ? t("Untitled project") : t("Untitled clip"))}
          doing={making() !== undefined ? t("Editing your clip…") : share() === undefined ? t("Opening the editor…") : t("Getting the clip…")}
          share={share()}
          failed={failed()}
          onBack={props.onBack}
          onRetry={() => void open()}
        />
      </Show>
    </>
  );
}

/** The same for several clips, which become one project that plays them one after another. */
export function ClipsJoining(props: {
  clips: { video: StreamVideo; clip: ClipEdit }[];
  update(id: string, change: (clip: ClipEdit) => void): void;
  returnTo: string;
  onMade(project: ClipEdit): Promise<void>;
  onBack(): void;
}) {
  const navigate = useNavigate();
  const [failed, setFailed] = createSignal<string | null>(null);
  const [at, setAt] = createSignal(0);
  let work: AbortController | undefined;

  const open = async () => {
    work = new AbortController();
    const { signal } = work;
    setFailed(null);
    try {
      const ready: { video: StreamVideo; clip: ClipEdit }[] = [];
      for (const [index, { video, clip }] of props.clips.entries()) {
        setAt(index);
        if (!clip.looked) {
          const change = await lookedAt(video, clip, signal);
          change(clip);
          props.update(clip.id, change);
        }
        await clipMedia(video, clip, signal);
        signal.throwIfAborted();
        ready.push({ video, clip });
      }
      setAt(props.clips.length);
      const { made, clip } = await joinClips(ready, signal);
      await props.onMade(clip);
      track("clips_joined", { count: ready.length });
      signal.throwIfAborted();
      navigate(projectRoute(made.key), { state: { returnTo: props.returnTo } satisfies ProjectRouteState });
    } catch (error) {
      if (signal.aborted) return;
      setFailed(error instanceof Error ? error.message : String(error));
    }
  };
  onMount(() => void open());
  onCleanup(() => work?.abort());

  const shown = () => props.clips[Math.min(at(), props.clips.length - 1)]!;
  const share = () => (at() < props.clips.length ? (at() + (clipShare(shown().video, shown().clip) ?? 0)) / props.clips.length : undefined);
  return (
    <OpeningScreen
      video={shown().video}
      clip={shown().clip}
      title={shown().clip.title || t("Untitled clip")}
      doing={at() < props.clips.length ? t("Getting clip {at} of {count}…", { at: at() + 1, count: props.clips.length }) : t("Opening the editor…")}
      share={share()}
      failed={failed()}
      onBack={props.onBack}
      onRetry={() => void open()}
    />
  );
}
