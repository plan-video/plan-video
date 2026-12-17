/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount } from "solid-js";

import { StoryboardThumb } from "@/components/clips/clip-list";
import { Said } from "@/components/clips/stream-chat-picker";
import { EdgeField } from "@/components/clips/trim-bar";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { fieldControlBase } from "@/components/publish/controls";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { CHAT_DELAY, chatTimes, nameColor } from "@/lib/stream-chat";
import type { Storyboard } from "@/lib/stream-clips";
import { chatPageAt, nextChatAt, type ReplayMessage } from "@/lib/vod-chat";
import { LONGEST_PART, clockOf, lengthOf, playlistOf, playsStreams } from "@/lib/vod-studio";


export type CutRange = { id: string | null; start: number; end: number; label: string };

/** The newest messages the chat pane shows. */
const CHAT_SHOWN = 200;
/** Seconds of chat read ahead of the video, and before where it jumped to. */
const CHAT_AHEAD = 30;
const CHAT_BEHIND = 20;
/** The most messages kept read; a long play-through drops the oldest. */
const CHAT_KEPT = 1500;

/**
 * One part of a broadcast, cut by eye as Clip Studio picks a time: the broadcast plays straight from Twitch,
 * the part's ends are dragged on its frames close up, and the stream's chat replays beside it.
 */
