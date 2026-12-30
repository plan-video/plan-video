/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, type JSX } from "solid-js";

import { defaultCalendarView, isCalendarView } from "@/components/calendar/default-view";
import { ClipTitle } from "@/components/clips/studio-title";
import { VOD_PAGE, VOD_TOP, VodTitle } from "@/components/vods/vod-title";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { isPhone } from "@/lib/phone";

import type { DashboardView } from "./types";

export type SkeletonKind = "cards" | "list" | "week" | "month" | "settings" | "analytics" | "billing" | "clips" | "clip-stream" | "vods" | "vod-stream" | "vod-thumbnails" | "vod-thumbnail";

/** A whole Twitch, Kick or YouTube stream, which Clip Studio opens on a page of its own; a single clip, the uploads and chat's clips aren't. */
const isWholeStream = (vod: string) => /^(?:\d|kick:|yt:)/.test(vod);

/** `calendarView` is the `?view=` of the calendar or the queue, `vod` the stream open in Clip Studio, `stream` and `design` the stream and thumbnail open in VOD Studio, and `tab` its tab. */
export function skeletonFor(view: DashboardView, calendarView?: string, vod?: string, stream?: string, design?: string, tab?: string): SkeletonKind {
  if ((view === "calendar" || view === "queue") && isPhone()) return "list";
  if (view === "calendar") return isCalendarView(calendarView) ? calendarView : defaultCalendarView();
  if (view === "clips") return vod && isWholeStream(vod) ? "clip-stream" : "clips";
  if (view === "vods") return stream ? "vod-stream" : design ? "vod-thumbnail" : tab === "thumbnails" ? "vod-thumbnails" : "vods";
  if (view === "projects" || view === "trash" || view === "media" || view === "templates" || view === "vault" || view === "plugs") return "cards";
  if (view === "queue") return calendarView === "list" ? "list" : "month";
  if (view === "notifications" || view === "posts" || view === "scheduled" || view === "posted" || view === "drafts" || view === "failed") return "list";
  if (view.startsWith("analytics")) return "analytics";
  if (view === "billing") return "billing";
  return "settings";
}

/** VOD Studio's thumbnail templates: a channel has a handful, so they're shown large. */
export const THUMB_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(480px,100%),1fr))] content-start items-start gap-x-1 gap-y-3";

const BLOCK = "animate-pulse rounded-md bg-(--plane-fill-subtle) motion-reduce:animate-none";

function Bar(props: { class: string; style?: JSX.CSSProperties }) {
  return <span class={cx("block", BLOCK, props.class)} style={props.style} />;
}

export { Bar as SkeletonBar };

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

/** A bar sitting on one line of text in `text`'s size, so the line keeps the page's height. */
function Line(props: { text: string; bar: string }) {
  return (
    <span class={cx("flex items-center", props.text)}>
      {"\u200b"}
      <Bar class={props.bar} />
    </span>
  );
}

// A mask, not layered backgrounds: the fill is see-through, and mask pieces can overlap without doubling it.
const end = (side: "left" | "right") =>
  `radial-gradient(circle 0.31em at ${side === "left" ? "100%" : "0"} 50%, #000 95%, transparent) ${side} center / 0.31em 0.62em no-repeat`;
const PILL = `${end("left")}, ${end("right")}, linear-gradient(#000, #000) center / calc(100% - 0.62em + 2px) 0.62em no-repeat`;
const WORDS_BAR: JSX.CSSProperties = {
  "background-color": "var(--plane-fill-subtle)",
  mask: PILL,
  "-webkit-mask": PILL,
  "box-decoration-break": "clone",
  "-webkit-box-decoration-break": "clone",
};

/** The page's own words with the ink hidden: a bar on each line, wrapping exactly as the page does. */
function Words(props: { children: string; class?: string }) {
  return (
    <span class={cx("animate-pulse text-transparent select-none motion-reduce:animate-none", props.class)} style={WORDS_BAR}>
      {props.children}
    </span>
  );
}

