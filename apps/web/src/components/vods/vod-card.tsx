/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import ArrowLeftToLine from "lucide-solid/icons/arrow-left-to-line";
import ArrowRightToLine from "lucide-solid/icons/arrow-right-to-line";

import { StoryboardThumb } from "@/components/clips/clip-list";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { readClock } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { clockOf, edgeWords, frameIfFetched, frameOf, lengthOf, nudgeEdge, wordsIn, type HeardWord } from "@/lib/vod-studio";

/** The mouse rests on a card this long before it plays, so crossing the list plays nothing. */
const HOVER_MS = 200;

/** The stream's own frame at `seconds` over the small one from its storyboard, fetched as it comes into view. */
export function Frame(props: { vod: string; seconds: number; board: Storyboard | null | undefined; still?: string | null }) {
  let place!: HTMLSpanElement;
  const [seen, setSeen] = createSignal(false);
  const [url, setUrl] = createSignal<string | null>(null);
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
    on([seen, () => props.vod, () => Math.round(props.seconds)], ([seen, vod, seconds]) => {
      const known = frameIfFetched(vod, seconds);
      if (known !== undefined) return void setUrl(known);
      if (!seen) return;
      let gone = false;
      onCleanup(() => (gone = true));
      frameOf(vod, seconds).then(
        (frame) => !gone && setUrl(frame),
        () => {},
      );
    }),
  );
  return (
    <span ref={place} class="absolute inset-0 overflow-hidden bg-(--plane-layer-2)">
      <StoryboardThumb board={props.board} seconds={props.seconds} still={props.still ?? undefined} class="absolute inset-0 size-full rounded-none" />
      <Show when={url()}>{(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover animate-in fade-in-0 motion-reduce:animate-none" />}</Show>
    </span>
  );
}

/** A stretch of the stream as a picture: pointing at it plays it, pressing it picks it and shows what can be done with it under it, until it's pressed again. */
export function VodCard(props: {
  vod: string;
  board: Storyboard | null | undefined;
  still?: string | null;
  title: string;
  start: number;
  end: number;
  number?: number;
  /** Still to be sent, so its number is lit. */
  ready?: boolean;
  /** Under the title. */
  facts: JSX.Element;
  /** How far it's been cut, 0 to 1. */
  progress?: number | null;
  active: boolean;
  faded?: boolean;
  onPress(): void;
  onPeek(): void;
  children: JSX.Element;
}) {
  let card!: HTMLLIElement;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let over = false;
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
  // Picked on the timeline or with the keys, it can be far down the list.
  createEffect(
    on(
      () => props.active,
      (active) => {
        if (!active) return;
        const timer = setTimeout(() => card.scrollIntoView({ block: "nearest", behavior: "smooth" }), 220);
        onCleanup(() => clearTimeout(timer));
      },
      { defer: true },
    ),
  );
  return (
    <li ref={card} class="relative scroll-my-2">
      <div class={cx("overflow-hidden rounded-lg bg-(--plane-layer-1) outline-2 transition-[outline-color]", props.active ? "outline-primary" : "outline-transparent", props.faded && !props.active && "opacity-60")}>
        <div class="relative aspect-video overflow-hidden" onPointerMove={point} onPointerLeave={leave} onPointerDown={() => clearTimeout(resting)}>
          <Frame vod={props.vod} seconds={(props.start + props.end) / 2} board={props.board} still={props.still} />
          <span class="pointer-events-none absolute inset-0 bg-linear-to-t from-black/85 via-black/5 via-60% to-black/30" />
          <button
            type="button"
            aria-current={props.active ? "true" : undefined}
            title={props.active ? t("Deselect") : undefined}
            class="absolute inset-0 flex flex-col justify-end p-2.5 text-left outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-white"
            onClick={() => props.onPress()}
          >
            <span class="line-clamp-2 text-xs leading-[1.3] font-semibold text-white">{props.title}</span>
            <span class="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-white/75 tabular-nums">
              <span class="flex min-w-0 items-center gap-1 truncate">{props.facts}</span>
              <span class="ml-auto shrink-0 pl-2 font-semibold text-white">{lengthOf(props.end - props.start)}</span>
            </span>
          </button>
          <Show when={props.number}>
            <span class={cx("pointer-events-none absolute top-2 left-2 grid h-5.5 min-w-5.5 place-items-center rounded-md px-1.5 text-[11px] font-semibold text-white tabular-nums", props.ready ? "bg-primary" : "bg-black/65")}>{props.number}</span>
          </Show>
          <Show when={typeof props.progress === "number"}>
            <span class="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/50">
              <span class="block h-full bg-primary transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.max(2, Math.round(props.progress! * 100))}%` }} />
            </span>
          </Show>
        </div>
        <div class={cx("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", props.active ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} inert={!props.active}>
          <div class="min-h-0 overflow-hidden">
            <Show when={props.active}>
              <div class="flex flex-col gap-2 p-2.5">{props.children}</div>
            </Show>
          </div>
        </div>
      </div>
    </li>
  );
}

export const LABEL = "w-18 shrink-0 truncate text-[11px] text-muted-foreground";
export const FIELD = "h-7 min-w-0 flex-1 rounded-md bg-foreground/6 text-[11px] text-foreground outline-none transition-colors placeholder:text-(--plane-text-placeholder) hover:bg-foreground/8 focus-within:inset-ring-1 focus-within:inset-ring-ring";

export function Row(props: { label: string; children: JSX.Element }) {
  return (
    <div class="flex min-h-7 items-center gap-2">
      <span class={LABEL} title={props.label}>
        {props.label}
      </span>
      {props.children}
    </div>
  );
}

export function SwitchRow(props: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange(on: boolean): void; children?: JSX.Element }) {
  return (
    <Toggle class="flex min-h-7 items-center gap-2" checked={props.checked} disabled={props.disabled} onChange={props.onChange} title={props.hint}>
      <SwitchLabel class="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{props.label}</SwitchLabel>
      {props.children}
      <SwitchInput />
      <SwitchControl class="bg-foreground/15">
        <SwitchThumb />
      </SwitchControl>
    </Toggle>
  );
}

export function PickRow<T extends string | number>(props: { label: string; options: readonly T[]; value: T; name(option: T): string; onChange(option: T): void }) {
  return (
    <Row label={props.label}>
      <Select<T>
        class="min-w-0 flex-1"
        options={[...props.options]}
        value={props.value}
        onChange={(option) => option !== null && option !== undefined && props.onChange(option)}
        gutter={4}
        itemComponent={(item) => (
          <SelectItem item={item.item} class="text-[11px]">
            {props.name(item.item.rawValue as T)}
          </SelectItem>
        )}
      >
        <SelectTrigger aria-label={props.label} class="h-7 rounded-md border-0 bg-foreground/6 px-2 text-[11px] shadow-none hover:bg-foreground/8">
          <SelectValue<T>>{(state) => props.name(state.selectedOption())}</SelectValue>
        </SelectTrigger>
        <SelectPortal>
          <SelectContent />
        </SelectPortal>
      </Select>
    </Row>
  );
}

/** Seconds of words read at a time around a video's start or end, starting a step before it. */
const WORDS_STEP = 30;

/** The words around `at` in a heard stream, read again once `at` moves a step away; null while they're read. */
function wordsNear(stream: () => string | null, at: () => number) {
  const key = createMemo(() => (stream() ? `${stream()}|${Math.floor(at() / WORDS_STEP)}` : null));
  const [loaded, setLoaded] = createSignal<{ key: string; words: HeardWord[] } | null>(null);
  createEffect(
    on(key, (now) => {
      if (!now) return;
      const [id, step] = [now.split("|")[0]!, Number(now.split("|")[1])];
      // A drag moves the edge through many steps: read only where it settles.
      const timer = setTimeout(
        () =>
          wordsIn(id, (step - 1) * WORDS_STEP, (step + 2) * WORDS_STEP).then(
            (words) => key() === now && setLoaded({ key: now, words }),
            () => {},
          ),
        loaded() ? 250 : 0,
      );
      onCleanup(() => clearTimeout(timer));
    }),
  );
  return () => (loaded()?.key === key() ? loaded()!.words : null);
}

const NUDGE = "grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";

/** A video's start or end to read or type, with the words said there: the arrows move it a word at a time once the stream is heard, and a second until then. */
export function EdgeRow(props: { edge: "start" | "end"; at: number; /** The heard stream its words come from. */ stream: string | null; onPlace(at: number): void; onPlayhead(): void }) {
  let input!: HTMLInputElement;
  const label = () => (props.edge === "start" ? t("Start") : t("End"));
  const near = wordsNear(
    () => props.stream,
    () => props.at,
  );
  const said = createMemo(() => {
    const words = near();
    const found = words && edgeWords(words, props.edge, props.at, props.edge === "start" ? 0 : 3, props.edge === "start" ? 6 : 0);
    return found?.edge ? [...found.before, found.edge, ...found.after].map((word) => word.text).join(" ") : "";
  });
  const stepTo = (by: 1 | -1) => {
    const words = near();
    return words ? nudgeEdge(words, props.edge, props.at, by) : props.at + by;
  };
  const commit = () => {
    const seconds = readClock(input.value);
    if (seconds !== null && Math.round(seconds) !== props.at) props.onPlace(Math.round(seconds));
    input.value = clockOf(props.at);
  };
  const byWord = () => !!near()?.length;
  const earlier = () => (byWord() ? (props.edge === "start" ? t("Start a word earlier") : t("End a word earlier")) : t("One second earlier"));
  const later = () => (byWord() ? (props.edge === "start" ? t("Start a word later") : t("End a word later")) : t("One second later"));
  const playhead = () => (props.edge === "start" ? t("Start at the playhead ([)") : t("End at the playhead (])"));

  return (
    <Row label={label()}>
      <div class={cx(FIELD, "group/edge flex items-center pr-0.5")} title={said() || undefined}>
        <input
          ref={input}
          aria-label={label()}
          value={clockOf(props.at)}
          inputmode="decimal"
          spellcheck={false}
          autocomplete="off"
          class="w-15 shrink-0 bg-transparent pl-2 font-medium tabular-nums outline-none pointer-coarse:w-21"
          onFocus={() => input.select()}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") input.blur();
            else if (event.key === "Escape") {
              input.value = clockOf(props.at);
              input.blur();
            }
          }}
        />
        <span class="min-w-0 flex-1 truncate text-muted-foreground">
          <Show when={said()}>“{said()}”</Show>
        </span>
        <span class="hidden shrink-0 group-focus-within/edge:flex group-hover/edge:flex pointer-coarse:flex">
          <button type="button" class={NUDGE} aria-label={earlier()} title={earlier()} disabled={stepTo(-1) === null} onClick={() => props.onPlace(stepTo(-1)!)}>
            <Icon name="chevron-left" class="size-3.5" />
          </button>
          <button type="button" class={NUDGE} aria-label={later()} title={later()} disabled={stepTo(1) === null} onClick={() => props.onPlace(stepTo(1)!)}>
            <Icon name="chevron-right" class="size-3.5" />
          </button>
          <button type="button" class={NUDGE} aria-label={playhead()} title={playhead()} onClick={() => props.onPlayhead()}>
            <Show when={props.edge === "start"} fallback={<ArrowLeftToLine class="size-3.5" aria-hidden="true" />}>
              <ArrowRightToLine class="size-3.5" aria-hidden="true" />
            </Show>
          </button>
        </span>
      </div>
    </Row>
  );
}
