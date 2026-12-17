/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import { toast } from "somoto";

import { SCAN_SAYS, SCAN_TITLE } from "@/components/clips/find-clips";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import {
  broadcastDetail,
  clockOf,
  deletePart,
  lengthOf,
  nextPart,
  savePart,
  type VodMoment,
  type BroadcastDetail,
  type Chapter,
  type StreamFacts,
  type VodRange,
  type VodSplit,
  splitStream,
} from "@/lib/vod-studio";

import { VodCut, type CutRange } from "./vod-cut";
import { MomentMark, StreamMoments } from "./vod-moments";
import { FIELD_HINT, FIELD_LABEL, PILL_MUTED, PILL_PRIMARY, StretchBadges, StretchFrame, VodPartCard, streamLine } from "./vod-parts";
import { settingsOf, useVods } from "./vod-shared";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
const everyHours = (count: number | undefined) => (count ? t("{count, plural, one {Every hour} other {Every # hours}}", { count }) : "");
const PANE_SECTION = "flex flex-col gap-3 border-t border-(--plane-border-subtle) pt-6 first:border-t-0 first:pt-0";
const VIEWS = [
  { value: "videos" as const, label: msg("Videos") },
  { value: "moments" as const, label: msg("Moments") },
];
const WAITING = [
  { value: "cut" as const, label: msg("Cut it") },
  { value: "keep" as const, label: msg("Keep it") },
];
/** Shorter than this, a waiting screen isn't worth cutting. */
const LEAST_WAITING = 60;

const factsOfStream = (detail: BroadcastDetail): StreamFacts => ({
  title: detail.stream.title,
  createdAt: detail.stream.createdAt,
  expiresAt: detail.stream.expiresAt,
  seconds: detail.stream.seconds,
  game: detail.stream.game,
  thumb: detail.stream.thumb,
});

export function VodStreamView(props: { vod: string }) {
  const vods = useVods();
  const [detail] = createResource(() => props.vod, broadcastDetail);

  return (
    <Switch>
      <Match when={detail.loading}>
        <PageSkeleton kind="vods" />
      </Match>
      <Match when={detail.error}>
        <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 pb-[12vh] text-center">
          <p class="max-w-sm text-sm text-destructive" role="alert">
            {detail.error instanceof Error ? detail.error.message : t("Twitch didn't answer. Try again in a moment.")}
          </p>
          <button type="button" class={PILL_MUTED} onClick={() => vods.go({ stream: null })}>
            {t("Back")}
          </button>
        </div>
      </Match>
      <Match when={detail()}>{(found) => <StreamPage detail={found()} />}</Match>
    </Switch>
  );
}

