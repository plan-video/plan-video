/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ChevronLeft from "lucide-solid/icons/chevron-left";
import ChevronRight from "lucide-solid/icons/chevron-right";
import { For, Show, createEffect, createSignal, on, type JSX } from "solid-js";

import { t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { clockOf } from "@/lib/vod-studio";
import { peekOf } from "@/lib/vod-thumbnail";
import { LABEL, TOOL } from "./thumb-workspace";

/** How many of the stream's frames the background strip shows; fewer when each has to be fetched. */
const STRIP_FRAMES = 14;
const FETCHED_FRAMES = 6;

/**
 * What `fetch` gives for `source`, fetched again when it changes. A resource would suspend the page around the
 * editor on every fetch, blanking it. Until the first answer, and with `clear` while a new one loads, it's undefined.
 */
export function settled<S, T>(source: () => S, fetch: (source: S) => Promise<T>, clear = false) {
  const [value, setValue] = createSignal<T>();
  let turn = 0;
  createEffect(
    on(source, (one) => {
      const mine = ++turn;
      if (clear) setValue(undefined);
      void fetch(one).then((next) => mine === turn && setValue(() => next));
    }),
  );
  return value;
}

/** A picture's address, loaded again whenever `load` asks for a different one. */
export function useUrl(load: () => Promise<string | null>) {
  const url = settled(load, (loading) => loading.catch(() => null));
  return () => url() ?? null;
}

/** One of the stream's seek-bar frames, cut from its sheet. */
function SheetFrame(props: { board: Storyboard; seconds: number }): JSX.Element {
  const style = () => {
    const found = peekOf(props.board, props.seconds);
    if (!found) return undefined;
    return {
      "background-image": `url("${found.sheet}")`,
      "background-size": `${found.cols * 100}% ${found.rows * 100}%`,
      "background-position": `${found.cols > 1 ? (found.col / (found.cols - 1)) * 100 : 0}% ${found.rows > 1 ? (found.row / (found.rows - 1)) * 100 : 0}%`,
    };
  };
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-no-repeat" style={style()} />;
}

function FetchedFrame(props: { url: () => Promise<string | null> }): JSX.Element {
  const url = useUrl(props.url);
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-cover bg-center" style={url() ? { "background-image": `url("${url()}")` } : undefined} />;
}

/**
 * The part's frames under the thumbnail: drag along them to pick the background's moment, which shows on the
 * thumbnail as you go when the stream has a storyboard; the arrows nudge it a second at a time.
 */
export function FrameStrip(props: {
  label: string;
  board: Storyboard | null;
  start: number;
  length: number;
  /** Where the background is now, 0 to 1 through the part; null when it's your own picture. */
  at: number | null;
  frame(share: number): Promise<string | null>;
  onPeek(share: number | null): void;
  onPick(share: number): void;
}): JSX.Element {
  let strip!: HTMLDivElement;
  const shareAt = (x: number) => {
    const box = strip.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width));
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    strip.focus({ preventScroll: true });
    strip.setPointerCapture(event.pointerId);
    props.onPeek(shareAt(event.clientX));
    const onMove = (next: PointerEvent) => props.onPeek(shareAt(next.clientX));
    const onUp = (last: PointerEvent) => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPick(shareAt(last.clientX));
    };
    const onCancel = () => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPeek(null);
    };
    strip.addEventListener("pointermove", onMove);
    strip.addEventListener("pointerup", onUp);
    strip.addEventListener("pointercancel", onCancel);
  };
  const nudge = (seconds: number) => props.onPick((props.at ?? 0.5) + seconds / props.length);
  const onKey = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    nudge(by * (event.shiftKey ? 10 : 1));
  };
  const count = () => (props.board ? STRIP_FRAMES : FETCHED_FRAMES);
  const middles = () => Array.from({ length: count() }, (_, index) => (index + 0.5) / count());
  return (
    <div class="flex flex-col gap-1">
      <div class="flex items-center justify-between gap-3">
        <span class={LABEL}>{props.label}</span>
        <div class="-mr-1.5 flex items-center">
          <button type="button" class={TOOL} aria-label={t("A second earlier")} title={t("A second earlier")} onClick={() => nudge(-1)}>
            <ChevronLeft class="size-3.5" />
          </button>
          <span class="min-w-13 text-center text-[11px] font-semibold text-foreground tabular-nums">{props.at === null ? "–" : clockOf(props.start + props.at * props.length)}</span>
          <button type="button" class={TOOL} aria-label={t("A second later")} title={t("A second later")} onClick={() => nudge(1)}>
            <ChevronRight class="size-3.5" />
          </button>
        </div>
      </div>
      <div
        ref={strip}
        tabindex="0"
        role="slider"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((props.at ?? 0) * 100)}
        aria-valuetext={props.at === null ? undefined : clockOf(props.start + props.at * props.length)}
        class="relative flex h-14 cursor-pointer touch-none overflow-hidden rounded-md outline-none select-none focus-ring"
        onPointerDown={onDown}
        onKeyDown={onKey}
      >
        <For each={middles()}>{(share) => (props.board ? <SheetFrame board={props.board} seconds={props.start + share * props.length} /> : <FetchedFrame url={() => props.frame(share)} />)}</For>
        <Show when={props.at !== null}>
          <span class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]" style={{ left: `${(props.at ?? 0) * 100}%` }} />
        </Show>
      </div>
    </div>
  );
}
