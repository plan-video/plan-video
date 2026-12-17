/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup } from "solid-js";
import { toast } from "somoto";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { Button } from "@/components/ui/button";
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
  type BroadcastDetail,
  type Chapter,
  type StreamFacts,
  type VodRange,
  type VodSplit,
  splitStream,
} from "@/lib/vod-studio";

import { VodPartRow, streamLine } from "./vod-parts";
import { settingsOf, useVods } from "./vod-shared";

const SPLITS = [
  { value: "whole" as const, label: msg("Whole") },
  { value: "category" as const, label: msg("By category") },
  { value: "hours" as const, label: msg("Every few hours") },
];
const HOURS = [1, 2, 3, 4, 6, 8, 12];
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
    <div class="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-16 max-md:px-3">
      <Switch>
        <Match when={detail.loading}>
          <PageSkeleton kind="list" />
        </Match>
        <Match when={detail.error}>
          <div class="mx-auto flex max-w-sm flex-col items-center gap-3 pt-16 text-center">
            <p class="text-sm text-destructive" role="alert">
              {detail.error instanceof Error ? detail.error.message : t("Twitch didn't answer. Try again in a moment.")}
            </p>
            <Button variant="secondary" onClick={() => vods.go({ stream: null })}>
              {t("Back")}
            </Button>
          </div>
        </Match>
        <Match when={detail()}>{(found) => <StreamPage detail={found()} />}</Match>
      </Switch>
    </div>
  );
}