export function VodCut(props: {
  vod: string;
  seconds: number;
  storyboard: Storyboard | null | undefined;
  thumb: string | null;
  range: CutRange;
  busy: boolean;
  onChange(next: Partial<CutRange>): void;
  onCancel(): void;
  onSave(): void;
}) {
  let video: HTMLVideoElement | undefined;
  const plays = playsStreams();
  const [playlist] = createResource(() => (plays ? props.vod : null), playlistOf);
  const [now, setNow] = createSignal(props.range.start);
  const [playing, setPlaying] = createSignal(false);

  const length = () => props.range.end - props.range.start;
  const valid = () => length() >= 60 && length() <= LONGEST_PART && props.range.end <= props.seconds;

  /** One end moved: past the other, the other comes along and the part keeps its length. */
  const place = (edge: "start" | "end", at: number) => {
    const { start, end } = props.range;
    const keep = Math.max(60, end - start);
    if (edge === "start") props.onChange(at > end - 60 ? { start: Math.min(at, props.seconds - 60), end: Math.min(props.seconds, at + keep) } : { start: at });
    else props.onChange(at < start + 60 ? { start: Math.max(0, at - keep), end: Math.max(at, 60) } : { end: at });
  };

  const seek = (at: number) => {
    const to = Math.max(0, Math.min(props.seconds, at));
    setNow(to);
    if (video && video.readyState > 0) video.currentTime = to;
  };
  const toggle = () => {
    if (!video) return;
    if (!video.paused) return video.pause();
    if (Math.abs(now() - props.range.end) < 0.5) seek(props.range.start);
    void video.play().catch(() => {});
  };
  const startHere = () => place("start", Math.floor(now()));
  const endHere = () => place("end", Math.min(props.seconds, Math.ceil(now())));

  /** A frame shown over the video while an end is dragged: the stream is only asked for once it's let go. */
  const [peek, setPeek] = createSignal<number | null>(null);
  const [muted, setMuted] = createSignal(false);
  const [hover, setHover] = createSignal<number | null>(null);

  onMount(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === " ") {
        if (target?.closest("button")) return;
        toggle();
      } else if (event.key === "ArrowLeft") seek(now() - (event.shiftKey ? 5 : 1));
      else if (event.key === "ArrowRight") seek(now() + (event.shiftKey ? 5 : 1));
      else if (event.key === "[") startHere();
      else if (event.key === "]") endHere();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", keys);
    onCleanup(() => window.removeEventListener("keydown", keys));
  });

  const share = (seconds: number, from: number, size: number) => `${((seconds - from) / Math.max(1, size)) * 100}%`;
  const pointerShare = (event: PointerEvent, element: Element) => {
    const box = element.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
  };
  const overlayButton = "pointer-events-auto grid size-8 shrink-0 place-items-center rounded-md text-white/90 outline-none hover:bg-white/15 hover:text-white focus-ring disabled:opacity-50";

  const onSeekBar = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const bar = event.currentTarget as HTMLElement;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => setPeek(pointerShare(next, bar) * props.seconds);
    const up = () => {
      const to = peek();
      setPeek(null);
      if (to !== null) seek(to);
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
      bar.removeEventListener("pointercancel", up);
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
    bar.addEventListener("pointercancel", up);
    move(event);
  };

  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
        <div class="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-8 pt-6 pb-10 max-lg:px-4 max-lg:pt-4">
          <div class="group/player relative aspect-video w-full overflow-hidden rounded-xl bg-black">
            <Show
              when={plays}
              fallback={
                <>
                  <StoryboardThumb board={props.storyboard} seconds={peek() ?? now()} still={props.thumb ?? undefined} class="absolute inset-0 size-full rounded-none" />
                  <p class="absolute inset-x-0 top-0 bg-black/60 px-4 py-2.5 text-center text-[13px] text-white">{t("Playing a stream here needs Chrome or Safari.")}</p>
                </>
              }
            >
              <Show when={playlist()}>
                {(src) => (
                  <video
                    ref={video}
                    src={src()}
                    playsinline
                    preload="metadata"
                    muted={muted()}
                    class="absolute inset-0 size-full"
                    onLoadedMetadata={() => video && (video.currentTime = now())}
                    onSeeked={() => video && setNow(video.currentTime)}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onTimeUpdate={() => {
                      if (!video || video.seeking) return;
                      const was = now();
                      setNow(video.currentTime);
                      // Playing the part stops at its end; playing past it from outside, to look around, doesn't.
                      if (!video.paused && was < props.range.end && video.currentTime >= props.range.end && was >= props.range.start) {
                        video.pause();
                        video.currentTime = props.range.end;
                      }
                    }}
                    onClick={toggle}
                  />
                )}
              </Show>
              <Show when={peek() !== null && props.storyboard}>
                <StoryboardThumb board={props.storyboard} seconds={peek()!} class="pointer-events-none absolute inset-0 size-full rounded-none" />
              </Show>
              <Show when={playlist.error}>
                <p class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80">{playlist.error instanceof Error ? playlist.error.message : t("Twitch didn't answer. Try again in a moment.")}</p>
              </Show>
              <Show when={playlist() && !playing() && peek() === null}>
                <span class="pointer-events-none absolute inset-0 grid place-items-center">
                  <span class="grid size-14 place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-md">
                    <svg viewBox="0 0 24 24" class="size-6 translate-x-px" fill="currentColor" aria-hidden="true">
                      <path d="M7.9 5.6v12.8a1.1 1.1 0 0 0 1.66.95l10.3-6.4a1.1 1.1 0 0 0 0-1.9l-10.3-6.4A1.1 1.1 0 0 0 7.9 5.6Z" />
                    </svg>
                  </span>
                </span>
              </Show>
            </Show>

            <div
              class={cx(
                "pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-linear-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-12 pb-2 text-white transition-opacity duration-200",
                playing() ? "opacity-0 group-hover/player:opacity-100 focus-within:opacity-100" : "opacity-100",
              )}
            >
              <button type="button" class={overlayButton} aria-label={playing() ? t("Pause") : t("Play")} disabled={!playlist()} onClick={toggle}>
                <Icon name={playing() ? "pause" : "play"} class={cx("size-4", !playing() && "translate-x-px")} />
              </button>
              <span class="shrink-0 px-1 text-xs font-medium tabular-nums text-white/60">
                <span class="text-white">{clockOf(peek() ?? now())}</span> / {clockOf(props.seconds)}
              </span>
              <div
                role="slider"
                tabIndex={0}
                aria-label={t("The whole stream")}
                aria-valuemin={0}
                aria-valuemax={Math.round(props.seconds)}
                aria-valuenow={Math.round(now())}
                aria-valuetext={clockOf(now())}
                class="group/seek pointer-events-auto relative mx-2 h-8 min-w-0 flex-1 cursor-pointer touch-none outline-none select-none focus-ring"
                onPointerDown={onSeekBar}
                onPointerMove={(event) => setHover(pointerShare(event, event.currentTarget) * props.seconds)}
                onPointerLeave={() => setHover(null)}
              >
                <span class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/seek:h-1.5">
                  <span class="absolute inset-y-0 left-0 bg-white/45" style={{ width: share(peek() ?? now(), 0, props.seconds) }} />
                  <span class="absolute inset-y-0 min-w-1 bg-primary" style={{ left: share(props.range.start, 0, props.seconds), width: share(length(), 0, props.seconds) }} />
                </span>
                <span
                  class="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 scale-75 rounded-full bg-white shadow-md transition-transform group-hover/seek:scale-100"
                  style={{ left: share(peek() ?? now(), 0, props.seconds) }}
                />
                <Show when={hover() !== null && peek() === null}>
                  <span
                    class="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-black/85 p-1 shadow-lg ring-1 ring-white/10"
                    style={{ left: `clamp(5.5rem, ${share(hover()!, 0, props.seconds)}, calc(100% - 5.5rem))` }}
                  >
                    <Show when={props.storyboard}>
                      <StoryboardThumb board={props.storyboard} seconds={hover()!} class="w-40 rounded-md" />
                    </Show>
                    <span class="px-1 pb-0.5 text-xs font-medium tabular-nums text-white">{clockOf(hover()!)}</span>
                  </span>
                </Show>
              </div>
              <button type="button" class={overlayButton} aria-label={muted() ? t("Turn sound on") : t("Turn sound off")} aria-pressed={!muted()} onClick={() => setMuted(!muted())}>
                <Icon name={muted() ? "volume-off" : "volume"} class="size-5" />
              </button>
            </div>
          </div>

          <CloseUp
            seconds={props.seconds}
            storyboard={props.storyboard}
            start={props.range.start}
            end={props.range.end}
            now={now()}
            onPeek={setPeek}
            onSeek={seek}
            onChange={(start, end) => props.onChange({ start, end })}
          />

          <div class="flex flex-wrap items-center gap-x-1 gap-y-3">
            <EdgeField edge="start" value={props.range.start} tenths={false} onChange={(start) => place("start", Math.round(Math.max(0, start)))} onPlayhead={startHere} />
            <EdgeField edge="end" value={props.range.end} tenths={false} onChange={(end) => place("end", Math.round(Math.min(props.seconds, end)))} onPlayhead={endHere} />
            <span class={cx("px-1 text-[13px] tabular-nums", valid() ? "text-muted-foreground" : "text-destructive")}>
              {valid() ? lengthOf(length()) : length() > LONGEST_PART ? t("YouTube takes videos up to 12 hours long.") : t("A part needs at least a minute.")}
            </span>
            <div class="ml-auto flex items-center gap-1.5">
              <input
                class={cx(fieldControlBase, "h-7 w-52 rounded-md px-2 text-[13px] max-sm:w-full")}
                value={props.range.label}
                maxlength={100}
                aria-label={t("Name (optional)")}
                placeholder={t("Name (optional)")}
                onInput={(event) => props.onChange({ label: event.currentTarget.value })}
              />
              <Button variant="secondary" onClick={() => props.onCancel()}>
                {t("Cancel")}
              </Button>
              <Button disabled={!valid() || props.busy} onClick={() => props.onSave()}>
                {props.range.id ? t("Save") : t("Add part")}
              </Button>
            </div>
          </div>
        </div>
      </section>

      <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:h-[70vh] max-lg:w-full max-lg:border-t max-lg:border-l-0">
        <ChatReplay vod={props.vod} seconds={props.seconds} start={props.range.start} end={props.range.end} now={now()} onSeek={seek} />
      </aside>
    </div>
  );
}