/** A stream as Clip Studio's editor lays out a clip: the stream and its videos in the middle, how it's split in the pane beside them. */
function StreamPage(props: { detail: BroadcastDetail }) {
  const vods = useVods();
  const stream = () => props.detail.stream;
  const seconds = () => stream().seconds;
  const settings = () => settingsOf(vods.channel());
  const [split, setSplit] = createSignal<VodSplit>(settings().split === "manual" ? "whole" : settings().split);
  const [hours, setHours] = createSignal(settings().hours);
  const [params] = useSearchParams<{ cut?: string }>();
  const [editing, setEditing] = createSignal<CutRange | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [view, setView] = createSignal<"videos" | "moments">("videos");

  const heard = () => vods.streams().find((one) => one.vod === stream().id && one.channel_id === vods.channel()?.id);
  const moments = createMemo(() => vods.moments().filter((moment) => moment.stream_id === heard()?.id).sort((a, b) => a.start_s - b.start_s));
  /** Where talking starts, once the stream is heard and has a waiting screen worth cutting. */
  const waitingEnds = () => {
    const at = heard()?.starts_s ?? 0;
    return at >= LEAST_WAITING ? at : null;
  };
  const cutsWaiting = () => settings().waiting !== "keep";

  const saved = createMemo(() =>
    vods
      .parts()
      .filter((part) => part.vod === stream().id && part.channel_id === vods.channel()?.id && part.state !== "dismissed")
      .sort((a, b) => a.start_s - b.start_s),
  );
  const drafts = createMemo(() => {
    const ranges = splitStream(seconds(), props.detail.chapters, split(), hours());
    const from = cutsWaiting() ? waitingEnds() : null;
    return from === null ? ranges : ranges.map((range) => (range.start === 0 && range.end - from >= 60 ? { ...range, start: from } : range));
  });

  /** The channel's choice, and this stream's first video moved to match if it isn't on its way yet. */
  const setWaiting = (waiting: "cut" | "keep") =>
    act(async () => {
      await vods.saveSettings({ waiting });
      const channel = vods.channel();
      const from = waitingEnds();
      if (!channel || from === null) return;
      const [was, now] = waiting === "cut" ? [0, from] : [from, 0];
      for (const part of saved()) {
        if (part.state === "suggested" && part.start_s === was && part.end_s - now >= 60) await savePart(channel.id, stream().id, factsOfStream(props.detail), { id: part.id, start: now, end: part.end_s, label: part.label });
      }
    });
  /** Saved parts once there are any; until then, the split being looked at. */
  const ranges = (): VodRange[] => (saved().length ? saved().map((part) => ({ start: part.start_s, end: part.end_s, label: part.label })) : drafts());

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  /** Saved parts not yet sent give way to the split; ones on their way or sent stay. */
  const resplit = () =>
    act(async () => {
      const channel = vods.channel();
      if (!channel) return;
      const kept = saved().filter((part) => part.state !== "suggested" && part.state !== "failed");
      for (const part of saved()) if (part.state === "suggested" || part.state === "failed") await deletePart(part.id);
      for (const range of drafts()) {
        if (kept.some((part) => part.start_s < range.end && part.end_s > range.start)) continue;
        await savePart(channel.id, stream().id, factsOfStream(props.detail), range);
      }
    });

  const saveRange = (range: CutRange) =>
    act(async () => {
      const channel = vods.channel();
      if (!channel) return;
      await savePart(channel.id, stream().id, factsOfStream(props.detail), { id: range.id ?? undefined, start: range.start, end: range.end, label: range.label });
      vods.go({ cut: null });
    });

  const keepDrafts = () =>
    act(async () => {
      const channel = vods.channel();
      if (!channel || saved().length) return;
      for (const draft of drafts()) await savePart(channel.id, stream().id, factsOfStream(props.detail), draft);
    });

  // The part being cut is in the address, so Back closes it; a new one starts as the stream's first ten minutes.
  createEffect(
    on(
      () => params.cut,
      (cut) => {
        if (!cut || stream().live) return setEditing(null);
        if (cut === "new") {
          const { start, end } = nextPart(seconds(), props.detail.chapters, saved().map((part) => part.end_s), cutsWaiting() ? waitingEnds() : null);
          return setEditing({ id: null, start, end, label: "" });
        }
        const part = saved().find((one) => one.id === cut);
        setEditing(part ? { id: part.id, start: part.start_s, end: part.end_s, label: part.label } : null);
      },
    ),
  );

  return (
    <Show
      when={editing()}
      fallback={
        <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
            <div class="mx-auto flex w-full max-w-[1180px] flex-col gap-8 px-8 pt-8 pb-12 max-lg:px-4 max-lg:pt-5">
              <div class="flex items-start gap-4 max-sm:flex-col">
                <div class="min-w-0 flex-1">
                  <h2 class={cx(SCAN_TITLE, "line-clamp-2 break-words")} title={stream().title}>
                    {stream().title || t("Stream")}
                  </h2>
                  <p class={SCAN_SAYS}>{streamLine({ stream: factsOfStream(props.detail) })}</p>
                </div>
                <Show when={!stream().live}>
                  <button type="button" class={PILL_MUTED} disabled={busy()} onClick={() => vods.go({ cut: "new" })}>
                    {t("Add a part")}
                  </button>
                </Show>
              </div>

              <Show
                when={!stream().live}
                fallback={<p class="rounded-xl bg-(--plane-layer-1) px-4 py-3 text-sm text-muted-foreground inset-ring inset-ring-(--plane-border-subtle)">{t("This stream is still live. Its parts can be picked once it's over.")}</p>}
              >
                <Timeline
                  seconds={seconds()}
                  chapters={props.detail.chapters}
                  ranges={ranges()}
                  moments={moments()}
                  waitingEnds={cutsWaiting() ? waitingEnds() : null}
                />

                <div class="flex">
                  <PageToggle label={t("Show")} options={VIEWS} value={view()} onChange={setView} />
                </div>

                <Show when={view() === "moments"}>
                  <StreamMoments vod={stream().id} seconds={seconds()} facts={factsOfStream(props.detail)} heard={heard()} moments={moments()} saved={saved()} />
                </Show>

                <div class="flex flex-col gap-4" hidden={view() !== "videos"}>
                  <div class="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-4 gap-y-6">
                    <Show
                      when={saved().length}
                      fallback={
                        <For each={drafts()}>
                          {(range, index) => (
                            <article class="flex min-w-0 flex-col gap-3">
                              <div class="relative aspect-video overflow-hidden rounded-xl bg-(--plane-layer-3)">
                                <StretchFrame vod={stream().id} start={range.start} end={range.end} fallback={stream().thumb ?? null} />
                                <StretchBadges start={range.start} end={range.end} />
                              </div>
                              <p class="truncate px-0.5 text-sm font-medium text-foreground">{[drafts().length > 1 ? t("Part {n}", { n: index() + 1 }) : t("Whole stream"), range.label].filter(Boolean).join(" · ")}</p>
                            </article>
                          )}
                        </For>
                      }
                    >
                      <For each={saved()}>{(part) => <VodPartCard part={part} onEdit={() => vods.go({ cut: part.id })} />}</For>
                    </Show>
                  </div>
                </div>
              </Show>
            </div>
          </section>

          <Show when={!stream().live}>
            <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
                    <div class="border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
                      <p class="text-[18px] leading-6 font-medium text-foreground">{t("Split this stream")}</p>
                      <p class="mt-0.5 text-[13px] text-muted-foreground tabular-nums">{t("{count, plural, one {# video} other {# videos}}", { count: ranges().length })}</p>
                    </div>
                    <div class="flex min-h-0 flex-1 flex-col gap-6 px-6 py-6 lg:overflow-y-auto max-lg:px-4">
                      <section class={PANE_SECTION}>
                        <PageToggle label={t("Split this stream")} options={SPLITS} value={split()} onChange={setSplit} even />
                        <Show when={split() === "hours"}>
                          <Select<number>
                            options={HOURS}
                            value={hours()}
                            onChange={(count) => count && setHours(count)}
                            gutter={4}
                            itemComponent={(item) => <SelectItem item={item.item}>{everyHours(item.item.rawValue)}</SelectItem>}
                          >
                            <SelectTrigger aria-label={t("Hours a video")} class="h-8 border border-(--border-input) text-[13px]">
                              <SelectValue<number>>{(state) => everyHours(state.selectedOption())}</SelectValue>
                            </SelectTrigger>
                            <SelectPortal>
                              <SelectContent />
                            </SelectPortal>
                          </Select>
                        </Show>
                        <Show when={split() === "category"}>
                          <p class={FIELD_HINT}>{t("One video for each game or category, from Twitch's chapters.")}</p>
                        </Show>
                      </section>

                      <Show when={waitingEnds()}>
                        {(from) => (
                          <section class={PANE_SECTION}>
                            <span class={FIELD_LABEL}>{t("Waiting screen")}</span>
                            <PageToggle label={t("Waiting screen")} options={WAITING} value={cutsWaiting() ? "cut" : "keep"} onChange={(waiting) => void setWaiting(waiting)} even />
                            <p class={FIELD_HINT}>
                              {cutsWaiting()
                                ? t("You start talking at {at}, so the first video starts there.", { at: clockOf(from()) })
                                : t("The first video starts at 0:00, with the waiting screen.")}
                            </p>
                          </section>
                        )}
                      </Show>

                      <Show when={props.detail.chapters.length}>
                        <section class={PANE_SECTION}>
                          <span class={FIELD_LABEL}>{t("Chapters")}</span>
                          <ul class="-mx-1.5 -mt-1 flex flex-col gap-0.5">
                            <For each={props.detail.chapters}>
                              {(chapter) => (
                                <li class="flex min-w-0 items-center gap-3 rounded-lg p-1.5" title={`${chapter.game} · ${clockOf(chapter.start)} – ${clockOf(chapter.end)}`}>
                                  <BoxArt src={chapter.art} class="h-14" />
                                  <span class="flex min-w-0 flex-col gap-0.5">
                                    <span class="truncate text-sm text-foreground">{chapter.game || t("Stream")}</span>
                                    <span class="truncate text-[13px] text-muted-foreground tabular-nums">
                                      {clockOf(chapter.start)} · {spokenLength(chapter.end - chapter.start)}
                                    </span>
                                  </span>
                                </li>
                              )}
                            </For>
                          </ul>
                        </section>
                      </Show>
                    </div>
                    <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">
                      <Show
                        when={saved().length}
                        fallback={
                          <button type="button" class={PILL_PRIMARY} disabled={busy() || !drafts().length} onClick={() => void keepDrafts()}>
                            {t("Use these parts")}
                          </button>
                        }
                      >
                        <button type="button" class={PILL_MUTED} disabled={busy()} onClick={() => void resplit()}>
                          {t("Split again")}
                        </button>
                      </Show>
                    </div>
            </aside>
          </Show>
        </div>
      }
    >
      {(range) => (
        <VodCut
          vod={stream().id}
          seconds={seconds()}
          storyboard={stream().storyboard}
          thumb={stream().thumb ?? null}
          range={range()}
          busy={busy()}
          onChange={(next) => setEditing({ ...range(), ...next })}
          onCancel={() => vods.go({ cut: null })}
          onSave={() => void saveRange(range())}
        />
      )}
    </Show>
  );
}