function StreamPage(props: { detail: BroadcastDetail }) {
  const vods = useVods();
  const stream = () => props.detail.stream;
  const seconds = () => stream().seconds;
  const settings = () => settingsOf(vods.channel());
  const [split, setSplit] = createSignal<VodSplit>(settings().split === "manual" ? "whole" : settings().split);
  const [hours, setHours] = createSignal(settings().hours);
  const [editing, setEditing] = createSignal<{ id: string | null; start: number; end: number; label: string } | null>(null);
  const [busy, setBusy] = createSignal(false);

  const saved = createMemo(() =>
    vods
      .parts()
      .filter((part) => part.vod === stream().id && part.channel_id === vods.channel()?.id && part.state !== "dismissed")
      .sort((a, b) => a.start_s - b.start_s),
  );
  const drafts = createMemo(() => splitStream(seconds(), props.detail.chapters, split(), hours()));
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

  return (
    <div class="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div class="flex min-w-0 items-start gap-4 max-sm:flex-col">
        <Show when={stream().thumb} fallback={<div class="aspect-video w-56 shrink-0 rounded-xl bg-(--plane-layer-3) max-sm:w-full" />}>
          {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="aspect-video w-56 shrink-0 rounded-xl object-cover max-sm:w-full" />}
        </Show>
        <div class="flex min-w-0 flex-col gap-1.5">
          <h1 class="text-lg leading-snug font-medium text-balance text-foreground">{stream().title || t("Stream")}</h1>
          <p class="text-xs text-muted-foreground">{streamLine({ stream: factsOfStream(props.detail) })}</p>
          <Show when={props.detail.chapters.length}>
            <ul class="mt-2 flex max-h-80 w-full max-w-xs flex-col gap-0.5 overflow-y-auto rounded-xl bg-(--plane-layer-1) p-1.5">
              <For each={props.detail.chapters}>
                {(chapter) => (
                  <li class="flex min-w-0 items-center gap-3 rounded-lg p-1.5" title={`${chapter.game} · ${clockOf(chapter.start)} – ${clockOf(chapter.end)}`}>
                    <BoxArt src={chapter.art} class="h-14" />
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span class="truncate text-sm text-foreground">{chapter.game || t("Stream")}</span>
                      <span class="truncate text-sm text-muted-foreground">{spokenLength(chapter.end - chapter.start)}</span>
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </div>

      <Show
        when={!stream().live}
        fallback={<p class="rounded-xl border border-(--plane-border-subtle) bg-(--plane-layer-1) px-4 py-3 text-sm text-muted-foreground">{t("This stream is still live. Its parts can be picked once it's over.")}</p>}
      >
        <Timeline
          seconds={seconds()}
          chapters={props.detail.chapters}
          ranges={ranges()}
          editing={editing()}
          onEdit={(start, end) => setEditing((current) => (current ? { ...current, start, end } : current))}
        />

        <Show when={editing()}>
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

        <section class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-medium text-foreground">{t("Videos")}</h2>
            <span class="ml-auto" />
            <PageToggle label={t("Split")} options={SPLITS} value={split()} onChange={setSplit} />
            <Show when={split() === "hours"}>
              <select class="h-7 rounded-md border border-(--border-input) bg-transparent px-2 text-xs text-foreground outline-none focus-ring" value={hours()} onChange={(event) => setHours(Number(event.currentTarget.value))} aria-label={t("Hours a video")}>
                <For each={HOURS}>{(count) => <option value={count}>{t("{count, plural, one {Every hour} other {Every # hours}}", { count })}</option>}</For>
              </select>
            </Show>
            <Show
              when={saved().length}
              fallback={
                <Button class="px-3" disabled={busy() || !drafts().length} onClick={() => void keepDrafts()}>
                  {t("Use these parts")}
                </Button>
              }
            >
              <Button variant="secondary" disabled={busy()} onClick={() => void resplit()}>
                {t("Split again")}
              </Button>
            </Show>
            <Button variant="secondary" disabled={busy()} onClick={() => setEditing({ id: null, start: 0, end: Math.min(seconds(), LONGEST_PART), label: "" })}>
              {t("Add a part")}
            </Button>
          </div>

          <div class="flex flex-col divide-y divide-(--plane-border-subtle) overflow-hidden rounded-xl border border-(--plane-border-subtle) bg-(--plane-layer-1)">
            <Show
              when={saved().length}
              fallback={
                <For each={drafts()}>
                  {(range, index) => (
                    <div class="flex min-h-14 flex-col justify-center gap-0.5 px-3 py-2">
                      <p class="truncate text-sm text-foreground">{[drafts().length > 1 ? t("Part {n}", { n: index() + 1 }) : t("Whole stream"), range.label].filter(Boolean).join(" · ")}</p>
                      <p class="truncate text-xs text-muted-foreground tabular-nums">
                        {clockOf(range.start)} – {clockOf(range.end)} · {lengthOf(range.end - range.start)}
                      </p>
                    </div>
                  )}
                </For>
              }
            >
              <For each={saved()}>{(part) => <VodPartRow part={part} onEdit={() => setEditing({ id: part.id, start: part.start_s, end: part.end_s, label: part.label })} />}</For>
            </Show>
          </div>
          <p class="text-xs text-muted-foreground">{t("YouTube takes videos up to 12 hours long, so longer streams go up in parts.")}</p>
        </section>
      </Show>
    </div>
  );
}

/** The broadcast end to end: its categories below, its videos above, the one being changed with handles. */
function Timeline(props: { seconds: number; chapters: readonly Chapter[]; ranges: VodRange[]; editing: { start: number; end: number } | null; onEdit(start: number, end: number): void }) {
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
    <div class="flex flex-col gap-1.5 select-none">
      <div class="relative h-6">
        <For each={props.ranges}>
          {(range, index) => (
            <div class="absolute inset-y-0 flex items-center justify-center rounded-md border border-(--plane-border-strong) bg-(--plane-layer-2) text-[11px] text-muted-foreground tabular-nums" style={{ left: at(range.start), width: `calc(${at(range.end - range.start)} - 2px)` }}>
              {index() + 1}
            </div>
          )}
        </For>
      </div>
      <div ref={bar} class="relative h-10 overflow-hidden rounded-lg bg-(--plane-layer-3)">
        <For each={props.chapters}>
          {(chapter) => (
            <div
              class={cx("@container absolute inset-y-0 flex items-center overflow-hidden px-2.5", SHADES[games().indexOf(chapter.game) % SHADES.length])}
              style={{ left: at(chapter.start), width: chapter.end < props.seconds ? `calc(${at(chapter.end - chapter.start)} - 2px)` : at(chapter.end - chapter.start) }}
              title={`${chapter.game} · ${clockOf(chapter.start)} – ${clockOf(chapter.end)}`}
            >
              <span class="hidden truncate text-xs text-foreground @min-[5rem]:block">{chapter.game}</span>
            </div>
          )}
        </For>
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
      <div class="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>0:00</span>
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
    <section class="grid gap-4 rounded-xl border border-(--plane-border-subtle) bg-(--plane-layer-1) p-4 md:grid-cols-2">
      <EdgeFrame vod={props.vod} label={t("Starts at")} seconds={props.range.start} max={props.seconds} onChange={(start) => props.onChange({ start })} />
      <EdgeFrame vod={props.vod} label={t("Ends at")} seconds={props.range.end} max={props.seconds} onChange={(end) => props.onChange({ end })} />
      <label class="flex flex-col gap-1.5 md:col-span-2">
        <span class="text-xs text-muted-foreground">{t("Name (optional)")}</span>
        <input class="h-8 rounded-md border border-(--border-input) bg-transparent px-2 text-sm text-foreground outline-none focus-ring" value={props.range.label} maxlength={100} placeholder={t("A category or a moment")} onInput={(event) => props.onChange({ label: event.currentTarget.value })} />
      </label>
      <div class="flex items-center gap-2 md:col-span-2">
        <span class={cx("text-xs", valid() ? "text-muted-foreground" : "text-destructive")}>
          {valid() ? lengthOf(props.range.end - props.range.start) : props.range.end - props.range.start > LONGEST_PART ? t("YouTube takes videos up to 12 hours long.") : t("A part needs at least a minute.")}
        </span>
        <span class="ml-auto" />
        <Button variant="ghost" onClick={() => props.onCancel()}>
          {t("Cancel")}
        </Button>
        <Button class="px-3" disabled={!valid() || props.busy} onClick={() => props.onSave()}>
          {props.range.id ? t("Save") : t("Add part")}
        </Button>
      </div>
    </section>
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
  return (
    <div class="flex min-w-0 flex-col gap-2">
      <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-(--plane-layer-3)">
        <Show when={frame()} fallback={<span class="absolute inset-0 grid place-items-center text-xs text-muted-foreground">{missing() ? t("No frame there") : t("Loading the frame…")}</span>}>
          {(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover" />}
        </Show>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-muted-foreground">{props.label}</span>
        <span class="ml-auto" />
        <Button variant="ghost" size="small" onClick={() => nudge(-60)}>
          −1m
        </Button>
        <Button variant="ghost" size="small" onClick={() => nudge(-5)}>
          −5s
        </Button>
        <input
          class="h-7 w-24 rounded-md border border-(--border-input) bg-transparent px-2 text-center text-xs text-foreground tabular-nums outline-none focus-ring"
          value={text()}
          aria-label={props.label}
          onInput={(event) => setText(event.currentTarget.value)}
          onChange={() => {
            const seconds = secondsOf(text());
            if (seconds === null) setText(clockOf(props.seconds));
            else props.onChange(Math.max(0, Math.min(props.max, seconds)));
          }}
        />
        <Button variant="ghost" size="small" onClick={() => nudge(5)}>
          +5s
        </Button>
        <Button variant="ghost" size="small" onClick={() => nudge(60)}>
          +1m
        </Button>
      </div>
    </div>
  );
}
