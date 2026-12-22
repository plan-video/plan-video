/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Index, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup } from "solid-js";
import Sparkles from "lucide-solid/icons/sparkles";
import { toast } from "somoto";

import { SCAN_SAYS, SCAN_TITLE } from "@/components/clips/find-clips";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import {
  broadcastDetail,
  clockOf,
  deletePart,
  hearStream,
  lengthOf,
  nextPart,
  partOfMoment,
  playsGames,
  savePart,
  vodsOutShown,
  type VodMoment,
  type BroadcastDetail,
  type Chapter,
  type VodRange,
  type VodSplit,
  splitByLengths,
  splitStream,
} from "@/lib/vod-studio";
import { chatLookOf } from "@/lib/vod-chat-draw";
import { factsOfBroadcast, LEAST_HEARD_ON, WORTH_HEARING_ON } from "@/lib/vod-rules";

import { VodCut, type CutRange } from "./vod-cut";
import { HearingStatus, StreamFound, cutOfMoment } from "./vod-moments";
import { FIELD_LABEL, LengthBadge, LiveLine, PILL_MUTED, PILL_PRIMARY, SMALL_PRIMARY, StretchFrame, VideoFrame, VodPartCard, streamLine, stretchOf } from "./vod-parts";
import { momentOfCut, publishRoute, settingsOf, useVods } from "./vod-shared";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
];
/** 0 is Custom: a length for each video. */
const HOURS = [1, 2, 3, 4, 6, 8, 12, 0];
const everyHours = (count: number | undefined) => (count === 0 ? t("Custom") : count ? t("{count, plural, one {Every hour} other {Every # hours}}", { count }) : "");
const LENGTHS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720].map((minutes) => minutes * 60);
const MOST_LENGTHS = 20;
const SPLIT_CARD = "flex min-w-0 items-center gap-2 rounded-lg border p-1.5";
const STEP = "grid h-full w-6 place-items-center text-[15px] text-(--plane-text-secondary) outline-none hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";

/** A frame from the middle of a part, small, as the split's cards show it. */
function SplitFrame(props: { vod: string; range: VodRange | undefined; fallback: string | null; dim?: boolean }) {
  return (
    <span class="relative aspect-video w-16 shrink-0 overflow-hidden rounded-[4px] bg-(--plane-layer-3)">
      <Show when={props.range}>{(range) => <StretchFrame vod={props.vod} start={range().start} end={range().end} fallback={props.fallback} dim={props.dim} />}</Show>
    </span>
  );
}
const SECTION = "flex items-center gap-2 text-[15px] font-medium text-foreground";
const PANE_SECTION = "flex flex-col gap-3 border-t border-(--plane-border-subtle) pt-6 first:border-t-0 first:pt-0";

/** The videos a split makes, drawn along the stream. */
function SplitBar(props: { seconds: number; ranges: VodRange[]; picked: boolean }) {
  return (
    <span aria-hidden="true" class="flex h-2.5 w-24 shrink-0 gap-0.5">
      <Show when={(props.ranges[0]?.start ?? 0) > 0}>
        <span style={{ flex: `${props.ranges[0]!.start} 0 0` }} />
      </Show>
      <For each={props.ranges}>
        {(range) => <span class={cx("min-w-[3px] rounded-[3px] transition-colors", props.picked ? "bg-primary" : "bg-(--plane-border-strong)")} style={{ flex: `${range.end - range.start} 0 0` }} />}
      </For>
    </span>
  );
}
const WAITING = [
  { value: "cut" as const, label: msg("Cut it") },
  { value: "keep" as const, label: msg("Keep it") },
];
/** Shorter than this, a waiting screen isn't worth cutting. */
const LEAST_WAITING = 60;

/** A new part of a stream that's still live starts as its last minutes: what just happened is what's wanted. */
const LIVE_PART = 600;

export function VodStreamView(props: { vod: string }) {
  const vods = useVods();
  const [detail, { mutate }] = createResource(() => props.vod, broadcastDetail);
  const latest = async () => {
    const vod = props.vod;
    const found = await broadcastDetail(vod);
    if (props.vod === vod) mutate(found);
  };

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
      <Match when={detail()}>{(found) => <StreamPage detail={found()} onLatest={latest} />}</Match>
    </Switch>
  );
}

