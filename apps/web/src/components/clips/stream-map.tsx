/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { clock } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";

import { StoryboardThumb } from "./clip-list";

import type { Storyboard } from "@/lib/stream-clips";

/** `weight`, 0 to 1, sets how tall its mark stands. */
export type MapClip = { key: string; start: number; end: number; length: number; title: string; thumb?: string; weight?: number; active: boolean; open(): void };

/** How far from a mark, in pixels, the pointer still picks it. */
const REACH = 8;
const CARD = 176;
/** Stream seconds a clip added from the map starts before the spot picked, and lasts. */
const LEAD = 10;
const ADDED = 30;

type Hover = { clip: MapClip | null; time: number; x: number };

function length(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = t("{minutes}m", { minutes: Math.floor((seconds % 3600) / 60) });
  return hours ? `${t("{hours}h", { hours })} ${minutes}` : minutes;
}

/** Every clip as a mark at its place in the stream; hovering one shows it, clicking opens it, clicking between them adds one there. */
export function StreamMap(props: { clips: MapClip[]; seconds: number; board: Storyboard | null | undefined; onAdd?(at: number, length: number): void }) {
  let track!: HTMLDivElement;
  const [hover, setHover] = createSignal<Hover | null>(null);
  const at = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / props.seconds) * 100))}%`;
  const ordered = createMemo(() => [...props.clips].sort((a, b) => a.start - b.start));
  const ticks = createMemo(() => {
    const hours = Math.floor(props.seconds / 3600);
    const step = Math.max(1, Math.ceil(hours / 12));
    return Array.from({ length: Math.floor(hours / step) }, (_, i) => (i + 1) * step * 3600).filter((seconds) => seconds < props.seconds - 60);
  });

  const pick = (event: PointerEvent): Hover | null => {
    const box = track.getBoundingClientRect();
    const x = Math.min(box.width, Math.max(0, event.clientX - box.left));
    const time = (x / box.width) * props.seconds;
    const reach = (REACH / box.width) * props.seconds;
    let best: MapClip | null = null;
    let bestGap = Infinity;
    for (const clip of ordered()) {
      const gap = time < clip.start ? clip.start - time : time > clip.end ? time - clip.end : -1 / (clip.end - clip.start || 1);
      if (gap < bestGap && gap <= reach) [best, bestGap] = [clip, gap];
    }
    const next = best || props.onAdd ? { clip: best, time, x } : null;
    setHover(next);
    return next;
  };

  // A tap on a touch screen first shows what's there; adding takes a second tap on the same spot.
  let armed = true;
  const press = (event: PointerEvent) => {
    const before = hover();
    const now = pick(event);
    armed = event.pointerType === "mouse" || !!(before && now && !now.clip && !before.clip && Math.abs(before.x - now.x) <= REACH * 2);
  };
  const click = () => {
    const now = hover();
    if (now?.clip) now.clip.open();
    else if (now && armed) props.onAdd?.(Math.max(0, now.time - LEAD), ADDED);
  };

  return (
    <div aria-hidden="true" class="relative shrink-0 border-b border-(--plane-border-subtle) px-3.5 pt-3 pb-2">
      <div
        ref={track}
        class="relative h-5 touch-none"
        classList={{ "cursor-pointer": !!hover() }}
        onPointerMove={pick}
        onPointerDown={press}
        onPointerLeave={() => setHover(null)}
        onClick={click}
      >
        <span class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-foreground/10" />
        <For each={ticks()}>{(seconds) => <span class="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-foreground/20" style={{ left: at(seconds) }} />}</For>
        <Show when={hover() && !hover()!.clip && hover()}>
          {(now) => <span class="absolute inset-y-0 w-px bg-primary" style={{ left: `${now().x}px` }} />}
        </Show>
        <For each={ordered()}>
          {(clip) => (
            <span
              class="absolute top-1/2 min-w-[3px] -translate-y-1/2 rounded-[2px]"
              classList={{
                "bg-primary": clip.active,
                "bg-foreground": !clip.active && hover()?.clip?.key === clip.key,
                "bg-foreground/40": !clip.active && hover()?.clip?.key !== clip.key,
              }}
              style={{ left: at(clip.start), width: at(clip.end - clip.start), height: `${40 + 60 * (clip.weight ?? 0.4)}%` }}
            />
          )}
        </For>
      </div>
      <div class="mt-1 flex justify-between text-xxs text-muted-foreground tabular-nums">
        <span>0:00</span>
        <span>{length(props.seconds)}</span>
      </div>
      <Show when={hover()}>
        {(now) => {
          const width = () => track.getBoundingClientRect().width;
          return (
            <div
              class="pointer-events-none absolute top-full z-20 mt-1 rounded-lg border border-(--plane-border-subtle) bg-popover p-1.5 shadow-lg"
              style={{ left: `calc(0.875rem + ${Math.min(width() - CARD, Math.max(0, now().x - CARD / 2))}px)`, width: `${CARD}px` }}
            >
              <Show
                when={now().clip}
                fallback={
                  <>
                    <Show when={props.board}>
                      <StoryboardThumb board={props.board} seconds={now().time} class="mb-1.5 w-full" />
                    </Show>
                    <span class="flex items-center gap-1 px-0.5 text-xs font-medium text-foreground">
                      <Icon name="plus-add" class="size-3.5" />
                      {t("Add a clip")}
                    </span>
                    <span class="px-0.5 text-xxs text-muted-foreground tabular-nums">{clock(now().time)}</span>
                  </>
                }
              >
                {(clip) => (
                  <>
                    <span class="relative block">
                      <StoryboardThumb board={clip().thumb ? null : props.board} seconds={(clip().start + clip().end) / 2} still={clip().thumb} class="w-full" />
                      <span class="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px] font-medium tabular-nums text-white">{Math.round(clip().length)}s</span>
                    </span>
                    <span class="mt-1.5 line-clamp-2 px-0.5 text-xs font-medium text-foreground">{clip().title}</span>
                    <span class="px-0.5 text-xxs text-muted-foreground tabular-nums">{clock(clip().start)}</span>
                  </>
                )}
              </Show>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
