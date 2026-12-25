/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A clip that isn't in the project yet, large enough to judge it by.

import { Show, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { toast } from "somoto";
import MaximizeIcon from "lucide-solid/icons/maximize";
import MinimizeIcon from "lucide-solid/icons/minimize";
import { useWorld } from "@plan.video/koota-solid";
import { getActiveEntity, stopPlayback } from "@plan.video/runtime";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { ProgressSlider } from "@/components/ui/progress-slider";
import { clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ClipsRefused } from "@/lib/stream-clips";

export type WatchableClip = {
  title: string;
  /** Whose it is and when it was. */
  detail: string;
  /** Shown until the video is there. */
  picture(): JSX.Element;
  /** The stretches that play, one after another, in the seconds of what it was cut from. */
  parts: [from: number, to: number][];
  /** A light copy of it, and where in the file a second of `parts` falls. */
  load(signal: AbortSignal): Promise<{ file: File; at(seconds: number): number }>;
  adding(): boolean;
  add(): void;
};

const IDLE_MS = 2000;
const OVER_VIDEO = "grid size-8 shrink-0 place-items-center rounded-md text-white/90 outline-none hover:bg-white/15 hover:text-white focus-ring disabled:opacity-50";

/** A stretch in the file's own seconds, and the second of the clip it starts at. */
type Span = { from: number; to: number; begin: number };

export function ClipViewer(props: { clip: WatchableClip; onClose(): void }) {
  const world = useWorld();
  const clip = props.clip;
  const total = clip.parts.reduce((sum, [from, to]) => sum + to - from, 0);
  const [url, setUrl] = createSignal<string>();
  const [shown, setShown] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);
  const [now, setNow] = createSignal(0);
  const [muted, setMuted] = createSignal(false);
  const [filling, setFilling] = createSignal(false);
  /** The pointer moved over the video a moment ago. */
  const [awake, setAwake] = createSignal(false);
  let idle: ReturnType<typeof setTimeout> | undefined;
  let screen!: HTMLDivElement;
  let content: HTMLDivElement | undefined;
  let video: HTMLVideoElement | undefined;
  let spans: Span[] = [];
  let current = 0;
  let frame = 0;

  const gone = new AbortController();
  onCleanup(() => {
    gone.abort();
    cancelAnimationFrame(frame);
    clearTimeout(idle);
    const made = url();
    if (made) URL.revokeObjectURL(made);
  });
  onMount(() => {
    const scene = getActiveEntity(world);
    if (scene) stopPlayback(world, scene);
    clip.load(gone.signal).then(
      ({ file, at }) => {
        if (gone.signal.aborted) return;
        let begin = 0;
        spans = clip.parts.map(([from, to]) => {
          const span = { from: Math.max(0, at(from)), to: at(to), begin };
          begin += to - from;
          return span;
        });
        setUrl(URL.createObjectURL(file));
      },
      (error: unknown) => {
        if (gone.signal.aborted) return;
        // A plan limit has its own dialog.
        if (!(error instanceof ClipsRefused && error.out)) toast.error(t("This clip couldn't be played"), { description: (error as Error).message });
        props.onClose();
      },
    );
  });

  const seek = (seconds: number) => {
    if (!video || !spans.length) return;
    current = Math.max(0, spans.findLastIndex((span) => span.begin <= seconds));
    const span = spans[current]!;
    video.currentTime = Math.min(span.to, span.from + seconds - span.begin);
    setNow(seconds);
  };
  const play = () => void video?.play().catch(() => {});
  const toggle = () => {
    if (!video) return;
    if (!video.paused) return video.pause();
    if (now() >= total) seek(0);
    play();
  };
  /** The file is cut a little wide of the clip, so its ends and cuts are kept here. */
  const follow = () => {
    const span = spans[current];
    if (!video || !span) return;
    if (video.currentTime < span.to && !video.ended) return void setNow(span.begin + Math.max(0, video.currentTime - span.from));
    const next = spans[current + 1];
    if (next) {
      seek(next.begin);
      if (video.paused) play();
      return;
    }
    video.pause();
    setNow(total);
  };
  const tick = () => {
    follow();
    frame = video && !video.paused ? requestAnimationFrame(tick) : 0;
  };

  const controls = () => !playing() || awake();
  const wake = () => {
    setAwake(true);
    clearTimeout(idle);
    idle = setTimeout(() => setAwake(false), IDLE_MS);
  };
  const fill = () => void (document.fullscreenElement ? document.exitFullscreen() : screen.requestFullscreen()).catch(() => {});

  const onKeyDown = (event: KeyboardEvent) => {
    // The editor behind takes every key that reaches the window, and would play or edit the project.
    event.stopPropagation();
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === " " && !(event.target as HTMLElement).closest("button")) toggle();
    else if (key === "m") setMuted(!muted());
    else if (key === "f" && document.fullscreenEnabled) fill();
    else return;
    event.preventDefault();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          ref={content}
          showCloseButton={false}
          overlayClass="bg-black/95"
          class="top-0 left-0 flex size-full max-w-none translate-x-0 translate-y-0 items-center justify-center gap-0 rounded-none border-0 bg-transparent p-0 shadow-none outline-none sm:max-w-none"
          onKeyDown={onKeyDown}
          onClick={(event: MouseEvent) => event.target === event.currentTarget && props.onClose()}
          onOpenAutoFocus={(event: Event) => {
            event.preventDefault();
            content?.focus();
          }}
        >
          <button type="button" class={cx(OVER_VIDEO, "absolute top-3 right-3")} aria-label={t("Close")} onClick={() => props.onClose()}>
            <Icon name="close-remove" class="size-5" />
          </button>
          <div class="flex w-[min(1200px,calc(100%-2rem),calc((100dvh-12rem)*16/9))] flex-col gap-4">
            <div
              ref={screen}
              class={cx("relative aspect-video w-full overflow-hidden rounded-xl bg-black [&:fullscreen]:rounded-none", !controls() && "cursor-none")}
              onPointerMove={wake}
              onPointerLeave={() => setAwake(false)}
              on:fullscreenchange={() => setFilling(document.fullscreenElement === screen)}
            >
              {clip.picture()}
              <Show when={url()}>
                {(src) => (
                  <video
                    ref={video}
                    src={src()}
                    playsinline
                    muted={muted()}
                    class={cx("absolute inset-0 size-full bg-black object-contain", !shown() && "opacity-0")}
                    onClick={toggle}
                    onLoadedMetadata={() => {
                      seek(0);
                      void video?.play().catch(() => {}).finally(() => setShown(true));
                    }}
                    onPlay={() => {
                      setPlaying(true);
                      frame ||= requestAnimationFrame(tick);
                    }}
                    onPause={() => setPlaying(false)}
                    onEnded={follow}
                  />
                )}
              </Show>
              <Show
                when={shown()}
                fallback={
                  <span class="absolute inset-0 grid place-items-center bg-black/40" role="status" aria-label={t("Loading…")}>
                    <Icon name="spinner-loader" class="size-7 animate-spin text-white/85" />
                  </span>
                }
              >
                <Show when={!playing()}>
                  <span class="pointer-events-none absolute inset-0 grid place-items-center">
                    <span class="grid size-14 place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-md">
                      <Icon name="play" class="size-6 translate-x-px" />
                    </span>
                  </span>
                </Show>
                <div
                  class={cx(
                    "absolute inset-x-0 bottom-0 flex items-center gap-1 bg-linear-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-12 pb-2 text-white transition-opacity duration-200 has-[:focus-visible]:opacity-100 motion-reduce:transition-none",
                    !controls() && "opacity-0",
                  )}
                >
                  <button type="button" class={OVER_VIDEO} aria-label={playing() ? t("Pause") : t("Play")} onClick={toggle}>
                    <Icon name={playing() ? "pause" : "play"} class={cx("size-4", !playing() && "translate-x-px")} />
                  </button>
                  <span class="shrink-0 px-1 text-xs font-medium text-white/60 tabular-nums">
                    <span class="text-white">{clock(now())}</span> / {clock(total)}
                  </span>
                  <ProgressSlider
                    class="mx-2 min-w-0 flex-1 cursor-pointer px-1.5 before:h-1 before:bg-white/25"
                    trackClass="h-8"
                    fillClass="inset-y-auto top-1/2 -ml-1.5 h-1 -translate-y-1/2 bg-white"
                    thumbClass="size-3 translate-y-2.5 border-0 bg-white"
                    aria-label={t("Position")}
                    value={now()}
                    maxValue={total}
                    step={0.1}
                    onChange={seek}
                  />
                  <button type="button" class={OVER_VIDEO} aria-label={muted() ? t("Turn sound on") : t("Turn sound off")} title={`${muted() ? t("Turn sound on") : t("Turn sound off")} (M)`} onClick={() => setMuted(!muted())}>
                    <Icon name={muted() ? "volume-off" : "volume"} class="size-5" />
                  </button>
                  <Show when={document.fullscreenEnabled}>
                    <button type="button" class={OVER_VIDEO} aria-label={filling() ? t("Leave full screen") : t("Full screen")} title={`${filling() ? t("Leave full screen") : t("Full screen")} (F)`} onClick={fill}>
                      <Show when={filling()} fallback={<MaximizeIcon class="size-4" stroke-width={2.25} />}>
                        <MinimizeIcon class="size-4" stroke-width={2.25} />
                      </Show>
                    </button>
                  </Show>
                </div>
              </Show>
            </div>
            <div class="flex items-center gap-6">
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <DialogTitle class="truncate text-[15px] leading-5 font-medium text-white">{clip.title}</DialogTitle>
                <p class="truncate text-[13px] leading-5 text-white/55">{clip.detail}</p>
              </div>
              <Button
                class="h-9 px-3.5 text-[13px]"
                disabled={clip.adding()}
                onClick={() => {
                  clip.add();
                  props.onClose();
                }}
              >
                {t("Add to timeline")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