/** A stream as Clip Studio's editor lays out a clip: the stream and its videos in the middle, how it's split in the pane beside them. */
function StreamPage(props: { detail: BroadcastDetail; onLatest(): Promise<void> }) {
  const vods = useVods();
  const stream = () => props.detail.stream;
  const seconds = () => stream().seconds;
  const settings = () => settingsOf(vods.channel());
  const [split, setSplit] = createSignal<VodSplit>(settings().split === "manual" ? "whole" : settings().split);
  const [hours, setHours] = createSignal(settings().hours);
  const [custom, setCustom] = createSignal(false);
  const [lengths, setLengths] = createSignal([3600]);
  const [params] = useSearchParams<{ cut?: string; at?: string }>();
  const [editing, setEditing] = createSignal<CutRange | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [hoveredChapter, setHoveredChapter] = createSignal<number | null>(null);

  const heard = () => vods.streams().find((one) => one.vod === stream().id && one.channel_id === vods.channel()?.id);
  const listening = () => {
    const one = heard();
    return one && one.state !== "ready" && one.state !== "failed" ? one : undefined;
  };
  const moments = createMemo(() => vods.moments().filter((moment) => moment.stream_id === heard()?.id).sort((a, b) => a.start_s - b.start_s));
  const highlights = createMemo(() => moments().filter((moment) => moment.kind !== "game"));
  const games = createMemo(() => moments().filter((moment) => moment.kind === "game"));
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
  /** The videos `kind` would make of this stream. */
  const draftsFor = (kind: VodSplit) => {
    const from = cutsWaiting() ? waitingEnds() : null;
    if (kind === "hours" && custom()) return splitByLengths(seconds(), from ?? 0, lengths());
    const ranges = splitStream(seconds(), props.detail.chapters, kind, hours());
    return from === null ? ranges : ranges.map((range) => (range.start === 0 && range.end - from >= 60 ? { ...range, start: from } : range));
  };
  const drafts = createMemo(() => draftsFor(split()));

  /** The channel's choice, and this stream's first video moved to match if it isn't on its way yet. */
  const setWaiting = (waiting: "cut" | "keep") =>
    act(async () => {
      await vods.saveSettings({ waiting });
      const channel = vods.channel();
      const from = waitingEnds();
      if (!channel || from === null) return;
      const [was, now] = waiting === "cut" ? [0, from] : [from, 0];
      for (const part of saved()) {
        if (part.state === "suggested" && part.start_s === was && part.end_s - now >= 60) await savePart(channel.id, stream().id, factsOfBroadcast(stream()), { id: part.id, start: now, end: part.end_s, label: part.label });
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
      if (!vodsOutShown(error)) toast.error(error instanceof Error ? error.message : String(error));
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
        await savePart(channel.id, stream().id, factsOfBroadcast(stream()), range);
      }
    });

  const hear = () =>
    act(async () => {
      const channel = vods.channel();
      if (!channel) return;
      if (stream().live) await props.onLatest();
      const before = heard();
      if (before?.state === "ready" && seconds() - before.seconds < LEAST_HEARD_ON) return void toast(t("Nothing new to listen to yet."));
      await hearStream(channel.id, stream().id, factsOfBroadcast(stream()), seconds());
    });
  /** The heard stream, when it goes on past where its moments were found. */
  const goesOn = () => {
    const one = heard();
    return one?.state === "ready" && (stream().live || seconds() - one.seconds >= WORTH_HEARING_ON) ? one : undefined;
  };
  const liveSays = () => {
    const length = lengthOf(seconds());
    if (listening()) return t("{length} so far", { length });
    const more = goesOn();
    return more ? t("{length} so far. Moments found up to {at}.", { length, at: clockOf(more.seconds) }) : t("{length} so far. Cut it, publish it and find its moments now.", { length });
  };

  const navigate = useNavigate();
  const saveRange = (range: CutRange, publish = false) =>
    act(async () => {
      const channel = vods.channel();
      if (!channel) return;
      const id = await savePart(channel.id, stream().id, factsOfBroadcast(stream()), {
        id: range.id ?? undefined,
        start: range.start,
        end: range.end,
        label: range.label,
        // Written only when it changes, so saving works the same for parts that never had chat.
        chat: range.chat !== (saved().find((part) => part.id === range.id)?.chat ?? false) ? range.chat : undefined,
      });
      if (publish) navigate(publishRoute({ id }));
      else vods.go({ cut: null });
    });

  const keepDrafts = () =>
    act(async () => {
      const channel = vods.channel();
      if (!channel || saved().length) return;
      for (const draft of drafts()) await savePart(channel.id, stream().id, factsOfBroadcast(stream()), draft);
    });

  /** Opening or publishing one of the split's videos keeps the split, as Use these parts does, so it has a part to open. */
  const openDraft = (index: number, publish = false) =>
    void keepDrafts().then(() => {
      const part = saved()[index];
      if (!part) return;
      if (publish) navigate(publishRoute(part));
      else vods.go({ cut: part.id });
    });
  /** A part on its way or sent can't be sent again from the cutting view. */
  const publishable = () => {
    const part = saved().find((one) => one.id === params.cut);
    return !part || part.state === "suggested" || part.state === "failed";
  };

  /** What was found and isn't one of the videos yet. */
  const left = createMemo(() => moments().filter((moment) => !partOfMoment(moment, saved())));
  let found: HTMLElement | undefined;
  createEffect(on(() => params.at, (at) => at === "found" && requestAnimationFrame(() => found?.scrollIntoView({ block: "start" }))));

  // A moment opened from a link may arrive after the page does. A memo, so saving the channel's settings (which
  // rebuilds `moments`) doesn't open the part afresh and lose what's being changed.
  const momentArrived = createMemo(() => moments().some((one) => one.id === momentOfCut(params.cut)));
  // The part being cut is in the address, so Back closes it.
  createEffect(
    on(
      [() => params.cut, momentArrived] as const,
      ([cut, arrived], before) => {
        if (!cut) return setEditing(null);
        // Its moment gave way to a longer one while it was being cut: what's being changed stays.
        if (before?.[0] === cut && !arrived) return;
        if (cut === "new") {
          if (stream().live) return setEditing({ id: null, start: Math.max(0, Math.floor(seconds()) - LIVE_PART), end: Math.floor(seconds()), label: "", chat: false });
          const { start, end } = nextPart(seconds(), props.detail.chapters, saved().map((part) => part.end_s), cutsWaiting() ? waitingEnds() : null);
          return setEditing({ id: null, start, end, label: "", chat: false });
        }
        const moment = moments().find((one) => one.id === momentOfCut(cut));
        if (moment) return setEditing({ id: null, start: moment.start_s, end: moment.end_s, label: moment.title, chat: false });
        const part = saved().find((one) => one.id === cut);
        setEditing(part ? { id: part.id, start: part.start_s, end: part.end_s, label: part.label, chat: part.chat ?? false } : null);
      },
    ),
  );

  return (
    <Show
      when={editing()}
      fallback={
        <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
            <div class="flex w-full flex-col gap-8 px-8 pt-8 pb-12 max-lg:px-4 max-lg:pt-5">
              <div class="flex items-start gap-4 max-sm:flex-col">
                <div class="min-w-0 flex-1">
                  <h2 class={cx(SCAN_TITLE, "line-clamp-2 break-words")} title={stream().title}>
                    {stream().title || t("Stream")}
                  </h2>
                  <p class={SCAN_SAYS}>{streamLine({ stream: stream() })}</p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <button type="button" class={PILL_MUTED} disabled={busy()} onClick={() => vods.go({ cut: "new" })}>
                    {t("Add a part")}
                  </button>
                  <Show when={!heard() || goesOn()}>
                    <Tooltip placement="bottom-end">
                      <TooltipTrigger as="button" type="button" class={cx(PILL_PRIMARY, "gap-1.5")} disabled={busy()} onClick={() => void hear()}>
                        <Sparkles class="size-4" aria-hidden="true" />
                        {goesOn() ? t("Find new moments") : playsGames(props.detail.chapters) ? t("Find moments and games") : t("Find every moment")}
                      </TooltipTrigger>
                      <TooltipPortal>
                        <TooltipContent class="block max-w-72 py-1.5 text-wrap">
                          {goesOn()
                            ? t("Listens on from {at}, where it stopped. Doesn't count as another stream.", { at: clockOf(goesOn()!.seconds) })
                            : stream().live
                            ? t("The stories and big moments so far. Takes a few minutes, and counts as one of this month's streams. Finding more later doesn't count again.")
                            : playsGames(props.detail.chapters)
                            ? t("Every match and the big moments in between. Takes a few minutes, and counts as one of this month's streams.")
                            : t("The stories and big moments worth a video of their own. Takes a few minutes, and counts as one of this month's streams.")}
                        </TooltipContent>
                      </TooltipPortal>
                    </Tooltip>
                  </Show>
                </div>
              </div>

              <Show when={stream().live}>
                <LiveLine says={liveSays()} onLatest={props.onLatest} />
              </Show>
              <div class="flex flex-col gap-3">
                <Timeline
                  seconds={seconds()}
                  chapters={props.detail.chapters}
                  ranges={ranges()}
                  moments={highlights()}
                  games={games()}
                  waitingEnds={cutsWaiting() ? waitingEnds() : null}
                  heardTo={listening()?.state === "finding" ? listening()!.seconds : listening()?.state === "hearing" ? listening()!.heard_s : null}
                  hovered={hoveredChapter()}
                  onHover={setHoveredChapter}
                  onOpen={(moment) => vods.go({ cut: cutOfMoment(moment, saved()) })}
                />
                <Show when={listening()}>{(heard) => <HearingStatus vod={stream().id} heard={heard()} whole={!stream().live && seconds() - heard().seconds < LEAST_HEARD_ON} />}</Show>
              </div>

              <section class="flex flex-col gap-4">
                <h3 class={SECTION}>
                  {t("Videos")}
                  <span class="font-normal text-muted-foreground tabular-nums">{ranges().length}</span>
                </h3>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-4 gap-y-6">
                  <Show
                    when={saved().length}
                    fallback={
                      <For each={drafts()}>
                        {(range, index) => (
                          <article class="flex min-w-0 flex-col gap-3">
                            <VideoFrame onOpen={busy() ? undefined : () => openDraft(index())}>
                              <StretchFrame vod={stream().id} start={range.start} end={range.end} fallback={stream().thumb ?? null} />
                              <LengthBadge start={range.start} end={range.end} />
                            </VideoFrame>
                            <div class="flex min-w-0 items-start gap-3 px-0.5">
                              <div class="min-w-0 flex-1">
                                <p class="truncate text-sm font-medium text-foreground">{[drafts().length > 1 ? t("Part {n}", { n: index() + 1 }) : stream().live ? t("Whole stream so far") : t("Whole stream"), range.label].filter(Boolean).join(" · ")}</p>
                                <p class="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">{stretchOf(range.start, range.end)}</p>
                              </div>
                              <button type="button" class={SMALL_PRIMARY} disabled={busy()} onClick={() => openDraft(index(), true)}>
                                {t("Publish")}
                              </button>
                            </div>
                          </article>
                        )}
                      </For>
                    }
                  >
                    <For each={saved()}>{(part) => <VodPartCard part={part} onEdit={() => vods.go({ cut: part.id })} />}</For>
                  </Show>
                </div>
              </section>

              <Show when={heard() && (!listening() || moments().length)}>
                <section ref={found} class="flex scroll-mt-6 flex-col gap-4">
                  <StreamFound
                    heading={
                      <h3 class={SECTION}>
                        {t("Found in this stream")}
                        <Show when={left().length}>
                          <span class="font-normal text-muted-foreground tabular-nums">{left().length}</span>
                        </Show>
                      </h3>
                    }
                    vod={stream().id}
                    seconds={seconds()}
                    facts={factsOfBroadcast(stream())}
                    heard={heard()}
                    found={moments()}
                    left={left()}
                    saved={saved()}
                    playsGames={playsGames(props.detail.chapters)}
                  />
                </section>
              </Show>
            </div>
          </section>

          <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
            <div class="flex items-center gap-3 border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
              <div class="min-w-0 flex-1">
                <p class="text-[18px] leading-6 font-medium text-foreground">{t("Split this stream")}</p>
                <p class="mt-0.5 text-[13px] text-muted-foreground tabular-nums">{t("{count, plural, one {# video} other {# videos}}", { count: ranges().length })}</p>
              </div>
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
            <div class="flex min-h-0 flex-1 flex-col gap-6 px-6 py-6 lg:overflow-y-auto max-lg:px-4">
              <section class={PANE_SECTION}>
                <div role="radiogroup" aria-label={t("Split this stream")} class="flex flex-col gap-2">
                  <For each={SPLITS}>
                    {(option) => {
                      const picked = () => split() === option.value;
                      const cuts = () => draftsFor(option.value);
                      return (
                        <div class={cx("rounded-xl border transition-colors", picked() ? "border-primary bg-primary/8" : "border-transparent bg-(--plane-layer-1) hover:bg-(--plane-layer-2)")}>
                          <button type="button" role="radio" aria-checked={picked()} class="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left outline-none focus-ring" onClick={() => setSplit(option.value)}>
                            <span class={cx("size-4 shrink-0 rounded-full", picked() ? "border-[5px] border-primary" : "border-[1.5px] border-(--plane-text-placeholder)")} />
                            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span class="truncate text-sm font-medium text-foreground">{t(option.label)}</span>
                              <span class="truncate text-[12.5px] text-muted-foreground tabular-nums">{t("{count, plural, one {# video} other {# videos}}", { count: cuts().length })}</span>
                            </span>
                            <SplitBar seconds={seconds()} ranges={cuts()} picked={picked()} />
                          </button>
                          <Show when={option.value === "hours" && picked()}>
                            <div class="px-3 pb-3">
                              <Select<number>
                                options={HOURS}
                                value={custom() ? 0 : hours()}
                                onChange={(count) => {
                                  if (count === null || count === undefined) return;
                                  setCustom(count === 0);
                                  if (count) setHours(count);
                                }}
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
                            </div>
                <Show when={split() === "hours" && custom()}>
                  <div class="flex flex-col gap-2 px-3 pb-3">
                    <ol class="flex flex-col gap-2">
                      <Index each={lengths()}>
                        {(each, index) => {
                          const range = () => drafts()[index];
                          const step = (by: number) => {
                            const at = LENGTHS.findIndex((one) => one >= each());
                            const next = LENGTHS[Math.max(0, Math.min(LENGTHS.length - 1, (at < 0 ? LENGTHS.length - 1 : at) + by))]!;
                            setLengths(lengths().map((one, place) => (place === index ? next : one)));
                          };
                          return (
                            <li class={cx(SPLIT_CARD, "border-transparent bg-(--plane-layer-1)", !range() && "opacity-50")}>
                              <SplitFrame vod={stream().id} range={range()} fallback={stream().thumb ?? null} />
                              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span class="truncate text-[13px] font-medium text-foreground">{t("Part {n}", { n: index + 1 })}</span>
                                <span class="truncate text-xs text-muted-foreground tabular-nums">{range() ? stretchOf(range()!.start, range()!.end) : "–"}</span>
                              </span>
                              <span role="group" aria-label={t("Part {n}", { n: index + 1 })} class="flex h-8 shrink-0 items-center rounded-lg border border-(--border-input)">
                                <button type="button" class={STEP} aria-label={t("Shorter")} disabled={each() <= LENGTHS[0]!} onClick={() => step(-1)}>
                                  −
                                </button>
                                <span class="min-w-10 text-center text-[13px] font-medium text-foreground tabular-nums">{lengthOf(each())}</span>
                                <button type="button" class={STEP} aria-label={t("Longer")} disabled={each() >= LENGTHS.at(-1)!} onClick={() => step(1)}>
                                  +
                                </button>
                              </span>
                              <button
                                type="button"
                                class="grid h-7 w-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:invisible"
                                aria-label={t("Remove {name}", { name: t("Part {n}", { n: index + 1 }) })}
                                disabled={lengths().length === 1}
                                onClick={() => setLengths(lengths().filter((_, place) => place !== index))}
                              >
                                <Icon name="close-remove-small" class="size-4" />
                              </button>
                            </li>
                          );
                        }}
                      </Index>
                      <For each={drafts().slice(lengths().length)}>
                        {(rest) => (
                          <li class={cx(SPLIT_CARD, "border-dashed border-(--plane-border-strong)")}>
                            <SplitFrame vod={stream().id} range={rest} fallback={stream().thumb ?? null} dim />
                            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span class="truncate text-[13px] font-medium text-(--plane-text-secondary)">{t("The rest of the stream")}</span>
                              <span class="truncate text-xs text-muted-foreground tabular-nums">{stretchOf(rest.start, rest.end)}</span>
                            </span>
                            <span class="shrink-0 pr-2 text-[13px] text-muted-foreground tabular-nums">{lengthOf(rest.end - rest.start)}</span>
                          </li>
                        )}
                      </For>
                    </ol>
                    <button
                      type="button"
                      class="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-(--plane-border-strong) text-[13px] font-medium text-(--plane-text-secondary) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50"
                      disabled={drafts().length <= lengths().length || lengths().length >= MOST_LENGTHS}
                      onClick={() => setLengths([...lengths(), 3600])}
                    >
                      <Icon name="plus-add-small" class="size-4" />
                      {t("Add a part")}
                    </button>
                  </div>
                </Show>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </section>

              <Show when={waitingEnds()}>
                {(from) => (
                  <section class={PANE_SECTION}>
                    <Tooltip placement="top-start">
                      <TooltipTrigger as="span" tabIndex={0} class={cx(FIELD_LABEL, "self-start cursor-help border-b border-dotted border-(--plane-text-placeholder) pb-px outline-none focus-ring")}>
                        {t("Waiting screen")}
                      </TooltipTrigger>
                      <TooltipPortal>
                        <TooltipContent class="block max-w-64 py-1.5 text-wrap">
                          {cutsWaiting() ? t("You start talking at {at}, so the first video starts there.", { at: clockOf(from()) }) : t("The first video starts at 0:00, with the waiting screen.")}
                        </TooltipContent>
                      </TooltipPortal>
                    </Tooltip>
                    <PageToggle label={t("Waiting screen")} options={WAITING} value={cutsWaiting() ? "cut" : "keep"} onChange={(waiting) => void setWaiting(waiting)} even />
                  </section>
                )}
              </Show>

              <Show when={props.detail.chapters.length}>
                <section class={PANE_SECTION}>
                  <span class={FIELD_LABEL}>{t("Chapters")}</span>
                  <ul class="-mx-1.5 -mt-1 flex flex-col gap-0.5">
                    <For each={props.detail.chapters}>
                      {(chapter, index) => (
                        <li
                          class={cx("flex min-w-0 items-center gap-3 rounded-lg p-1.5 transition-colors", hoveredChapter() === index() && "bg-(--plane-layer-2)")}
                          onPointerEnter={() => setHoveredChapter(index())}
                          onPointerLeave={() => setHoveredChapter(null)}
                        >
                          <BoxArt src={chapter.art} class="h-12" />
                          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span class="truncate text-sm font-medium text-foreground">{chapter.game || t("Stream")}</span>
                            <span class="truncate text-[12.5px] text-muted-foreground tabular-nums">
                              {clockOf(chapter.start)} – {clockOf(chapter.end)}
                            </span>
                          </span>
                          <span class="shrink-0 pr-1 text-[13px] text-muted-foreground tabular-nums">{lengthOf(chapter.end - chapter.start)}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>
            </div>
          </aside>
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
          look={chatLookOf(settings().chat)}
          onLook={(chat) => void vods.saveSettings({ chat }).catch((error) => toast.error(error instanceof Error ? error.message : String(error)))}
          busy={busy()}
          onChange={(next) => setEditing({ ...range(), ...next })}
          onCancel={() => vods.go({ cut: null })}
          onSave={() => void saveRange(range())}
          onPublish={publishable() ? () => void saveRange(range(), true) : undefined}
          heard={heard()?.state === "ready" ? heard()!.id : null}
          heardTo={stream().live || goesOn() ? (heard()?.seconds ?? 0) : seconds()}
          onLatest={stream().live ? props.onLatest : undefined}
        />
      )}
    </Show>
  );
}

/** The broadcast end to end, each category a block as long as it lasted, with its videos, games and moments on it. */
function Timeline(props: {
  seconds: number;
  chapters: readonly Chapter[];
  ranges: VodRange[];
  moments: VodMoment[];
  games: VodMoment[];
  waitingEnds: number | null;
  /** How far into the stream listening has got, while it's being heard. */
  heardTo: number | null;
  hovered: number | null;
  onHover: (index: number | null) => void;
  onOpen: (find: VodMoment) => void;
}) {
  let track!: HTMLDivElement;
  const [pointed, setPointed] = createSignal<{ find: VodMoment; game?: number } | null>(null);
  const at = (seconds: number) => `${(Math.max(0, Math.min(props.seconds, seconds)) / Math.max(1, props.seconds)) * 100}%`;
  /** One video from where the stream starts to its end needs no frame of its own. */
  const wholeStream = () => props.ranges.length === 1 && props.ranges[0].start <= (props.waitingEnds ?? 0) && props.ranges[0].end >= props.seconds;
  /** Segments split by a hairline gap, as on Twitch's seek bar, and never thinner than a sliver. */
  const span = (start: number, end: number, gap: number) => `max(3px, ${end < props.seconds ? `calc(${at(end - start)} - ${gap}px)` : at(end - start)})`;
  const [trackWidth, setTrackWidth] = createSignal(0);
  const [labelWidths, setLabelWidths] = createSignal<number[]>([]);
  const labelIndex = new WeakMap<Element, number>();
  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === track) setTrackWidth(entry.contentRect.width);
      const index = labelIndex.get(entry.target);
      if (index !== undefined) setLabelWidths((widths) => Object.assign([...widths], { [index]: (entry.target as HTMLElement).offsetWidth }));
    }
  });
  onCleanup(() => sizes.disconnect());
  const watchLabel = (index: number) => (element: HTMLElement) => {
    labelIndex.set(element, index);
    sizes.observe(element);
  };
  /** Where each category's label ends, in seconds: games start after it rather than under it. */
  const labelEnds = createMemo(() =>
    props.chapters.map((chapter, index) => {
      const from = Math.max(chapter.start, props.waitingEnds ?? 0);
      return { from, to: from + ((labelWidths()[index] ?? 0) / Math.max(1, trackWidth())) * props.seconds };
    }),
  );
  /** Every game gets a block: one under a label starts after it, nudging the next along, and none is too thin to point at. */
  /** The thinnest a game's block gets: 24px, less when that many games wouldn't fit. */
  const least = () => Math.min(24, trackWidth() / Math.max(1, props.games.length * 1.4));
  const shownGames = createMemo(() => {
    const perPixel = props.seconds / Math.max(1, trackWidth());
    let floor = 0;
    return props.games.map((game, index) => {
      const label = labelEnds().find((one) => game.start_s < one.to && game.end_s > one.from);
      if (label) floor = Math.max(floor, label.to + 4 * perPixel);
      const chapterEnd = props.chapters.find((chapter) => game.start_s >= chapter.start && game.start_s < chapter.end)?.end ?? props.seconds;
      const last = Math.min(props.seconds, chapterEnd - (chapterEnd < props.seconds ? 2 * perPixel : 0));
      const start = Math.min(Math.max(game.start_s, floor), last - least() * perPixel);
      const end = Math.min(last, Math.max(game.end_s, start + least() * perPixel));
      floor = end + 3 * perPixel;
      return { game, number: index + 1, start, end };
    });
  });
  const chapterAt = (event: PointerEvent) => {
    const box = track.getBoundingClientRect();
    const seconds = ((event.clientX - box.left) / Math.max(1, box.width)) * props.seconds;
    const index = props.chapters.findIndex((chapter) => seconds >= chapter.start && seconds < chapter.end);
    props.onHover(index < 0 ? null : index);
  };

  return (
    <div class={cx("relative select-none", props.moments.length > 0 && "pb-2.5")} onPointerLeave={() => props.onHover(null)}>
      <div
        ref={(element) => {
          track = element;
          sizes.observe(element);
        }}
        class="relative h-13"
        onPointerMove={chapterAt}
      >
        <Show when={props.waitingEnds}>
          {(until) => (
            <div
              class="absolute inset-y-0 left-0 min-w-1.5 rounded-xl bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--foreground)_18%,transparent)_0_3px,transparent_3px_6px)]"
              style={{ width: span(0, until(), 2) }}
              title={t("Waiting screen, cut")}
            />
          )}
        </Show>
        <For each={props.chapters}>
          {(chapter, index) => {
            const from = () => Math.max(chapter.start, props.waitingEnds ?? 0);
            return (
              <Show when={from() < chapter.end}>
                <div
                  class={cx("absolute inset-y-0 overflow-hidden rounded-xl inset-ring inset-ring-foreground/5 transition-colors", props.hovered === index() ? "bg-foreground/10" : "bg-foreground/6")}
                  style={{ left: at(from()), width: span(from(), chapter.end, 2) }}
                >
                  <Show when={props.heardTo !== null && props.heardTo > from()}>
                    <span
                      class={cx("absolute inset-y-0 left-0 bg-primary/15 transition-[width] duration-500 motion-reduce:transition-none", props.heardTo! < chapter.end && "border-r-2 border-primary")}
                      style={{ width: `${Math.min(1, (props.heardTo! - from()) / Math.max(1, chapter.end - from())) * 100}%` }}
                    />
                  </Show>
                </div>
              </Show>
            );
          }}
        </For>
        <For each={shownGames()}>
          {(shown) => (
            <button
              type="button"
              class={cx("@container absolute inset-y-1.5 cursor-pointer rounded-lg text-left outline-none focus-ring transition-colors", pointed()?.find === shown.game ? "bg-foreground/14" : "bg-foreground/7")}
              style={{ left: at(shown.start), width: span(shown.start, shown.end, 3) }}
              aria-label={`${t("Game {number}", { number: shown.number })} · ${shown.game.title}`}
              onPointerEnter={() => setPointed({ find: shown.game, game: shown.number })}
              onPointerLeave={() => setPointed(null)}
              onFocus={() => setPointed({ find: shown.game, game: shown.number })}
              onBlur={() => setPointed(null)}
              onClick={() => props.onOpen(shown.game)}
            >
              <span class="absolute top-1 left-2 flex max-w-[calc(100%-0.75rem)] gap-1 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
                <span class="hidden @min-[1.25rem]:inline @min-[4.5rem]:hidden">{shown.number}</span>
                <span class="hidden @min-[4.5rem]:inline">{t("Game {number}", { number: shown.number })}</span>
                <Show when={shown.game.result}>{(result) => <span class="hidden @min-[7rem]:inline">· {result() === "won" ? t("Win") : t("Loss")}</span>}</Show>
              </span>
            </button>
          )}
        </For>
        <For each={props.chapters}>
          {(chapter, index) => {
            const from = () => Math.max(chapter.start, props.waitingEnds ?? 0);
            return (
              <Show when={from() < chapter.end}>
                <div class="@container pointer-events-none absolute inset-y-0 flex overflow-hidden" style={{ left: at(from()), width: span(from(), chapter.end, 2) }}>
                  <span
                    ref={watchLabel(index())}
                    class="hidden h-full min-w-0 items-center gap-2.5 pr-3 pl-1.5 @min-[2rem]:flex"
                    style={{ "max-width": `calc(100% - ${props.games.filter((game) => game.start_s >= chapter.start && game.start_s < chapter.end).length * (least() + 3)}px)` }}
                  >
                    <BoxArt src={chapter.art} class="h-10" />
                    <span class="hidden min-w-0 flex-col @min-[8rem]:flex">
                      <span class="truncate text-[13px] font-medium text-foreground">{chapter.game || t("Stream")}</span>
                      <span class="truncate text-[12px] text-muted-foreground tabular-nums">{lengthOf(chapter.end - chapter.start)}</span>
                    </span>
                  </span>
                </div>
              </Show>
            );
          }}
        </For>
        <Show when={!wholeStream()}>
          <For each={props.ranges}>
            {(range, index) => (
              <div class="@container pointer-events-none absolute inset-y-0 rounded-lg bg-primary/24" style={{ left: at(range.start), width: span(range.start, range.end, 2) }}>
                <span class="absolute top-1 left-1.5 hidden text-[11px] font-semibold text-[color-mix(in_oklab,var(--primary)_60%,var(--foreground))] tabular-nums @min-[1.25rem]:block">{index() + 1}</span>
              </div>
            )}
          </For>
        </Show>
        <For each={props.moments}>
          {(moment) => (
            <button
              type="button"
              class="group absolute top-full h-3.5 min-w-1.5 cursor-pointer rounded-full outline-none focus-ring"
              style={{ left: at(moment.start_s), width: at(moment.end_s - moment.start_s) }}
              aria-label={moment.title}
              onPointerEnter={() => setPointed({ find: moment })}
              onPointerLeave={() => setPointed(null)}
              onFocus={() => setPointed({ find: moment })}
              onBlur={() => setPointed(null)}
              onClick={() => props.onOpen(moment)}
            >
              <span class={cx("absolute inset-x-0 top-1.5 h-1 rounded-full bg-primary transition-[height]", pointed()?.find === moment && "h-1.5")} />
            </button>
          )}
        </For>
      </div>
      <Show when={pointed()}>
        {(one) => (
          <div
            class="pointer-events-none absolute bottom-full z-20 mb-2 flex w-72 flex-col gap-0.5 rounded-xl bg-(--plane-layer-1) px-3 py-2.5 shadow-lg inset-ring inset-ring-(--plane-border-subtle)"
            style={{ left: `clamp(0px, calc(${at((one().find.start_s + one().find.end_s) / 2)} - 9rem), calc(100% - 18rem))` }}
          >
            <span class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground tabular-nums">
              <Show when={one().game}>{(number) => <span class="font-medium text-foreground">{t("Game {number}", { number: number() })}</span>}</Show>
              <span class="truncate">
                {clockOf(one().find.start_s)} – {clockOf(one().find.end_s)}
              </span>
              <Show when={one().find.result}>
                {(result) => (
                  <span class={cx("shrink-0 rounded-full px-1.5 text-[11px] leading-[18px] font-medium", result() === "won" ? "bg-success-accent text-success-accent-foreground" : "bg-destructive-accent text-destructive-accent-foreground")}>
                    {result() === "won" ? t("Win") : t("Loss")}
                  </span>
                )}
              </Show>
            </span>
            <span class="line-clamp-2 text-sm font-medium text-foreground">{one().find.title}</span>
          </div>
        )}
      </Show>
      <Show when={!pointed() && props.hovered !== null && props.chapters[props.hovered!]}>
        {(chapter) => (
          <div
            class="pointer-events-none absolute bottom-full z-20 mb-2 flex w-64 items-center gap-3 rounded-xl bg-(--plane-layer-1) p-2 shadow-lg inset-ring inset-ring-(--plane-border-subtle)"
            style={{ left: `clamp(0px, calc(${at((chapter().start + chapter().end) / 2)} - 8rem), calc(100% - 16rem))` }}
          >
            <BoxArt src={chapter().art} class="h-14" />
            <span class="flex min-w-0 flex-col gap-0.5">
              <span class="truncate text-sm font-medium text-foreground">{chapter().game || t("Stream")}</span>
              <span class="truncate text-[13px] text-muted-foreground tabular-nums">
                {clockOf(chapter().start)} – {clockOf(chapter().end)}
              </span>
              <span class="truncate text-[13px] text-muted-foreground">{spokenLength(chapter().end - chapter().start)}</span>
            </span>
          </div>
        )}
      </Show>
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
