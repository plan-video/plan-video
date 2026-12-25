/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";

import { daysAgo } from "@/components/vods/vod-shared";
import { clock, type ClipStream } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { newStreams, removedStreams } from "@/lib/new-streams";
import { streamChannels, type StreamChannel } from "@/lib/stream-channels";
import type { ChannelStream } from "@/lib/stream-clips";

import { queuedScans, runningScan } from "./background-scan";
import { CARD_GRID, ChannelCard, listingOf } from "./channels";
import { sourceUrl } from "./sources";
import { quietTitle } from "./stream-picker";

/** Every channel is read for the row, so they're asked less often than one channel's own page. */
const FRESH_MS = 15 * 60_000;
/** A channel slower than this is left for the next visit, so cards never move once they're shown. */
const PATIENCE_MS = 8000;

const inTime = <T,>(work: Promise<T>) => Promise.race([work, new Promise<undefined>((done) => setTimeout(done, PATIENCE_MS))]).catch(() => undefined);

/** The channels' latest streams with no clips found in them yet. `on` is whether the page shows them now. */
export function createNewStreams(options: { on(): boolean; streams(): ClipStream[] }) {
  const [read, setRead] = createSignal<{ id: string; streams: ChannelStream[] }[]>();
  let run = 0;
  const load = async () => {
    const mine = ++run;
    const found = await Promise.all(
      streamChannels().map(async ({ id, source, login }) => ({ id, streams: (await inTime(listingOf({ id, source, login }, FRESH_MS)))?.streams ?? [] })),
    );
    if (mine === run) setRead(found);
  };
  const channels = () => (options.on() ? streamChannels().map((channel) => channel.id).join(" ") : "");
  createEffect(on(channels, (ids) => ids && void load()));
  // A tab left open overnight still says what's new in the morning.
  onMount(() => {
    const onVisible = () => document.visibilityState === "visible" && channels() && void load();
    document.addEventListener("visibilitychange", onVisible);
    onCleanup(() => document.removeEventListener("visibilitychange", onVisible));
  });
  onCleanup(() => run++);

  // As text, so a scan's progress doesn't draw the cards again.
  const done = createMemo(() => options.streams().map((stream) => stream.video.id).join(" "));
  const scans = createMemo(() => [runningScan()?.video?.id, runningScan()?.link, ...queuedScans().map((scan) => scan.link)].filter(Boolean).join(" "));

  const list = (count: number) => {
    const skip = new Set([...removedStreams(), ...done().split(" "), ...scans().split(" ")]);
    const listings = streamChannels().flatMap((channel) => {
      const streams = read()?.find((entry) => entry.id === channel.id)?.streams;
      return streams ? [{ channel, streams }] : [];
    });
    return newStreams(listings, (stream) => skip.has(stream.id) || skip.has(sourceUrl(stream.id, stream.source)), count);
  };
  return { list, loading: () => !!channels() && !read() };
}

const MIN_CARD = 300;
const GAP = 2;

/** One row of them. `above` is how many cards the row over it holds, so the two line up. */
export function NewStreams(props: {
  news: ReturnType<typeof createNewStreams>;
  above: number;
  list: boolean;
  /** Whether to hold their place while they're read. */
  hold: boolean;
  onFindStream(stream: ChannelStream, channel: StreamChannel): void;
}) {
  let box!: HTMLDivElement;
  const [width, setWidth] = createSignal(0);
  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    onCleanup(() => observer.disconnect());
  });
  const columns = () => {
    const fit = Math.max(1, Math.floor((width() + GAP) / (MIN_CARD + GAP)));
    return props.above > 3 && props.above < fit ? props.above : fit;
  };
  const count = () => (props.list ? 5 : columns() < 3 ? 4 : columns());
  const shown = createMemo(() => (width() ? props.news.list(count()) : []));
  const holding = () => props.hold && props.news.loading();
  const grid = () => ({ class: props.list ? "flex flex-col gap-0.5" : CARD_GRID, style: props.list ? undefined : { "grid-template-columns": `repeat(${columns()}, minmax(0, 1fr))` } });
  return (
    <div ref={box}>
      <Show when={shown().length || holding()}>
        <div class="flex flex-col gap-3 pt-5">
          <div class="flex min-h-7 items-center px-2">
            <h3 class="text-sm font-medium text-foreground">{t("New streams")}</h3>
          </div>
          <div {...grid()} aria-busy={holding()}>
            <Show
              when={!holding()}
              fallback={
                <For each={Array.from({ length: count() })}>
                  {() => (
                    <div class={cx("flex px-2 pt-2", props.list ? "items-center gap-4 pb-2" : "flex-col gap-3 pb-3")} aria-hidden="true">
                      <span class={cx("aspect-video rounded-md bg-(--plane-layer-2)", props.list ? "w-28 shrink-0" : "w-full")} />
                      <span class="mx-2 h-3 w-1/2 rounded bg-(--plane-layer-2)" />
                    </div>
                  )}
                </For>
              }
            >
              <For each={shown()}>
                {({ stream, channel }) => (
                  <ChannelCard
                    item={{ ...stream, title: quietTitle(stream.title) }}
                    list={props.list}
                    badge={props.list ? channel.name : undefined}
                    detail={props.list ? [daysAgo(stream.createdAt), clock(stream.seconds)] : [channel.name, daysAgo(stream.createdAt), clock(stream.seconds)]}
                    action={t("Find clips")}
                    onClick={() => props.onFindStream(stream, channel)}
                  />
                )}
              </For>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  );
}