/** Frames this tall, and the part's edge handles this wide, in pixels: as Clip Studio's Pick a time. */
const FRAME = 56;
const HANDLE = 12;
/** Ruler steps, labelled and between labels, in seconds; the first that leaves room between labels wins. */
const RULER_STEPS: [number, number][] = [
  [10, 2],
  [30, 10],
  [60, 10],
  [120, 30],
  [300, 60],
  [600, 120],
  [900, 300],
  [1800, 300],
  [3600, 600],
  [7200, 1800],
];
const LABEL_GAP = 76;
/** Pixels a press on the part moves before it drags the part instead of looking there. */
const PICK_MOVE = 4;

/**
 * The part close up, as Clip Studio's Pick a time draws a clip: a ruler, the stream's frames around the part,
 * its ends dragged by their handles or the whole part by its middle, and a click anywhere else to look there.
 */
function CloseUp(props: {
  seconds: number;
  storyboard: Storyboard | null | undefined;
  start: number;
  end: number;
  now: number;
  onPeek(at: number | null): void;
  onSeek(at: number): void;
  onChange(start: number, end: number): void;
}) {
  let strip!: HTMLDivElement;
  const [width, setWidth] = createSignal(0);
  const [dragging, setDragging] = createSignal<"start" | "end" | "part" | null>(null);
  const length = () => props.end - props.start;
  /** The part with a quarter of its length either side, or two minutes at least; held still while dragging, or the scale would slide under the pointer. */
  const [held, setHeld] = createSignal<number | null>(null);
  const span = () => held() ?? Math.min(props.seconds, Math.max(120, length() * 1.5));
  const clampFrom = (from: number) => Math.min(Math.max(0, props.seconds - span()), Math.max(0, from));
  const [from, setFrom] = createSignal(clampFrom((props.start + props.end) / 2 - span() / 2));
  const frameAround = (seconds: number) => setFrom(clampFrom(seconds - span() / 2));
  const inView = (seconds: number) => seconds >= from() && seconds <= from() + span();
  // The view follows the playhead when it leaves, and the part when it's moved out of sight; never mid-drag.
  createEffect(
    on([() => props.now, () => props.start, () => props.end, dragging], ([now, start, end, held]) => {
      if (held) return;
      if (!inView(now) && (now < start || now > end)) frameAround(now + span() / 3);
      else if (!inView(start) || !inView(end)) frameAround((start + end) / 2);
    }),
  );

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(strip);
    onCleanup(() => observer.disconnect());
  });

  const share = (seconds: number, start: number, size: number) => `${((seconds - start) / Math.max(1, size)) * 100}%`;
  const secondsAt = (event: PointerEvent) => {
    const box = strip.getBoundingClientRect();
    return from() + Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))) * span();
  };
  const frames = createMemo(() => {
    const wide = (FRAME * 16) / 9;
    const count = Math.max(1, Math.ceil(width() / wide));
    return Array.from({ length: count }, (_, i) => ({ left: i * wide, wide, seconds: from() + (((i + 0.5) * wide) / Math.max(1, width())) * span() }));
  });
  const ruler = createMemo(() => {
    const perSecond = width() / Math.max(1, span());
    const [step, minor] = RULER_STEPS.find(([each]) => each * perSecond >= LABEL_GAP) ?? RULER_STEPS[RULER_STEPS.length - 1]!;
    const ticks: { at: number; major: boolean }[] = [];
    for (let at = Math.ceil(from() / minor) * minor; at <= from() + span(); at += minor) ticks.push({ at, major: at % step === 0 });
    return ticks;
  });

  /** Follows a press until it's let go; the video jumps only then, as asking Twitch on every move would stall it. */
  /** `tap`, when given, is where a press that never moved goes: a click on the part looks there, a drag moves it. */
  const hold = (event: PointerEvent, what: "start" | "end" | "part", move: (at: number) => number, tap?: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    setHeld(span());
    setDragging(what);
    let shown = what === "end" ? props.end : props.start;
    let moved = tap === undefined;
    const onMove = (next: PointerEvent) => {
      if (!moved && Math.abs(next.clientX - event.clientX) < PICK_MOVE) return;
      moved = true;
      shown = move(secondsAt(next));
      props.onPeek(shown);
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      setDragging(null);
      setHeld(null);
      props.onPeek(null);
      props.onSeek(moved ? shown : tap!);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const onEdge = (edge: "start" | "end") => (event: PointerEvent) =>
    hold(event, edge, (at) => {
      const second = Math.round(at);
      if (edge === "start") {
        const start = Math.max(0, Math.min(second, props.end - 60), props.end - LONGEST_PART);
        props.onChange(start, props.end);
        return start;
      }
      const end = Math.min(props.seconds, Math.max(second, props.start + 60), props.start + LONGEST_PART);
      props.onChange(props.start, end);
      return end;
    });

  const onStrip = (event: PointerEvent) => {
    const grabbed = secondsAt(event);
    if (grabbed < props.start || grabbed > props.end) {
      props.onSeek(grabbed);
      return;
    }
    const offset = grabbed - props.start;
    const size = length();
    hold(event, "part", (at) => {
      const start = Math.round(Math.min(props.seconds - size, Math.max(0, at - offset)));
      props.onChange(start, start + size);
      return start;
    }, grabbed);
  };

  return (
    <div class="relative flex flex-col gap-1 select-none">
      <div class="relative h-5 cursor-pointer text-[11px] tabular-nums text-muted-foreground" aria-hidden="true" onPointerDown={(event) => event.button === 0 && props.onSeek(secondsAt(event))}>
        <For each={ruler()}>
          {(tick) => (
            <>
              <span class={cx("absolute bottom-0 w-px", tick.major ? "h-2 bg-muted-foreground/60" : "h-1 bg-(--plane-border-strong)")} style={{ left: share(tick.at, from(), span()) }} />
              <Show when={tick.major && (tick.at - from()) / span() < 0.94}>
                <span class="absolute top-0 pl-1 leading-none" style={{ left: share(tick.at, from(), span()) }}>
                  {clockOf(tick.at)}
                </span>
              </Show>
            </>
          )}
        </For>
      </div>
      <div ref={strip} class="relative cursor-pointer touch-none overflow-hidden rounded-lg" style={{ height: `${FRAME}px` }} onPointerDown={onStrip}>
        <div class="pointer-events-none absolute inset-0 bg-(--plane-layer-1)">
          <Show when={props.storyboard}>
            <Index each={frames()}>
              {(shot) => (
                <span class="absolute inset-y-0" style={{ left: `${shot().left}px`, width: `${shot().wide}px` }}>
                  <StoryboardThumb board={props.storyboard} seconds={shot().seconds} class="size-full rounded-none" />
                </span>
              )}
            </Index>
          </Show>
          {/* Each dim runs under its handle so no frame shows past the part's round corners. */}
          <div class="absolute inset-y-0 left-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${share(props.start, from(), span())} + ${HANDLE}px))` }} />
          <div class="absolute inset-y-0 right-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${share(from() + span() - props.end, 0, span())} + ${HANDLE}px))` }} />
        </div>
        <div class="pointer-events-none absolute inset-0 rounded-lg border border-(--plane-border-subtle)" />
        <div
          class={cx("absolute inset-y-0 rounded-lg border-2 border-primary", dragging() === "part" ? "cursor-grabbing" : "cursor-grab")}
          style={{ left: share(props.start, from(), span()), width: share(length(), 0, span()) }}
        >
          <For each={["start", "end"] as const}>
            {(edge) => (
              <span
                role="slider"
                tabIndex={0}
                aria-label={edge === "start" ? t("Start") : t("End")}
                aria-valuemin={0}
                aria-valuemax={Math.round(props.seconds)}
                aria-valuenow={Math.round(edge === "start" ? props.start : props.end)}
                aria-valuetext={clockOf(edge === "start" ? props.start : props.end)}
                class="group/edge absolute -inset-y-0.5 grid cursor-ew-resize place-items-center bg-primary outline-none focus-ring"
                classList={{ "-left-0.5 rounded-l-lg": edge === "start", "-right-0.5 rounded-r-lg": edge === "end" }}
                style={{ width: `${HANDLE}px` }}
                onPointerDown={onEdge(edge)}
              >
                <span class="h-5 w-0.5 rounded-full bg-primary-foreground/70 group-hover/edge:bg-primary-foreground" />
              </span>
            )}
          </For>
        </div>
      </div>
      <Show when={inView(props.now)}>
        <div class="pointer-events-none absolute top-0 bottom-0 z-10 flex -translate-x-1/2 flex-col items-center" style={{ left: share(props.now, from(), span()) }}>
          <span class="h-3 w-2.5 shrink-0 rounded-t-[2px] bg-foreground [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
          <span class="-mt-0.5 w-0.5 flex-1 bg-foreground" />
        </div>
      </Show>
    </div>
  );
}

type Shown = ReplayMessage & { at: number };

/** The stream's chat as it went, up to where the video is: read from Twitch page by page, a little ahead of the video. */
function ChatReplay(props: { vod: string; seconds: number; start: number; end: number; now: number; onSeek(at: number): void }) {
  let list!: HTMLDivElement;
  const [messages, setMessages] = createSignal<Shown[]>([]);
  const [reading, setReading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [stuck, setStuck] = createSignal(true);
  // Chat read so far covers [from, to) in seconds it was typed. A jump outside it starts again there.
  let from = -1;
  let to = -1;
  let run = 0;
  let abort: AbortController | null = null;
  let seen = new Set<string>();
  let retryAt = 0;

  const restart = (at: number) => {
    run += 1;
    abort?.abort();
    seen = new Set();
    from = to = Math.max(0, Math.floor(at - CHAT_BEHIND));
    retryAt = 0;
    setMessages([]);
    setFailed(false);
    setReading(false);
  };

  const readOn = async () => {
    if (reading() || Date.now() < retryAt) return;
    const mine = run;
    const signal = (abort = new AbortController()).signal;
    setReading(true);
    try {
      while (mine === run && to < Math.min(props.seconds, props.now + CHAT_DELAY + CHAT_AHEAD)) {
        const page = await chatPageAt(props.vod, to, signal);
        if (mine !== run) return;
        const fresh = page.filter((message) => message.t >= from && !seen.has(message.id));
        for (const message of fresh) seen.add(message.id);
        const times = chatTimes(fresh);
        if (fresh.length) setMessages((kept) => [...kept, ...fresh.map((message, index) => ({ ...message, at: times[index]! }))].slice(-CHAT_KEPT));
        to = nextChatAt(page, to);
      }
      if (mine === run) setFailed(false);
    } catch {
      if (mine === run && !signal.aborted) {
        setFailed(true);
        retryAt = Date.now() + 3000;
      }
    } finally {
      if (mine === run) setReading(false);
    }
  };

  createEffect(
    on(
      () => props.now,
      (now) => {
        const typed = now + CHAT_DELAY;
        if (from < 0 || typed < from || typed > to + 60) restart(now);
        void readOn();
      },
    ),
  );
  onCleanup(() => {
    run += 1;
    abort?.abort();
  });

  const shown = createMemo(() => {
    const all = messages();
    let last = all.length;
    while (last > 0 && all[last - 1]!.at > props.now) last -= 1;
    return all.slice(Math.max(0, last - CHAT_SHOWN), last);
  });
  /** Still reading up to where the video is. */
  const behind = () => reading() && to < props.now + CHAT_DELAY;

  createEffect(on(shown, () => stuck() && queueMicrotask(() => list && (list.scrollTop = list.scrollHeight))));

  return (
    <>
      <div class="border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
        <p class="text-[18px] leading-6 font-medium text-foreground">{t("Chat")}</p>
        <p class="mt-0.5 text-[13px] text-muted-foreground">{t("As it went, up to where the video is.")}</p>
      </div>
      <div
        ref={list}
        class={cx("min-h-0 flex-1 overflow-y-auto px-4 py-3", stuck() && "[mask-image:linear-gradient(to_bottom,rgb(0_0_0/0.35),#000_50%)]")}
        onScroll={() => setStuck(list.scrollHeight - list.scrollTop - list.clientHeight < 24)}
      >
        <Show
          when={shown().length}
          fallback={
            <p class="px-2 py-6 text-center text-[13px] text-muted-foreground">
              {failed() ? t("The chat couldn't be read. Try again in a moment.") : behind() ? t("Reading the chat…") : t("Chat shows here as the video plays.")}
            </p>
          }
        >
          <ul class="flex flex-col">
            <For each={shown()}>
              {(message) => (
                <li class={cx("flex gap-2.5 rounded-md px-2 py-1 text-[13px] leading-5", (message.at < props.start || message.at > props.end) && "opacity-45")}>
                  <button type="button" class="shrink-0 self-start pt-px font-mono text-[12px] text-muted-foreground tabular-nums outline-none hover:text-foreground focus-ring" onClick={() => props.onSeek(message.at)}>
                    {clockOf(Math.max(0, message.at))}
                  </button>
                  <span class="min-w-0 flex-1 break-words text-foreground">
                    <Show when={message.name}>
                      <span class="font-semibold" style={{ color: nameColor(message.color) }}>
                        {message.name}
                      </span>
                      <span class="text-muted-foreground">: </span>
                    </Show>
                    <Said message={message} />
                  </span>
                </li>
              )}
            </For>
          </ul>
          <Show when={behind()}>
            <p class="px-2 py-2 text-[13px] text-muted-foreground">{t("Reading the chat…")}</p>
          </Show>
        </Show>
      </div>
    </>
  );
}
