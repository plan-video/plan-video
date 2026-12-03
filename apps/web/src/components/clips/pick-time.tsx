/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createSignal, onCleanup, onMount } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { LEAST_CLIP_SECONDS, MOST_CLIP_SECONDS, clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { fetchStretch, type StreamVideo } from "@/lib/stream-clips";
import { isInputTarget } from "@/utils";

import { StoryboardThumb } from "./clip-list";
import { EdgeField } from "./trim-bar";

/** The stream plays a minute at a time, each fetched as a small video. */
const CHUNK = 60;
/** Minutes kept in memory, up to about 20 MB each at 720 lines. */
const KEEP = 4;
const DEFAULT_LENGTH = 30;
/** The close-up shows this many seconds around the clip, or three clip lengths when longer. */
const CLOSE_UP = 120;
/** The close-up's frames are this tall, and its edge handles this wide, in pixels. */
const FRAME = 56;
const HANDLE = 12;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const tenths = (seconds: number) => Math.round(seconds * 10) / 10;

type Minute = { url: string; /** Stream seconds where the file starts. */ from: number };

/** Each minute of the stream as a playable file, fetched once and dropped oldest first. */
function minutes(video: StreamVideo, signal: AbortSignal) {
  const kept = new Map<number, Promise<Minute>>();
  const drop = (pending: Promise<Minute>) => void pending.then((minute) => URL.revokeObjectURL(minute.url), () => {});
  return {
    get(index: number, shown: number): Promise<Minute> {
      let pending = kept.get(index);
      if (pending) kept.delete(index);
      else {
        const start = index * CHUNK;
        pending = fetchStretch(video, start, Math.min(video.seconds, start + CHUNK), { signal, preview: true }).then(({ file, offset }) => ({
          url: URL.createObjectURL(file),
          from: start - offset,
        }));
        pending.catch(() => kept.delete(index));
      }
      kept.set(index, pending);
      for (const [old, gone] of kept) {
        if (kept.size <= KEEP) break;
        if (old === index || old === shown) continue;
        kept.delete(old);
        drop(gone);
      }
      return pending;
    },
    clear() {
      for (const pending of kept.values()) drop(pending);
      kept.clear();
    },
  };
}

/** Picks a clip by watching the stream: jump anywhere, play, and mark where it starts and ends. */
export function PickTime(props: { video: StreamVideo; open: boolean; onOpenChange(open: boolean): void; onAdd(at: number, length: number): void }) {
  const [last, setLast] = createSignal({ start: 0, end: DEFAULT_LENGTH });
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPortal>
        <DialogContent
          class="flex max-h-[calc(100dvh-2rem)] w-[min(880px,calc(100%-2rem))] flex-col gap-4 overflow-y-auto p-5 sm:max-w-none"
          onOpenAutoFocus={(event: Event) => event.preventDefault()}
        >
          <DialogTitle class="text-[15px] font-medium">{t("Pick a time")}</DialogTitle>
          <Picker
            video={props.video}
            start={last().start}
            end={last().end}
            onAdd={(start, end) => {
              setLast({ start, end });
              props.onAdd(start, end - start);
              props.onOpenChange(false);
            }}
          />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function Picker(props: { video: StreamVideo; start: number; end: number; onAdd(start: number, end: number): void }) {
  let player!: HTMLVideoElement;
  const total = () => Math.max(LEAST_CLIP_SECONDS, props.video.seconds);
  const lastMinute = () => Math.max(0, Math.ceil(total() / CHUNK) - 1);
  const watchable = !inGuestMode();
  const abort = new AbortController();
  const stream = minutes(props.video, abort.signal);
  onCleanup(() => {
    abort.abort();
    player.removeAttribute("src");
    player.load();
    stream.clear();
  });

  const [clip, setClip] = createSignal({ start: props.start, end: props.end });
  const [position, setPosition] = createSignal(props.start);
  const [playing, setPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  /** Loading for long enough to show it: moving on to an already fetched minute shouldn't flash. */
  const [waiting, setWaiting] = createSignal(true);
  let waitTimer = 0;
  const startLoading = (on: boolean) => {
    setLoading(on);
    clearTimeout(waitTimer);
    if (!on) setWaiting(false);
    else waitTimer = window.setTimeout(() => setWaiting(true), 250);
  };
  onCleanup(() => clearTimeout(waitTimer));
  const [failed, setFailed] = createSignal<string | null>(null);
  const [hover, setHover] = createSignal<number | null>(null);
  const [dragging, setDragging] = createSignal<"start" | "end" | "clip" | null>(null);
  let shown: { index: number; from: number } | null = null;
  let switching = 0;

  const length = () => clip().end - clip().start;
  const setEdges = (start: number, end: number) => {
    let a = clamp(start, 0, total() - LEAST_CLIP_SECONDS);
    let b = clamp(end, a + LEAST_CLIP_SECONDS, Math.min(total(), a + MOST_CLIP_SECONDS));
    a = Math.min(a, b - LEAST_CLIP_SECONDS);
    setClip({ start: tenths(a), end: tenths(b) });
    keepInView();
  };
  const moveClip = (start: number) => {
    const size = length();
    const a = tenths(clamp(start, 0, total() - size));
    setClip({ start: a, end: a + size });
  };

  /** Shows `seconds` of the stream, fetching its minute when another one is up. */
  const seek = (seconds: number) => {
    const to = clamp(seconds, 0, total());
    setPosition(to);
    if (!watchable) return;
    const index = Math.min(lastMinute(), Math.floor(to / CHUNK));
    if (shown?.index === index && !loading()) player.currentTime = to - shown.from;
    else void show(index);
    if (to > index * CHUNK + CHUNK / 2 && index < lastMinute()) stream.get(index + 1, index).catch(() => {});
  };

  const show = async (index: number) => {
    const run = ++switching;
    // The minute on screen would play on, out of step, until the new one arrives.
    if (shown?.index !== index) player.pause();
    startLoading(true);
    setFailed(null);
    try {
      const minute = await stream.get(index, shown?.index ?? index);
      if (run !== switching) return;
      if (player.getAttribute("src") !== minute.url) {
        player.src = minute.url;
        await new Promise<void>((resolve, reject) => {
          player.addEventListener("loadedmetadata", () => resolve(), { once: true });
          player.addEventListener("error", () => reject(new Error(t("The video couldn't be loaded."))), { once: true });
        });
        if (run !== switching) return;
      }
      shown = { index, from: minute.from };
      player.currentTime = Math.max(0, position() - minute.from);
      startLoading(false);
      if (playing()) void player.play().catch(() => setPlaying(false));
    } catch (error) {
      if (run !== switching || abort.signal.aborted) return;
      startLoading(false);
      setPlaying(false);
      setFailed(error instanceof Error && error.message ? error.message : t("The video couldn't be loaded."));
    }
  };

  /** Follows the picture while it plays, and moves on to the next minute at the end of this one. */
  const follow = () => {
    if (!shown || loading()) return;
    const at = shown.from + player.currentTime;
    setPosition(at);
    keepInView();
    if (at >= (shown.index + 1) * CHUNK - 0.05 || player.ended) {
      if (shown.index < lastMinute()) seek(Math.max(at, (shown.index + 1) * CHUNK));
      else setPlaying(false);
    } else if (at > shown.index * CHUNK + CHUNK / 2 && shown.index < lastMinute()) stream.get(shown.index + 1, shown.index).catch(() => {});
  };
  let frame = 0;
  const tick = () => {
    follow();
    frame = playing() ? requestAnimationFrame(tick) : 0;
  };
  onCleanup(() => cancelAnimationFrame(frame));

  const toggle = () => {
    if (!watchable) return;
    if (failed()) {
      seek(position());
      return;
    }
    const next = !playing();
    setPlaying(next);
    if (!next) player.pause();
    else if (!loading()) void player.play().catch(() => setPlaying(false));
  };

  const startAtPlayhead = () => setEdges(position(), position() + Math.max(LEAST_CLIP_SECONDS, length()));
  const endAtPlayhead = () => setEdges(position() < clip().start + LEAST_CLIP_SECONDS ? position() - length() : clip().start, position());

  onMount(() => {
    seek(props.start);
    // Ahead of the clip editor's own shortcuts underneath, which skip a key already taken.
    document.addEventListener("keydown", onKey, true);
    onCleanup(() => document.removeEventListener("keydown", onKey, true));
  });

  /** The close-up: a few minutes around the clip, moving along when the playhead leaves it. */
  const span = () => Math.min(total(), Math.max(CLOSE_UP, length() * 3));
  const [from, setFrom] = createSignal(clamp(props.start + (props.end - props.start) / 2 - CLOSE_UP / 2, 0, Math.max(0, total() - CLOSE_UP)));
  const frameAround = (seconds: number) => setFrom(clamp(seconds - span() / 2, 0, Math.max(0, total() - span())));
  function keepInView() {
    const { start, end } = clip();
    const at = position();
    if (at < from() || at > from() + span()) frameAround(at + span() / 2 - span() / 6);
    else if (start < from() || end > from() + span()) frameAround((start + end) / 2);
  }
  const ticks = () => {
    const step = span() > 300 ? 30 : 10;
    const list: { at: number; major: boolean }[] = [];
    for (let s = Math.ceil(from() / step) * step; s <= from() + span(); s += step) list.push({ at: s, major: s % 60 === 0 });
    return list;
  };

  const share = (seconds: number, start: number, size: number) => `${((seconds - start) / size) * 100}%`;
  const pointerShare = (event: PointerEvent, element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return clamp((event.clientX - box.left) / box.width, 0, 1);
  };
  /** Pointer drags on `element`, calling `move` with each position; returns once let go. */
  const drag = (event: PointerEvent, move: (next: PointerEvent) => void, done?: () => void) => {
    const element = event.currentTarget as HTMLElement;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    move(event);
    const onMove = (next: PointerEvent) => move(next);
    const onUp = () => {
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onUp);
      done?.();
    };
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onUp);
  };

  /** The whole stream: jumping there starts the clip there too. */
  const onSeekBar = (event: PointerEvent) => {
    const bar = event.currentTarget as HTMLElement;
    drag(event, (next) => {
      const to = pointerShare(next, bar) * total();
      seek(to);
      moveClip(to);
      frameAround(to + length() / 2);
    });
  };

  /** The close-up: dragging the clip moves it, anywhere else moves the playhead. */
  const onCloseUp = (event: PointerEvent) => {
    const strip = event.currentTarget as HTMLElement;
    const secondsAt = (next: PointerEvent) => from() + pointerShare(next, strip) * span();
    const grabbed = secondsAt(event);
    const { start, end } = clip();
    if (grabbed < start || grabbed > end) {
      drag(event, (next) => seek(secondsAt(next)));
      return;
    }
    const wasPlaying = playing();
    if (wasPlaying) toggle();
    setDragging("clip");
    drag(
      event,
      (next) => {
        moveClip(secondsAt(next) - (grabbed - start));
        seek(clip().start);
      },
      () => {
        setDragging(null);
        keepInView();
        if (wasPlaying) toggle();
      },
    );
  };

  let strip!: HTMLDivElement;
  const [stripWidth, setStripWidth] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(([entry]) => setStripWidth(entry.contentRect.width));
    observer.observe(strip);
    onCleanup(() => observer.disconnect());
  });
  const frames = () => {
    const wide = (FRAME * 16) / 9;
    const count = Math.max(1, Math.ceil(stripWidth() / wide));
    return Array.from({ length: count }, (_, i) => ({ left: i * wide, wide, seconds: from() + (((i + 0.5) * wide) / Math.max(1, stripWidth())) * span() }));
  };
  const labelStep = () => (span() > 180 ? 60 : 30);

  /** Dragging an edge shows its frame, so the clip can start and end on the right one. */
  const onEdge = (edge: "start" | "end") => (event: PointerEvent) => {
    event.stopPropagation();
    if (playing()) toggle();
    setDragging(edge);
    drag(
      event,
      (next) => {
        const at = from() + pointerShare(next, strip) * span();
        const { start, end } = clip();
        if (edge === "start") {
          const a = tenths(clamp(at, Math.max(0, end - MOST_CLIP_SECONDS), end - LEAST_CLIP_SECONDS));
          setClip({ start: a, end });
          seek(a);
        } else {
          const b = tenths(clamp(at, start + LEAST_CLIP_SECONDS, Math.min(total(), start + MOST_CLIP_SECONDS)));
          setClip({ start, end: b });
          seek(b);
        }
      },
      () => {
        setDragging(null);
        keepInView();
      },
    );
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || isInputTarget(event) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === " ") toggle();
    else if (event.key === "ArrowLeft") seek(position() - (event.shiftKey ? 5 : 1));
    else if (event.key === "ArrowRight") seek(position() + (event.shiftKey ? 5 : 1));
    else if (event.key === "[") startAtPlayhead();
    else if (event.key === "]") endAtPlayhead();
    else return;
    event.preventDefault();
  };

  const slider = "relative cursor-pointer touch-none select-none outline-none focus-ring";
  const overlayButton = "pointer-events-auto grid size-8 shrink-0 place-items-center rounded-md text-white/90 outline-none hover:bg-white/15 hover:text-white focus-ring disabled:opacity-50";
  const veiled = () => !watchable || (loading() && waiting()) || !!failed();
  const playhead = () => share(position(), from(), span());
  const inView = () => position() >= from() && position() <= from() + span();

  return (
    <div class="flex flex-col gap-4">
      <div class="group/player relative aspect-video overflow-hidden rounded-xl bg-black">
        <Show when={veiled()}>
          <StoryboardThumb board={props.video.storyboard} seconds={position()} class={cx("absolute inset-0 size-full rounded-none", watchable && "opacity-60 blur-md")} />
        </Show>
        <video
          ref={player}
          class={cx("absolute inset-0 size-full", veiled() && "invisible")}
          muted={muted()}
          playsinline
          preload="auto"
          onClick={toggle}
          onPlay={() => (frame ||= requestAnimationFrame(tick))}
          onTimeUpdate={follow}
          onEnded={follow}
        />
        <Show when={watchable && ((loading() && waiting()) || failed())}>
          <span class="pointer-events-none absolute inset-0 grid place-items-center">
            <Show when={failed()} fallback={<Icon name="spinner-loader" class="size-6 animate-spin text-white/80" aria-label={t("Loading…")} />}>
              {(message) => (
                <span class="pointer-events-auto flex flex-col items-center gap-3 px-6 text-center text-xs text-white/80">
                  {message()}
                  <Button variant="secondary" size="small" onClick={() => seek(position())}>
                    {t("Try again")}
                  </Button>
                </span>
              )}
            </Show>
          </span>
        </Show>
        <Show when={watchable && !loading() && !failed() && !playing()}>
          <span class="pointer-events-none absolute inset-0 grid place-items-center">
            <span class="grid size-14 place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-md">
              <svg viewBox="0 0 24 24" class="size-6 translate-x-px" fill="currentColor" aria-hidden="true">
                <path d="M7.9 5.6v12.8a1.1 1.1 0 0 0 1.66.95l10.3-6.4a1.1 1.1 0 0 0 0-1.9l-10.3-6.4A1.1 1.1 0 0 0 7.9 5.6Z" />
              </svg>
            </span>
          </span>
        </Show>

        <div
          class={cx(
            "pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-linear-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-12 pb-2 text-white transition-opacity duration-200",
            playing() ? "opacity-0 group-hover/player:opacity-100 focus-within:opacity-100" : "opacity-100",
          )}
        >
          <button type="button" class={overlayButton} aria-label={playing() ? t("Pause") : t("Play")} disabled={!watchable} onClick={toggle}>
            <Icon name={playing() ? "pause" : "play"} class={cx("size-4", !playing() && "translate-x-px")} />
          </button>
          <span class="shrink-0 px-1 text-xs font-medium tabular-nums text-white/60">
            <span class="text-white">{clock(position())}</span> / {clock(total())}
          </span>
          <div
            role="slider"
            tabIndex={0}
            aria-label={t("Pick a time")}
            aria-valuemin={0}
            aria-valuemax={Math.round(total())}
            aria-valuenow={Math.round(position())}
            aria-valuetext={clock(position())}
            class={cx(slider, "group/seek pointer-events-auto mx-2 h-8 min-w-0 flex-1")}
            onPointerDown={onSeekBar}
            onPointerMove={(event) => setHover(pointerShare(event, event.currentTarget) * total())}
            onPointerLeave={() => setHover(null)}
          >
            <span class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/seek:h-1.5">
              <span class="absolute inset-y-0 left-0 bg-white/45" style={{ width: share(position(), 0, total()) }} />
              <span class="absolute inset-y-0 min-w-1 bg-primary" style={{ left: share(clip().start, 0, total()), width: share(length(), 0, total()) }} />
            </span>
            <span
              class="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 scale-75 rounded-full bg-white shadow-md transition-transform group-hover/seek:scale-100"
              style={{ left: share(position(), 0, total()) }}
            />
            <Show when={hover() !== null}>
              <span
                class="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-black/85 p-1 shadow-lg ring-1 ring-white/10"
                style={{ left: `clamp(5.5rem, ${share(hover()!, 0, total())}, calc(100% - 5.5rem))` }}
              >
                <Show when={props.video.storyboard}>
                  <StoryboardThumb board={props.video.storyboard} seconds={hover()!} class="w-40 rounded-md" />
                </Show>
                <span class="px-1 pb-0.5 text-xs font-medium tabular-nums text-white">{clock(hover()!)}</span>
              </span>
            </Show>
          </div>
          <button type="button" class={overlayButton} aria-label={muted() ? t("Turn sound on") : t("Turn sound off")} aria-pressed={!muted()} onClick={() => setMuted(!muted())}>
            <Icon name={muted() ? "volume-off" : "volume"} class="size-5" />
          </button>
        </div>
      </div>

      <div class="relative flex flex-col gap-1 select-none">
        <div class="relative h-5 text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
          <For each={ticks()}>
            {(tick) => (
              <>
                <span
                  class={cx("absolute bottom-0 w-px", tick.at % labelStep() === 0 ? "h-2 bg-muted-foreground/60" : "h-1 bg-(--plane-border-strong)")}
                  style={{ left: share(tick.at, from(), span()) }}
                />
                <Show when={tick.at % labelStep() === 0 && (tick.at - from()) / span() < 0.94}>
                  <span class="absolute top-0 pl-1 leading-none" style={{ left: share(tick.at, from(), span()) }}>
                    {clock(tick.at)}
                  </span>
                </Show>
              </>
            )}
          </For>
        </div>
        <div
          ref={strip}
          role="slider"
          tabIndex={0}
          aria-label={t("Start")}
          aria-valuemin={0}
          aria-valuemax={Math.round(total())}
          aria-valuenow={Math.round(clip().start)}
          aria-valuetext={clock(clip().start)}
          class={cx(slider, "overflow-hidden rounded-lg")}
          style={{ height: `${FRAME}px` }}
          onPointerDown={onCloseUp}
        >
          <div class="pointer-events-none absolute inset-0 bg-(--plane-layer-1)">
            <Show when={props.video.storyboard}>
              <Index each={frames()}>
                {(shot) => (
                  <span class="absolute inset-y-0" style={{ left: `${shot().left}px`, width: `${shot().wide}px` }}>
                    <StoryboardThumb board={props.video.storyboard} seconds={shot().seconds} class="size-full rounded-none" />
                  </span>
                )}
              </Index>
            </Show>
            {/* Each dim runs under its handle so no frame shows past the window's round corners. */}
            <div class="absolute inset-y-0 left-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${share(clip().start, from(), span())} + ${HANDLE}px))` }} />
            <div class="absolute inset-y-0 right-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${share(from() + span() - clip().end, 0, span())} + ${HANDLE}px))` }} />
          </div>
          <div class="pointer-events-none absolute inset-0 rounded-lg border border-(--plane-border-subtle)" />
          <div
            class={cx("absolute inset-y-0 rounded-lg border-2 border-primary", dragging() === "clip" ? "cursor-grabbing" : "cursor-grab")}
            style={{ left: share(clip().start, from(), span()), width: share(length(), 0, span()) }}
          >
            <For each={["start", "end"] as const}>
              {(edge) => (
                <span
                  class="group/edge absolute -inset-y-0.5 grid cursor-ew-resize place-items-center bg-primary"
                  classList={{ "-left-0.5 rounded-l-lg": edge === "start", "-right-0.5 rounded-r-lg": edge === "end" }}
                  style={{ width: `${HANDLE}px` }}
                  title={edge === "start" ? t("Clip start") : t("Clip end")}
                  onPointerDown={onEdge(edge)}
                >
                  <span class="h-5 w-0.5 rounded-full bg-primary-foreground/70 group-hover/edge:bg-primary-foreground" />
                </span>
              )}
            </For>
          </div>
        </div>
        <Show when={inView()}>
          <div class="pointer-events-none absolute top-0 bottom-0 z-10 flex -translate-x-1/2 flex-col items-center" style={{ left: playhead() }}>
            <span class="h-3 w-2.5 shrink-0 rounded-t-[2px] bg-foreground [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
            <span class="-mt-0.5 w-0.5 flex-1 bg-foreground" />
          </div>
        </Show>
      </div>

      <div class="flex flex-wrap items-center gap-x-1 gap-y-3">
        <EdgeField
          edge="start"
          value={clip().start}
          onChange={(start) => {
            setEdges(start, start + length());
            seek(clip().start);
          }}
          onPlayhead={startAtPlayhead}
        />
        <EdgeField edge="end" value={clip().end} onChange={(end) => setEdges(clip().start, end)} onPlayhead={endAtPlayhead} />
        <span class="px-1 text-[13px] tabular-nums text-muted-foreground">{t("{seconds} s", { seconds: length().toFixed(1) })}</span>
        <Button class="ml-auto" onClick={() => props.onAdd(clip().start, clip().end)}>
          {t("Add clip")}
        </Button>
      </div>
    </div>
  );
}
