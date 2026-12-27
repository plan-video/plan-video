/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { CARD_COLORS } from "@/lib/card-colors";
import { clock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { streamStill } from "@/lib/stream-clips";

import { StoryboardThumb } from "./clip-list";

import type { Storyboard } from "@/lib/stream-clips";

/** The mouse rests on a card this long before it plays, so crossing the list plays nothing. */
const HOVER_MS = 200;

const LIME = "#dcee8c";
/** Better scores get a better colour, from peach up to green. */
export const scoreColor = (score: number) => (score >= 80 ? CARD_COLORS.green : score >= 65 ? LIME : score >= 50 ? CARD_COLORS.yellow : CARD_COLORS.peach);

/** A clip's Virality, in the corner of its picture. */
export function ScoreBadge(props: { score: number; class?: string }) {
  return (
    <span class={cx("pointer-events-none absolute grid h-6 min-w-7 place-items-center rounded-md px-1.5 text-xs font-bold text-black/85 tabular-nums", props.class)} style={{ "background-color": scoreColor(props.score) }} role="img" aria-label={t("Virality {score}", { score: props.score })}>
      {props.score}
    </span>
  );
}

/** The stream's own picture at `seconds`, over the small one from its storyboard once it's there; fetched as the card comes into view. */
export function Still(props: { vod: string; seconds: number }) {
  let place!: HTMLSpanElement;
  const [seen, setSeen] = createSignal(false);
  const [url, setUrl] = createSignal<string>();
  onMount(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(place);
    onCleanup(() => observer.disconnect());
  });
  createEffect(
    on([seen, () => props.vod, () => props.seconds], ([seen, vod, seconds]) => {
      if (!seen) return;
      let gone = false;
      onCleanup(() => (gone = true));
      streamStill(vod, seconds).then(
        (still) => !gone && setUrl(still),
        () => {},
      );
    }),
  );
  return (
    <span ref={place} class="absolute inset-0">
      <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-cover animate-in fade-in-0 motion-reduce:animate-none" />}</Show>
    </span>
  );
}

