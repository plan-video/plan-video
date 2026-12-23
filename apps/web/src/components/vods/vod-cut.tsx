/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Index, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import MaximizeIcon from "lucide-solid/icons/maximize";
import MinimizeIcon from "lucide-solid/icons/minimize";
import RotateCcwIcon from "lucide-solid/icons/rotate-ccw";
import RotateCwIcon from "lucide-solid/icons/rotate-cw";

import { StoryboardThumb } from "@/components/clips/clip-list";
import { Said } from "@/components/clips/stream-chat-picker";
import { EdgeField } from "@/components/clips/trim-bar";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SliderRow } from "@/components/ui/slider-row";
import { fieldControlBase } from "@/components/publish/controls";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { CHAT_DELAY, chatTimes, nameColor } from "@/lib/stream-chat";
import type { Storyboard } from "@/lib/stream-clips";
import { chatPageAt, nextChatAt, type ReplayMessage } from "@/lib/vod-chat";
import { CHAT_BACKDROPS, CHAT_SIZES, badgeUrlsOf, chatBox, chatFont, chatPlaceAt, chatShown, drawChat, emoteUrl, layOut, type ChatLook, type LaidOut, type VideoMessage } from "@/lib/vod-chat-draw";
import { LONGEST_PART, clockOf, edgeWords, endOn, findWords, lengthOf, nudgeEdge, playlistOf, playsStreams, startOn, wordsIn, type HeardWord, type SaidAt } from "@/lib/vod-studio";

import { LiveLine } from "./vod-parts";

export type CutRange = { id: string | null; start: number; end: number; label: string; chat: boolean };

/** The player's loudness, kept from video to video. */
const [volume, setVolume] = createSignal(1);
const [muted, setMuted] = createSignal(false);
const silent = () => muted() || volume() === 0;
const flipSound = () => {
  const on = silent();
  if (on && volume() === 0) setVolume(1);
  setMuted(!on);
};

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** Seconds the skip buttons, and J and L, jump. */
const SKIP = 10;

/** The newest messages the chat pane shows. */
const CHAT_SHOWN = 200;
/** Seconds of chat read ahead of the video, and before where it jumped to. */
const CHAT_AHEAD = 30;
const CHAT_BEHIND = 20;
/** The most messages kept read; a long play-through drops the oldest. */
const CHAT_KEPT = 1500;