/** What Stream Clipper showed last time, so its skeleton draws as many streams the same way. */
export const CLIPS_SHOWN_KEY = "plan.clips-shown";
/** How many channels Stream Clipper listed last time. */
export const CLIPS_CHANNELS_KEY = "plan.clips-channels";
/** Stream Clipper's open tab: "recent" or a channel. */
export const CLIPS_TAB_KEY = "plan.clips-tab";

function storedValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** As [day, top in rows, height in rows]. */
const WEEK_BLOCKS: [number, number, number][] = [
  [0, 1, 2],
  [1, 4, 3],
  [2, 2, 2],
  [3, 5, 2],
  [4, 1, 3],
  [5, 6, 2],
];

/** `head`: an open stream's bar, which VOD Studio keeps on top of its picture. */
export function PageSkeleton(props: { kind: SkeletonKind; head?: () => JSX.Element }) {
  return (
    <div aria-hidden="true" class="min-h-0 flex-1 overflow-hidden">
      <Switch>
        <Match when={props.kind === "cards"}>
          <div class="flex flex-col gap-4 px-6 pt-4">
            <Bar class="h-3 w-24" />
            <div class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
              <For each={times(8)}>
                {() => (
                  <div class="flex flex-col gap-2.5 rounded-xl border border-(--plane-border-subtle) p-3">
                    <Bar class="aspect-video w-full rounded-xl" />
                    <Bar class="h-3 w-2/3" />
                    <Bar class="h-2.5 w-1/3" />
                  </div>
                )}
              </For>
            </div>
          </div>
        </Match>
        <Match when={props.kind === "list"}>
          <div class="flex flex-col gap-5 px-4 pt-4">
            <For each={times(3)}>
              {() => (
                <div class="flex flex-col gap-3">
                  <Bar class="ml-3 h-3.5 w-28" />
                  <For each={times(3)}>
                    {() => (
                      <div class="flex items-center gap-3 px-3">
                        <Bar class="h-12 w-9 shrink-0" />
                        <div class="flex min-w-0 flex-1 flex-col gap-2">
                          <Bar class="h-3 w-1/3" />
                          <Bar class="h-2.5 w-1/2" />
                        </div>
                        <Bar class="h-3 w-12 shrink-0" />
                      </div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>
        </Match>
        <Match when={props.kind === "month"}>
          <div class="grid h-full grid-cols-7 grid-rows-[2.25rem_repeat(5,minmax(0,1fr))]">
            <For each={times(7)}>
              {() => (
                <div class="flex items-center border-r border-b border-(--plane-border-subtle) px-2.5 last:border-r-0">
                  <Bar class="h-2.5 w-8" />
                </div>
              )}
            </For>
            <For each={times(35)}>
              {(cell) => (
                <div class="flex flex-col gap-1.5 border-r border-b border-(--plane-border-subtle) p-2 [&:nth-child(7n)]:border-r-0">
                  <Bar class="h-2.5 w-4" />
                  {cell % 3 === 1 ? <Bar class="h-[42px] w-full" /> : null}
                  {cell % 5 === 2 ? <Bar class="h-[42px] w-full" /> : null}
                </div>
              )}
            </For>
          </div>
        </Match>
        <Match when={props.kind === "week"}>
          <div class="grid h-full grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] grid-rows-[2.5rem_minmax(0,1fr)]">
            <div class="border-r border-b border-(--plane-border-subtle)" />
            <For each={times(7)}>
              {() => (
                <div class="flex items-center gap-1.5 border-r border-b border-(--plane-border-subtle) px-2.5 last:border-r-0">
                  <Bar class="h-2.5 w-7" />
                  <Bar class="h-3.5 w-4" />
                </div>
              )}
            </For>
            <div class="flex flex-col gap-[3.25rem] border-r border-(--plane-border-subtle) px-2 pt-2">
              <For each={times(6)}>{() => <Bar class="ml-auto h-2.5 w-7" />}</For>
            </div>
            <For each={times(7)}>
              {(day) => (
                <div class="relative border-r border-(--plane-border-subtle) last:border-r-0">
                  <For each={WEEK_BLOCKS.filter(([column]) => column === day)}>
                    {([, top, height]) => <Bar class="absolute inset-x-1" style={{ top: `${top * 2.5}rem`, height: `${height * 2.5}rem` }} />}
                  </For>
                </div>
              )}
            </For>
          </div>
        </Match>
        <Match when={props.kind === "analytics"}>
          <div class="flex h-full w-full flex-col gap-3 px-4 pt-2 max-md:px-3">
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              <For each={times(4)}>
                {() => (
                  <div class="flex h-29 flex-col gap-3 rounded-lg border border-(--plane-border-subtle) p-4">
                    <Bar class="h-2.5 w-16" />
                    <Bar class="h-6 w-24" />
                  </div>
                )}
              </For>
            </div>
            <div class="h-74 w-full rounded-lg border border-(--plane-border-subtle)" />
          </div>
        </Match>
        <Match when={props.kind === "billing"}>
          <div class="@container flex flex-col gap-6 px-6 pt-6">
            <div class="flex flex-col gap-1">
              <div class="flex h-7 items-center">
                <Bar class="h-5 w-24" />
              </div>
              <div class="flex h-5 items-center">
                <Bar class="h-3 w-72" />
              </div>
            </div>
            <div class="flex flex-col gap-4">
              <Bar class="h-7 w-44" />
              <div class="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-4">
                <For each={times(4)}>
                  {() => (
                    <div class="flex flex-col rounded-xl border border-(--plane-border-subtle) p-1.5">
                      <Bar class="h-58 w-full rounded-lg" />
                      <div class="flex flex-col gap-4 px-4 pt-5 pb-4">
                        <Bar class="h-2.5 w-28" />
                        <For each={times(8)}>{(line) => <Bar class={line % 2 ? "h-3 w-1/2" : "h-3 w-3/4"} />}</For>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </div>
        </Match>
        <Match when={props.kind === "clips"}>
          <ClipsSkeleton />
        </Match>
        <Match when={props.kind === "clip-stream" || props.kind === "vod-stream"}>
          <ClipStreamSkeleton vods={props.kind === "vod-stream"} head={props.head} />
        </Match>
        <Match when={props.kind === "vod-thumbnail"}>
          <ThumbnailSkeleton />
        </Match>
        <Match when={props.kind === "vods"}>
          <VodsSkeleton />
        </Match>
        <Match when={props.kind === "vod-thumbnails"}>
          <div class="px-4 pt-3 [scrollbar-gutter:stable] max-md:px-2">
            <div aria-hidden="true" class={THUMB_GRID}>
              <For each={times(2)}>
                {() => (
                  <div class="flex min-w-0 flex-col gap-3 rounded-xl px-2 pt-2 pb-3">
                    <Bar class="aspect-video w-full rounded-lg" />
                  </div>
                )}
              </For>
            </div>
          </div>
        </Match>
        <Match when={props.kind === "settings"}>
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-12">
            <For each={times(2)}>
              {() => (
                <div class="flex flex-col gap-3">
                  <Bar class="h-3.5 w-32" />
                  <div class="flex flex-col gap-5 rounded-xl border border-(--plane-border-subtle) p-4">
                    <For each={times(3)}>
                      {() => (
                        <div class="flex items-center justify-between gap-4">
                          <div class="flex flex-col gap-2">
                            <Bar class="h-3 w-28" />
                            <Bar class="h-2.5 w-48" />
                          </div>
                          <Bar class="h-7 w-20" />
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Match>
      </Switch>
    </div>
  );
}

/** A channel's broadcasts, as cards. */
export function StreamCardsSkeleton() {
  return (
    <div aria-hidden="true" class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start items-start gap-x-0.5 gap-y-3 max-sm:grid-cols-1">
      <For each={times(12)}>
        {() => (
          <div class="flex min-w-0 flex-col gap-3 rounded-xl px-2 pt-2 pb-3">
            <Bar class="aspect-video w-full" />
            <div class="flex flex-col gap-0.5 px-2">
              <Line text="text-sm" bar="h-3 w-2/3" />
              <Line text="text-xs" bar="h-2.5 w-1/2" />
            </div>
          </div>
        )}
      </For>
    </div>
  );
}

/** Stream Clipper's start page, element for element. */
function ClipsSkeleton() {
  const shown = storedValue(CLIPS_SHOWN_KEY);
  const count = Math.min(Number(shown) || 0, 12);
  const list = storedValue("plan.clips-view") === "list";
  const channels = Number(storedValue(CLIPS_CHANNELS_KEY)) || 0;
  const onChannel = channels > 0 && !["recent", "projects"].includes(storedValue(CLIPS_TAB_KEY) ?? "recent");
  // Beside the sidebar the page has only the streams, with no tabs over them.
  const beside = !isPhone();
  const alone = shown === null && !channels;
  if (beside && !onChannel)
    return (
      <div aria-hidden="true" class={cx(VOD_PAGE, "h-full")}>
        <div class={cx(VOD_TOP, alone ? "md:pt-[max(1.25rem,8svh)]" : "pt-[max(1rem,3svh)]")}>
          <ClipTitle />
          <Bar class="mt-6 h-14 w-full max-w-[600px] rounded-full" />
          <Bar class="mt-3.5 h-3 w-72" />
        </div>
        {shown !== null && !list ? (
          <div class="mt-12">
            <StreamWallSkeleton />
          </div>
        ) : null}
      </div>
    );
  return (
    <div class="flex h-full flex-col">
      <div class={cx("flex w-full flex-col items-center px-6 pt-16 pb-16 max-md:px-4 max-md:pt-10", beside && !alone && "px-4 pt-12", alone && "my-auto pb-28 max-md:pb-20")}>
        <Bar class="size-10 rounded-xl max-md:size-8" />
        <p class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance max-md:mt-4 max-md:text-[28px]">
          <Words>{t("Turn streams and videos into clips")}</Words>
        </p>
        <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
          <div class="flex h-14 items-center gap-2 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) pr-3 pl-6">
            <p class="min-w-0 flex-1 truncate text-[15px]">
              <Words>{t("Paste a stream link or add a video")}</Words>
            </p>
            <Bar class={cx("shrink-0", beside ? "-mr-0.5 h-9 w-24 rounded-lg" : "size-8 rounded-full")} />
          </div>
          <div class="mx-4 flex min-h-10 items-center gap-3 rounded-b-xl border border-t-0 border-(--plane-border-subtle) bg-(--plane-layer-1) px-2 py-2.5">
            <p class="min-w-0 text-xs">
              <Words>{t("Long or short, every stream counts as one.")}</Words>
            </p>
            <span class="ml-auto flex shrink-0 gap-2.5">
              <For each={times(3)}>{() => <Bar class="size-3.5 rounded-[3px]" />}</For>
            </span>
          </div>
        </div>
        {beside || channels ? null : (
          <div class="mt-5 flex justify-center">
            <span class="flex h-7 items-center gap-1 pl-1.5 text-xs font-450">
              <Bar class="size-5" />
              <Words>{t("Add your channel")}</Words>
            </span>
          </div>
        )}
        {!alone && (!beside || shown !== null) ? (
          <section class={cx("flex w-full flex-col gap-3", beside ? "mt-10" : "mt-16 max-md:mt-12")}>
            {beside ? (
              <div class="flex min-h-7 items-center gap-2 px-2">
                <p class="mr-auto text-sm font-medium">
                  <Words>{t("Streams with clips")}</Words>
                </p>
                <Bar class="size-7" />
                <Bar class="h-7 w-24" />
                <Bar class="h-7 w-16" />
              </div>
            ) : (
              <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2">
                {channels ? (
                  <div class="flex flex-wrap gap-0.5">
                    {shown !== null && !onChannel ? <Bar class="h-7 w-18" /> : null}
                    <For each={times(Math.min(channels, 10))}>{() => <Bar class="h-7 w-24" />}</For>
                    <Bar class="size-7" />
                  </div>
                ) : (
                  <p class="text-base font-medium max-sm:w-full">
                    <Words>{t("Scanned")}</Words>
                  </p>
                )}
                <span class="ml-auto flex gap-2">
                  <Bar class={onChannel ? "h-7 w-32" : "h-7 w-30"} />
                  <Bar class="h-7 w-30" />
                  <Bar class="h-7 w-16" />
                </span>
              </div>
            )}
            {list ? (
              <div class="flex flex-col gap-0.5">
                <For each={times(count)}>
                  {() => (
                    <div class="flex items-center gap-4 rounded-xl px-2 py-2">
                      <Bar class="aspect-video w-28 shrink-0" />
                      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <Line text="text-sm" bar="h-3 w-1/2" />
                        <Line text="text-xs" bar="h-2.5 w-20" />
                      </div>
                      <Line text="w-28 shrink-0 text-xs max-md:hidden" bar="h-2.5 w-16" />
                      <Line text="w-20 shrink-0 text-xs max-sm:hidden" bar="h-2.5 w-12" />
                      <Line text="w-20 shrink-0 justify-end pr-2 text-xs max-sm:hidden" bar="h-2.5 w-12" />
                    </div>
                  )}
                </For>
              </div>
            ) : (
              <div class={cx("grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start items-start gap-x-0.5 gap-y-3 max-sm:grid-cols-1", count > 3 && "grid-cols-[repeat(auto-fit,minmax(300px,1fr))]")}>
                <For each={times(count)}>
                  {() => (
                    <div class="flex min-w-0 flex-col gap-3 rounded-xl px-2 pt-2 pb-3">
                      <Bar class="aspect-video w-full" />
                      <div class="flex min-w-0 flex-col gap-0.5 px-2">
                        <Line text="text-sm" bar="h-3 w-2/3" />
                        <Line text="text-xs" bar="h-2.5 w-1/3" />
                      </div>
                    </div>
                  )}
                </For>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}

const STREAM_PANEL = "rounded-lg bg-(--plane-surface-1) max-lg:rounded-none";

/**
 * The panel beside a stream open in VOD Studio, in a size container: one card across. Up to 420px it takes the width the
 * picture can't use once the timeline (264px and an 8px gap) and the bar over the picture (38px) have their height; past
 * that the picture has room beside it.
 */
export const VOD_SIDE_WIDTH = "w-[max(clamp(264px,16vw,384px),min(100cqw-8px-(100cqh-310px)*16/9,420px))]";

/** The same in Clip Studio, whose streams (248px and an 8px gap) show from xl. */
export const CLIP_SIDE_WIDTH = `${VOD_SIDE_WIDTH} xl:w-[max(clamp(264px,16vw,384px),min(100cqw-264px-(100cqh-310px)*16/9,420px))]`;
/** Lower where its controls fit on one row, for a bigger picture. */
export const CLIP_TIMELINE_HEIGHT = "min-h-66 min-[1700px]:min-h-50";

/** The picture's place beside it: as wide as the page allows, giving up height to the timeline. On a small screen it stays on top while the cards scroll. */
/** `head`: a bar along the top of the same panel. */
export function PictureStage(props: { children: JSX.Element; head?: () => JSX.Element }) {
  const panel = "min-h-0 rounded-lg bg-(--plane-surface-1) max-lg:sticky max-lg:top-0 max-lg:z-30 max-lg:shrink-0 max-lg:rounded-none";
  const stage = "grid aspect-video min-h-0 w-full place-items-center lg:[container-type:size]";
  const picture = () => <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-black lg:w-[min(100cqw,100cqh*16/9)] max-lg:rounded-none">{props.children}</div>;
  return (
    <Show when={props.head} fallback={<div class={cx(panel, stage)}>{picture()}</div>}>
      {(head) => (
        <div class={cx(panel, "flex flex-col")}>
          {head()()}
          <div class={stage}>{picture()}</div>
        </div>
      )}
    </Show>
  );
}

/** The clips in it, as many across as fit. */
export const CLIP_CARDS = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] content-start items-start gap-2 p-2 pt-0.5";

/**
 * VOD Studio's row of three streams on a curve, left to right, in a VOD_PAGE. On a small screen they scroll.
 * `bleed`: as on the homepage, a bigger middle and sides gone by the page's edges, for pictures nobody has to read.
 */
export function StreamWall(props: { left?: JSX.Element; middle: JSX.Element; right?: JSX.Element; bleed?: boolean; class?: string }) {
  const card = "aspect-video w-[min(84cqw,420px)] shrink-0 snap-center max-lg:only:mx-auto lg:absolute lg:top-10 lg:h-[calc(var(--wall)*9/16)]";
  const side = () => cx(card, props.bleed ? "lg:w-[min(var(--wall),50cqw-var(--wall)/2+8px)]" : "lg:w-(--wall)");
  return (
    <div
      class={cx(
        "flex gap-3 max-lg:snap-x max-lg:snap-mandatory max-lg:overflow-x-auto max-lg:px-4 max-lg:[scrollbar-width:none] lg:relative lg:-my-10 lg:h-[calc(var(--wall)*9/16+80px)] lg:[perspective:82cqw]",
        props.bleed ? "[--turn:22deg] [--wall:max(300px,min(39cqw,62svh,760px))] lg:[mask-image:linear-gradient(90deg,transparent,#000_11%,#000_89%,transparent)]" : "[--turn:12deg] [--wall:min(29.6cqw,71svh)]",
        props.class,
      )}
    >
      <Show when={props.left}>
        <div class={cx(side(), "lg:right-[calc(50%+var(--wall)/2+16px)] lg:origin-right lg:[transform:rotateY(var(--turn))]")}>{props.left}</div>
      </Show>
      <div class={cx(card, "lg:left-1/2 lg:w-(--wall) lg:-translate-x-1/2")}>{props.middle}</div>
      <Show when={props.right}>
        <div class={cx(side(), "lg:left-[calc(50%+var(--wall)/2+16px)] lg:origin-left lg:[transform:rotateY(calc(var(--turn)*-1))]")}>{props.right}</div>
      </Show>
    </div>
  );
}

export function StreamWallSkeleton() {
  const block = () => <Bar class="size-full rounded-xl" />;
  return <StreamWall middle={block()} left={block()} right={block()} />;
}

function VodsSkeleton() {
  return (
    <div aria-hidden="true" class={cx(VOD_PAGE, "h-full")}>
      <div class={VOD_TOP}>
        <VodTitle />
        <Bar class="mt-5 h-14 w-full max-w-[600px] rounded-full" />
        <Bar class="mt-4 h-8 w-64 rounded-lg" />
      </div>
      <div class="mt-7">
        <StreamWallSkeleton />
      </div>
    </div>
  );
}

/** A thumbnail open in VOD Studio: its settings either side of the picture. */
function ThumbnailSkeleton() {
  const side = cx(STREAM_PANEL, "flex w-[clamp(264px,16vw,384px)] shrink-0 flex-col gap-3 p-3 max-lg:w-full");
  const Side = () => (
    <div class={side}>
      <For each={times(4)}>
        {() => (
          <div class="flex flex-col gap-2 border-t border-(--plane-border-subtle) pt-3 first:border-t-0 first:pt-0">
            <Bar class="h-2.5 w-14" />
            <Bar class="h-7" />
            <Bar class="h-7" />
          </div>
        )}
      </For>
    </div>
  );
  return (
    <div class="flex h-full gap-2 bg-(--plane-canvas) max-lg:flex-col-reverse max-lg:justify-end">
      <Side />
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-lg:contents">
        <div class={cx(STREAM_PANEL, "grid min-h-0 flex-1 place-items-center px-3 pt-10 pb-3 [container-type:size] max-lg:aspect-video max-lg:flex-none")}>
          <Bar class="aspect-video w-[min(100cqw,calc(100cqh*16/9))] rounded-none" />
        </div>
      </div>
      <Side />
    </div>
  );
}

/** A stream open in Clip Studio or VOD Studio, element for element: the streams (Clip Studio only), the picture over its timeline, and the clips. */
function ClipStreamSkeleton(props: { vods?: boolean; head?: () => JSX.Element }) {
  const streams = Math.max(1, Math.min(Number(storedValue(CLIPS_SHOWN_KEY)) || 0, 12));
  return (
    <div class="flex h-full gap-2 bg-(--plane-canvas) lg:[container-type:size] max-lg:flex-col">
      <Show when={!props.vods}>
        <div class={cx(STREAM_PANEL, "flex w-62 shrink-0 flex-col overflow-hidden max-xl:hidden")}>
          <p class="flex h-9.5 shrink-0 items-center px-3 text-[11px] font-semibold">
            <Words>{t("Streams")}</Words>
          </p>
          <div class="flex flex-col gap-0.5 p-1.5 pt-0">
            <For each={times(streams)}>
              {() => (
                <div class="flex items-center gap-2.5 p-1.5">
                  <Bar class="aspect-video w-16 shrink-0" />
                  <div class="min-w-0 flex-1">
                    <Line text="text-[11px] leading-4" bar="h-2.5 w-full" />
                    <Line text="text-[10px] leading-4" bar="h-2 w-2/3" />
                  </div>
                </div>
              )}
            </For>
          </div>
          <div class="mt-auto p-2">
            <Bar class="h-8 rounded-lg" />
          </div>
        </div>
      </Show>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-lg:contents">
        <Show when={props.head} fallback={<Bar class="aspect-video min-h-0 w-full rounded-lg max-lg:shrink-0 max-lg:rounded-none" />}>
          {(head) => (
            <PictureStage head={head()}>
              <Bar class="size-full rounded-none" />
            </PictureStage>
          )}
        </Show>
        <div class={cx(STREAM_PANEL, "@container flex flex-1 basis-0 flex-col max-lg:flex-none", props.vods ? "min-h-66" : CLIP_TIMELINE_HEIGHT)}>
          <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 p-1.5 max-lg:p-3 @min-[800px]:grid @min-[800px]:grid-cols-[1fr_auto_1fr]">
            <div class="ml-auto flex items-center gap-1 @min-[640px]:ml-0">
              <Bar class="size-8" />
              <Bar class="h-7 w-10" />
              <Bar class="h-7 w-14" />
              <Show when={!props.vods}>
                <Bar class="ml-1 h-7 w-36 @min-[1000px]:w-60 @max-[840px]:hidden" />
              </Show>
            </div>
            <div class="order-first flex items-center gap-2 @min-[800px]:order-none">
              <Bar class="h-2.5 w-11" />
              <Bar class="size-8" />
              <Bar class="size-8 rounded-full" />
              <Bar class="size-8" />
              <Bar class="h-2.5 w-11" />
            </div>
            <div class="flex w-full items-center justify-between gap-1.5 @min-[640px]:ml-auto @min-[640px]:w-auto @min-[640px]:justify-end">
              <Bar class="h-7 w-22" />
              <Bar class="h-7 w-34" />
            </div>
          </div>
          <div class="flex min-h-0 flex-1 basis-0 flex-col gap-2 p-2 pt-1 max-lg:h-64 max-lg:flex-none max-lg:p-3 max-lg:pt-0">
            <div class="flex shrink-0 items-center justify-between gap-3">
              <Bar class={cx("w-full min-w-0", props.vods ? "h-7 max-w-92" : "my-[11px] h-1.5 rounded-full")} />
              <Bar class={cx("h-7 shrink-0", props.vods ? "w-26" : "w-14")} />
            </div>
            <Show when={props.vods}>
              <Bar class="h-11 shrink-0" />
            </Show>
            <Bar class="min-h-24 flex-1" />
          </div>
        </div>
      </div>
      <div class={cx(STREAM_PANEL, "@container flex shrink-0 flex-col overflow-hidden max-lg:w-full", props.vods ? VOD_SIDE_WIDTH : CLIP_SIDE_WIDTH)}>
        <div class="flex h-9.5 shrink-0 items-center justify-between px-3">
          <Bar class="h-2.5 w-28" />
          <Bar class="h-6 w-22" />
        </div>
        <div class={props.vods ? "grid gap-2 p-2 pt-0.5 @min-[500px]:grid-cols-2" : CLIP_CARDS}>
          <For each={times(8)}>{() => <Bar class="aspect-video w-full shrink-0 rounded-lg" />}</For>
        </div>
      </div>
    </div>
  );
}
