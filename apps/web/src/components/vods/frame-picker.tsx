/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";

import { StoryboardThumb } from "@/components/clips/storyboard-thumb";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { clockOf, frameIfFetched, frameOf } from "@/lib/vod-studio";
import { FrameStrip, settled } from "./frame-strip";
import { sourcesOf } from "./vod-shared";

/** How many of the storyboard's frames are shown close up. */
const CLOSE_UP = 8;
/** A frame is fetched once the moment has stood still this long, so stepping through seconds asks for one, not all. */
const REST_MS = 250;

/** Picks a frame of a part as its thumbnail: anywhere along the strip, then the frames around it, then second by second. */
export function FramePicker(props: {
  vod: string;
  start: number;
  end: number;
  /** The frame in use, in seconds into the stream; null while YouTube picks. */
  at: number | null;
  onPick(at: number): void;
  onAuto(): void;
  onClose(): void;
}) {
  const length = () => Math.max(1, props.end - props.start);
  const within = (at: number) => Math.min(Math.max(props.start, Math.ceil(props.end) - 1), Math.max(props.start, Math.round(at)));
  const [at, setAt] = createSignal(within(props.at ?? props.start + length() / 2));
  const [peek, setPeek] = createSignal<number | null>(null);
  const shown = () => peek() ?? at();
  const secondsAt = (share: number) => within(props.start + share * length());

  const board = settled(
    () => sourcesOf(props.vod, props.start, props.end),
    (sources) => sources.storyboard().catch(() => null),
  );
  const [frame, setFrame] = createSignal<{ at: number; url: string | null } | null>(null);
  const settledFrame = () => (peek() === null && frame()?.at === at() ? frame() : null);
  createEffect(
    on(at, (moment) => {
      const ready = frameIfFetched(props.vod, moment);
      if (ready) return void setFrame({ at: moment, url: ready });
      let current = true;
      const timer = setTimeout(() => {
        void frameOf(props.vod, moment)
          .catch(() => null)
          .then((url) => current && setFrame({ at: moment, url }));
      }, REST_MS);
      onCleanup(() => {
        current = false;
        clearTimeout(timer);
      });
    }),
  );

  /** The storyboard's frames around the moment. They change a row at a time, so a pressed one stays under the pointer. */
  const around = createMemo(() => {
    const sheets = board();
    if (!sheets) return null;
    const first = Math.ceil(props.start / sheets.interval);
    const last = Math.min(sheets.count - 1, Math.floor((props.end - 1) / sheets.interval));
    if (last <= first) return null;
    const current = Math.min(last, Math.max(first, Math.round(shown() / sheets.interval)));
    const from = Math.max(first, Math.min(last - CLOSE_UP + 1, first + Math.floor((current - first) / CLOSE_UP) * CLOSE_UP));
    return { board: sheets, current, frames: Array.from({ length: Math.min(CLOSE_UP, last - from + 1) }, (_, index) => from + index) };
  });

  return (
    <Dialog open preventScroll={false} onOpenChange={(open) => !open && props.onClose()}>
      <DialogPortal>
        <DialogContent
          showCloseButton={false}
          class="flex max-h-[calc(100dvh-1.5rem)] w-[min(46rem,calc(100vw-1.5rem),max(20rem,calc((100dvh-20rem)*16/9)))] max-w-none flex-col gap-0 overflow-y-auto rounded-xl border-border p-0 sm:max-w-none"
          onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
        >
          <div class="flex h-11 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-4">
            <DialogTitle class="min-w-0 flex-1 truncate text-xs font-normal text-foreground">{t("Pick a frame")}</DialogTitle>
            <Button size="icon-square" variant="ghost" aria-label={t("Close")} onClick={() => props.onClose()}>
              <Icon name="close-remove" class="text-foreground" />
            </Button>
          </div>
          <div class="flex flex-col gap-3 p-4">
            <div class="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-black">
              <Show when={board()}>{(sheets) => <StoryboardThumb board={sheets()} seconds={shown()} class="absolute inset-0 size-full rounded-none" />}</Show>
              <Show when={settledFrame()?.url}>{(url) => <img src={url()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />}</Show>
              <Show when={peek() === null && !settledFrame()}>
                <span class="absolute top-2 right-2 flex size-6 items-center justify-center rounded-md bg-black/75 text-white">
                  <Icon name="spinner-loader" class="size-4 animate-spin" />
                </span>
              </Show>
              <Show when={settledFrame() && !settledFrame()!.url}>
                <span role="status" class="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-2 text-center text-xs text-white">
                  {t("That picture couldn't be loaded")}
                </span>
              </Show>
            </div>
            <Show when={board() !== undefined} fallback={<div class="h-[88px]" />}>
              <FrameStrip
                label={t("Drag to a moment")}
                board={board() ?? null}
                start={props.start}
                length={length()}
                at={(shown() - props.start) / length()}
                frame={(share) => frameOf(props.vod, props.start + share * length())}
                onPeek={(share) => setPeek(share === null ? null : secondsAt(share))}
                onPick={(share) => (setAt(secondsAt(share)), setPeek(null))}
              />
            </Show>
            <Show when={around()}>
              {(near) => (
                <div class="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                  <For each={near().frames}>
                    {(index) => {
                      const seconds = () => within(index * near().board.interval);
                      return (
                        <button
                          type="button"
                          aria-label={clockOf(seconds())}
                          aria-pressed={near().current === index}
                          title={clockOf(seconds())}
                          class={cx("rounded-md outline-none focus-ring", near().current === index ? "ring-2 ring-primary" : "opacity-70 transition-opacity hover:opacity-100")}
                          onClick={() => setAt(seconds())}
                        >
                          <StoryboardThumb board={near().board} seconds={seconds()} class="w-full" />
                        </button>
                      );
                    }}
                  </For>
                </div>
              )}
            </Show>
          </div>
          <div class="flex shrink-0 items-center justify-between gap-2 border-t border-border px-4 py-3">
            <Button variant="secondary" class="button-type" onClick={() => props.onAuto()}>
              {t("Let YouTube pick")}
            </Button>
            <Button class="button-type" disabled={!!settledFrame() && !settledFrame()!.url} onClick={() => props.onPick(at())}>
              {t("Use this frame")}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
