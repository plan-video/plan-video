/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { SCAN_SAYS, SCAN_TITLE } from "@/components/clips/find-clips";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { fieldControlBase } from "@/components/publish/controls";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import {
  LONGEST_PART,
  broadcastDetail,
  clockOf,
  deletePart,
  frameOf,
  lengthOf,
  savePart,
  secondsOf,
  type VodMoment,
  type BroadcastDetail,
  type Chapter,
  type StreamFacts,
  type VodRange,
  type VodSplit,
  splitStream,
} from "@/lib/vod-studio";

import { MomentMark, StreamMoments } from "./vod-moments";
import { FIELD_HINT, FIELD_LABEL, PILL_MUTED, PILL_PRIMARY, PILL_QUIET, StretchBadges, StretchFrame, VodPartCard, streamLine } from "./vod-parts";
import { settingsOf, useVods } from "./vod-shared";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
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
/** Categories take these in turn on the timeline. */
const SHADES = ["bg-sky-500/35", "bg-violet-500/35", "bg-emerald-500/35", "bg-amber-500/35", "bg-rose-500/35", "bg-teal-500/35"];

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
        <div class="min-h-0 flex-1 overflow-y-auto px-6 pt-6 max-md:px-3">
          <PageSkeleton kind="list" />
        </div>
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
  const [editing, setEditing] = createSignal<{ id: string | null; start: number; end: number; label: string } | null>(null);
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

  const saveRange = (range: { id: string | null; start: number; end: number; label: string }) =>
    act(async () => {
      const channel = vods.channel();
      if (!channel) return;
      await savePart(channel.id, stream().id, factsOfStream(props.detail), { id: range.id ?? undefined, start: range.start, end: range.end, label: range.label });
      setEditing(null);
    });

  const keepDrafts = () =>
    act(async () => {
      const channel = vods.channel();
      if (!channel || saved().length) return;
      for (const draft of drafts()) await savePart(channel.id, stream().id, factsOfStream(props.detail), draft);
    });

  const addPart = () => setEditing({ id: null, start: 0, end: Math.min(seconds(), LONGEST_PART), label: "" });

  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
        <div class="mx-auto flex w-full max-w-[1180px] flex-col gap-8 px-8 pt-8 pb-12 max-lg:px-4 max-lg:pt-5">
          <div class="flex items-start gap-4 max-sm:flex-col">
            <div class="min-w-0 flex-1">
              <h2 class={SCAN_TITLE}>{stream().title || t("Stream")}</h2>
              <p class={SCAN_SAYS}>{streamLine({ stream: factsOfStream(props.detail) })}</p>
            </div>
            <Show when={!stream().live}>
              <button type="button" class={PILL_MUTED} disabled={busy()} onClick={addPart}>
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
              editing={editing()}
              onEdit={(start, end) => setEditing((current) => (current ? { ...current, start, end } : current))}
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
                  <For each={saved()}>{(part) => <VodPartCard part={part} onEdit={() => setEditing({ id: part.id, start: part.start_s, end: part.end_s, label: part.label })} />}</For>
                </Show>
              </div>
            </div>
          </Show>
        </div>
      </section>

      <Show when={!stream().live}>
        <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
          <Show
            when={editing()}
            fallback={
              <div class="flex min-h-0 flex-1 flex-col gap-8 px-6 py-6 lg:overflow-y-auto max-lg:px-4">
                <div class="flex flex-col gap-3">
                  <span class={FIELD_LABEL}>{t("Split this stream")}</span>
                  <div class="flex flex-wrap items-center gap-2">
                    <PageToggle label={t("Split this stream")} options={SPLITS} value={split()} onChange={setSplit} />
                    <Show when={split() === "hours"}>
                      <select class={cx(fieldControlBase, "h-7 w-auto rounded-md px-2 text-xs")} value={hours()} onChange={(event) => setHours(Number(event.currentTarget.value))} aria-label={t("Hours a video")}>
                        <For each={HOURS}>{(count) => <option value={count}>{t("{count, plural, one {Every hour} other {Every # hours}}", { count })}</option>}</For>
                      </select>
                    </Show>
                  </div>
                  <p class={FIELD_HINT}>{split() === "category" ? t("One video for each game or category, from Twitch's chapters.") : t("YouTube takes videos up to 12 hours long, so longer streams go up in parts.")}</p>
                  <Show
                    when={saved().length}
                    fallback={
                      <button type="button" class={cx(PILL_PRIMARY, "mt-1 self-start")} disabled={busy() || !drafts().length} onClick={() => void keepDrafts()}>
                        {t("Use these parts")}
                      </button>
                    }
                  >
                    <button type="button" class={cx(PILL_MUTED, "mt-1 self-start")} disabled={busy()} onClick={() => void resplit()}>
                      {t("Split again")}
                    </button>
                  </Show>
                </div>

                <Show when={waitingEnds()}>
                  {(from) => (
                    <div class="flex flex-col gap-3">
                      <span class={FIELD_LABEL}>{t("Waiting screen")}</span>
                      <div class="flex">
                        <PageToggle label={t("Waiting screen")} options={WAITING} value={cutsWaiting() ? "cut" : "keep"} onChange={(waiting) => void setWaiting(waiting)} />
                      </div>
                      <p class={FIELD_HINT}>
                        {cutsWaiting()
                          ? t("You start talking at {at}, so the first video starts there.", { at: clockOf(from()) })
                          : t("The first video starts at 0:00, with the waiting screen.")}
                      </p>
                    </div>
                  )}
                </Show>

                <Show when={props.detail.chapters.length}>
                  <div class="flex flex-col gap-2">
                    <span class={FIELD_LABEL}>{t("Chapters")}</span>
                    <ul class="-mx-1.5 flex flex-col gap-0.5">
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
                  </div>
                </Show>
              </div>
            }
          >
            {(range) => (
              <PartEditor
                vod={stream().id}
                seconds={seconds()}
                range={range()}
                busy={busy()}
                onChange={(next) => setEditing({ ...range(), ...next })}
                onCancel={() => setEditing(null)}
                onSave={() => void saveRange(range())}
              />
            )}
          </Show>
        </aside>
      </Show>
    </div>
  );
}