/** A clip of a stream as a picture: pointing at it plays it in the stream, pressing it selects it there too, and shows why it was chosen and what to do with it, until it's pressed again. */
export function ClipCard(props: {
  title: string;
  /** The broadcast it's from. */
  vod: string | undefined;
  board: Storyboard | null | undefined;
  still?: string;
  start: number;
  length: number;
  /** What its picture shows; its middle when left out. */
  moment?: number;
  score?: number | null;
  /** After the time, such as who clipped it. */
  facts?: JSX.Element;
  active: boolean;
  /** Shows what's under its picture though it isn't selected. */
  open?: boolean;
  faded?: boolean;
  /** Why the scan chose it, shown under the picture while it's selected. */
  why?: string;
  /** Selects it, or lets go of it once selected. */
  onPress(): void;
  /** Pointed at. */
  onPeek(): void;
  /** Left out, the clip can only be watched. */
  onEdit?(): void;
  /** With onEdit: saves it as the stream showed it. */
  onDownload?(): void;
  downloading?: boolean;
  /** Beside the tick box, over the picture. */
  menu?: JSX.Element;
  ticked?: boolean;
  /** Ticks it, to do something with several clips at once, or unticks it. */
  onTick?(): void;
}) {
  const moment = () => props.moment ?? props.start + props.length / 2;
  const open = () => props.active || !!props.open;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  let picture!: HTMLButtonElement;
  // Only a mouse that moved counts: a list scrolling under a still one brings cards to it that nobody pointed at.
  const point = (event: PointerEvent) => {
    if (over || event.pointerType !== "mouse" || event.buttons || !(event.movementX || event.movementY)) return;
    over = true;
    resting = setTimeout(() => props.onPeek(), HOVER_MS);
  };
  const leave = () => {
    over = false;
    clearTimeout(resting);
  };
  onCleanup(leave);
  // Caught wherever it lands: the first press opens or closes a card, which can put another clip under the mouse.
  const editOnSecondPress = () =>
    window.addEventListener(
      "click",
      (event) => {
        if (event.detail !== 2) return;
        event.preventDefault();
        event.stopPropagation();
        props.onEdit?.();
      },
      { capture: true, once: true },
    );
  return (
    <li
      class="group relative"
      onPointerMove={point}
      onPointerLeave={leave}
      onPointerDown={() => clearTimeout(resting)}
      onClick={(event) => {
        const button = (event.target as Element).closest("button");
        if (event.detail === 1 && event.currentTarget.contains(event.target as Node) && (!button || button === picture)) editOnSecondPress();
      }}
    >
      <div class={cx("overflow-hidden rounded-lg bg-(--plane-layer-1) outline-2 transition-[outline-color]", props.active ? "outline-primary" : "outline-transparent", props.faded && "opacity-50")}>
        <div class="group/picture relative aspect-video overflow-hidden bg-(--plane-layer-2)">
          <StoryboardThumb board={props.still ? null : props.board} seconds={moment()} still={props.still} class="absolute inset-0 size-full rounded-none" />
          {/* A viewer's clip comes with a picture of its own; Kick's found ones only with a small one, sent along as data. */}
          <Show when={(!props.still || props.still.startsWith("data:")) && props.vod}>{(vod) => <Still vod={vod()} seconds={moment()} />}</Show>
          <span class="pointer-events-none absolute inset-0 bg-linear-to-t from-black/85 via-black/5 via-60% to-black/40" />
          <button
            ref={picture}
            type="button"
            aria-current={props.active ? "true" : undefined}
            class="absolute inset-0 flex flex-col justify-end p-2.5 text-left outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-white"
            title={props.active ? t("Deselect") : undefined}
            // A double-click opens it: its second press mustn't let go of what the first selected.
            onClick={(event) => event.detail < 2 && props.onPress()}
          >
            <span class="line-clamp-2 text-xs leading-[1.3] font-semibold text-white">{props.title}</span>
            <span class="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-white/75 tabular-nums">
              {clock(props.start)}
              {props.facts}
              <span class="ml-auto pl-2 font-semibold text-white">{clock(props.length)}</span>
            </span>
          </button>
          <Show when={!open()}>
            <Show
              when={props.onEdit}
              fallback={
                <span class="pointer-events-none absolute inset-x-0 top-0 bottom-4 m-auto grid size-8 place-items-center rounded-full bg-white text-black opacity-0 transition-opacity group-hover/picture:opacity-100 motion-reduce:transition-none pointer-coarse:hidden" aria-hidden="true">
                  <Icon name="play" class="size-5" />
                </span>
              }
            >
              <button
                type="button"
                aria-label={t("Edit {title}", { title: props.title })}
                class="absolute inset-x-0 top-0 bottom-4 m-auto h-7 w-fit rounded-md bg-white px-3.5 text-[11px]! font-semibold text-black opacity-0 outline-none transition-opacity group-hover/picture:opacity-100 hover:bg-white/90 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none pointer-coarse:hidden"
                onClick={() => props.onEdit?.()}
              >
                {t("Edit")}
              </button>
            </Show>
          </Show>
          <Show when={typeof props.score === "number"}>
            <ScoreBadge score={props.score!} class="top-2 left-2" />
          </Show>
          {props.menu}
          <Show when={props.onTick}>
            <button
              type="button"
              role="checkbox"
              aria-checked={!!props.ticked}
              aria-label={t("Select {name}", { name: props.title })}
              class={cx(
                "group/tick absolute top-0 right-0 grid size-10 place-items-center outline-none! transition-opacity group-hover:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100",
                !props.ticked && "opacity-0",
              )}
              onClick={() => props.onTick?.()}
            >
              <span
                class={cx(
                  "grid size-[18px] place-items-center rounded-[5px] transition-colors group-focus-visible/tick:ring-2 group-focus-visible/tick:ring-white motion-reduce:transition-none",
                  props.ticked ? "bg-primary text-white" : "bg-black/40 inset-ring inset-ring-white/80 group-hover/tick:bg-black/60 group-hover/tick:inset-ring-white",
                )}
              >
                <Show when={props.ticked}>
                  <Icon name="confirm-check" class="size-4" />
                </Show>
              </span>
            </button>
          </Show>
        </div>
        <Show when={props.why || props.onEdit}>
          <div class={cx("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", open() ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} inert={!open()}>
            <div class="min-h-0 overflow-hidden">
              <div class="flex flex-col gap-3 px-2.5 py-3">
                <Show when={props.why}>
                  <div>
                    <p class="flex items-center gap-1.5 text-[10px] leading-4 font-medium text-muted-foreground">
                      <Show when={typeof props.score === "number"}>
                        <span class="size-1.5 rounded-full" style={{ "background-color": scoreColor(props.score!) }} aria-hidden="true" />
                      </Show>
                      {t("Why this clip")}
                    </p>
                    <p class="mt-1 text-xs leading-[1.5] text-pretty text-foreground">{props.why}</p>
                  </div>
                </Show>
                <Show when={props.onEdit}>
                  <div class="flex gap-1.5">
                    <Button class="h-7 min-w-0 flex-1 gap-1.5 px-2 text-[11px]! pointer-coarse:h-9" variant="secondary" disabled={props.downloading} aria-label={t("Download {title}", { title: props.title })} onClick={() => props.onDownload?.()}>
                      <Show when={props.downloading}>
                        <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                      </Show>
                      {t("Download")}
                    </Button>
                    <Button class="h-7 min-w-0 flex-1 px-2 text-[11px]! pointer-coarse:h-9" aria-label={t("Edit {title}", { title: props.title })} onClick={() => props.onEdit?.()}>
                      {t("Edit")}
                    </Button>
                  </div>
                </Show>
              </div>
            </div>
          </div>
        </Show>
      </div>
    </li>
  );
}
