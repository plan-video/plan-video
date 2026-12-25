/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The stream as pictures: all of it in a strip with its videos on it, and a part of it close up, where the open
// video's ends are dragged. The same view, zoom and glide as Clip Studio's stream-timeline.tsx.

import { For, Index, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack, type JSX } from "solid-js";
import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";

import { StoryboardThumb } from "@/components/clips/clip-list";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { flight, following, movedEdge, rulerStep, viewAt, viewOf, zoomed, type Marked, type View } from "@/lib/stream-timeline";
import { LONGEST_PART, clockOf, lengthOf, type Chapter } from "@/lib/vod-studio";
import { LEAST_PART, VOD_SPANS, labelLines } from "@/lib/vod-workspace";

/** A video on the timeline. `trims`: its ends can be dragged while it's open. `draft`: only proposed so far. */
export type TimelineVideo = { id: string; number: number; name: string; start: number; end: number; active: boolean; trims: boolean; draft: boolean };
export type TimelineMoment = { id: string; title: string; start: number; end: number; active: boolean };
type Edge = "start" | "end";

const OVERVIEW = 44;
const RULER = 20;
const FILM = 64;
/** A label's width under the film, and the height of its line. */
const LABEL = 150;
const LINE = 26;
/** A drag shorter than this, in pixels, is a click. */
const SLOP = 4;
/** Pixels from a video's start or end within which the dragged playhead sits on it. */
const SNAP = 6;

/** Zoom and place by stream, so leaving and coming back finds the timeline as it was. */
const views = new Map<string, View>();

/** The stream's frames side by side from `from` on, each staying at its own seconds as the view moves. */
function Film(props: { board: Storyboard; from: number; span: number; width: number; height: number; class?: string }) {
  const wide = () => (props.height * 16) / 9;
  const each = () => Math.max(0.001, (wide() / Math.max(1, props.width)) * props.span);
  const first = () => Math.floor(props.from / each());
  const count = createMemo(() => Math.ceil(props.width / wide()) + 1);
  return (
    <div class={cx("pointer-events-none absolute inset-x-0 overflow-hidden", props.class)} style={{ height: `${props.height}px` }} aria-hidden="true">
      <Index each={Array.from({ length: count() })}>
        {(_, index) => {
          const at = () => (first() + index) * each();
          return (
            <span class="absolute inset-y-0" style={{ left: `${((at() - props.from) / props.span) * props.width}px`, width: `${wide() + 0.5}px` }}>
              <StoryboardThumb board={props.board} seconds={at() + each() / 2} class="size-full rounded-none" />
            </span>
          );
        }}
      </Index>
    </div>
  );
}