/** The broadcast end to end: its categories below, its videos above, the one being changed with handles. */
function Timeline(props: {
  seconds: number;
  chapters: readonly Chapter[];
  ranges: VodRange[];
  moments: VodMoment[];
  waitingEnds: number | null;
  editing: { start: number; end: number } | null;
  onEdit(start: number, end: number): void;
}) {
  let bar!: HTMLDivElement;
  const at = (seconds: number) => `${(Math.max(0, Math.min(props.seconds, seconds)) / Math.max(1, props.seconds)) * 100}%`;
  const games = createMemo(() => [...new Set(props.chapters.map((chapter) => chapter.game))]);

  const drag = (event: PointerEvent, edge: "start" | "end") => {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const box = bar.getBoundingClientRect();
      const seconds = Math.round(((next.clientX - box.left) / box.width) * props.seconds);
      const range = props.editing;
      if (!range) return;
      if (edge === "start") props.onEdit(Math.max(0, Math.min(seconds, range.end - 60)), range.end);
      else props.onEdit(range.start, Math.min(props.seconds, Math.max(seconds, range.start + 60)));
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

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
      <div class="relative h-6">
        <For each={props.ranges}>
          {(range, index) => (
            <div class="absolute inset-y-0 flex items-center justify-center rounded-md bg-(--plane-layer-2) text-[11px] font-medium text-muted-foreground tabular-nums inset-ring inset-ring-(--plane-border-subtle)" style={{ left: at(range.start), width: `calc(${at(range.end - range.start)} - 2px)` }}>
              {index() + 1}
            </div>
          )}
        </For>
      </div>
      <div ref={bar} class="relative h-12 overflow-hidden rounded-xl bg-(--plane-layer-3)">
        <For each={props.chapters}>
          {(chapter) => (
            <div
              class={cx("@container absolute inset-y-0 flex items-center overflow-hidden px-2.5", SHADES[games().indexOf(chapter.game) % SHADES.length])}
              style={{ left: at(chapter.start), width: chapter.end < props.seconds ? `calc(${at(chapter.end - chapter.start)} - 2px)` : at(chapter.end - chapter.start) }}
              title={`${chapter.game} · ${clockOf(chapter.start)} – ${clockOf(chapter.end)}`}
            >
              <span class="hidden truncate text-[13px] font-medium text-foreground @min-[5rem]:block">{chapter.game}</span>
            </div>
          )}
        </For>
        <Show when={props.waitingEnds}>
          {(until) => (
            <div
              class="pointer-events-none absolute inset-y-0 left-0 bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_oklab,var(--foreground)_18%,transparent)_4px_6px)]"
              style={{ width: at(until()) }}
              title={t("Waiting screen, cut")}
            />
          )}
        </Show>
        <Show when={props.editing}>
          {(range) => (
            <>
              <div class="pointer-events-none absolute inset-y-0 rounded-md ring-2 ring-(--plane-accent-primary) ring-inset" style={{ left: at(range().start), width: at(range().end - range().start) }} />
              <span class="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize touch-none rounded-sm bg-(--plane-accent-primary)" style={{ left: at(range().start) }} onPointerDown={(event) => drag(event, "start")} role="slider" aria-label={t("Start")} aria-valuenow={range().start} />
              <span class="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize touch-none rounded-sm bg-(--plane-accent-primary)" style={{ left: at(range().end) }} onPointerDown={(event) => drag(event, "end")} role="slider" aria-label={t("End")} aria-valuenow={range().end} />
            </>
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

/** A part's start and end, typed or dragged, with the frame at each so the cut lands where it should. */
function PartEditor(props: {
  vod: string;
  seconds: number;
  range: { id: string | null; start: number; end: number; label: string };
  busy: boolean;
  onChange(next: { start?: number; end?: number; label?: string }): void;
  onCancel(): void;
  onSave(): void;
}) {
  const valid = () => props.range.end > props.range.start + 59 && props.range.end - props.range.start <= LONGEST_PART && props.range.end <= props.seconds;
  return (
    <>
      <div class="border-b border-(--plane-border-subtle) px-6 py-5 max-lg:px-4">
        <p class="text-[18px] leading-6 font-medium text-foreground">{props.range.id ? t("Change its start and end") : t("Add a part")}</p>
        <p class={cx("mt-0.5 text-[13px] tabular-nums", valid() ? "text-muted-foreground" : "text-destructive")}>
          {valid() ? lengthOf(props.range.end - props.range.start) : props.range.end - props.range.start > LONGEST_PART ? t("YouTube takes videos up to 12 hours long.") : t("A part needs at least a minute.")}
        </p>
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-6 px-6 py-6 lg:overflow-y-auto max-lg:px-4">
        <EdgeFrame vod={props.vod} label={t("Starts at")} seconds={props.range.start} max={props.seconds} onChange={(start) => props.onChange({ start })} />
        <EdgeFrame vod={props.vod} label={t("Ends at")} seconds={props.range.end} max={props.seconds} onChange={(end) => props.onChange({ end })} />
        <label class="flex flex-col gap-1.5">
          <span class={FIELD_LABEL}>{t("Name (optional)")}</span>
          <input class={cx(fieldControlBase, "h-10 rounded-lg px-3 text-[14px]")} value={props.range.label} maxlength={100} placeholder={t("A category or a moment")} onInput={(event) => props.onChange({ label: event.currentTarget.value })} />
        </label>
      </div>
      <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">
        <button type="button" class={PILL_QUIET} onClick={() => props.onCancel()}>
          {t("Cancel")}
        </button>
        <button type="button" class={PILL_PRIMARY} disabled={!valid() || props.busy} onClick={() => props.onSave()}>
          {props.range.id ? t("Save") : t("Add part")}
        </button>
      </div>
    </>
  );
}

function EdgeFrame(props: { vod: string; label: string; seconds: number; max: number; onChange(seconds: number): void }) {
  const [text, setText] = createSignal(clockOf(props.seconds));
  const [frame, setFrame] = createSignal<string | null>(null);
  const [missing, setMissing] = createSignal(false);
  createEffect(on(() => props.seconds, (seconds) => setText(clockOf(seconds))));
  // Fetched once the edge stops moving, not on every step of a drag.
  createEffect(
    on(
      () => props.seconds,
      (seconds) => {
        const timer = setTimeout(() => {
          setMissing(false);
          frameOf(props.vod, Math.min(props.max - 1, seconds)).then(setFrame, () => setMissing(true));
        }, 350);
        onCleanup(() => clearTimeout(timer));
      },
    ),
  );
  const nudge = (by: number) => props.onChange(Math.max(0, Math.min(props.max, props.seconds + by)));
  const NUDGE = "flex h-8 min-w-0 flex-1 items-center justify-center rounded-full text-[13px] font-medium text-muted-foreground tabular-nums outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring";
  return (
    <div class="flex min-w-0 flex-col gap-2">
      <span class={FIELD_LABEL}>{props.label}</span>
      <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-(--plane-layer-3)">
        <Show when={frame()} fallback={<span class="absolute inset-0 grid place-items-center text-xs text-muted-foreground">{missing() ? t("No frame there") : t("Loading the frame…")}</span>}>
          {(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover" />}
        </Show>
      </div>
      <div class="flex items-center gap-1">
        <button type="button" class={NUDGE} onClick={() => nudge(-60)}>
          −1m
        </button>
        <button type="button" class={NUDGE} onClick={() => nudge(-5)}>
          −5s
        </button>
        <input
          class={cx(fieldControlBase, "h-8 w-28 shrink-0 rounded-lg px-2 text-center text-[13px] tabular-nums")}
          value={text()}
          aria-label={props.label}
          onInput={(event) => setText(event.currentTarget.value)}
          onChange={() => {
            const seconds = secondsOf(text());
            if (seconds === null) setText(clockOf(props.seconds));
            else props.onChange(Math.max(0, Math.min(props.max, seconds)));
          }}
        />
        <button type="button" class={NUDGE} onClick={() => nudge(5)}>
          +5s
        </button>
        <button type="button" class={NUDGE} onClick={() => nudge(60)}>
          +1m
        </button>
      </div>
    </div>
  );
}
