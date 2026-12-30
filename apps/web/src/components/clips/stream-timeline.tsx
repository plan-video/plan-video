/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack } from "solid-js";

import Minus from "lucide-solid/icons/minus";
import Plus from "lucide-solid/icons/plus";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { LEAST_CLIP_SECONDS, MOST_CLIP_SECONDS, clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { dashboardTheme } from "@/lib/dashboard-theme";
import { t } from "@/lib/i18n";
import { DEFAULT_SPAN, barHeights, busiestOf, chatAt, flight, following, lineAt, livelyLine, loudAt, movedEdge, rulerStep, viewAt, viewOf, zoomed, type Marked, type View } from "@/lib/stream-timeline";

import { scoreColor } from "./clip-card";
import { StoryboardThumb } from "./clip-list";
import { KillMark } from "./kill-mark";

import type { ChatPace, ScanRange, StreamVideo } from "@/lib/stream-clips";
import type { StreamSound } from "@/lib/stream-track";

/** A timeline's zoom, for buttons in the toolbar above it. */
export type TimelineZoom = { zoom(step: -1 | 1): void; widest(): boolean; closest(): boolean };
/** `trims`: its ends can be dragged while it's the one being watched. `kills`: when each came in, in the stream. */
export type TimelineClip = { id: string; title: string; start: number; end: number; active: boolean; trims: boolean; kills: number[]; score: number | null };
type Edge = "start" | "end";
/** The clips' names over the line, clear of the playhead's head, and the times under it. */
const NAMES = 38;
const RULER = 24;
/** Pixels between the line's points. */
const STEP = 9;
/** The widest a clip's name gets, and the narrowest gap to the next that still has its score, and some of its name. */
const NAME = 208;
const SCORE_ROOM = 30;
const NAME_ROOM = 64;
/** A drag shorter than this, in pixels, is a click. */
const SLOP = 4;
const DOUBLE_CLICK_MS = 500;
/** From this many pixels a second on, a kill is a crosshair, and a line further out, where two would touch. */
const CROSSHAIRS_FROM = 6;
/** The narrowest a clip is drawn. */
const LEAST_WIDE = 6;
/** The narrowest a muted stretch says so in words. */
const MUTED_ROOM = 110;

/** Zoom and place by stream, so opening a clip and coming back finds the timeline as it was. */
const views = new Map<string, View>();
/** How much each stream's timeline showed before a clip was selected, to go back to. */
const before = new Map<string, number>();

/** Draws on a canvas as big as its box, again whenever what `draw` reads, its size or the theme changes. */
function Drawing(props: { class?: string; draw(context: CanvasRenderingContext2D, width: number, height: number, colors: Colors): void }) {
  let canvas!: HTMLCanvasElement;
  const [size, setSize] = createSignal({ width: 0, height: 0, dpr: 1 });
  const [theme, setTheme] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(() => setSize({ width: canvas.clientWidth, height: canvas.clientHeight, dpr: window.devicePixelRatio || 1 }));
    observer.observe(canvas);
    const themed = new MutationObserver(() => setTheme((count) => count + 1));
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-dashboard-theme"] });
    onCleanup(() => {
      observer.disconnect();
      themed.disconnect();
    });
  });
  createEffect(() => {
    const { width, height, dpr } = size();
    theme();
    const context = width && height ? canvas.getContext("2d") : null;
    if (!context) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(canvas);
    props.draw(context, width, height, { ink: style.color, accent: style.outlineColor });
  });
  return <canvas ref={canvas} aria-hidden="true" class={cx("pointer-events-none absolute inset-0 size-full text-foreground outline-primary", props.class)} />;
}
/** The room the numbers for the spot pointed at take, in pixels. */
const READOUT = { wide: 138, tall: 70 };
/** Where the line is drawn, between the names and the times. */
const PLOT = { top: `${NAMES}px`, bottom: `${RULER}px` };
/** By its score, as on its card; blue for one cut by hand. */
const colorOf = (clip: TimelineClip) => (clip.score === null ? "var(--primary)" : scoreColor(clip.score));
/** Pastels are lost on white, so light mode draws them deeper. */
const onLight = (color: string) => (dashboardTheme() === "light" ? `color-mix(in srgb, ${color} 78%, #14532d)` : color);
type Colors = { ink: string; accent: string };