export function VodTimeline(props: {
  vod: string;
  seconds: number;
  storyboard: Storyboard | null | undefined;
  chapters: readonly Chapter[];
  videos: TimelineVideo[];
  moments: TimelineMoment[];
  /** Where the words searched for are said. */
  said: number[];
  marked: Marked;
  position: number;
  /** A video or moment to go to and show large, each time it's given. */
  large: { start: number; end: number } | undefined;
  onSeek(seconds: number): void;
  onPick(id: string): void;
  onPickMoment(id: string): void;
  /** An end is being dragged and is at `at`, or was let go of. */
  onPeek(at: number | null): void;
  onTrim(id: string, start: number, end: number): void;
  /** Beside the zoom, over the timeline. */
  search: JSX.Element;
  class?: string;
}) {
  const total = () => Math.max(1, props.seconds);
  const id = untrack(() => props.vod);
  const [view, putView] = createSignal<View>(untrack(() => views.get(id) ?? (props.large ? viewOf(props.large, total(), VOD_SPANS) : viewAt(0, total(), total()))));
  createEffect(() => views.set(id, view()));
  /** Where the view is gliding to, until it's there or the person takes over. */
  const [gliding, setGliding] = createSignal<View | null>(null);
  let frame = 0;
  const settle = () => {
    cancelAnimationFrame(frame);
    setGliding(null);
  };
  const setView = (next: (now: View) => View) => {
    settle();
    putView(next);
  };
  const glide = (to: View) => {
    settle();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return void putView(to);
    const way = flight(untrack(view), to, total());
    const began = performance.now();
    const step = (now: number) => {
      const share = Math.min(1, Math.max(0, now - began) / way.ms);
      putView(way.at(share < 0.5 ? 2 * share * share : 1 - 2 * (1 - share) ** 2));
      if (share < 1) frame = requestAnimationFrame(step);
      else setGliding(null);
    };
    setGliding(to);
    frame = requestAnimationFrame(step);
  };
  onCleanup(() => {
    const to = gliding();
    if (to) views.set(id, to);
    cancelAnimationFrame(frame);
  });
  // Not while the person looks around with the wheel: only a playhead that moves brings the view along.
  createEffect(on(() => props.position, (at) => !gliding() && !trimming() && putView((now) => following(now, at, total())), { defer: true }));
  createEffect(on(() => props.large, (range) => range && glide(viewOf(range, total(), VOD_SPANS)), { defer: true }));

  let overview!: HTMLDivElement;
  let closeUp!: HTMLDivElement;
  const [size, setSize] = createSignal({ width: 800, height: 120 });
  const width = () => size().width;
  onMount(() => {
    const observer = new ResizeObserver(() => setSize({ width: closeUp.clientWidth || 800, height: closeUp.clientHeight }));
    observer.observe(closeUp);
    onCleanup(() => observer.disconnect());
  });
  const ticks = createMemo(() => {
    const { from, span } = view();
    const step = rulerStep(span, width());
    const list: number[] = [];
    for (let at = Math.ceil(from / step) * step; at < from + span; at += step) list.push(at);
    return list;
  });
  const share = (seconds: number) => `${(seconds / total()) * 100}%`;
  const inView = (seconds: number) => `${((seconds - view().from) / view().span) * 100}%`;
  const shows = (range: { start: number; end: number }) => range.end > view().from && range.start < view().from + view().span;
  // By id, so a block being dragged isn't made again when the videos change.
  const ids = createMemo(() => props.videos.map((video) => video.id), undefined, { equals: (a, b) => a.length === b.length && a.every((one, i) => one === b[i]) });
  const byId = createMemo(() => new Map(props.videos.map((video) => [video.id, video])));

  const [trimming, setTrimming] = createSignal<{ id: string; edge: Edge; start: number; end: number } | null>(null);
  const sidesOf = (video: TimelineVideo) => (trimming()?.id === video.id ? trimming()! : video);
  const moved = (video: TimelineVideo, edge: Edge, at: number) => movedEdge(video, edge, Math.round(at), Math.floor(total()), { least: LEAST_PART, most: LONGEST_PART });
  const onEdge = (event: PointerEvent, video: TimelineVideo, edge: Edge) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    settle();
    const pressed = event.clientX;
    const each = untrack(view).span / Math.max(1, closeUp.clientWidth);
    const target = event.currentTarget as HTMLElement;
    const move = (next: PointerEvent) => {
      const by = next.clientX - pressed;
      if (!trimming() && Math.abs(by) < SLOP / 2) return;
      const to = moved(video, edge, video[edge] + by * each);
      setTrimming({ id: video.id, edge, ...to });
      props.onPeek(to[edge]);
    };
    follow(event, target, move, (kept) => {
      const to = trimming();
      batch(() => {
        props.onPeek(null);
        if (to && kept) {
          props.onTrim(to.id, to.start, to.end);
          props.onSeek(to[to.edge]);
        }
        setTrimming(null);
      });
    });
  };
  const onEdgeKey = (event: KeyboardEvent, video: TimelineVideo, edge: Edge) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const to = moved(video, edge, video[edge] + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 10 : 1));
    props.onTrim(video.id, to.start, to.end);
    props.onSeek(to[edge]);
  };

  const playheadShown = () => props.position >= view().from && props.position <= view().from + view().span;
  const across = (event: { clientX: number }, element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
  };
  /** The whole stream: a press on a video opens it, a press anywhere else or a drag goes there. */
  const onOverview = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const go = (next: { clientX: number }) => {
      const at = across(next, overview) * total();
      setView((now) => viewAt(at - now.span / 2, now.span, total()));
      props.onSeek(at);
    };
    let dragged = false;
    follow(
      event,
      event.currentTarget as HTMLElement,
      (next) => {
        if (!dragged && Math.abs(next.clientX - event.clientX) < SLOP) return;
        dragged = true;
        go(next);
      },
      (kept) => {
        if (dragged || !kept) return;
        const at = across(event, overview) * total();
        const video = props.videos.find((one) => at >= one.start && at < one.end);
        if (video && !video.active && !video.draft) props.onPick(video.id);
        else go(event);
      },
    );
  };
  const onCloseUp = (event: PointerEvent) => {
    if (event.button !== 0) return;
    settle();
    // Held still while scrubbing, or it would run off under the pointer.
    const { from, span } = untrack(view);
    const open = props.videos.find((video) => video.active);
    const go = (next: PointerEvent) => {
      const free = from + across(next, closeUp) * span;
      const near = (SNAP / Math.max(1, width())) * span;
      props.onSeek((open && [open.start, open.end].find((edge) => Math.abs(free - edge) <= near)) ?? free);
    };
    go(event);
    follow(event, event.currentTarget as HTMLElement, go, () => {});
  };
  const zoom = (step: -1 | 1, at = playheadShown() ? props.position : view().from + view().span / 2) => setView((now) => zoomed(now, step, at, total(), VOD_SPANS));

  let wheeled = 0;
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      wheeled += event.deltaY;
      if (Math.abs(wheeled) < 30) return;
      zoom(wheeled > 0 ? 1 : -1, view().from + across(event, closeUp) * view().span);
      wheeled = 0;
      return;
    }
    const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? by * 24 : by;
    setView((now) => viewAt(now.from + (pixels / width()) * now.span, now.span, total()));
  };
  onMount(() => closeUp.addEventListener("wheel", onWheel, { passive: false }));

  const lines = () => Math.max(0, Math.floor((size().height - RULER - FILM - 8) / LINE));
  const labels = createMemo(() => labelLines(props.moments, ((LABEL + 6) / width()) * view().span, lines()).filter((label) => shows({ start: label.start, end: label.start + (LABEL / width()) * view().span })));

  const [hover, setHover] = createSignal<number | null>(null);
  const chapterAt = (at: number) => (props.chapters.length > 1 ? props.chapters.find((chapter) => at >= chapter.start && at < chapter.end)?.game : undefined);
  const spanName = () => {
    const { span } = gliding() ?? view();
    if (span >= total()) return t("Whole stream");
    const minutes = Math.round(span / 60);
    return minutes < 60 ? t("{count} min", { count: minutes }) : t("{count} h", { count: Math.round(span / 360) / 10 });
  };
  const zoomButton = "grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";
  /** The stretches no video covers, dimmed so what goes up stands out. */
  const gaps = createMemo(() => {
    const list: { start: number; end: number }[] = [];
    let at = 0;
    for (const video of props.videos.map(sidesOf).sort((a, b) => a.start - b.start)) {
      if (video.start > at) list.push({ start: at, end: video.start });
      at = Math.max(at, video.end);
    }
    if (at < total()) list.push({ start: at, end: total() });
    return props.videos.length ? list : [];
  });
  const openVideo = () => props.videos.some((video) => video.active);

  return (
    <div class={cx("flex min-h-0 flex-col gap-2", props.class)}>
      <div class="flex shrink-0 items-center justify-between gap-3">
        {props.search}
        <div class="ml-auto flex shrink-0 items-center" role="group" aria-label={t("Zoom")}>
          <button type="button" class={zoomButton} aria-label={t("Zoom out")} title={t("Zoom out")} disabled={view().span >= total()} onClick={() => zoom(1)}>
            <Minus class="size-3.5" aria-hidden="true" />
          </button>
          <span class="min-w-12 text-center text-[11px] text-muted-foreground tabular-nums">{spanName()}</span>
          <button type="button" class={zoomButton} aria-label={t("Zoom in")} title={t("Zoom in")} disabled={view().span <= VOD_SPANS[0]} onClick={() => zoom(-1)}>
            <Plus class="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div class="relative shrink-0 pb-2">
        <div
          ref={overview}
          role="slider"
          tabIndex={0}
          aria-label={t("The whole stream")}
          aria-valuemin={0}
          aria-valuemax={Math.round(total())}
          aria-valuenow={Math.round(props.position)}
          aria-valuetext={clockOf(props.position)}
          class="relative cursor-pointer touch-none rounded-md outline-none select-none focus-ring"
          style={{ height: `${OVERVIEW}px` }}
          onPointerDown={onOverview}
          onPointerMove={(event) => event.pointerType === "mouse" && setHover(across(event, overview) * total())}
          onPointerLeave={() => setHover(null)}
        >
          <div class="absolute inset-0 overflow-hidden rounded-md bg-(--plane-layer-1)">
            <Show when={props.storyboard}>{(board) => <Film board={board()} from={0} span={total()} width={width()} height={OVERVIEW} class="top-0 opacity-30" />}</Show>
            <For each={ids()}>
              {(id) => {
                const video = createMemo((last?: TimelineVideo) => byId().get(id) ?? last!);
                const sides = () => sidesOf(video());
                return (
                  <span
                    class={cx(
                      "@container pointer-events-none absolute inset-y-0 min-w-1.5 overflow-hidden rounded-md text-[10px] leading-3.5 text-white transition-colors",
                      video().active ? "bg-primary/85 inset-ring-[1.5px] inset-ring-foreground/75" : video().draft ? "bg-primary/45" : "bg-primary/55",
                    )}
                    style={{ left: share(sides().start), width: `calc(${share(sides().end - sides().start)} - 2px)` }}
                  >
                    <span class="hidden h-full flex-col justify-between px-2 py-1.5 @min-[1.5rem]:flex">
                      <span class="flex gap-1.5 whitespace-nowrap">
                        <span class="font-semibold tabular-nums">{video().number}</span>
                        <span class="hidden min-w-0 truncate font-medium @min-[5rem]:block">{video().name}</span>
                      </span>
                      <span class="hidden whitespace-nowrap text-white/75 tabular-nums @min-[3.5rem]:block">{lengthOf(sides().end - sides().start)}</span>
                    </span>
                  </span>
                );
              }}
            </For>
            <Show when={props.marked.start !== undefined && props.marked.end !== undefined}>
              <span class="pointer-events-none absolute inset-y-0 min-w-1 rounded-sm border-2 border-foreground bg-foreground/20" style={{ left: share(props.marked.start!), width: share(props.marked.end! - props.marked.start!) }} />
            </Show>
            <For each={props.said}>{(at) => <span class="absolute top-0 h-2 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: share(at) }} />}</For>
          </div>
          <span class="pointer-events-none absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: share(props.position) }} />
          <Show when={hover() !== null}>
            <span
              class="pointer-events-none absolute bottom-full z-20 mb-2 flex max-w-42 -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-black/85 p-1 text-white shadow-lg ring-1 ring-white/10"
              style={{ left: `clamp(5.5rem, ${share(hover()!)}, calc(100% - 5.5rem))` }}
            >
              <Show when={props.storyboard}>{(board) => <StoryboardThumb board={board()} seconds={hover()!} class="w-40" />}</Show>
              <span class="px-1 text-xs font-medium tabular-nums">{clockOf(hover()!)}</span>
              <Show when={chapterAt(hover()!)}>{(game) => <span class="max-w-full truncate px-1 pb-0.5 text-[10px] leading-3 text-white/75">{game()}</span>}</Show>
            </span>
          </Show>
        </div>
        <For each={props.moments}>
          {(moment) => (
            <button
              type="button"
              tabIndex={-1}
              title={moment.title}
              aria-label={moment.title}
              class="group absolute -bottom-1 h-3 min-w-2 cursor-pointer outline-none"
              style={{ left: share(moment.start), width: share(moment.end - moment.start) }}
              onClick={() => props.onPickMoment(moment.id)}
            >
              <span class={cx("absolute inset-x-0 top-1 h-1 rounded-full transition-colors", moment.active ? "bg-foreground" : "bg-foreground/35 group-hover:bg-foreground/70")} />
            </button>
          )}
        </For>
      </div>

      <div ref={closeUp} class="relative min-h-24 flex-1 cursor-pointer touch-none overflow-hidden select-none" onPointerDown={onCloseUp}>
        <For each={ticks()}>
          {(tick) => (
            <span class="pointer-events-none absolute inset-y-0 border-l border-foreground/8 pt-1 pl-1 text-[10px] leading-none text-muted-foreground tabular-nums" style={{ left: inView(tick) }}>
              {clockOf(tick)}
            </span>
          )}
        </For>
        <div class="pointer-events-none absolute inset-x-0 overflow-hidden rounded-md bg-(--plane-layer-1)" style={{ top: `${RULER}px`, height: `${FILM}px` }}>
          <Show when={props.storyboard}>{(board) => <Film board={board()} from={view().from} span={view().span} width={width()} height={FILM} class="top-0" />}</Show>
          <For each={gaps()}>{(gap) => <span class="absolute inset-y-0 bg-(--plane-surface-1)/70" style={{ left: inView(gap.start), width: `${((gap.end - gap.start) / view().span) * 100}%` }} />}</For>
        </div>
        <Show when={props.marked.start !== undefined || props.marked.end !== undefined}>
          <span
            class="pointer-events-none absolute z-10 rounded-sm border-2 border-foreground bg-foreground/20"
            style={{
              top: `${RULER}px`,
              height: `${FILM}px`,
              left: inView(props.marked.start ?? props.marked.end!),
              width: `${(((props.marked.end ?? props.marked.start!) - (props.marked.start ?? props.marked.end!)) / view().span) * 100}%`,
            }}
          />
        </Show>
        <For each={props.moments.filter((moment) => moment.active)}>
          {(moment) => (
            <span class="pointer-events-none absolute rounded-md border-2 border-foreground" style={{ top: `${RULER}px`, height: `${FILM}px`, left: inView(moment.start), width: `${((moment.end - moment.start) / view().span) * 100}%` }} />
          )}
        </For>
        <For each={props.said}>
          {(at) => (
            <Show when={at >= view().from && at <= view().from + view().span}>
              <span class="pointer-events-none absolute h-2.5 w-0.5 -translate-x-1/2 bg-foreground" style={{ top: `${RULER}px`, left: inView(at) }} />
            </Show>
          )}
        </For>
        <For each={ids()}>
          {(id) => {
            const video = createMemo((last?: TimelineVideo) => byId().get(id) ?? last!);
            const sides = () => sidesOf(video());
            const wide = () => ((sides().end - sides().start) / view().span) * width();
            // Too small to take hold of until zoomed in.
            const trims = () => video().active && video().trims && (!!trimming() || wide() > 28);
            const edge = (which: Edge) => (
              <span
                role="slider"
                tabIndex={0}
                aria-label={which === "start" ? t("Start") : t("End")}
                aria-valuemin={0}
                aria-valuemax={Math.round(total())}
                aria-valuenow={Math.round(sides()[which])}
                aria-valuetext={clockOf(sides()[which])}
                class={cx(
                  "absolute -inset-y-0.5 z-10 grid w-2.5 cursor-ew-resize touch-none place-items-center bg-foreground outline-none before:absolute before:-inset-x-1.5 before:inset-y-0 focus-ring pointer-coarse:w-4",
                  which === "start" ? "-left-0.5 rounded-l-md" : "-right-0.5 rounded-r-md",
                )}
                onPointerDown={(event) => onEdge(event, video(), which)}
                onKeyDown={(event) => onEdgeKey(event, video(), which)}
              >
                <span class="h-4 w-0.5 rounded-full bg-background/50" />
              </span>
            );
            return (
              <Show when={shows(sides())}>
                <div
                  class={cx("pointer-events-none absolute", video().active && "z-10 rounded-md border-2 border-primary", !video().active && !video().draft && "rounded-md border border-primary/60")}
                  style={{ top: `${RULER}px`, height: `${FILM}px`, left: inView(sides().start), width: `${((sides().end - sides().start) / view().span) * 100}%` }}
                >
                  {/* Where one proposed video ends and the next begins. */}
                  <Show when={video().draft && sides().start > 0}>
                    <span class="absolute -inset-y-1.5 left-0 w-[3px] -translate-x-1/2 rounded-full bg-foreground" />
                  </Show>
                  <Show when={!video().active && !video().draft && wide() > 28}>
                    <button
                      type="button"
                      aria-label={video().name}
                      title={video().name}
                      class="pointer-events-auto absolute top-1 grid h-5 min-w-5 place-items-center rounded-sm bg-primary px-1 text-[10px] font-semibold text-white tabular-nums outline-none focus-ring"
                      // Kept in view while its video runs off the left edge.
                      style={{ left: `${4 + Math.max(0, ((view().from - sides().start) / view().span) * width())}px` }}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => props.onPick(id)}
                    >
                      {video().number}
                    </button>
                  </Show>
                  <Show when={trims()}>
                    <div class="pointer-events-auto contents">
                      {edge("start")}
                      {edge("end")}
                    </div>
                  </Show>
                  <Show when={trimming()?.id === id && trimming()}>
                    {(now) => (
                      <span class={cx("absolute top-full z-20 mt-1.5 rounded-sm bg-foreground px-1.5 py-1 text-[10px] leading-none font-semibold whitespace-nowrap text-background tabular-nums", now().edge === "start" ? "left-0" : "right-0")}>
                        {clockOf(now()[now().edge])} · {lengthOf(now().end - now().start)}
                      </span>
                    )}
                  </Show>
                </div>
              </Show>
            );
          }}
        </For>
        <For each={labels()}>
          {(label) => (
            <button
              type="button"
              title={label.title}
              class={cx(
                "absolute h-5.5 truncate rounded-sm px-2 text-left text-[10px] outline-none focus-ring",
                label.active ? "bg-foreground text-background" : "bg-foreground/6 text-(--plane-text-secondary) hover:bg-foreground/10 hover:text-foreground",
                openVideo() && trimming() && "opacity-30",
              )}
              style={{ top: `${RULER + FILM + 8 + label.line * LINE}px`, left: inView(label.start), "max-width": `${LABEL}px` }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => props.onPickMoment(label.id)}
            >
              {label.title}
            </button>
          )}
        </For>
        <Show when={playheadShown()}>
          <span class="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: inView(props.position) }} />
        </Show>
      </div>
    </div>
  );
}

const ENDS = ["pointerup", "pointercancel", "lostpointercapture"] as const;

/**
 * Follows a press until its button is let go, however that's heard: a pointerup that never reaches the element
 * (capture dropped, released over another window, focus lost) would otherwise leave the drag on the cursor.
 * `kept` is false when the browser took the press away.
 */
function follow(event: PointerEvent, target: HTMLElement, move: (next: PointerEvent) => void, end: (kept: boolean) => void) {
  try {
    target.setPointerCapture(event.pointerId);
  } catch {
    // Already let go: the first move without the button ends it.
  }
  let done = false;
  const onMove = (next: PointerEvent) => (next.buttons & 1 ? move(next) : finish());
  const finish = (last?: Event) => {
    if (done) return;
    done = true;
    target.removeEventListener("pointermove", onMove);
    for (const type of ENDS) target.removeEventListener(type, finish);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("blur", finish);
    end(last?.type !== "pointercancel");
  };
  target.addEventListener("pointermove", onMove);
  for (const type of ENDS) target.addEventListener(type, finish);
  window.addEventListener("pointerup", finish);
  window.addEventListener("blur", finish);
}
