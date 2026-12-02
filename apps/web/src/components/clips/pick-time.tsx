/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createSignal, onCleanup, onMount } from "solid-js";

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
/** Minutes kept in memory, about 6 MB each. */
const KEEP = 6;
const DEFAULT_LENGTH = 30;
/** The close-up shows this many seconds around the clip, or three clip lengths when longer. */
const CLOSE_UP = 120;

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
        <DialogContent class="flex max-h-[calc(100dvh-2rem)] w-[min(880px,calc(100%-2rem))] flex-col gap-4 overflow-y-auto p-5 sm:max-w-none">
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
    drag(
      event,
      (next) => {
        moveClip(secondsAt(next) - (grabbed - start));
        seek(clip().start);
      },
      () => {
        keepInView();
        if (wasPlaying) toggle();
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

  return (
    <div class="flex flex-col gap-4">
      <div class="relative aspect-video overflow-hidden rounded-lg bg-black">
        <Show when={!watchable || (loading() && waiting()) || failed()}>
          <StoryboardThumb board={props.video.storyboard} seconds={position()} class={cx("absolute inset-0 size-full rounded-none", watchable && "opacity-60 blur-md")} />
        </Show>
        <video
          ref={player}
          class={cx("absolute inset-0 size-full", (!watchable || (loading() && waiting()) || failed()) && "invisible")}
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
            <span class="grid size-12 place-items-center rounded-full bg-black/35 text-white shadow-lg shadow-black/25 ring-1 ring-white/25 backdrop-blur-md">
              <svg viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true">
                <path d="M7.9 5.6v12.8a1.1 1.1 0 0 0 1.66.95l10.3-6.4a1.1 1.1 0 0 0 0-1.9l-10.3-6.4A1.1 1.1 0 0 0 7.9 5.6Z" />
              </svg>
            </span>
          </span>
        </Show>
      </div>

      <div class="flex items-center gap-3">
        <Button variant="secondary" size="icon-square" aria-label={playing() ? t("Pause") : t("Play")} disabled={!watchable} onClick={toggle}>
          <Icon name={playing() ? "pause" : "play"} class={cx("size-4", !playing() && "translate-x-px")} />
        </Button>
        <span class="shrink-0 text-xs tabular-nums text-muted-foreground">
          <span class="text-foreground">{clock(position())}</span> / {clock(total())}
        </span>
        <div
          role="slider"
          tabIndex={0}
          aria-label={t("Pick a time")}
          aria-valuemin={0}
          aria-valuemax={Math.round(total())}
          aria-valuenow={Math.round(position())}
          aria-valuetext={clock(position())}
          class={cx(slider, "group h-8 min-w-0 flex-1")}
          onPointerDown={onSeekBar}
          onPointerMove={(event) => setHover(pointerShare(event, event.currentTarget) * total())}
          onPointerLeave={() => setHover(null)}
        >
          <span class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/12 transition-[height] group-hover:h-2">
            <span class="absolute inset-y-0 left-0 bg-foreground/25" style={{ width: share(position(), 0, total()) }} />
            <span class="absolute inset-y-0 min-w-1 bg-primary" style={{ left: share(clip().start, 0, total()), width: share(length(), 0, total()) }} />
          </span>
          <span
            class="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-1 ring-black/20"
            style={{ left: share(position(), 0, total()) }}
          />
          <Show when={hover() !== null}>
              <span
                class="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-md bg-black/85 p-1 shadow-lg"
                style={{ left: `clamp(5.5rem, ${share(hover()!, 0, total())}, calc(100% - 5.5rem))` }}
              >
                <Show when={props.video.storyboard}>
                  <StoryboardThumb board={props.video.storyboard} seconds={hover()!} class="w-40 rounded" />
                </Show>
                <span class="px-1 text-xs font-medium tabular-nums text-white">{clock(hover()!)}</span>
              </span>
          </Show>
        </div>
        <Button variant="secondary" size="icon-square" aria-label={muted() ? t("Turn sound on") : t("Turn sound off")} aria-pressed={!muted()} onClick={() => setMuted(!muted())}>
          <Icon name={muted() ? "volume-off" : "volume"} class="size-[22px]" />
        </Button>
      </div>

      <div class="flex flex-col gap-1.5">
        <div
          role="slider"
          tabIndex={0}
          aria-label={t("Start")}
          aria-valuemin={0}
          aria-valuemax={Math.round(total())}
          aria-valuenow={Math.round(clip().start)}
          aria-valuetext={clock(clip().start)}
          class={cx(slider, "h-12 overflow-hidden rounded-md bg-(--plane-layer-1) ring-1 ring-(--plane-border-subtle) ring-inset")}
          onPointerDown={onCloseUp}
        >
          <For each={ticks()}>
            {(tick) => (
              <span
                class={cx("pointer-events-none absolute bottom-0 w-px", tick.major ? "h-3 bg-foreground/35" : "h-1.5 bg-foreground/20")}
                style={{ left: share(tick.at, from(), span()) }}
              />
            )}
          </For>
          <span
            class="absolute inset-y-1 cursor-grab rounded-md border-2 border-primary bg-primary/20 active:cursor-grabbing"
            style={{ left: share(clip().start, from(), span()), width: share(length(), 0, span()) }}
          >
            <span class="absolute top-1 left-1.5 text-xxs font-medium tabular-nums text-foreground">{t("{seconds} s", { seconds: Math.round(length()) })}</span>
          </span>
          <span
            class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]"
            classList={{ hidden: position() < from() || position() > from() + span() }}
            style={{ left: share(position(), from(), span()) }}
          />
        </div>
        <div class="flex justify-between text-xxs tabular-nums text-muted-foreground">
          <For each={[0, 0.25, 0.5, 0.75, 1]}>{(part) => <span>{clock(from() + part * span())}</span>}</For>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <EdgeField edge="start" value={clip().start} onChange={(start) => {
            setEdges(start, start + length());
            seek(clip().start);
          }} onPlayhead={startAtPlayhead} />
        <EdgeField edge="end" value={clip().end} onChange={(end) => setEdges(clip().start, end)} onPlayhead={endAtPlayhead} />
        <Button class="ml-auto" onClick={() => props.onAdd(clip().start, clip().end)}>
          {t("Add clip")}
        </Button>
      </div>
    </div>
  );
}