export function StreamTimeline(props: {
  video: StreamVideo;
  sound: StreamSound | null;
  soundFailed: boolean;
  /** It isn't read until clips have been looked for. */
  soundWaits: boolean;
  onReadSound(): void;
  chat: ChatPace | undefined;
  clips: TimelineClip[];
  /** Where the words searched for are said. */
  said: number[];
  marked: Marked;
  /** The part clips are about to be looked for in: the rest is dimmed. */
  part: ScanRange | null;
  position: number;
  /** A clip to go to and show large, each time it's given. */
  large: { start: number; end: number } | undefined;
  /** A clip is selected. */
  selected: boolean;
  onSeek(seconds: number): void;
  onPick(id: string): void;
  onOpen(id: string): void;
  /** An end of a clip is being dragged, and is at `at` now. */
  onTrimming(at: number): void;
  onTrim(id: string, start: number, end: number): void;
  zoomer?(zoom: TimelineZoom): void;
  class?: string;
}) {
  const total = () => Math.max(1, props.video.seconds);
  const id = props.video.id;
  const [view, putView] = createSignal<View>(untrack(() => views.get(id) ?? viewAt(props.position - DEFAULT_SPAN / 6, DEFAULT_SPAN, total())));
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
    const already = untrack(gliding);
    if (already?.from === to.from && already.span === to.span) return;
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
  createEffect(on(() => props.position, (at) => !gliding() && putView((now) => following(now, at, total())), { defer: true }));

  createEffect(
    on(
      () => props.large,
      (clip) => {
        if (!clip) return;
        if (!before.has(id)) before.set(id, untrack(view).span);
        glide(viewOf(clip, total()));
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => props.selected,
      (selected) => {
        if (selected) return;
        const span = before.get(id) ?? DEFAULT_SPAN;
        before.delete(id);
        const now = untrack(view);
        if (now.span >= span) return settle();
        // The playhead stays where it is on screen, or the middle does.
        const share = playheadShown() ? (props.position - now.from) / now.span : 0.5;
        glide(viewAt(now.from + share * (now.span - span), span, total()));
      },
      { defer: true },
    ),
  );

  const [width, setWidth] = createSignal(800);
  const [plotTall, setPlotTall] = createSignal(200);

  const muted = () => props.sound?.muted ?? [];
  const mutedAt = (at: number) => muted().some(([from, to]) => at >= from && at < to);
  const heights = createMemo(() => (props.sound ? barHeights(props.sound.bytes) : null));
  const busiest = createMemo(() => busiestOf(props.chat?.counts ?? []));

  const heard = createMemo(() => {
    const scale = heights();
    return props.sound && scale ? { bytes: props.sound.bytes, heights: scale } : null;
  });
  const line = createMemo(() => livelyLine(view(), (view().span / width()) * STEP, heard(), props.chat, busiest()));
  const yOf = (tall: number, height: number) => height - 1 - tall * (height - 8);

  /** The stream as one line, how lively it was, lit where the clips are. */
  const drawLine = (context: CanvasRenderingContext2D, width: number, height: number, { ink, accent }: Colors) => {
    const { from, span } = view();
    const points = line().map((point) => ({ x: ((point.at - from) / span) * width, y: yOf(point.tall, height) }));
    if (!points.length) return;
    const paint = (color: string, fill: number, stroke: number) => {
      context.beginPath();
      context.moveTo(points[0]!.x, points[0]!.y);
      for (let i = 1; i < points.length - 1; i++) context.quadraticCurveTo(points[i]!.x, points[i]!.y, (points[i]!.x + points[i + 1]!.x) / 2, (points[i]!.y + points[i + 1]!.y) / 2);
      context.strokeStyle = context.fillStyle = color;
      context.lineWidth = 1.5;
      context.globalAlpha = stroke;
      context.stroke();
      context.lineTo(points.at(-1)!.x, height);
      context.lineTo(points[0]!.x, height);
      context.globalAlpha = fill;
      context.fill();
    };
    paint(ink, 0.09, 0.32);
    for (const clip of visible()) {
      const { start, end } = sidesOf(clip);
      context.save();
      context.beginPath();
      context.rect(((start - from) / span) * width, 0, Math.max(LEAST_WIDE, ((end - start) / span) * width), height);
      context.clip();
      paint(clip.score === null ? accent : onLight(scoreColor(clip.score)), 0.34, 1);
      context.restore();
    }
    context.globalAlpha = 1;
  };

  let overview!: HTMLDivElement;
  let closeUp!: HTMLDivElement;
  onMount(() => {
    const observer = new ResizeObserver(() =>
      batch(() => {
        setWidth(closeUp.clientWidth || 800);
        setPlotTall(Math.max(0, closeUp.clientHeight - NAMES - RULER));
      }),
    );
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
  const visible = createMemo(() => {
    const { from, span } = view();
    return props.clips.filter((clip) => clip.end > from && clip.start < from + span);
  });
  // By id, so a block being dragged isn't made again when the clips change.
  const visibleIds = createMemo(() => visible().map((clip) => clip.id));
  const byId = createMemo(() => new Map(props.clips.map((clip) => [clip.id, clip])));

  const [trimming, setTrimming] = createSignal<{ id: string; edge: Edge; start: number; end: number } | null>(null);
  const sidesOf = (clip: TimelineClip) => (trimming()?.id === clip.id ? trimming()! : clip);
  const moved = (clip: TimelineClip, edge: Edge, at: number) => movedEdge(clip, edge, at, total(), { least: LEAST_CLIP_SECONDS, most: MOST_CLIP_SECONDS });
  const onEdge = (event: PointerEvent, clip: TimelineClip, edge: Edge) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    settle();
    const pressed = event.clientX;
    const each = untrack(view).span / Math.max(1, closeUp.clientWidth);
    closeUp.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const by = next.clientX - pressed;
      if (!trimming() && Math.abs(by) < SLOP / 2) return;
      const to = moved(clip, edge, clip[edge] + by * each);
      setTrimming({ id: clip.id, edge, ...to });
      props.onTrimming(to[edge]);
    };
    const end = (last: PointerEvent) => {
      closeUp.removeEventListener("pointermove", move);
      closeUp.removeEventListener("pointerup", end);
      closeUp.removeEventListener("pointercancel", end);
      const to = trimming();
      batch(() => {
        if (to && last.type === "pointerup") props.onTrim(to.id, to.start, to.end);
        setTrimming(null);
      });
    };
    closeUp.addEventListener("pointermove", move);
    closeUp.addEventListener("pointerup", end);
    closeUp.addEventListener("pointercancel", end);
  };
  const onEdgeKey = (event: KeyboardEvent, clip: TimelineClip, edge: Edge) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const to = moved(clip, edge, clip[edge] + (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 0.1 : 1));
    props.onTrimming(to[edge]);
    props.onTrim(clip.id, to.start, to.end);
  };

  const playheadShown = () => props.position >= view().from && props.position <= view().from + view().span;

  const across = (event: { clientX: number }, element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
  };
  const drag = (event: PointerEvent, move: (next: PointerEvent) => void) => {
    if (event.button !== 0) return;
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    move(event);
    const end = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", end);
      element.removeEventListener("pointercancel", end);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", end);
    element.addEventListener("pointercancel", end);
  };
  /** The whole stream: anywhere pressed is jumped to, and the close-up goes there. */
  const onOverview = (event: PointerEvent) =>
    drag(event, (next) => {
      const at = across(next, overview) * total();
      setView((now) => viewAt(at - now.span / 2, now.span, total()));
      props.onSeek(at);
    });
  let picked = { id: "", at: -Infinity };
  const onCloseUp = (event: PointerEvent) => {
    // The second press of a double-click on a clip, which has since moved to the middle.
    if (event.timeStamp - picked.at < DOUBLE_CLICK_MS) return;
    settle();
    // Held still while scrubbing, or it would run off under the pointer.
    const { from, span } = untrack(view);
    drag(event, (next) => props.onSeek(from + across(next, closeUp) * span));
  };
  /** The open clip, when it was last pressed: that press is a jump, not a pick. */
  let scrubbed = { id: "", at: -Infinity };
  const onDouble = (event: MouseEvent) => {
    const last = scrubbed.at > picked.at ? scrubbed : picked;
    if (event.timeStamp - last.at < DOUBLE_CLICK_MS * 2) props.onOpen(last.id);
  };
  const zoom = (step: -1 | 1, at = playheadShown() ? props.position : view().from + view().span / 2) => setView((now) => zoomed(now, step, at, total()));
  props.zoomer?.({ zoom: (step) => zoom(step), widest: () => view().span >= total(), closest: () => view().span <= 60 });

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
    const moved = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? moved * 24 : moved;
    setView((now) => viewAt(now.from + (pixels / width()) * now.span, now.span, total()));
  };
  onMount(() => closeUp.addEventListener("wheel", onWheel, { passive: false }));

  const pixels = (seconds: number) => ((seconds - view().from) / view().span) * width();
  /** How much of each clip's name there's room for before the next one's. */
  const rooms = createMemo(() => {
    const starts = visible()
      .map((clip) => ({ id: clip.id, x: Math.max(0, pixels(clip.start)) }))
      .sort((a, b) => a.x - b.x);
    return new Map(starts.map((clip, index) => [clip.id, Math.min(NAME, (starts[index + 1]?.x ?? width()) - clip.x - 8)]));
  });

  const [hover, setHover] = createSignal<number | null>(null);
  /** The seconds pointed at on the line. */
  const [pointed, setPointed] = createSignal<number | null>(null);
  const readout = createMemo(() => {
    const at = pointed();
    if (at === null || !line().length) return null;
    const each = (view().span / width()) * STEP;
    const sound = heard();
    return {
      at,
      tall: lineAt(line(), at),
      // Muted by Twitch isn't quiet, and that part says so itself.
      loud: sound && !mutedAt(at) ? loudAt(sound, at - each / 2, each) ** 0.8 : null,
      busy: props.chat ? chatAt(props.chat, busiest(), at) ** 0.8 : null,
    };
  });
  const meter = (name: string, share: number, color: string) => (
    <span class="flex items-center justify-between gap-4 text-muted-foreground">
      {name}
      <span class="flex gap-0.5">
        <For each={[0, 1, 2, 3, 4]}>{(step) => <span class={cx("h-1.5 w-2.5 rounded-xs", step && share * 5 <= step && "bg-foreground/12")} style={step && share * 5 <= step ? undefined : { "background-color": color }} />}</For>
      </span>
    </span>
  );

  return (
    <div class={cx("flex min-h-0 flex-col gap-2", props.class)}>
      <div class="flex shrink-0 items-center gap-2">
        <div
          ref={overview}
          role="slider"
          tabIndex={0}
          aria-label={t("The whole stream")}
          aria-valuemin={0}
          aria-valuemax={Math.round(total())}
          aria-valuenow={Math.round(props.position)}
          aria-valuetext={clock(props.position)}
          class="relative mx-1.5 h-7 min-w-0 flex-1 cursor-pointer touch-none rounded-md outline-none select-none focus-ring"
          onPointerDown={onOverview}
          onPointerMove={(event) => event.pointerType === "mouse" && setHover(across(event, overview) * total())}
          onPointerLeave={() => setHover(null)}
        >
          <span class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/12">
            <Show when={props.part}>{(part) => <span class="absolute inset-y-0 bg-primary" style={{ left: share(part().from), width: share(part().to - part().from) }} />}</Show>
            <span class="absolute inset-y-0 rounded-full bg-foreground/35" style={{ left: share(view().from), width: `max(10px, ${share(view().span)})` }} />
          </span>
          <For each={props.said}>{(at) => <span class="absolute top-0 h-2 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: share(at) }} />}</For>
          <For each={props.clips}>
            {(clip) => (
              <span
                class={cx("absolute top-1/2 w-1.5 -translate-1/2 rounded-full ring-2 ring-(--plane-surface-1)", clip.active ? "h-6" : "h-3.5")}
                style={{ left: share((clip.start + clip.end) / 2), "background-color": colorOf(clip) }}
              />
            )}
          </For>
          <span class="pointer-events-none absolute top-1/2 size-3.5 -translate-1/2 rounded-full bg-foreground ring-2 ring-(--plane-surface-1)" style={{ left: share(props.position) }} />
          <Show when={hover() !== null}>
            <span
              class="pointer-events-none absolute bottom-full z-20 mb-2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-lg border border-foreground/10 bg-[color-mix(in_srgb,var(--popover),white_7%)] p-1 shadow-lg"
              style={{ left: `clamp(5.5rem, ${share(hover()!)}, calc(100% - 5.5rem))` }}
            >
              <Show when={props.video.storyboard}>{(board) => <StoryboardThumb board={board()} seconds={hover()!} class="w-40" />}</Show>
              <span class="py-0.5 text-[11px] leading-4 font-semibold text-foreground tabular-nums">{clock(hover()!)}</span>
              <Show when={mutedAt(hover()!)}>
                <span class="px-1 pb-1 text-[10px] leading-none text-muted-foreground">{t("Muted by Twitch")}</span>
              </Show>
            </span>
          </Show>
        </div>
      </div>

      <div class="relative min-h-24 flex-1">
        <div
          ref={closeUp}
          class="relative size-full cursor-pointer touch-none overflow-hidden rounded-md select-none"
          onPointerDown={onCloseUp}
          onDblClick={onDouble}
          onPointerMove={(event) => event.pointerType === "mouse" && setPointed(event.buttons ? null : view().from + across(event, closeUp) * view().span)}
          onPointerLeave={() => setPointed(null)}
        >
          <div class="pointer-events-none absolute inset-x-0" style={PLOT}>
            <Drawing draw={drawLine} />
            <span class="absolute inset-x-0 bottom-0 h-px bg-foreground/10" />
          </div>
          <For each={muted()}>
            {([from, to]) => {
              const left = () => Math.max(0, ((from - view().from) / view().span) * width());
              const right = () => Math.min(width(), ((to - view().from) / view().span) * width());
              return (
                <Show when={right() > left()}>
                  <span class="pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-t-lg bg-foreground/4" style={{ ...PLOT, left: `${left()}px`, width: `${right() - left()}px` }}>
                    <Show when={right() - left() > MUTED_ROOM}>
                      <span class="text-[11px] leading-4 font-medium whitespace-nowrap text-(--plane-text-secondary)">{t("Muted by Twitch")}</span>
                    </Show>
                  </span>
                </Show>
              );
            }}
          </For>
          <For each={ticks()}>
            {(tick) => (
              <span
                class={cx("pointer-events-none absolute bottom-1 text-[10px] leading-none text-muted-foreground tabular-nums", pixels(tick) > width() - 20 ? "-translate-x-full" : pixels(tick) > 20 && "-translate-x-1/2")}
                style={{ left: inView(tick) }}
              >
                {clock(tick)}
              </span>
            )}
          </For>
          <Show when={props.marked.start !== undefined || props.marked.end !== undefined}>
            <span
              class="pointer-events-none absolute border-x-2 border-primary bg-primary/15"
              style={{
                ...PLOT,
                left: inView(props.marked.start ?? props.marked.end!),
                width: `${(((props.marked.end ?? props.marked.start!) - (props.marked.start ?? props.marked.end!)) / view().span) * 100}%`,
              }}
            />
          </Show>
          <For each={props.said}>
            {(at) => (
              <Show when={at >= view().from && at <= view().from + view().span}>
                <span class="pointer-events-none absolute h-2.5 w-0.5 -translate-x-1/2 bg-foreground" style={{ top: PLOT.top, left: inView(at) }} />
              </Show>
            )}
          </For>
          <For each={visibleIds()}>
            {(id) => {
              const clip = createMemo((last?: TimelineClip) => byId().get(id) ?? last!);
              const sides = () => sidesOf(clip());
              const room = () => (clip().active ? NAME : (rooms().get(id) ?? 0));
              // Too small to take hold of until zoomed in.
              const trims = () => clip().active && clip().trims && (!!trimming() || ((sides().end - sides().start) / view().span) * width() > 24);
              let pressed = 0;
              const edge = (which: Edge) => (
                <span
                  role="slider"
                  tabIndex={0}
                  aria-label={which === "start" ? t("Clip start") : t("Clip end")}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(total())}
                  aria-valuenow={Math.round(sides()[which])}
                  aria-valuetext={clock(sides()[which])}
                  title={which === "start" ? t("Clip start") : t("Clip end")}
                  class={cx(
                    "group/edge absolute inset-y-0 z-10 flex w-4 cursor-ew-resize touch-none items-center justify-center outline-none animate-in fade-in-0 duration-200 pointer-coarse:w-7",
                    which === "start" ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2",
                  )}
                  onPointerDown={(event) => onEdge(event, clip(), which)}
                  onKeyDown={(event) => onEdgeKey(event, clip(), which)}
                >
                  <span class="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-foreground" />
                  <span class="relative h-7 w-2 rounded-full bg-foreground ring-2 ring-(--plane-surface-1) group-focus-visible/edge:ring-ring" />
                </span>
              );
              const pick = {
                onPointerDown(event: PointerEvent) {
                  // The open clip is scrubbed like the rest of the line.
                  if (clip().active) return void (scrubbed = { id, at: event.timeStamp });
                  event.stopPropagation();
                  pressed = event.clientX;
                },
                onClick(event: MouseEvent) {
                  // A double-click's second press can land on another clip, now that the timeline has moved.
                  if (event.detail > 1 || (event.detail && (clip().active || Math.abs(event.clientX - pressed) >= SLOP))) return;
                  picked = { id, at: event.timeStamp };
                  props.onPick(id);
                },
              };
              return (
                <div class={cx("absolute", clip().active && "z-10")} style={{ ...PLOT, left: inView(sides().start), width: `max(${LEAST_WIDE}px, ${((sides().end - sides().start) / view().span) * 100}%)` }}>
                  <Show when={room() >= SCORE_ROOM}>
                    {/* Kept in view while its clip runs off the left edge, and over the playhead, which would strike it through. */}
                    <span
                      class="absolute bottom-full z-10 mb-1.5 flex h-5 w-max items-center gap-1.5 rounded-md bg-(--plane-surface-1) pr-1.5 text-[11px] font-medium text-foreground"
                      style={{ left: `${Math.max(0, -pixels(sides().start))}px`, "max-width": `${room()}px` }}
                      aria-hidden="true"
                      {...pick}
                    >
                      <Show when={clip().score !== null}>
                        <span class="grid h-4 min-w-5 shrink-0 place-items-center rounded-sm px-1 text-[10px] leading-none font-bold text-black/85 tabular-nums" style={{ "background-color": colorOf(clip()) }}>
                          {clip().score}
                        </span>
                      </Show>
                      <Show when={room() >= NAME_ROOM}>
                        <span class="truncate">{clip().title}</span>
                      </Show>
                    </span>
                  </Show>
                  <button
                    type="button"
                    title={clip().title}
                    aria-label={`${clip().title}, ${clock(clip().start)}`}
                    aria-current={clip().active ? "true" : undefined}
                    class="group/clip absolute inset-0 outline-none focus-ring rounded-t-lg"
                    {...pick}
                  >
                    <span class={cx("absolute inset-0 rounded-t-lg transition-opacity duration-200", clip().active ? "opacity-14" : "opacity-8 group-hover/clip:opacity-14")} style={{ "background-color": colorOf(clip()) }} />
                  </button>
                  <For each={clip().active ? clip().kills : []}>
                    {(at) => (
                      <Show when={at >= sides().start && at < sides().end}>
                        <span class="pointer-events-none absolute top-1.5 -translate-x-1/2" style={{ left: `${((at - sides().start) / (sides().end - sides().start)) * 100}%` }} aria-hidden="true">
                          <Show when={width() / view().span >= CROSSHAIRS_FROM} fallback={<span class="block h-1.5 w-0.5 rounded-full bg-rose-500" />}>
                            <KillMark />
                          </Show>
                        </span>
                      </Show>
                    )}
                  </For>
                  <Show when={trims()}>
                    {edge("start")}
                    {edge("end")}
                  </Show>
                  <Show when={trimming()?.id === id && trimming()}>
                    {(now) => (
                      <span
                        class={cx("pointer-events-none absolute bottom-full z-20 mb-1.5 rounded-sm bg-foreground px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap text-background tabular-nums", now().edge === "start" ? "left-0" : "right-0")}
                      >
                        {clock(now()[now().edge])} · {clock(now().end - now().start)}
                      </span>
                    )}
                  </Show>
                </div>
              );
            }}
          </For>
          <Show when={readout()}>
            {(now) => {
              const lit = () => props.clips.find((clip) => now().at >= sidesOf(clip).start && now().at < sidesOf(clip).end);
              const color = () => (lit() ? onLight(colorOf(lit()!)) : "var(--foreground)");
              const x = () => pixels(now().at);
              const y = () => yOf(now().tall, plotTall());
              /** Over the dot, or beside it where the line is too tall for that; never past the timeline's edges. */
              const over = () => y() > READOUT.tall + 14;
              const place = () =>
                over()
                  ? { top: `${y() - READOUT.tall - 14}px`, left: `${Math.max(0, Math.min(width() - READOUT.wide, x() - READOUT.wide / 2)) - x()}px` }
                  : { top: "4px", left: `${x() + READOUT.wide + 14 > width() ? -READOUT.wide - 14 : 14}px` };
              return (
                <span class="pointer-events-none absolute z-20 w-0" style={{ ...PLOT, left: `${x()}px` }}>
                  <span class="absolute bottom-0 w-px -translate-x-1/2 bg-foreground/30" style={{ top: `${y()}px` }} />
                  <span class="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-(--plane-surface-1)" style={{ top: `${y()}px`, "background-color": color() }} />
                  <span
                    class="absolute flex flex-col justify-end gap-2 text-[10px] leading-none font-medium"
                    style={{ ...place(), width: `${READOUT.wide}px`, height: `${READOUT.tall}px` }}
                  >
                    <span class="flex flex-col gap-2 rounded-lg border border-foreground/10 bg-[color-mix(in_srgb,var(--popover),white_7%)] p-2.5 shadow-lg">
                      <span class="text-[11px] font-semibold text-foreground tabular-nums">{clock(now().at)}</span>
                      <Show when={now().loud !== null}>{meter(t("Sound"), now().loud!, color())}</Show>
                      <Show when={now().busy !== null}>{meter(t("Chat"), now().busy!, color())}</Show>
                    </span>
                  </span>
                </span>
              );
            }}
          </Show>
          <Show when={!props.sound?.done && !props.soundWaits}>
            <span class="absolute right-2 bottom-8 z-10 flex items-center gap-1.5 rounded-md bg-(--plane-surface-1)/85 px-2 py-1 text-[10px] text-muted-foreground">
              <Show
                when={props.soundFailed}
                fallback={
                  <>
                    <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                    {t("Reading the stream’s sound")}
                  </>
                }
              >
                {t("The stream’s sound couldn’t be read.")}
                <button
                  type="button"
                  class="font-medium text-foreground underline-offset-2 outline-none hover:underline focus-ring"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => props.onReadSound()}
                >
                  {t("Try again")}
                </button>
              </Show>
            </span>
          </Show>
        </div>
        {/* Outside the box above, which would cut its head in half at the edges. */}
        <Show when={playheadShown()}>
          <div class="pointer-events-none absolute top-0 z-[5] flex -translate-x-1/2 flex-col items-center" style={{ bottom: PLOT.bottom, left: inView(props.position) }}>
            <span class="h-3 w-2.5 shrink-0 rounded-t-[2px] bg-foreground [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
            <span class="-mt-0.5 w-0.5 flex-1 bg-foreground" />
          </div>
        </Show>
      </div>
    </div>
  );
}

/** A timeline's – and +, kept in the toolbar above it so the strip runs the panel's whole width. */
export function ZoomButtons(props: { zoom: TimelineZoom | undefined }) {
  const button = "grid h-full w-6 place-items-center rounded-sm text-(--plane-text-secondary) outline-none hover:text-(--plane-text-primary) focus-ring disabled:pointer-events-none disabled:opacity-40";
  return (
    <Show when={props.zoom}>
      {(zoom) => (
        <div role="group" aria-label={t("Zoom")} class="flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-(--plane-layer-1) p-[3px]">
          <button type="button" class={button} aria-label={t("Zoom out")} title={t("Zoom out")} disabled={zoom().widest()} onClick={() => zoom().zoom(1)}>
            <Minus class="size-3.5" aria-hidden="true" />
          </button>
          <button type="button" class={button} aria-label={t("Zoom in")} title={t("Zoom in")} disabled={zoom().closest()} onClick={() => zoom().zoom(-1)}>
            <Plus class="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </Show>
  );
}
