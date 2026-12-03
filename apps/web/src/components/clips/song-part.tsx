/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Which part of a song plays: the whole song's waveform, with a window as long as the clip dragged along it.

import { For, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { FieldGroup } from "@/components/publish/controls";
import { audioPeaks } from "@/lib/clip-audio";
import { clock, type ClipMusic } from "@/lib/clip-studio";
import { uploadedFile } from "@/lib/clip-uploads";
import { t } from "@/lib/i18n";

const BARS = 64;

/** The song's loudness in `BARS` columns, 0–1 against its loudest; empty until read, or when it can't be. */
function useBars(music: () => ClipMusic) {
  const [bars, setBars] = createSignal<number[]>([]);
  createEffect(
    on(
      createMemo(() => music().file),
      (id) => {
        const { seconds } = music();
        setBars([]);
        let gone = false;
        onCleanup(() => (gone = true));
        void (async () => {
          const found = await uploadedFile(id);
          const read = await audioPeaks(found, 0, seconds, 10);
          if (gone || !read?.peaks.length) return;
          const per = read.peaks.length / BARS;
          const columns = Array.from({ length: BARS }, (_, i) => Math.max(0, ...read.peaks.subarray(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per)))));
          const loudest = Math.max(...columns) || 1;
          setBars(columns.map((value) => value / loudest));
        })().catch(() => {});
      },
    ),
  );
  return bars;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Seeks while dragging come no closer together than this, so the song jumps along instead of stuttering. */
const SEEK_GAP_MS = 250;

/** Plays the song from a point until the part's end, as loud as the post will; a drag keeps moving where. */
function useAudition(music: () => ClipMusic) {
  const audio = new Audio();
  audio.preload = "auto";
  let until = 0;
  let sought = 0;
  let frame = 0;

  createEffect(
    on(
      createMemo(() => music().file),
      (id) => {
        audio.pause();
        let gone = false;
        let url: string | null = null;
        onCleanup(() => {
          gone = true;
          audio.pause();
          audio.removeAttribute("src");
          if (url) URL.revokeObjectURL(url);
        });
        void uploadedFile(id)
          .then((file) => {
            if (gone) return;
            url = URL.createObjectURL(file);
            audio.src = url;
          })
          .catch(() => {});
      },
    ),
  );

  const watch = () => {
    if (audio.paused) return;
    if (audio.currentTime >= until) return void audio.pause();
    frame = requestAnimationFrame(watch);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    audio.pause();
  };
  onCleanup(stop);

  return {
    /** `now`: jump there even if a seek just happened, as when a drag ends. */
    play(from: number, seconds: number, now = false) {
      if (!audio.src) return;
      until = from + seconds;
      audio.volume = Math.max(0, Math.min(1, music().volume));
      if (now || performance.now() - sought > SEEK_GAP_MS) {
        audio.currentTime = from;
        sought = performance.now();
      }
      if (audio.paused) void audio.play().then(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(watch);
      }, () => {});
    },
    stop,
  };
}

export function SongPart(props: { music: ClipMusic; length: number; onFrom(from: number): void }) {
  const bars = useBars(() => props.music);
  const span = () => Math.min(props.length, props.music.seconds);
  const latest = () => Math.max(0, props.music.seconds - span());
  const from = () => Math.min(props.music.from, latest());
  const share = (seconds: number) => (seconds / props.music.seconds) * 100;
  const audition = useAudition(() => props.music);
  const move = (to: number, now = false) => {
    const next = round(Math.max(0, Math.min(latest(), to)));
    props.onFrom(next);
    audition.play(next, span(), now);
  };

  let strip!: HTMLDivElement;
  /** Seconds from the window's start to where it was grabbed, while dragging. */
  let grab: number | null = null;
  const secondsAt = (event: PointerEvent) => {
    const box = strip.getBoundingClientRect();
    return ((event.clientX - box.left) / box.width) * props.music.seconds;
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const at = secondsAt(event);
    grab = at >= from() && at <= from() + span() ? at - from() : span() / 2;
    strip.setPointerCapture(event.pointerId);
    move(at - grab);
  };
  const drag = (event: PointerEvent) => {
    if (grab !== null) move(secondsAt(event) - grab);
  };
  const keys = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 5 : 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") move(from() - step, true);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") move(from() + step, true);
    else if (event.key === "Home") move(0, true);
    else if (event.key === "End") move(latest(), true);
    else if (event.key === "Escape") audition.stop();
    else return;
    event.preventDefault();
  };

  const waveform = (class_: string) => (
    <svg viewBox={`0 0 ${BARS * 4} 40`} preserveAspectRatio="none" class={`absolute inset-0 size-full ${class_}`} aria-hidden="true">
      <For each={bars().length ? bars() : Array.from({ length: BARS }, () => 0)}>
        {(level, i) => {
          const height = Math.max(3, level * 36);
          return <rect x={i() * 4 + 0.75} y={20 - height / 2} width={2.5} height={height} rx={1.25} fill="currentColor" />;
        }}
      </For>
    </svg>
  );

  return (
    <FieldGroup label={t("Part of the song")} trailing={<span class="tabular-nums text-foreground">{`${clock(from())} – ${clock(from() + span())}`}</span>}>
      <div
        ref={strip}
        role="slider"
        tabIndex={0}
        aria-label={t("Part of the song")}
        aria-valuemin={0}
        aria-valuemax={Math.round(latest())}
        aria-valuenow={Math.round(from())}
        aria-valuetext={clock(from())}
        class="relative h-12 cursor-grab touch-none rounded-md bg-input outline-none select-none focus-ring active:cursor-grabbing"
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={() => {
          if (grab === null) return;
          grab = null;
          // Let go, the part plays from its start.
          move(from(), true);
        }}
        onPointerCancel={() => {
          grab = null;
          audition.stop();
        }}
        onBlur={() => audition.stop()}
        onKeyDown={keys}
      >
        {waveform("text-muted-foreground/35")}
        <div class="absolute inset-0" style={{ "clip-path": `inset(0 ${100 - share(from() + span())}% 0 ${share(from())}%)` }}>
          {waveform("text-primary")}
        </div>
        <div
          class="pointer-events-none absolute inset-y-0 min-w-2 rounded-md border-2 border-primary"
          style={{ left: `${share(from())}%`, width: `${share(span())}%` }}
        />
      </div>
    </FieldGroup>
  );
}