/** The broadcast end to end: its categories below, its videos above. */
function Timeline(props: {
  seconds: number;
  chapters: readonly Chapter[];
  ranges: VodRange[];
  moments: VodMoment[];
  waitingEnds: number | null;
}) {
  const at = (seconds: number) => `${(Math.max(0, Math.min(props.seconds, seconds)) / Math.max(1, props.seconds)) * 100}%`;
  /** One video from where the stream starts to its end needs no row of its own. */
  const wholeStream = () => props.ranges.length === 1 && props.ranges[0].start <= (props.waitingEnds ?? 0) && props.ranges[0].end >= props.seconds;
  const width = (start: number, end: number) => (end < props.seconds ? `calc(${at(end - start)} - 4px)` : at(end - start));

  return (
    <div class="flex flex-col gap-2 select-none">
      <Show when={props.moments.length}>
        <div class="relative h-3 text-foreground">
          <For each={props.moments}>
            {(moment) => (
              <span class="absolute top-0.5 -translate-x-1/2" style={{ left: at(moment.start_s) }} title={`${moment.title} · ${clockOf(moment.start_s)} – ${clockOf(moment.end_s)}`}>
                <MomentMark asked={!!moment.asked} />
              </span>
            )}
          </For>
        </div>
      </Show>
      <Show when={!wholeStream()}>
        <div class="relative h-6">
          <For each={props.ranges}>
            {(range, index) => (
              <div class="@container absolute inset-y-0 flex items-center justify-center rounded-md bg-(--plane-layer-2) text-[12px] font-medium text-muted-foreground tabular-nums" style={{ left: at(range.start), width: width(range.start, range.end) }}>
                <span class="hidden truncate px-2 @min-[4.5rem]:block">{t("Part {n}", { n: index() + 1 })}</span>
                <span class="@min-[4.5rem]:hidden">{index() + 1}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="relative h-16">
        <For each={props.chapters}>
          {(chapter) => (
            <div
              class="@container absolute inset-y-0 flex items-center gap-3 overflow-hidden rounded-lg bg-(--plane-layer-2) px-1.5 inset-ring inset-ring-(--plane-border-subtle)"
              style={{ left: at(chapter.start), width: width(chapter.start, chapter.end) }}
              title={`${chapter.game} · ${clockOf(chapter.start)} – ${clockOf(chapter.end)}`}
            >
              <BoxArt src={chapter.art} class="hidden h-12 max-w-full @min-[1.5rem]:block" />
              <span class="hidden min-w-0 flex-col gap-0.5 @min-[8rem]:flex">
                <span class="truncate text-[13px] font-medium text-foreground">{chapter.game || t("Stream")}</span>
                <span class="truncate text-[12px] text-muted-foreground tabular-nums">{lengthOf(chapter.end - chapter.start)}</span>
              </span>
            </div>
          )}
        </For>
        <Show when={props.waitingEnds}>
          {(until) => (
            <div
              class="pointer-events-none absolute inset-y-0 left-0 rounded-l-lg bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_oklab,var(--foreground)_18%,transparent)_4px_6px)]"
              style={{ width: at(until()) }}
              title={t("Waiting screen, cut")}
            />
          )}
        </Show>
      </div>
      <div class="flex justify-between text-[12px] text-muted-foreground tabular-nums">
        <span>{props.waitingEnds === null ? "0:00" : t("0:00 · waiting screen until {at}, cut", { at: clockOf(props.waitingEnds) })}</span>
        <span>{clockOf(props.seconds)}</span>
      </div>
    </div>
  );
}

/** "7 hours 30 minutes", as Twitch writes a chapter's length. */
function spokenLength(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? t("{count, plural, one {# hour} other {# hours}}", { count: h }) : "", m ? t("{count, plural, one {# minute} other {# minutes}}", { count: m }) : ""].filter(Boolean).join(" ");
}

/** A category's cover, upright like Twitch's. */
function BoxArt(props: { src: string | null; class: string }) {
  return (
    <Show when={props.src} fallback={<span class={cx("aspect-[3/4] shrink-0 rounded-md bg-(--plane-layer-3)", props.class)} />}>
      {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class={cx("aspect-[3/4] shrink-0 rounded-md object-cover", props.class)} />}
    </Show>
  );
}