const CHAT_CHOICES = [
  { value: "off" as const, label: msg("Off") },
  { value: "on" as const, label: msg("On") },
];
const SIZE_CHOICES = CHAT_SIZES.map((value) => ({ value, label: { small: msg("Small"), medium: msg("Medium"), large: msg("Large") }[value] }));
const BACKDROP_CHOICES = CHAT_BACKDROPS.map((value) => ({ value, label: { twitch: msg("Dark"), dim: msg("See-through"), none: msg("None") }[value] }));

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
  /** How chat looks on this channel's videos, and saving a change to it. */
  look: ChatLook;
  onLook(look: ChatLook): void;
  busy: boolean;
  onChange(next: Partial<CutRange>): void;
  onCancel(): void;
  onSave(): void;
  /** Saves it as a part and opens it in New post; left out once the part is on its way or sent. */
  onPublish?(): void;
  /** The heard stream (vod_streams) whose words a part can start and end on; null until it's heard. */
  heard: string | null;
  /** How far it's heard: a live stream goes on past it. */
  heardTo: number;
  /** While the stream is still live: reads how far it has got, which plays it afresh up to there. */
  onLatest?(): Promise<void>;
}) {
  let video: HTMLVideoElement | undefined;
  /** The chat's look while it's being dragged, saved once it's let go. */
  const [placing, setPlacing] = createSignal<ChatLook | null>(null);
  const plays = playsStreams();
  const [playlist] = createResource(
    () => plays && { vod: props.vod, live: props.onLatest ? props.seconds : null },
    ({ vod }) => playlistOf(vod),
  );
  // Read only once ready: a pending read suspends the whole app (the page blinks), a failed one throws.
  const url = () => (playlist.state === "ready" ? playlist() : undefined);
  const [badges] = createResource(() => props.vod, (vod) => badgeUrlsOf(vod).catch(() => new Map<string, string>()));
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
  const [chat, setChat] = createSignal<Shown[]>([]);
  const [hover, setHover] = createSignal<number | null>(null);
  const [speed, setSpeed] = createSignal(1);
  const [speedMenu, setSpeedMenu] = createSignal(false);
  const [chatSettings, setChatSettings] = createSignal(false);
  const tune = () => {
    // Read before the check: the effect first runs with no video yet, and has to follow both all the same.
    const [rate, loudness] = [speed(), volume()];
    if (!video) return;
    video.playbackRate = rate;
    video.volume = loudness;
  };
  createEffect(tune);
  const nudgeSpeed = (step: number) => setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed()) + step))]!);
  const speedText = (rate: number) => `${rate.toLocaleString(intlLocale())}×`;

  let player: HTMLDivElement | undefined;
  const canFill = typeof document !== "undefined" && document.fullscreenEnabled;
  const [filling, setFilling] = createSignal(false);
  const fill = () => (document.fullscreenElement ? void document.exitFullscreen() : void player?.requestFullscreen().catch(() => {}));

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
      else if (event.key === "j" || event.key === "J") seek(now() - SKIP);
      else if (event.key === "l" || event.key === "L") seek(now() + SKIP);
      else if (event.key === "k" || event.key === "K") toggle();
      else if (event.key === "m" || event.key === "M") flipSound();
      else if ((event.key === "f" || event.key === "F") && canFill) fill();
      else if (event.key === "<") nudgeSpeed(-1);
      else if (event.key === ">") nudgeSpeed(1);
      else if (event.key === "[") startHere();
      else if (event.key === "]") endHere();
      else return;
      event.preventDefault();
    };
    const filled = () => setFilling(!!player && document.fullscreenElement === player);
    window.addEventListener("keydown", keys);
    document.addEventListener("fullscreenchange", filled);
    onCleanup(() => {
      window.removeEventListener("keydown", keys);
      document.removeEventListener("fullscreenchange", filled);
    });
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
    const move = (next: PointerEvent) => setPeek(pointerShare(next, bar) * props.seconds);
    follow(event, move, () => {
      const to = peek();
      setPeek(null);
      if (to !== null) seek(to);
    });
    move(event);
  };

  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
        <div class="flex w-full flex-col gap-4 px-8 pt-6 pb-10 max-lg:px-4 max-lg:pt-4 lg:min-h-0 lg:flex-1">
          <Show when={props.onLatest}>{(latest) => <LiveLine says={t("{length} so far", { length: lengthOf(props.seconds) })} onLatest={latest()} />}</Show>
          {/* 16:9 across the page, shrinking to fit the window's height so the timeline under it stays in view. */}
          <div class="flex justify-center lg:aspect-video lg:min-h-64 lg:[container-type:size]">
            <div ref={player} class="group/player relative aspect-video w-full overflow-hidden rounded-xl bg-black lg:w-[min(100cqw,calc(100cqh*16/9))] [&:fullscreen]:rounded-none">
              <Show
                when={plays}
                fallback={
                  <>
                    <StoryboardThumb board={props.storyboard} seconds={peek() ?? now()} still={props.thumb ?? undefined} class="absolute inset-0 size-full rounded-none" />
                    <p class="absolute inset-x-0 top-0 bg-black/60 px-4 py-2.5 text-center text-[13px] text-white">{t("Playing a stream here needs Chrome or Safari.")}</p>
                  </>
                }
              >
                <Show when={url()}>
                  {(src) => (
                    <video
                      ref={video}
                      src={src()}
                      playsinline
                      preload="metadata"
                      muted={silent()}
                      class="absolute inset-0 size-full"
                      onLoadedMetadata={() => {
                        if (!video) return;
                        video.currentTime = now();
                        tune();
                      }}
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
                <Show when={url() && !playing() && peek() === null}>
                  <span class="pointer-events-none absolute inset-0 grid place-items-center">
                    <span class="grid size-14 place-items-center rounded-full bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-md">
                      <svg viewBox="0 0 24 24" class="size-6 translate-x-px" fill="currentColor" aria-hidden="true">
                        <path d="M7.9 5.6v12.8a1.1 1.1 0 0 0 1.66.95l10.3-6.4a1.1 1.1 0 0 0 0-1.9l-10.3-6.4A1.1 1.1 0 0 0 7.9 5.6Z" />
                      </svg>
                    </span>
                  </span>
                </Show>
              </Show>
              <Show when={props.range.chat}>
                <div class={cx("pointer-events-none absolute inset-0", peek() !== null && "invisible")}>
                  <ChatLayer
                    badges={badges.state === "ready" ? badges() : undefined}
                    messages={chat()}
                    now={now()}
                    look={placing() ?? props.look}
                    onPlace={setPlacing}
                    onPlaced={(look) => {
                      props.onLook(look);
                      setPlacing(null);
                    }}
                  />
                </div>
              </Show>

              <div
                class={cx(
                  "pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-linear-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-12 pb-2 text-white transition-opacity duration-200",
                  placing() ? "invisible opacity-0" : playing() && !speedMenu() ? "opacity-0 group-hover/player:opacity-100 focus-within:opacity-100" : "opacity-100",
                )}
              >
                <button type="button" class={overlayButton} aria-label={playing() ? t("Pause") : t("Play")} disabled={!url()} onClick={toggle}>
                  <Icon name={playing() ? "pause" : "play"} class={cx("size-4", !playing() && "translate-x-px")} />
                </button>
                <button type="button" class={overlayButton} aria-label={t("Back {n} seconds", { n: SKIP })} title={t("Back {n} seconds", { n: SKIP }) + " (J)"} disabled={!url()} onClick={() => seek(now() - SKIP)}>
                  <RotateCcwIcon class="size-4" stroke-width={2.25} />
                </button>
                <button type="button" class={overlayButton} aria-label={t("Forward {n} seconds", { n: SKIP })} title={t("Forward {n} seconds", { n: SKIP }) + " (L)"} disabled={!url()} onClick={() => seek(now() + SKIP)}>
                  <RotateCwIcon class="size-4" stroke-width={2.25} />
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
                <DropdownMenu open={speedMenu()} onOpenChange={setSpeedMenu} placement="top-end" gutter={8}>
                  <DropdownMenuTrigger class={cx(overlayButton, "w-auto min-w-8 px-1.5 text-[13px] font-medium tabular-nums")} aria-label={t("Speed")} title={t("Speed")}>
                    {speedText(speed())}
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal mount={filling() ? player : undefined}>
                    <DropdownMenuContent class="min-w-28">
                      <DropdownMenuRadioGroup value={String(speed())} onChange={(rate) => setSpeed(Number(rate))}>
                        <For each={SPEEDS}>{(rate) => <DropdownMenuRadioItem value={String(rate)} class="tabular-nums">{rate === 1 ? t("Normal") : speedText(rate)}</DropdownMenuRadioItem>}</For>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
                <span class="group/sound pointer-events-auto flex items-center">
                  <button type="button" class={overlayButton} aria-label={silent() ? t("Turn sound on") : t("Turn sound off")} title={(silent() ? t("Turn sound on") : t("Turn sound off")) + " (M)"} aria-pressed={!silent()} onClick={flipSound}>
                    <Icon name={silent() ? "volume-off" : "volume"} class="size-5" />
                  </button>
                  <div class="w-0 overflow-hidden transition-[width] duration-150 group-focus-within/sound:w-20 group-hover/sound:w-20 pointer-coarse:hidden">
                    <div class="w-20 pr-2 pl-1 [--foreground:white]">
                      <SliderRow
                        label={t("Volume")}
                        hideLabel
                        value={muted() ? 0 : volume()}
                        min={0}
                        max={1}
                        step={0.01}
                        trackClass="bg-white/25"
                        onChange={(value) => {
                          setVolume(value);
                          setMuted(false);
                        }}
                      />
                    </div>
                  </div>
                </span>
                <Show when={canFill}>
                  <button type="button" class={overlayButton} aria-label={filling() ? t("Leave full screen") : t("Full screen")} title={(filling() ? t("Leave full screen") : t("Full screen")) + " (F)"} onClick={fill}>
                    {filling() ? <MinimizeIcon class="size-4" stroke-width={2.25} /> : <MaximizeIcon class="size-4" stroke-width={2.25} />}
                  </button>
                </Show>
              </div>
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

          <Show when={props.heard}>{(stream) => <FindWords stream={stream()} onSeek={(at) => seek(at - 1)} onStart={(at) => place("start", at)} onEnd={(at) => place("end", Math.min(props.seconds, at))} />}</Show>

          <div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
            <EdgeCard edge="start" stream={props.range.start < props.heardTo ? props.heard : null} at={props.range.start} onPlace={(at) => place("start", Math.max(0, at))}>
              <EdgeField edge="start" value={props.range.start} tenths={false} onChange={(start) => place("start", Math.round(Math.max(0, start)))} onPlayhead={startHere} />
            </EdgeCard>
            <EdgeCard edge="end" stream={props.range.end <= props.heardTo ? props.heard : null} at={props.range.end} onPlace={(at) => place("end", Math.min(props.seconds, at))}>
              <EdgeField edge="end" value={props.range.end} tenths={false} onChange={(end) => place("end", Math.round(Math.min(props.seconds, end)))} onPlayhead={endHere} />
            </EdgeCard>
          </div>

          <div class="flex flex-wrap items-center gap-x-1 gap-y-3">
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
              <Button variant={props.onPublish ? "secondary" : undefined} disabled={!valid() || props.busy} onClick={() => props.onSave()}>
                {props.range.id ? t("Save") : props.onPublish ? t("Add to videos") : t("Add part")}
              </Button>
              <Show when={props.onPublish}>
                {(publish) => (
                  <Button disabled={!valid() || props.busy} onClick={() => publish()()}>
                    {t("Publish")}
                  </Button>
                )}
              </Show>
            </div>
          </div>
        </div>
      </section>

      <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:h-[70vh] max-lg:w-full max-lg:border-t max-lg:border-l-0">
        <ChatReplay vod={props.vod} seconds={props.seconds} start={props.range.start} end={props.range.end} now={now()} onSeek={seek} onMessages={setChat}>
          <div class="flex flex-col gap-1.5 border-b border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">
            <div class="flex items-center justify-between gap-3">
              <p class="text-sm font-medium text-foreground">{t("Chat on the video")}</p>
              <PageToggle label={t("Chat on the video")} options={CHAT_CHOICES} value={props.range.chat ? "on" : "off"} onChange={(value) => props.onChange({ chat: value === "on" })} />
            </div>
            <Show when={props.range.chat}>
              <Show when={chatSettings()}>
                <ChatLookFields look={props.look} onLook={props.onLook} />
              </Show>
              <Button variant="link" class="-mb-1 mt-1 gap-1 self-center text-[13px]" aria-expanded={chatSettings()} onClick={() => setChatSettings(!chatSettings())}>
                {t("Settings")}
                <Icon name="chevron-down" class={cx("size-3.5 transition-transform", chatSettings() && "rotate-180")} />
              </Button>
            </Show>
          </div>
        </ChatReplay>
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
/** Pixels from the part's start or end within which the dragged playhead sits on it. */
const SNAP = 8;

/**
 * Follows a press until its button is let go, however that's heard: a pointerup that never reaches the element
 * (capture dropped, released over another window, focus lost) would otherwise leave the drag on the cursor.
 */
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Typing words finds where they're said in the stream; each place plays, or starts or ends the part. */
function FindWords(props: { stream: string; onSeek(at: number): void; onStart(at: number): void; onEnd(at: number): void }) {
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<{ matches: SaidAt[]; more: boolean } | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  const wanted = () => text().replace(/\s+/g, " ").trim();
  createEffect(
    on(wanted, (asked) => {
      if (asked.length < 2) {
        setFound(null);
        setFailed(null);
        return;
      }
      const timer = setTimeout(() => {
        findWords(props.stream, asked).then(
          (result) => wanted() === asked && (setFound(result), setFailed(null)),
          (error) => wanted() === asked && setFailed(errorText(error)),
        );
      }, 300);
      onCleanup(() => clearTimeout(timer));
    }),
  );

  return (
    <div class="flex flex-col gap-1.5">
      <label class={cx(fieldControlBase, "flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px]")}>
        <Icon name="search" class="size-4 shrink-0 text-muted-foreground" />
        <input
          class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          value={text()}
          maxlength={200}
          spellcheck={false}
          autocomplete="off"
          placeholder={t("Find words in this stream")}
          aria-label={t("Find words in this stream")}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => event.key === "Escape" && setText("")}
        />
      </label>
      <Show when={failed()}>{(said) => <p class="px-1 text-[13px] text-destructive">{said()}</p>}</Show>
      <Show when={!failed() && wanted().length >= 2 && found()}>
        {(result) => (
          <Show when={result().matches.length} fallback={<p class="px-1 text-[13px] text-muted-foreground">{t("Nobody says that in this stream.")}</p>}>
            <div class="flex max-h-52 flex-col overflow-y-auto rounded-lg bg-(--plane-layer-1) p-1">
              <For each={result().matches}>
                {(match) => (
                  <div class="flex items-center gap-1.5 rounded-md py-0.5 pr-0.5 pl-1 hover:bg-accent max-sm:flex-wrap max-sm:pb-1.5">
                    <button type="button" class="flex min-w-0 flex-1 items-baseline gap-2.5 rounded py-1 pl-1 text-left text-[13px] outline-none focus-ring max-sm:basis-full" title={t("Play from here")} onClick={() => props.onSeek(match.start)}>
                      <span class="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">{clockOf(match.start)}</span>
                      <span class="min-w-0 truncate">
                        <Show when={match.before}>
                          <span class="text-muted-foreground">{match.before} </span>
                        </Show>
                        <span class="rounded-sm bg-primary/15 px-0.5 text-foreground">{match.said}</span>
                        <Show when={match.after}>
                          <span class="text-muted-foreground"> {match.after}</span>
                        </Show>
                      </span>
                    </button>
                    <Button variant="secondary" onClick={() => props.onStart(startOn(match))}>
                      {t("Start here")}
                    </Button>
                    <Button variant="secondary" onClick={() => props.onEnd(endOn(match))}>
                      {t("End here")}
                    </Button>
                  </div>
                )}
              </For>
              <Show when={result().more}>
                <p class="px-2 py-1.5 text-xs text-muted-foreground">{t("Showing the first {count}. Add a word to narrow it down.", { count: result().matches.length })}</p>
              </Show>
            </div>
          </Show>
        )}
      </Show>
    </div>
  );
}

/** Seconds of words read at a time around a part's start or end, starting a step before it. */
const WORDS_STEP = 30;

/** The words around `at` in a heard stream, read again once `at` moves a step away; null while they're read. */
function wordsNear(stream: () => string | null, at: () => number) {
  const key = createMemo(() => (stream() ? `${stream()}|${Math.floor(at() / WORDS_STEP)}` : null));
  const [loaded, setLoaded] = createSignal<{ key: string; words: HeardWord[] } | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  createEffect(
    on(key, (now) => {
      if (!now) return;
      const [id, step] = [now.split("|")[0]!, Number(now.split("|")[1])];
      // A drag moves the edge through many steps: read only where it settles.
      const timer = setTimeout(() => {
        wordsIn(id, (step - 1) * WORDS_STEP, (step + 2) * WORDS_STEP).then(
          (words) => key() === now && (setLoaded({ key: now, words }), setFailed(null)),
          (error) => key() === now && setFailed(errorText(error)),
        );
      }, loaded() ? 250 : 0);
      onCleanup(() => clearTimeout(timer));
    }),
  );
  return { words: () => (loaded()?.key === key() ? loaded()!.words : null), failed };
}

/** A part's start or end, with the words it falls on: arrows move it a word at a time, and any word shown moves it there. */
function EdgeCard(props: { edge: "start" | "end"; stream: string | null; at: number; onPlace(at: number): void; children: JSX.Element }) {
  const near = wordsNear(
    () => props.stream,
    () => props.at,
  );
  const shown = createMemo(() => {
    const words = near.words();
    return words ? edgeWords(words, props.edge, props.at) : null;
  });
  const stepTo = (by: 1 | -1) => {
    const words = near.words();
    return words ? nudgeEdge(words, props.edge, props.at, by) : null;
  };
  const onto = (word: HeardWord) => props.onPlace(props.edge === "start" ? startOn(word) : endOn(word));
  const earlier = () => (props.edge === "start" ? t("Start a word earlier") : t("End a word earlier"));
  const later = () => (props.edge === "start" ? t("Start a word later") : t("End a word later"));

  const word = (heard: HeardWord, kind: "muted" | "plain" | "edge") => (
    <>
      <button
        type="button"
        title={clockOf(heard.start)}
        class={cx(
          "rounded-sm outline-none focus-ring hover:bg-accent hover:text-foreground",
          kind === "muted" && "text-muted-foreground",
          kind === "edge" && cx("bg-primary/15 px-0.5 text-foreground", props.edge === "start" ? "border-l-2 border-primary" : "border-r-2 border-primary"),
        )}
        onClick={() => onto(heard)}
      >
        {heard.text}
      </button>{" "}
    </>
  );

  return (
    <div class="flex min-w-0 flex-col gap-1 rounded-lg bg-(--plane-layer-1) p-1.5">
      <div class="flex items-center justify-between gap-1">
        {props.children}
        <Show when={props.stream}>
          <div class="flex items-center">
            <Button variant="ghost" size="icon" aria-label={earlier()} title={earlier()} disabled={stepTo(-1) === null} onClick={() => props.onPlace(stepTo(-1)!)}>
              <Icon name="chevron-left" class="size-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={later()} title={later()} disabled={stepTo(1) === null} onClick={() => props.onPlace(stepTo(1)!)}>
              <Icon name="chevron-right" class="size-4" />
            </Button>
          </div>
        </Show>
      </div>
      <p class="line-clamp-2 min-h-10 px-1.5 pb-0.5 text-[13px] leading-5">
        <Show when={props.stream} fallback={<span class="text-muted-foreground">{t("Its words show here once the stream is heard.")}</span>}>
          <Show when={!near.failed()} fallback={<span class="text-muted-foreground">{near.failed()}</span>}>
            <Show when={shown()}>
              {(found) => (
                <Show when={found().edge} fallback={<span class="text-muted-foreground">{t("Nobody talks here.")}</span>}>
                  {(edge) => (
                    <>
                      <For each={found().before}>{(heard) => word(heard, props.edge === "start" ? "muted" : "plain")}</For>
                      {word(edge(), "edge")}
                      <For each={found().after}>{(heard) => word(heard, props.edge === "end" ? "muted" : "plain")}</For>
                    </>
                  )}
                </Show>
              )}
            </Show>
          </Show>
        </Show>
      </p>
    </div>
  );
}

function follow(event: PointerEvent, move: (next: PointerEvent) => void, end: () => void) {
  const target = event.currentTarget as HTMLElement;
  try {
    target.setPointerCapture(event.pointerId);
  } catch {
    // Already let go: the first move without the button ends it.
  }
  let done = false;
  const onMove = (next: PointerEvent) => (next.buttons & 1 ? move(next) : finish());
  const finish = () => {
    if (done) return;
    done = true;
    target.removeEventListener("pointermove", onMove);
    for (const type of ENDS) target.removeEventListener(type, finish);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("blur", finish);
    end();
  };
  target.addEventListener("pointermove", onMove);
  for (const type of ENDS) target.addEventListener(type, finish);
  window.addEventListener("pointerup", finish);
  window.addEventListener("blur", finish);
}
const ENDS = ["pointerup", "pointercancel", "lostpointercapture"] as const;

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
  const [dragging, setDragging] = createSignal<"start" | "end" | "part" | "playhead" | null>(null);
  const [scrubbed, setScrubbed] = createSignal<number | null>(null);
  const length = () => props.end - props.start;
  /** The part with a quarter of its length either side, or two minutes at least; held still while dragging, or the scale would slide under the pointer. */
  const [held, setHeld] = createSignal<number | null>(null);
  const span = () => held() ?? Math.min(props.seconds, Math.max(120, length() * 1.5));
  const clampFrom = (from: number) => Math.min(Math.max(0, props.seconds - span()), Math.max(0, from));
  const [from, setFrom] = createSignal(clampFrom((props.start + props.end) / 2 - span() / 2));
  const frameAround = (seconds: number) => setFrom(clampFrom(seconds - span() / 2));
  const inView = (seconds: number) => seconds >= from() && seconds <= from() + span();
  // The view follows the playhead when it leaves, and the part when the part moves out of sight; never mid-drag.
  // Only a moved part brings the view back to it, or a playhead far from the part would swap views every frame.
  createEffect(
    on([() => props.now, dragging], ([now, held]) => {
      if (held || inView(now)) return;
      frameAround(now >= props.start && now <= props.end ? (props.start + props.end) / 2 : now + span() / 3);
    }),
  );
  createEffect(
    on([() => props.start, () => props.end], ([start, end]) => {
      if (!dragging() && (!inView(start) || !inView(end))) frameAround((start + end) / 2);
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
    follow(event, onMove, () => {
      setDragging(null);
      setHeld(null);
      props.onPeek(null);
      props.onSeek(moved ? shown : tap!);
    });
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

  /** Drags the playhead; like the ends, the video only jumps once it's let go. */
  const scrub = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setHeld(span());
    setDragging("playhead");
    const look = (next: PointerEvent) => {
      const free = Math.max(0, Math.min(props.seconds, secondsAt(next)));
      const reach = (SNAP / Math.max(1, width())) * span();
      const at = [props.start, props.end].find((edge) => Math.abs(free - edge) <= reach) ?? free;
      setScrubbed(at);
      props.onPeek(at);
      return at;
    };
    let at = look(event);
    follow(event, (next) => void (at = look(next)), () => {
      setDragging(null);
      setHeld(null);
      setScrubbed(null);
      props.onPeek(null);
      props.onSeek(at);
    });
  };
  const playhead = () => scrubbed() ?? props.now;

  const onStrip = (event: PointerEvent) => {
    const grabbed = secondsAt(event);
    if (grabbed < props.start || grabbed > props.end) return scrub(event);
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
      <div class="relative h-5 cursor-ew-resize touch-none text-[11px] tabular-nums text-muted-foreground" aria-hidden="true" onPointerDown={scrub}>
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
      <Show when={inView(playhead())}>
        <div class="pointer-events-none absolute top-0 bottom-0 z-10 flex -translate-x-1/2 flex-col items-center" style={{ left: share(playhead(), from(), span()) }}>
          <span class="pointer-events-auto -m-1.5 flex shrink-0 cursor-ew-resize touch-none p-1.5" aria-hidden="true" onPointerDown={scrub}>
            <span class="h-3 w-2.5 rounded-t-[2px] bg-foreground [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
          </span>
          <span class="-mt-0.5 w-0.5 flex-1 bg-foreground" />
        </div>
      </Show>
    </div>
  );
}

type Shown = ReplayMessage & { at: number };

/** The stream's chat as it went, up to where the video is: read from Twitch page by page, a little ahead of the video. */
function ChatReplay(props: { vod: string; seconds: number; start: number; end: number; now: number; onSeek(at: number): void; onMessages(messages: Shown[]): void; children: JSX.Element }) {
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
  createEffect(() => props.onMessages(messages()));

  const shown = createMemo(() => {
    const all = messages();
    let last = all.length;
    while (last > 0 && all[last - 1]!.at > props.now) last -= 1;
    return all.slice(Math.max(0, last - CHAT_SHOWN), last);
  });
  /** Still reading up to where the video is. */
  const behind = () => reading() && to < props.now + CHAT_DELAY;

  /** How far the chat has filled the pane's lower half, 0 to 1: the fade at the top grows with it. */
  const [full, setFull] = createSignal(0);
  const measure = () => list && setFull(Math.min(1, Math.max(0, (list.scrollHeight / Math.max(1, list.clientHeight) - 0.5) * 2)));
  createEffect(
    on(shown, () =>
      queueMicrotask(() => {
        if (!list) return;
        if (stuck()) list.scrollTop = list.scrollHeight;
        measure();
      }),
    ),
  );
  onMount(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });

  return (
    <>
      <div class="border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
        <p class="text-[18px] leading-6 font-medium text-foreground">{t("Chat")}</p>
      </div>
      {props.children}
      <div
        ref={list}
        class="min-h-0 flex-1 overflow-y-auto px-4 py-3"
        style={stuck() && full() > 0 ? { "mask-image": `linear-gradient(to bottom, rgb(0 0 0 / ${1 - 0.4 * full()}), #000 50%)` } : undefined}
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
                      <span class="font-semibold" style={{ color: nameColor(message.color, 85) }}>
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

/** How chat looks on the video, for every video with chat on this channel. */
function ChatLookFields(props: { look: ChatLook; onLook(look: ChatLook): void }) {
  const set = (patch: Partial<ChatLook>) => props.onLook({ ...props.look, ...patch });
  const row = "flex items-center justify-between gap-3 text-[13px] text-(--plane-text-secondary)";
  return (
    <div class="mt-2 flex flex-col gap-2.5">
      <div class={row}>
        <span>{t("Badges")}</span>
        <PageToggle label={t("Badges")} options={CHAT_CHOICES} value={props.look.badges ? "on" : "off"} onChange={(value) => set({ badges: value === "on" })} />
      </div>
      <div class={row}>
        <span>{t("Size")}</span>
        <PageToggle label={t("Size")} options={SIZE_CHOICES} value={props.look.size} onChange={(size) => set({ size })} />
      </div>
      <div class={row}>
        <span>{t("Background")}</span>
        <PageToggle label={t("Background")} options={BACKDROP_CHOICES} value={props.look.background} onChange={(background) => set({ background })} />
      </div>
      <div class={row}>
        <span>{t("Fade")}</span>
        <PageToggle label={t("Fade")} options={CHAT_CHOICES} value={props.look.fade ? "on" : "off"} onChange={(value) => set({ fade: value === "on" })} />
      </div>
      <div class={row}>
        <span>{t("Position")}</span>
        <span class="text-xs text-muted-foreground">{t("Drag it on the video")}</span>
      </div>
    </div>
  );
}

/** Pictures by address, loaded once; `loaded` changes as each arrives, so what draws them can draw again. */
const pictures = new Map<string, HTMLImageElement | null>();
const [loadedPictures, setLoadedPictures] = createSignal(0);
function pictureAt(url: string | undefined): HTMLImageElement | null {
  if (!url) return null;
  if (!pictures.has(url)) {
    pictures.set(url, null);
    const image = new Image();
    image.onload = () => {
      pictures.set(url, image);
      setLoadedPictures((n) => n + 1);
    };
    image.src = url;
  }
  return pictures.get(url) ?? null;
}

/** The chat over the player, drawn by the code services/clips draws it into the video with. */
function ChatLayer(props: { badges: Map<string, string> | undefined; messages: Shown[]; now: number; look: ChatLook; onPlace(look: ChatLook): void; onPlaced(look: ChatLook): void }) {
  let canvas!: HTMLCanvasElement;
  const [dragging, setDragging] = createSignal(false);
  const [width, setWidth] = createSignal(0);
  const [fonts] = createResource(() => Promise.all([document.fonts.load(chatFont(400)), document.fonts.load(chatFont(700))]).catch(() => []));
  const sources = {
    hasBadge: (id: string) => props.badges?.has(id) ?? false,
    badge: (id: string) => pictureAt(props.badges?.get(id)),
    emote: (id: string) => pictureAt(emoteUrl(id)),
  };
  // Laid out once each, again when what changes their room (badges, the fonts) does.
  const laidOut = createMemo(() => {
    void [props.look.badges, props.badges, fonts.state];
    return new WeakMap<VideoMessage, LaidOut>();
  });
  const box = () => chatBox(props.look);

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(canvas.parentElement!.parentElement!);
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    void loadedPictures();
    const ctx = canvas.getContext("2d");
    if (!ctx || !width()) return;
    const cache = laidOut();
    const lay = (message: Shown) => {
      let laid = cache.get(message.video);
      if (!laid) cache.set(message.video, (laid = layOut(ctx, message.video, props.look, sources)));
      return laid;
    };
    const shown = chatShown(props.messages, props.now, lay);
    const unit = (width() / 1920) * (window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(box().width * unit));
    canvas.height = Math.max(1, Math.round(box().height * unit));
    drawChat(ctx, shown, props.look, sources, unit);
  });

  // Near the middle and the edges it settles there, so it lines up without fiddling.
  const settle = (at: number) => [0, 0.5, 1].find((mark) => Math.abs(at - mark) < 0.03) ?? at;
  const drag = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = event.currentTarget.parentElement!.getBoundingClientRect();
    const from = box();
    const [startX, startY] = [event.clientX, event.clientY];
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    const before = props.look;
    let look = before;
    const move = (moved: PointerEvent) => {
      const at = chatPlaceAt(before.size, from.x + ((moved.clientX - startX) * 1920) / frame.width, from.y + ((moved.clientY - startY) * 1080) / frame.height);
      look = { ...before, x: settle(at.x), y: settle(at.y) };
      props.onPlace(look);
    };
    const done = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", done);
      target.removeEventListener("pointercancel", done);
      setDragging(false);
      if (look !== before) props.onPlaced(look);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", done);
    target.addEventListener("pointercancel", done);
  };
  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const by = event.shiftKey ? 0.1 : 0.02;
    const clamp = (at: number) => Math.min(1, Math.max(0, at));
    props.onPlaced({ ...props.look, x: clamp(props.look.x + step[0]! * by), y: clamp(props.look.y + step[1]! * by) });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t("Drag it on the video")}
      class={cx(
        "pointer-events-auto absolute cursor-move touch-none rounded-[3px] outline-none focus-ring",
        dragging() ? "outline-1 -outline-offset-1 outline-dashed outline-white/60" : "hover:outline-1 hover:-outline-offset-1 hover:outline-dashed hover:outline-white/60",
      )}
      style={{ left: `${(box().x / 1920) * 100}%`, top: `${(box().y / 1080) * 100}%`, width: `${(box().width / 1920) * 100}%`, height: `${(box().height / 1080) * 100}%` }}
      onPointerDown={drag}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={nudge}
    >
      <canvas ref={canvas} aria-hidden="true" class="absolute inset-0 size-full" />
    </div>
  );
}
