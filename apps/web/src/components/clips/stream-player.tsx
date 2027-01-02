/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { fetchStretch, streamPicture, type StreamVideo } from "@/lib/stream-clips";
import { playlistAt, playsStreams } from "@/lib/vod-studio";

import { SMALL_MENU, StoryboardThumb } from "./clip-list";

/** Where Twitch's own playlist can't be played, the stream plays a minute at a time, each fetched as a small video. */
const CHUNK = 60;
/** Minutes kept in memory, up to about 20 MB each at 720 lines and 50 at 1080. */
const KEEP = 4;
export const SPEEDS = [1, 2, 3] as const;
/** How many lines tall the picture is; the clips themselves are always cut at the best there is. */
export const QUALITIES = [1080, 720, 480, 360] as const;
export type Quality = (typeof QUALITIES)[number];

const QUALITY_KEY = "plan.video.clips.preview-quality";
const [quality, keepQuality] = createSignal<Quality>(savedQuality());
export { quality };
function savedQuality(): Quality {
  try {
    return QUALITIES.find((lines) => String(lines) === localStorage.getItem(QUALITY_KEY)) ?? 720;
  } catch {
    return 720;
  }
}
/** For every stream, from now on. */
export function setQuality(lines: Quality) {
  keepQuality(lines);
  try {
    localStorage.setItem(QUALITY_KEY, String(lines));
  } catch {
    // Kept until the page closes.
  }
}

/** From 0 to 1, for every stream until the page closes. */
const [volume, setVolume] = createSignal(1);

type Minute = { url: string; /** Stream seconds where the file starts. */ from: number };

