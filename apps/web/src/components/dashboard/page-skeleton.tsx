/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Switch, type JSX } from "solid-js";

import { defaultCalendarView, isCalendarView } from "@/components/calendar/default-view";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { isPhone } from "@/lib/phone";

import type { DashboardView } from "./types";

export type SkeletonKind = "cards" | "list" | "week" | "month" | "settings" | "analytics" | "billing" | "clips" | "vods";

/** `calendarView` is the `?view=` of the calendar or the queue. */
export function skeletonFor(view: DashboardView, calendarView?: string): SkeletonKind {
  if ((view === "calendar" || view === "queue") && isPhone()) return "list";
  if (view === "calendar") return isCalendarView(calendarView) ? calendarView : defaultCalendarView();
  if (view === "clips") return "clips";
  if (view === "vods") return "vods";
  if (view === "projects" || view === "trash" || view === "media" || view === "templates" || view === "vault" || view === "plugs") return "cards";
  if (view === "queue") return calendarView === "list" ? "list" : "month";
  if (view === "notifications" || view === "posts" || view === "scheduled" || view === "posted" || view === "drafts" || view === "failed") return "list";
  if (view.startsWith("analytics")) return "analytics";
  if (view === "billing") return "billing";
  return "settings";
}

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

export function PageSkeleton(props: { kind: SkeletonKind }) {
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
          <div class="grid h-full grid-cols-7 grid-rows-[2.25rem_repeat(5,minmax(0,1fr))] border-t border-(--plane-border-subtle)">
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
          <div class="grid h-full grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] grid-rows-[3rem_minmax(0,1fr)] border-t border-(--plane-border-subtle)">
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
          <div class="mx-auto flex w-full max-w-6xl flex-col gap-3 px-6 pt-5">
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              <For each={times(4)}>
                {() => (
                  <div class="flex flex-col gap-3 rounded-xl border border-(--plane-border-subtle) p-4">
                    <Bar class="h-2.5 w-16" />
                    <Bar class="h-6 w-24" />
                  </div>
                )}
              </For>
            </div>
            <Bar class="h-64 w-full rounded-xl" />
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
        <Match when={props.kind === "vods"}>
          <VodsSkeleton />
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

/** How many streams VOD Studio's To publish listed last time, so its skeleton knows whether it was empty. */
export const VODS_WAITING_KEY = "plan.vods-waiting";

type VodPage = "publish" | "streams" | "settings" | "stream" | "cut";

function vodPageOf(search: string): VodPage {
  const params = new URLSearchParams(search);
  if (params.get("stream")) return params.get("cut") ? "cut" : "stream";
  const tab = params.get("tab");
  return tab === "streams" || tab === "settings" ? tab : "publish";
}

const VOD_PANE = "flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:hidden";
const VOD_COLUMN = "mx-auto flex w-full max-w-[1180px] flex-col px-8 max-lg:px-4";
const CHAT_WIDTHS = [62, 38, 80, 45, 70, 28, 55, 90, 40, 66, 34, 75, 50, 85, 30, 60, 44, 72, 36, 58, 82, 48, 26, 68];

/** A VOD Studio page's title and the line under it. */
function VodTitle(props: { button?: string }) {
  return (
    <div class="flex items-start gap-4">
      <div class="min-w-0 flex-1">
        <Line text="text-[28px] leading-[1.15] max-lg:text-[24px]" bar="h-[0.7em] w-[min(32rem,70%)]" />
        <Line text="mt-1.5 text-[15px] leading-[1.5]" bar="h-[0.7em] w-60" />
      </div>
      {props.button ? <Bar class={cx("h-9 shrink-0", props.button)} /> : null}
    </div>
  );
}

/** The pane beside a stream, a part or the settings: its title, what's in it, and its footer. */
function VodPaneSkeleton(props: { title: string; children: JSX.Element; footer?: boolean }) {
  return (
    <aside class={VOD_PANE}>
      <div class="border-b border-(--plane-border-subtle) px-6 py-5">
        <p class="text-[18px] leading-6 font-medium">
          <Words>{props.title}</Words>
        </p>
        <Line text="mt-0.5 text-[13px]" bar="h-2.5 w-16" />
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden px-6 py-6">{props.children}</div>
      {props.footer ? (
        <div class="flex justify-end border-t border-(--plane-border-subtle) px-6 py-4">
          <Bar class="h-9 w-36" />
        </div>
      ) : null}
    </aside>
  );
}

/** Parts as the stream page and To publish show them: a frame, and its name under it. */
function VodPartsSkeleton(props: { count: number; class?: string }) {
  return (
    <div class={cx("grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] content-start gap-x-4 gap-y-6", props.class)}>
      <For each={times(props.count)}>
        {() => (
          <div class="flex min-w-0 flex-col gap-3">
            <Bar class="aspect-video w-full rounded-xl" />
            <div class="px-0.5">
              <Line text="text-sm" bar="h-3 w-1/2" />
              <Line text="mt-0.5 text-xs" bar="h-2.5 w-1/3" />
            </div>
          </div>
        )}
      </For>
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

/** Whichever VOD Studio page is opening, element for element: the address says which. */
function VodsSkeleton() {
  const page = vodPageOf(location.search);
  return (
    <div class="flex h-full min-h-0">
      <Switch>
        <Match when={page === "stream"}>
          <section class="flex min-w-0 flex-1 flex-col">
            <div class={cx(VOD_COLUMN, "gap-8 pt-8 max-lg:pt-5")}>
              <VodTitle button="w-28" />
              <div class="flex flex-col gap-2">
                <Bar class="h-16 rounded-lg" />
                <div class="flex justify-between">
                  <Line text="text-[12px]" bar="h-2.5 w-8" />
                  <Line text="text-[12px]" bar="h-2.5 w-14" />
                </div>
              </div>
              <Bar class="h-7 w-[8.5rem] rounded-lg" />
              <VodPartsSkeleton count={3} />
            </div>
          </section>
          <VodPaneSkeleton title={t("Split this stream")} footer>
            <Bar class="h-7 w-full rounded-lg" />
            <div class="flex flex-col gap-3 border-t border-(--plane-border-subtle) pt-6">
              <Line text="text-[13px]" bar="h-2.5 w-20" />
              <For each={times(3)}>
                {() => (
                  <div class="flex items-center gap-3 py-1.5">
                    <Bar class="aspect-[3/4] h-14 shrink-0" />
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <Line text="text-sm" bar="h-3 w-1/2" />
                      <Line text="text-[13px]" bar="h-2.5 w-1/3" />
                    </div>
                  </div>
                )}
              </For>
            </div>
          </VodPaneSkeleton>
        </Match>
        <Match when={page === "cut"}>
          <section class="flex min-w-0 flex-1 flex-col">
            <div class={cx(VOD_COLUMN, "gap-4 pt-6 max-lg:pt-4")}>
              <Bar class="aspect-video w-full rounded-xl" />
              <div class="flex flex-col gap-1">
                <div class="flex h-5 justify-between">
                  <For each={times(7)}>{() => <Bar class="h-2.5 w-8" />}</For>
                </div>
                <Bar class="h-14 rounded-lg" />
              </div>
              <div class="flex items-center gap-1">
                <Bar class="h-7 w-24" />
                <Bar class="h-7 w-24" />
                <Bar class="h-3 w-8" />
                <Bar class="ml-auto h-7 w-52" />
                <Bar class="h-7 w-14" />
                <Bar class="h-7 w-[4.25rem]" />
              </div>
            </div>
          </section>
          <aside class={VOD_PANE}>
            <div class="border-b border-(--plane-border-subtle) px-6 py-5">
              <p class="text-[18px] leading-6 font-medium">
                <Words>{t("Chat")}</Words>
              </p>
              <p class="mt-0.5 text-[13px]">
                <Words>{t("As it went, up to where the video is.")}</Words>
              </p>
            </div>
            <div class="flex min-h-0 flex-1 flex-col overflow-hidden px-4 py-3">
              <For each={CHAT_WIDTHS}>
                {(width) => (
                  <div class="flex gap-2.5 px-2 py-1">
                    <Line text="text-[13px] leading-5" bar="h-2.5 w-9" />
                    <span class="flex min-w-0 flex-1 items-center text-[13px] leading-5">
                      {"\u200b"}
                      <Bar class="h-2.5" style={{ width: `${width}%` }} />
                    </span>
                  </div>
                )}
              </For>
            </div>
          </aside>
        </Match>
        <Match when={page === "settings"}>
          <section class="flex min-w-0 flex-1 flex-col overflow-y-hidden [scrollbar-gutter:stable]">
            <div class={cx(VOD_COLUMN, "gap-6 pt-8 max-lg:pt-5")}>
              <VodTitle button="h-7 w-36 rounded-lg" />
              <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
                <div class="flex min-w-0 flex-col gap-3">
                  <Bar class="aspect-video w-full rounded-xl" />
                  <Line text="text-xs" bar="h-2.5 w-3/5" />
                </div>
                <div class="flex flex-col gap-5 max-xl:hidden">
                  <div class="flex flex-col gap-2">
                    <Line text="text-[13px]" bar="h-2.5 w-12" />
                    <Bar class="h-8 w-full rounded-lg" />
                    <Bar class="h-8 w-full rounded-lg" />
                  </div>
                  <div class="flex flex-col gap-2">
                    <Line text="text-[13px]" bar="h-2.5 w-14" />
                    <div class="flex gap-2">
                      <For each={times(8)}>{() => <Bar class="size-5 rounded-full" />}</For>
                    </div>
                  </div>
                  <For each={times(2)}>
                    {() => (
                      <div class="flex flex-col gap-2">
                        <Line text="text-[13px]" bar="h-2.5 w-20" />
                        <div class="grid grid-cols-4 gap-1.5">
                          <Bar class="aspect-square rounded-lg" />
                          <Bar class="aspect-square rounded-lg" />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </section>
          <aside class={VOD_PANE}>
            <div class="flex items-center gap-3 border-b border-(--plane-border-subtle) px-6 py-5">
              <Bar class="size-10 shrink-0 rounded-full" />
              <div class="min-w-0 flex-1">
                <Line text="text-[18px] leading-6" bar="h-3.5 w-32" />
                <Line text="text-[13px]" bar="h-2.5 w-20" />
              </div>
            </div>
            <div class="flex flex-col gap-6 px-6 py-6">
              <For each={times(4)}>
                {() => (
                  <div class="flex flex-col gap-3 border-t border-(--plane-border-subtle) pt-6 first:border-t-0 first:pt-0">
                    <Line text="text-[13px]" bar="h-2.5 w-28" />
                    <Bar class="h-10 w-full rounded-lg" />
                    <Line text="text-[13px]" bar="h-2.5 w-4/5" />
                  </div>
                )}
              </For>
            </div>
          </aside>
        </Match>
        <Match when={page === "streams"}>
          <div class="min-h-0 flex-1 overflow-hidden px-6 pt-6 [scrollbar-gutter:stable] max-md:px-3">
            <StreamCardsSkeleton />
          </div>
        </Match>
        <Match when={page === "publish" && !Number(storedValue(VODS_WAITING_KEY))}>
          <div class="flex min-h-0 flex-1 items-center justify-center px-6 pb-[12vh]">
            <div class="flex max-w-sm flex-col items-center text-center">
              <Bar class="size-10 rounded-xl" />
              <p class="mt-5 text-[24px] leading-tight font-normal tracking-[-0.02em]">
                <Words>{t("Nothing to publish yet")}</Words>
              </p>
              <p class="mt-2 text-sm text-balance">
                <Words>{t("Open a stream to pick its parts, or turn on automatic replays in Settings.")}</Words>
              </p>
              <Bar class="mt-6 h-9 w-28" />
            </div>
          </div>
        </Match>
        <Match when={page === "publish"}>
          <aside class="flex w-[clamp(264px,16vw,340px)] shrink-0 flex-col border-r border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-r-0">
            <div class="flex h-11 shrink-0 items-center border-b border-(--plane-border-subtle) pr-2 pl-4">
              <p class="text-sm font-medium">
                <Words>{t("Streams")}</Words>
              </p>
            </div>
            <div class="flex flex-col gap-0.5 p-2">
              <For each={times(5)}>
                {() => (
                  <div class="flex items-stretch gap-2.5 p-1.5">
                    <Bar class="aspect-video w-[clamp(96px,38%,144px)] shrink-0" />
                    <div class="flex min-w-0 flex-1 flex-col justify-between gap-0.5 pb-1">
                      <div>
                        <Line text="text-xs" bar="h-2.5 w-full" />
                        <Line text="text-xs" bar="h-2.5 w-2/3" />
                      </div>
                      <Line text="text-xxs" bar="h-2 w-12" />
                    </div>
                  </div>
                )}
              </For>
            </div>
          </aside>
          <section class="flex min-w-0 flex-1 flex-col max-lg:hidden">
            <div class="px-8 pt-8">
              <VodTitle button="w-32" />
            </div>
            <VodPartsSkeleton count={3} class="px-8 pt-6" />
          </section>
        </Match>
      </Switch>
    </div>
  );
}

/** Stream Clipper's start page, element for element. */
function ClipsSkeleton() {
  const shown = storedValue(CLIPS_SHOWN_KEY);
  const count = Math.min(Number(shown) || 0, 12);
  const list = storedValue("plan.clips-view") === "list";
  const channels = Number(storedValue(CLIPS_CHANNELS_KEY)) || 0;
  const onChannel = channels > 0 && (storedValue(CLIPS_TAB_KEY) ?? "recent") !== "recent";
  const alone = shown === null && !channels;
  return (
    <div class="flex h-full flex-col">
      <div class={cx("flex w-full flex-col items-center px-6 pt-16 pb-16 max-md:px-4 max-md:pt-10", alone && "my-auto pb-28 max-md:pb-20")}>
        <Bar class="size-10 rounded-xl max-md:size-8" />
        <p class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance max-md:mt-4 max-md:text-[28px]">
          <Words>{t("Turn streams and videos into clips")}</Words>
        </p>
        <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
          <div class="flex h-14 items-center gap-2 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) pr-3 pl-6">
            <p class="min-w-0 flex-1 truncate text-[15px]">
              <Words>{t("Paste a stream link or add a video")}</Words>
            </p>
            <Bar class="size-8 shrink-0 rounded-full" />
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
        {channels ? null : (
          <div class="mt-5 flex justify-center">
            <span class="flex h-7 items-center gap-1 pl-1.5 text-xs font-450">
              <Bar class="size-5" />
              <Words>{t("Add your channel")}</Words>
            </span>
          </div>
        )}
        {shown !== null || channels ? (
          <section class="mt-16 flex w-full flex-col gap-3 max-md:mt-12">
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
              <div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start items-start gap-x-0.5 gap-y-3 max-sm:grid-cols-1">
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