/** Each minute of the stream as a playable file, fetched once and dropped oldest first. */
function minutes(video: StreamVideo, total: number, lines: Quality) {
  const abort = new AbortController();
  const kept = new Map<number, Promise<Minute>>();
  const drop = (pending: Promise<Minute>) => void pending.then((minute) => URL.revokeObjectURL(minute.url), () => {});
  return {
    get(index: number, shown: number): Promise<Minute> {
      let pending = kept.get(index);
      if (pending) kept.delete(index);
      else {
        const start = index * CHUNK;
        pending = fetchStretch(video, start, Math.min(total, start + CHUNK), { signal: abort.signal, preview: lines }).then(({ file, offset }) => ({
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
      abort.abort();
      for (const pending of kept.values()) drop(pending);
      kept.clear();
    },
  };
}

export type StreamPlayer = {
  position: Accessor<number>;
  playing: Accessor<boolean>;
  /** Nothing to show yet, or fetching what was jumped to. */
  loading: Accessor<boolean>;
  /** A frame of the stream is on screen, so the still over it can go. */
  shown: Accessor<boolean>;
  failed: Accessor<string>;
  muted: Accessor<boolean>;
  setMuted(muted: boolean): void;
  /** From 0 to 1, kept from stream to stream. */
  volume: Accessor<number>;
  setVolume(volume: number): void;
  speed: Accessor<number>;
  setSpeed(speed: number): void;
  seek(seconds: number): void;
  /** Plays from `from`, stopping at `until`. */
  play(from?: number, until?: number): void;
  pause(): void;
  toggle(): void;
  /** Remembers what's playing, or where it's paused, and gives the way back to it. */
  hold(): () => void;
  attach(element: HTMLVideoElement): void;
};

/** Plays the whole broadcast from anywhere. Nothing is fetched by the minute until it's played or jumped into. */
export function createStreamPlayer(shownVideo: Accessor<StreamVideo>, at = 0): StreamPlayer {
  const video = untrack(shownVideo);
  /** Grows when a stream saved while it was live is looked up again. */
  const total = createMemo(() => Math.max(1, shownVideo().seconds));
  const lastMinute = () => Math.max(0, Math.ceil(total() / CHUNK) - 1);
  const watchable = !inGuestMode();
  const abort = new AbortController();
  let stream = minutes(video, untrack(total), untrack(quality));
  let byMinute = (video.source ?? "twitch") !== "twitch" || !playsStreams();
  let player: HTMLVideoElement | undefined;
  /** The minute in the player, or for a whole playlist its start. */
  let file: { index: number; from: number } | null = null;
  let switching = 0;
  let until: number | null = null;

  const [position, setPosition] = createSignal(Math.min(at, untrack(total)));
  const [playing, setPlaying] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  /** The file is there, but not yet the part of it jumped to. */
  const [stalled, setStalled] = createSignal(false);
  const [shown, setShown] = createSignal(false);
  const [failed, setFailed] = createSignal("");
  const [muted, setMuted] = createSignal(false);
  const [speed, setSpeed] = createSignal(1);

  const start = () => {
    // Chrome plays Twitch's playlist on from where it was, never arriving, when it's told to play mid-jump: "seeked" starts it.
    if (!player || player.seeking) return;
    player.playbackRate = speed();
    void player.play().catch((error: unknown) => {
      // Started by pointing at a clip before anything on the page was pressed: browsers only allow that without sound.
      if (error instanceof DOMException && error.name === "NotAllowedError" && !muted()) {
        setMuted(true);
        player!.muted = true;
        if (playing()) start();
        return;
      }
      // A pause or another jump while it was starting isn't a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setPlaying(false);
    });
  };
  createEffect(on([speed, muted, volume], ([rate, quiet, loudness]) => {
    if (!player) return;
    player.playbackRate = rate;
    player.muted = quiet;
    player.volume = loudness;
  }));

  const open = async (url: string) => {
    if (!player || player.getAttribute("src") === url) return;
    const element = player;
    element.src = url;
    await new Promise<void>((resolve, reject) => {
      const done = (settle: () => void) => () => {
        element.removeEventListener("loadedmetadata", ready);
        element.removeEventListener("error", broken);
        settle();
      };
      const ready = done(resolve);
      const broken = done(() => reject(new Error(t("The video couldn't be loaded."))));
      element.addEventListener("loadedmetadata", ready);
      element.addEventListener("error", broken);
    });
  };

  /** Puts `position` on screen, fetching what holds it. */
  const load = async () => {
    const run = ++switching;
    setLoading(true);
    setFailed("");
    try {
      if (!byMinute) {
        try {
          const url = await playlistAt(video.id, quality());
          if (run !== switching || abort.signal.aborted) return;
          await open(url);
          file = { index: -1, from: 0 };
        } catch {
          if (run !== switching || abort.signal.aborted) return;
          // Twitch's playlist won't play here: the server's cuts will.
          byMinute = true;
        }
      }
      if (run !== switching) return;
      if (byMinute) {
        const index = Math.min(lastMinute(), Math.floor(position() / CHUNK));
        // The minute on screen would play on, out of step, until the new one arrives.
        if (file?.index !== index) player?.pause();
        const minute = await stream.get(index, file?.index ?? index);
        if (run !== switching || abort.signal.aborted) return;
        await open(minute.url);
        file = { index, from: minute.from };
      }
      if (run !== switching || !player || !file) return;
      player.currentTime = Math.max(0, position() - file.from);
      setLoading(false);
      if (playing()) start();
    } catch (error) {
      if (run !== switching || abort.signal.aborted) return;
      setLoading(false);
      setPlaying(false);
      setFailed(error instanceof Error && error.message ? error.message : t("The video couldn't be loaded."));
    }
  };

  createEffect(
    on(
      [quality, total] as const,
      ([lines, seconds], last) => {
        // A playlist opened a moment ago already runs as far as the stream has got.
        if (last?.[0] === lines && !byMinute && (!file || !player || player.duration > seconds - CHUNK)) return;
        const before = stream;
        stream = minutes(video, seconds, lines);
        // Nothing has been fetched by the minute yet: the first play asks for the new size.
        if (watchable && player && (file || loading())) {
          player.pause();
          file = null;
          void load();
        }
        before.clear();
      },
      { defer: true },
    ),
  );

  const holds = (seconds: number) => !!file && !loading() && (file.index < 0 || file.index === Math.min(lastMinute(), Math.floor(seconds / CHUNK)));
  const show = (seconds: number) => {
    setPosition(Math.min(total(), Math.max(0, seconds)));
    if (!watchable || !player) return;
    if (holds(position())) player.currentTime = position() - file!.from;
    else void load();
  };

  // Scrubbing fires many jumps: only where it settles is fetched, unless it's in the file already.
  let settling: ReturnType<typeof setTimeout> | undefined;
  /** Where a jump still settling goes: what plays meanwhile doesn't move the position back. */
  let jump: number | null = null;
  const settle = () => {
    clearTimeout(settling);
    jump = null;
  };
  const seek = (seconds: number) => {
    until = null;
    settle();
    const at = Math.min(total(), Math.max(0, seconds));
    if (holds(at) && file!.index >= 0) return show(at);
    setPosition(at);
    jump = at;
    settling = setTimeout(() => {
      settle();
      show(at);
    }, 120);
  };

  const pause = () => {
    setPlaying(false);
    player?.pause();
  };
  const play = (from?: number, stop?: number) => {
    if (!watchable) return;
    settle();
    until = stop ?? null;
    setPlaying(true);
    if (from !== undefined) show(from);
    else if (!holds(position())) show(position());
    if (!loading()) start();
  };
  const toggle = () => {
    if (playing()) pause();
    else play(position() >= total() - 0.5 ? 0 : undefined, until ?? undefined);
  };

  const hold = () => {
    const kept = { at: position(), until, playing: playing() };
    return () => {
      // Also when it was paused: Play then still stops where it would have.
      play(kept.at, kept.until ?? undefined);
      if (!kept.playing) pause();
    };
  };

  /** Follows the picture while it plays, and moves on to the next minute at the end of this one. */
  const follow = () => {
    if (!file || !player || jump !== null || loading() || player.seeking || !playing()) return;
    const now = file.from + player.currentTime;
    setPosition(Math.min(total(), now));
    if (until !== null && now >= until) {
      until = null;
      pause();
      return;
    }
    if (file.index < 0) {
      if (player.ended) setPlaying(false);
      return;
    }
    const end = (file.index + 1) * CHUNK;
    if (now >= end - 0.05 || player.ended) {
      if (file.index < lastMinute()) show(Math.max(now, end));
      else setPlaying(false);
    } else if (now > end - CHUNK / 2 && file.index < lastMinute()) stream.get(file.index + 1, file.index).catch(() => {});
  };
  let frame = 0;
  const tick = () => {
    follow();
    frame = playing() ? requestAnimationFrame(tick) : 0;
  };

  const attach = (element: HTMLVideoElement) => {
    player = element;
    element.muted = muted();
    element.volume = volume();
    element.addEventListener("play", () => (frame ||= requestAnimationFrame(tick)));
    // A hidden tab gets no frames, and the next minute still has to come.
    element.addEventListener("timeupdate", follow);
    element.addEventListener("ended", follow);
    element.addEventListener("loadeddata", () => setShown(true));
    element.addEventListener("seeked", () => playing() && element.paused && !loading() && start());
    for (const event of ["seeking", "waiting"]) element.addEventListener(event, () => setStalled(true));
    for (const event of ["canplay", "playing", "emptied"]) element.addEventListener(event, () => setStalled(false));
    // The browser's own pause, such as a headset's button; not the one between two minutes.
    element.addEventListener("pause", () => element.paused && !loading() && !element.ended && setPlaying(false));
    // Twitch's playlist opens at once and costs nothing until it plays, so the first frame is there to see.
    if (watchable && !byMinute) void load();
  };

  onCleanup(() => {
    abort.abort();
    clearTimeout(settling);
    cancelAnimationFrame(frame);
    player?.removeAttribute("src");
    player?.load();
    stream.clear();
  });

  return { position, playing, loading: () => loading() || stalled(), shown, failed, muted, setMuted, volume, setVolume, speed, setSpeed, seek, play, pause, toggle, hold, attach };
}

/** The picture, with the stream's own still until a frame of it is there. */
export function StreamScreen(props: { video: StreamVideo; player: StreamPlayer; class?: string }) {
  const [waiting, setWaiting] = createSignal(false);
  // Shown only once it has taken a moment: going on to the next minute shouldn't flash.
  createEffect(() => {
    if (!props.player.loading()) return void setWaiting(false);
    const timer = setTimeout(() => setWaiting(true), 300);
    onCleanup(() => clearTimeout(timer));
  });
  const poster = () => streamPicture(props.video.poster, 1280);
  // A broadcast's first frame is mostly black, so its poster stands until it plays.
  const unstarted = () => props.player.position() < 1 && !props.player.playing();
  return (
    <div class={cx("relative overflow-hidden bg-black", props.class)}>
      <video ref={(element) => props.player.attach(element)} class="absolute inset-0 size-full" playsinline preload="metadata" onClick={() => props.player.toggle()} />
      <Show when={!props.player.shown() || unstarted() || (waiting() && props.video.storyboard)}>
        <Show
          when={unstarted() && poster()}
          fallback={<StoryboardThumb board={props.video.storyboard} seconds={props.player.position()} still={poster() ?? undefined} class="pointer-events-none absolute inset-0 size-full rounded-none bg-black" />}
        >
          {(src) => <img src={src()} alt="" class="pointer-events-none absolute inset-0 size-full object-contain" />}
        </Show>
      </Show>
      <Show when={waiting()}>
        <span class="pointer-events-none absolute inset-0 grid place-items-center">
          <Icon name="spinner-loader" class="size-7 animate-spin text-white/85" aria-label={t("Loading…")} />
        </span>
      </Show>
      <Show when={props.player.failed()}>
        {(message) => (
          <span class="absolute inset-0 grid place-items-center bg-black/60">
            <span class="flex flex-col items-center gap-3 px-6 text-center text-[13px] text-white/85">
              {message()}
              <Button variant="secondary" onClick={() => props.player.seek(props.player.position())}>
                {t("Try again")}
              </Button>
            </span>
          </span>
        )}
      </Show>
    </div>
  );
}

/** What the stream plays at, and the menu to change it. */
export function PlayMenu<T extends number>(props: { label: string; options: readonly T[]; value: number; name(option: number): string; onChange(option: T): void; class?: string }) {
  return (
    <DropdownMenu placement="bottom-start">
      <DropdownMenuTrigger as="button" type="button" aria-label={`${props.label}: ${props.name(props.value)}`} title={props.label} class={cx("flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-ring data-[expanded]:bg-accent data-[expanded]:text-foreground", props.class)}>
        {props.name(props.value)}
        <Icon name="chevron-down" class="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class={cx(SMALL_MENU, "min-w-24")}>
          <For each={props.options}>
            {(option) => (
              <DropdownMenuItem tone="neutral" class="tabular-nums" onSelect={() => props.onChange(option)}>
                <span class="flex-1">{props.name(option)}</span>
                <Show when={props.value === option}>
                  <Icon name="confirm-check" class="size-3.5" />
                </Show>
              </DropdownMenuItem>
            )}
          </For>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}
