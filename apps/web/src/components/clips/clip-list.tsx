/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CLIP_CARDS } from "@/components/dashboard/page-skeleton";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardPortal, HoverCardTrigger } from "@/components/ui/hover-card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clipLength } from "@/lib/clip-cuts";
import { canBeShort } from "@/lib/clip-short";
import { clock, inMore, pictureMoment, viewerKey, type ClipEdit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import { viewCount } from "./channels";
import { ClipCard, ScoreBadge, Still } from "./clip-card";
import { StoryboardThumb } from "./storyboard-thumb";
import { Virality } from "./virality";

import type { Storyboard, ViewerClip } from "@/lib/stream-clips";

export { StoryboardThumb };

export type ClipOrder = "best" | "time";

type ClipTab = "found" | "viewers";
const TABS = [
  { value: "found", label: msg("Found") },
  { value: "viewers", label: msg("Viewers") },
] as const;

const orderLabel = (order: ClipOrder, tab: ClipTab) => (order === "time" ? t("By time") : tab === "viewers" ? t("Most viewed") : t("Most viral"));

/** Viewers' clips of the stream, as far as they've been asked for; undefined where the platform has none. */
export type ViewerClips = { loading: boolean; failed: boolean; list: ViewerClip[] } | undefined;

/** A viewer's clip, with the clip made of it once it's been opened. */
type ViewerRow = { key: string; viewer: ViewerClip | null; edit: ClipEdit | undefined; start: number; views: number };

export type AnyClip = ClipEdit | ViewerClip;
/** What a clip is ticked and downloaded by: a viewer's is the same clip before and after it's opened. */
export const clipKey = (clip: AnyClip) => ("duration" in clip ? viewerKey(clip) : (clip.viewer?.id ?? clip.id));

type ClipListProps = {
  clips: ClipEdit[];
  /** The broadcast the clips are from. */
  vod?: string;
  board: Storyboard | null | undefined;
  active: string | undefined;
  onOpen(id: string): void;
  /** With onEdit: a clip is pointed at. */
  onPeek?(id: string): void;
  onDuplicate(id: string): void;
  onRename(id: string, title: string): void;
  onDelete(id: string): void;
  onHide(id: string, hidden: boolean): void;
  /** The open clip, if any, and every other one in the order it's likely opened: those after it as shown, then those before. */
  onUpNext?(open: ClipEdit | null, next: ClipEdit[]): void;
  /** The found clips' ids in the order shown, hidden ones only while they're shown. */
  onOrder?(ids: string[]): void;
  viewers?: ViewerClips;
  onOpenViewer?(viewer: ViewerClip): void;
  onPeekViewer?(viewer: ViewerClip): void;
  /** Uploads and clips from chat: listed as they came, with no stream time to sort by or show. */
  plain?: boolean;
  /** With plain: these are projects, some still without a video. */
  projects?: boolean;
  /** Said when there are no clips, in place of the usual line. */
  empty?: string;
  /** Find clips, before the stream was ever scanned: under the list, or `bare` in place of that line. */
  start?(bare: boolean): JSX.Element;
  /** Beside the stream itself: pictures to press and watch there, each with a button that calls `onEdit`. */
  onEdit?(id: string): void;
  /** Makes a clip a finished short, and takes it back to the clip it was. */
  onShort?(id: string): void;
  onUndoShort?(id: string): void;
  onViewerShort?(viewer: ViewerClip): void;
  /** The viewer's clip being watched there, by viewerKey. */
  activeViewer?: string;
  onEditViewer?(viewer: ViewerClip): void;
  /** With onEdit: clips can be ticked, and this saves them as the stream showed them. */
  onDownload?(clips: AnyClip[]): void;
  /** The clips waiting to be saved, by clipKey. */
  downloading?: string[];
  /** With onEdit: the best clip's card starts open, so what can be done with a clip is seen before one is pressed. */
  showsBest?: boolean;
  /** Takes the ticked clips, in the order they were. */
  onAddToTimeline?(clips: AnyClip[]): void;
  /** The stream's own buttons, at the header's end. */
  tools?: JSX.Element;
};

/** A small icon button in the list's header, beside the sort. */
export const LIST_TOOL =
  "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50 data-[expanded]:bg-accent data-[expanded]:text-foreground";

/** Menus beside the stream, in its small type. */
export const SMALL_MENU =
  "w-max min-w-32 gap-0! rounded-lg! [&_[role=menuitem]]:h-6 [&_[role=menuitem]]:min-h-6 [&_[role=menuitem]]:text-[11px]! pointer-coarse:[&_[role=menuitem]]:h-9";

const CARD_MENU =
  "absolute top-2 right-10 grid size-6 place-items-center rounded-md bg-black/65 text-white/90 opacity-0 outline-none group-hover:opacity-100 hover:text-white focus-ring focus-visible:opacity-100 data-[expanded]:opacity-100 pointer-coarse:opacity-100";

/** Room under the last card for the bar over the list. */
const UNDER_BAR = "lg:mb-2 lg:scroll-pb-22 lg:pb-22";

export function ClipList(props: ClipListProps) {
  const [order, setOrder] = createSignal<ClipOrder>("best");
  const [tab, setTab] = createSignal<ClipTab>("found");
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [showHidden, setShowHidden] = createSignal(false);
  const hiddenCount = createMemo(() => props.clips.filter((clip) => clip.hidden && !clip.viewer).length);
  const tabOf = (id: string | undefined) => (props.clips.find((clip) => clip.id === id)?.viewer ? "viewers" : "found");
  let lists!: HTMLDivElement;
  createEffect(on(() => props.active, (id) => id && setTab(tabOf(id))));
  // A clip opened from the stream map can be far down the list.
  createEffect(
    on(
      () => props.active,
      () =>
        queueMicrotask(async () => {
          const row = lists.querySelector('ul:not(.hidden) [aria-current="true"]')?.closest("li");
          if (!row) return;
          row.scrollIntoView({ block: "nearest" });
          const opening = lists.getAnimations({ subtree: true }).filter((animation) => (animation as CSSTransition).transitionProperty === "grid-template-rows");
          if (!opening.length) return;
          await Promise.allSettled(opening.map((animation) => animation.finished));
          if (row.querySelector('[aria-current="true"]')) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }),
    ),
  );
  const listed = createMemo(() => {
    const clips = props.clips.filter((clip) => !clip.viewer && (!clip.hidden || showHidden()));
    if (props.plain) return clips;
    if (order() === "time") return clips.sort((a, b) => a.start - b.start);
    return clips.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.start - b.start);
  });
  // Beside the stream, weaker picks fold under the best ones until one is put to use.
  const isExtra = (clip: ClipEdit) => !!props.onEdit && inMore(clip);
  const picks = createMemo(() => listed().filter((clip) => !isExtra(clip)));
  const extras = createMemo(() => listed().filter(isExtra));
  const [showMore, setShowMore] = createSignal(false);
  createEffect(on(() => props.active, (id) => id && extras().some((clip) => clip.id === id) && setShowMore(true)));
  const sorted = createMemo(() => (showMore() ? [...picks(), ...extras()] : picks()));
  const starting = () => !!props.start && !sorted().length && !extras().length && !hiddenCount();
  /** No clips from either side, so there is nothing to switch between or count. */
  const untabbed = () => starting() && !viewerRows().length;
  // Kept while it's the same, so a clip being trimmed doesn't put Find clips and what's picked there up anew.
  const bareStart = createMemo(() => tab() === "found" && starting());
  const best = createMemo(() => (props.showsBest ? sorted().reduce<ClipEdit | undefined>((top, clip) => (!top || (clip.score ?? -1) > (top.score ?? -1) ? clip : top), undefined)?.id : undefined));
  const upNext = createMemo(
    () => {
      const list = sorted();
      const at = list.findIndex((clip) => clip.id === props.active);
      return at < 0 ? { open: null, next: list } : { open: list[at]!, next: [...list.slice(at + 1), ...list.slice(0, at)] };
    },
    undefined,
    { equals: (a, b) => !!a && !!b && a.open === b.open && a.next.length === b.next.length && a.next.every((clip, i) => clip === b.next[i]) },
  );
  createEffect(() => {
    const now = upNext();
    props.onUpNext?.(now.open, now.next);
  });
  onCleanup(() => props.onUpNext?.(null, []));
  createEffect(() => props.onOrder?.(sorted().map((clip) => clip.id)));
  onCleanup(() => props.onOrder?.([]));

  // A clip made from a viewer's stays listed after the viewer's goes from the platform.
  const viewerRows = createMemo(() => {
    const made = new Map(props.clips.flatMap((clip) => (clip.viewer ? [[clip.viewer.id, clip] as const] : [])));
    const rows: ViewerRow[] = (props.viewers?.list ?? []).map((viewer) => {
      const key = viewerKey(viewer);
      const edit = made.get(key);
      made.delete(key);
      return { key, viewer, edit, start: viewer.start, views: viewer.views };
    });
    for (const [key, edit] of made) rows.push({ key, viewer: null, edit, start: edit.start, views: edit.viewer?.views ?? 0 });
    return order() === "time" ? rows.sort((a, b) => a.start - b.start) : rows.sort((a, b) => b.views - a.views || a.start - b.start);
  });

  const [ticks, setTicks] = createSignal<string[]>([]);
  const tick = (key: string) => setTicks((now) => (now.includes(key) ? now.filter((other) => other !== key) : [...now, key]));
  /** The ticked clips still listed, in the order they were ticked. */
  const ticked = createMemo(() => {
    const found = new Map(sorted().map((clip) => [clip.id, clip] as const));
    const viewers = new Map(viewerRows().map((row) => [row.key, row.edit ?? row.viewer] as const));
    return ticks().flatMap((key) => found.get(key) ?? viewers.get(key) ?? []);
  });
  const waiting = () => ticked().filter((clip) => props.downloading?.includes(clipKey(clip))).length;
  const tickedSeconds = () => ticked().reduce((sum, clip) => sum + ("duration" in clip ? clip.duration : clipLength(clip)), 0);

  const renameBox = (clip: ClipEdit, box: string) => (
    <input
      ref={(input) => requestAnimationFrame(() => {
        input.focus();
        input.select();
      })}
      aria-label={t("Rename")}
      maxLength={100}
      value={clip.title}
      class={box}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setRenaming(null);
      }}
      onBlur={(event) => {
        if (renaming() !== clip.id) return;
        const title = event.currentTarget.value.trim();
        setRenaming(null);
        if (title && title !== clip.title) props.onRename(clip.id, title);
      }}
    />
  );

  /** Where a clip came from and went, after its time on a card. */
  const whyOf = (clip: ClipEdit) => {
    if (clip.reason) return clip.reason;
    if (clip.said) return t("You asked for this clip by saying “{phrase}”.", { phrase: clip.said });
    if (clip.typed) return t("{count, plural, one {Chat asked for this clip by typing {command}.} other {Chat asked for this clip by typing {command} # times.}}", { count: clip.typed, command: clip.command ?? "!clip" });
    return clip.kills ? t("{count} kills in a row.", { count: clip.kills }) : undefined;
  };

  const factsOf = (clip: ClipEdit) => (
    <>
      <Show when={clip.kills}>{(kills) => <span>· {t("{count, plural, one {# kill} other {# kills}}", { count: kills() })}</span>}</Show>
      <Show when={clip.said}>{(phrase) => <span class="truncate">· {t("You said “{phrase}”", { phrase: phrase() })}</span>}</Show>
      <Show when={clip.typed}>
        <span class="truncate">· {t("Chat typed {command}", { command: clip.command ?? "!clip" })}</span>
      </Show>
      <Show when={clip.scheduled}>
        <Icon name="circle-check" class="size-3.5 shrink-0" aria-label={t("Sent to New post")} />
      </Show>
      <Show when={clip.downloaded}>
        <Icon name="download" class="size-3.5 shrink-0" aria-label={t("Downloaded")} />
      </Show>
    </>
  );

  const menuOf = (clip: ClipEdit, trigger: string) => (
    <DropdownMenu placement="bottom-end">
        <DropdownMenuTrigger
          as="button"
          type="button"
          aria-label={t("More")}
          class={trigger}
        >
          <Icon name="more-three-dots-small-horizontal" class={props.onEdit ? "size-4" : "size-5"} />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class={props.onEdit ? SMALL_MENU : "w-40"} onCloseAutoFocus={(event: Event) => renaming() === clip.id && event.preventDefault()}>
            <Show when={props.onEdit}>
              <DropdownMenuItem tone="neutral" onSelect={() => props.onEdit?.(clip.id)}>
                {t("Edit")}
              </DropdownMenuItem>
              <DropdownMenuItem tone="neutral" disabled={props.downloading?.includes(clip.id)} onSelect={() => props.onDownload?.([clip])}>
                {t("Download")}
              </DropdownMenuItem>
            </Show>
            <Show when={props.onShort && canBeShort(clip)}>
              <DropdownMenuItem tone="neutral" onSelect={() => props.onShort?.(clip.id)}>
                {clip.short ? t("Auto-edit again") : t("Auto-edit")}
              </DropdownMenuItem>
            </Show>
            <Show when={clip.short}>
              <DropdownMenuItem tone="neutral" onSelect={() => props.onUndoShort?.(clip.id)}>
                {t("Undo auto-edit")}
              </DropdownMenuItem>
            </Show>
            <Show when={props.onEdit}>
              <DropdownMenuSeparator />
            </Show>
            <DropdownMenuItem tone="neutral" onSelect={() => setRenaming(clip.id)}>
              {t("Rename")}
            </DropdownMenuItem>
            <DropdownMenuItem tone="neutral" onSelect={() => props.onDuplicate(clip.id)}>
              {t("Duplicate")}
            </DropdownMenuItem>
            <DropdownMenuItem tone="neutral" onSelect={() => props.onHide(clip.id, !clip.hidden)}>
              {clip.hidden ? t("Unhide") : t("Hide")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => props.onDelete(clip.id)}>{t("Delete")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
    </DropdownMenu>
  );

  const cardOf = (clip: ClipEdit) => (
    <Show when={renaming() !== clip.id} fallback={<li class="flex aspect-video items-end rounded-lg bg-(--plane-layer-2) p-2">{renameBox(clip, "h-8 w-full rounded-md border border-ring bg-background px-2 text-[13px] text-foreground outline-none")}</li>}>
      <ClipCard
        title={clip.title || t("Untitled clip")}
        vod={props.vod}
        board={props.board}
        still={clip.thumb}
        start={clip.start}
        length={clipLength(clip)}
        moment={pictureMoment(clip)}
        score={clip.score}
        active={props.active === clip.id}
        open={best() === clip.id}
        faded={!!clip.hidden}
        why={whyOf(clip)}
        facts={factsOf(clip)}
        onPress={() => props.onOpen(clip.id)}
        onPeek={() => props.onPeek?.(clip.id)}
        onEdit={() => props.onEdit!(clip.id)}
        onShort={props.onShort && !clip.short && canBeShort(clip) ? () => props.onShort!(clip.id) : undefined}
        onDownload={() => props.onDownload?.([clip])}
        downloading={props.downloading?.includes(clip.id)}
        menu={menuOf(clip, CARD_MENU)}
        ticked={ticks().includes(clip.id)}
        onTick={props.onDownload && (() => tick(clip.id))}
      />
    </Show>
  );

  return (
    <div ref={lists} class="relative flex min-h-0 flex-1 flex-col">
      <div class={cx("flex shrink-0 items-center justify-between gap-2", props.onEdit ? "h-9.5 pr-3 pl-2" : "h-11 border-b border-(--plane-border-subtle) px-3.5")}>
        <Show
          when={props.viewers && !untabbed()}
          fallback={
            <Show
              when={!untabbed()}
              fallback={<h2 class="text-[11px] font-semibold text-foreground">{t("Clips")}</h2>}
            >
              <span class={cx("text-xs text-muted-foreground", props.onEdit && "px-1")}>{props.projects ? t("{count, plural, one {# project} other {# projects}}", { count: picks().length }) : t("{count, plural, one {# clip} other {# clips}}", { count: picks().length })}</span>
            </Show>
          }
        >
          <div role="group" aria-label={t("Clips")} class={cx("flex min-w-0 items-center", props.onEdit ? "gap-0.5" : "gap-3")}>
            <For each={TABS}>
              {(entry) => {
                const count = () => (entry.value === "found" ? (starting() ? null : picks().length) : props.viewers?.loading && !viewerRows().length ? null : viewerRows().length);
                return (
                  <button
                    type="button"
                    aria-pressed={tab() === entry.value}
                    class={cx("flex gap-1 outline-none focus-ring", props.onEdit ? "h-6 items-center rounded-md px-2 text-[11px] font-medium" : "items-baseline rounded-sm text-xs font-medium")}
                    classList={{ "text-foreground": tab() === entry.value, "bg-secondary": !!props.onEdit && tab() === entry.value, "text-muted-foreground hover:text-foreground": tab() !== entry.value }}
                    onClick={() => setTab(entry.value)}
                  >
                    {t(entry.label)}
                    <Show when={count() !== null}>
                      <span class="text-xxs font-normal text-muted-foreground tabular-nums">{count()}</span>
                    </Show>
                  </button>
                );
              }}
            </For>
          </div>
        </Show>
        <div class="-mr-1 flex shrink-0 items-center gap-0.5">
        <Show when={tab() === "found" && hiddenCount()}>
          <button
            type="button"
            aria-pressed={showHidden()}
            aria-label={showHidden() ? t("Leave out hidden clips") : t("Show {count, plural, one {# hidden clip} other {# hidden clips}}", { count: hiddenCount() })}
            title={showHidden() ? t("Leave out hidden clips") : t("Show {count, plural, one {# hidden clip} other {# hidden clips}}", { count: hiddenCount() })}
            class="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xxs text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-ring aria-pressed:bg-accent aria-pressed:text-foreground"
            onClick={() => setShowHidden((shown) => !shown)}
          >
            <Icon name={showHidden() ? "eye-on" : "eye-off"} class="size-3.5" />
            {hiddenCount()}
          </button>
        </Show>
        <Show when={props.onEdit && (tab() === "found" ? sorted() : viewerRows()).length}>
          <div role="group" aria-label={t("Sort clips")} class="flex h-6 items-center gap-0.5 rounded-md bg-(--plane-layer-1) p-0.5">
            <For each={["best", "time"] as const}>
              {(option) => (
                <button
                  type="button"
                  aria-pressed={order() === option}
                  title={orderLabel(option, tab())}
                  class={cx("h-full rounded-sm px-2 text-[10px] font-medium outline-none focus-ring", order() === option ? "bg-(--plane-layer-transparent-active) text-foreground" : "text-muted-foreground hover:text-foreground")}
                  onClick={() => setOrder(option)}
                >
                  {option === "best" ? t({ message: "Best", context: "Sorting clips" }) : t({ message: "Time", context: "Sorting clips" })}
                </button>
              )}
            </For>
          </div>
        </Show>
        <Show when={!props.plain && !props.onEdit}>
          <DropdownMenu placement="bottom-end">
            <DropdownMenuTrigger
              as="button"
              type="button"
              aria-label={t("Sort clips: {order}", { order: orderLabel(order(), tab()) })}
              title={orderLabel(order(), tab())}
              class={LIST_TOOL}
            >
              <PlaneIcon name="preferences" class="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="w-40">
                <For each={["best", "time"] as const}>
                  {(option) => (
                    <DropdownMenuItem tone="neutral" onSelect={() => setOrder(option)}>
                      <span class="flex-1">{orderLabel(option, tab())}</span>
                      <Show when={order() === option}>
                        <PlaneIcon name="check" class="size-3.5" />
                      </Show>
                    </DropdownMenuItem>
                  )}
                </For>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
        </Show>
        {props.tools}
        </div>
      </div>
      <Show when={tab() === "viewers"}>
        <ViewerList rows={viewerRows()} viewers={props.viewers} vod={props.vod} board={props.board} active={props.active} activeViewer={props.activeViewer} order={order()} onOpen={props.onOpen} onPeek={props.onPeek} onOpenViewer={props.onOpenViewer} onPeekViewer={props.onPeekViewer} onDuplicate={props.onDuplicate} onEdit={props.onEdit} onEditViewer={props.onEditViewer} onShort={props.onShort} onViewerShort={props.onViewerShort} onDownload={props.onDownload} downloading={props.downloading} ticks={ticks()} onTick={props.onDownload && tick} underBar={!!ticked().length} />
      </Show>
      <Show when={tab() === "found" && !sorted().length && !extras().length && !starting()}>
        <p class="px-4 py-8 text-center text-xs text-muted-foreground">{hiddenCount() ? t("Every clip here is hidden.") : props.empty ?? (props.projects ? t("No projects yet") : t("No clips here yet. Add one from the button above."))}</p>
      </Show>
      <Show when={props.onEdit && tab() === "found" && (sorted().length || extras().length)}>
        <ul class={cx(CLIP_CARDS, "min-h-0 flex-1 overflow-y-auto", ticked().length && UNDER_BAR)}>
          <For each={picks()}>{(clip) => cardOf(clip)}</For>
          <Show when={extras().length}>
            <MoreMoments clips={extras()} open={showMore()} vod={props.vod} board={props.board} onToggle={() => setShowMore((open) => !open)} />
            <Show when={showMore()}>
              <For each={extras()}>{(clip) => cardOf(clip)}</For>
              <li class="col-span-full flex justify-center py-2">
                <Button variant="secondary" aria-expanded="true" class="h-8 text-xs!" onClick={(event) => {
                  event.currentTarget.closest("ul")?.querySelector("[data-more-moments]")?.scrollIntoView({ block: "nearest" });
                  setShowMore(false);
                }}>
                  {t("Show less")}
                  <PlaneIcon name="chevron-down" class="size-3.5 rotate-180" />
                </Button>
              </li>
            </Show>
          </Show>
        </ul>
      </Show>
      <ul class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" classList={{ hidden: !!props.onEdit || tab() !== "found" || !sorted().length }}>
        <For each={props.onEdit ? [] : sorted()}>
          {(clip) => (
            <li class="group relative">
              <button
                type="button"
                aria-current={props.active === clip.id ? "true" : undefined}
                title={clip.reason || undefined}
                class="flex w-full items-stretch gap-2.5 rounded-lg p-1.5 pr-8 text-left outline-none press focus-ring"
                classList={{ "bg-(--plane-layer-2)": props.active === clip.id, "hover:bg-(--plane-layer-1)": props.active !== clip.id, "opacity-50": !!clip.hidden }}
                onClick={() => props.onOpen(clip.id)}
              >
                <span class="relative w-[clamp(96px,38%,144px)] shrink-0">
                  <StoryboardThumb board={clip.video ? clip.video.storyboard : props.board} seconds={(clip.start + clip.end) / 2} still={clip.thumb} class="w-full" />
                  <Show when={!props.projects || clip.file || clip.video}>
                    <span class="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px] font-medium tabular-nums text-white">
                      {Math.round(clipLength(clip))}s
                    </span>
                  </Show>
                </span>
                <span class="flex min-w-0 flex-1 flex-col justify-between gap-0.5 pb-1">
                  <span class="line-clamp-2 text-xs font-medium text-foreground">{clip.title || (props.projects ? t("Untitled project") : t("Untitled clip"))}</span>
                  <span class="flex items-center gap-1.5 text-xxs text-muted-foreground tabular-nums">
                    <Show when={order() === "best" && clip.score !== null} fallback={props.plain ? null : clock(clip.start)}>
                      <Show when={clip.reason || clip.parts || clip.marks || clip.said || clip.typed} fallback={t("Virality {score}", { score: clip.score ?? 0 })}>
                        <HoverCard placement="right-start" openDelay={300} closeDelay={100}>
                          <HoverCardTrigger as="span" title="" class="cursor-default hover:text-foreground">
                            {t("Virality {score}", { score: clip.score ?? 0 })}
                          </HoverCardTrigger>
                          <HoverCardPortal>
                            <HoverCardContent class="z-[10000] w-80 rounded-xl p-4">
                              <Virality clip={clip} />
                            </HoverCardContent>
                          </HoverCardPortal>
                        </HoverCard>
                      </Show>
                    </Show>
                    <Show when={clip.said}>
                      {(phrase) => (
                        <span class="flex text-primary" role="img" aria-label={t("You said “{phrase}”", { phrase: phrase() })} title={t("You said “{phrase}”", { phrase: phrase() })}>
                          <Icon name="mic" class="size-3.5" />
                        </span>
                      )}
                    </Show>
                    <Show when={clip.kills}>
                      {(kills) => <span class="font-medium text-primary">{t("{count, plural, one {# kill} other {# kills}}", { count: kills() })}</span>}
                    </Show>
                    <Show when={clip.typed}>
                      <span class="flex text-primary" role="img" aria-label={t("Chat typed {command}", { command: clip.command ?? "!clip" })} title={t("Chat typed {command}", { command: clip.command ?? "!clip" })}>
                        <Icon name="ask-chat" class="size-3.5" />
                      </span>
                    </Show>
                    <Show when={clip.scheduled}>
                      <Icon name="circle-check" class="size-3.5 text-primary" aria-label={t("Sent to New post")} />
                    </Show>
                    <Show when={clip.downloaded}>
                      <Icon name="download" class="size-3.5" aria-label={t("Downloaded")} />
                    </Show>
                  </span>
                </span>
              </button>
              <Show when={renaming() === clip.id}>
                {renameBox(clip, "absolute top-1 right-8 left-[108px] h-6 rounded-md border border-ring bg-background px-1 text-xs font-medium text-foreground outline-none")}
              </Show>
              <button
                type="button"
                aria-label={clip.hidden ? t("Unhide clip") : t("Hide clip")}
                title={clip.hidden ? t("Unhide clip") : t("Hide clip")}
                class="absolute top-2.5 left-2.5 grid size-6 place-items-center rounded-full bg-black/55 text-white/90 opacity-0 shadow-sm ring-1 ring-white/15 backdrop-blur-md transition outline-none group-hover:opacity-100 hover:bg-black/80 hover:text-white focus-ring focus-visible:opacity-100 max-md:hidden"
                onClick={() => props.onHide(clip.id, !clip.hidden)}
              >
                <Icon name={clip.hidden ? "eye-on" : "eye-off"} class="size-3.5" />
              </button>
              {menuOf(clip, "absolute top-1.5 right-1 grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 outline-none press group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-ring focus-visible:opacity-100 data-[expanded]:opacity-100 max-md:opacity-100 pointer-coarse:top-0.5 pointer-coarse:size-8")}
            </li>
          )}
        </For>
      </ul>
      <Show when={props.start}>{props.start!(bareStart())}</Show>
      <Show when={ticked().length}>
        <div class="sticky bottom-2 z-10 mx-2 mb-2 rounded-lg border border-border-strong bg-popover p-2 shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none lg:absolute lg:inset-x-2 lg:bottom-0 lg:m-0">
          <div class="flex h-6 items-center gap-1.5 pl-1 text-[11px] tabular-nums">
            <span role="status" class="font-semibold text-foreground">{t("{count, plural, one {# selected} other {# selected}}", { count: ticked().length })}</span>
            <span class="text-muted-foreground">{clock(tickedSeconds())}</span>
            <button type="button" class={cx(LIST_TOOL, "ml-auto pointer-coarse:size-8")} aria-label={t("Clear the selection")} title={t("Clear the selection")} onClick={() => setTicks([])}>
              <Icon name="close-remove-small" class="size-4" />
            </button>
          </div>
          <div class="mt-1.5 flex gap-1.5">
            <Button
              variant={props.onAddToTimeline ? "secondary" : "default"}
              class="h-8 min-w-0 flex-1 gap-1.5 px-2 text-[11px]! tabular-nums pointer-coarse:h-9"
              disabled={!!waiting()}
              aria-label={waiting() ? t("Downloading {at} of {count}", { at: ticked().length - waiting() + 1, count: ticked().length }) : undefined}
              onClick={() => props.onDownload?.(ticked())}
            >
              <Show when={waiting()} fallback={t("Download")}>
                <Icon name="spinner-loader" class="size-3.5 animate-spin" />
                {ticked().length - waiting() + 1}/{ticked().length}
              </Show>
            </Button>
            <Show when={props.onAddToTimeline}>
              <Button class="h-8 min-w-0 flex-1 px-2 text-[11px]! pointer-coarse:h-9" onClick={() => props.onAddToTimeline?.(ticked())}>
                {t("Add to timeline")}
              </Button>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  );
}

function ViewerList(props: {
  rows: ViewerRow[];
  viewers: ViewerClips;
  /** The broadcast the clips are from. */
  vod?: string;
  board: Storyboard | null | undefined;
  active: string | undefined;
  order: ClipOrder;
  onOpen(id: string): void;
  onPeek?(id: string): void;
  onOpenViewer?(viewer: ViewerClip): void;
  onPeekViewer?(viewer: ViewerClip): void;
  onDuplicate(id: string): void;
  onEdit?(id: string): void;
  activeViewer?: string;
  onEditViewer?(viewer: ViewerClip): void;
  onShort?(id: string): void;
  onViewerShort?(viewer: ViewerClip): void;
  onDownload?(clips: AnyClip[]): void;
  downloading?: string[];
  /** The ticked rows, by key. */
  ticks: string[];
  onTick?(key: string): void;
  underBar: boolean;
}) {
  return (
    <Switch>
      <Match when={!props.rows.length}>
        <p class="px-4 py-8 text-center text-xs text-muted-foreground">
          <Switch fallback={t("No one has clipped this stream yet.")}>
            <Match when={props.viewers?.loading}>
              <Icon name="spinner-loader" class="mx-auto size-4 animate-spin" aria-label={t("Loading…")} />
            </Match>
            <Match when={props.viewers?.failed}>{t("Viewers' clips couldn't be loaded. Try again in a moment.")}</Match>
          </Switch>
        </p>
      </Match>
      <Match when={props.onEdit}>
        <ul class={cx(CLIP_CARDS, "min-h-0 flex-1 overflow-y-auto", props.underBar && UNDER_BAR)}>
          <For each={props.rows}>
            {(row) => (
              <ClipCard
                title={row.edit?.title || row.viewer?.title.trim() || t("Untitled clip")}
                vod={props.vod}
                board={props.board}
                still={row.viewer?.thumb ?? undefined}
                start={row.start}
                length={row.edit ? clipLength(row.edit) : (row.viewer?.duration ?? 0)}
                facts={<span class="truncate">· {viewCount(row.views)}</span>}
                active={props.activeViewer === row.key || (!!row.edit && props.active === row.edit.id)}
                onPress={() => (row.viewer ? props.onOpenViewer?.(row.viewer) : row.edit && props.onOpen(row.edit.id))}
                onPeek={() => (row.viewer ? props.onPeekViewer?.(row.viewer) : row.edit && props.onPeek?.(row.edit.id))}
                onEdit={() => (row.edit ? props.onEdit!(row.edit.id) : row.viewer && props.onEditViewer?.(row.viewer))}
                onShort={props.onShort && !row.edit?.short ? () => (row.edit ? props.onShort!(row.edit.id) : row.viewer && props.onViewerShort?.(row.viewer)) : undefined}
                onDownload={() => props.onDownload?.([row.edit ?? row.viewer!])}
                downloading={props.downloading?.includes(row.key)}
                ticked={props.ticks.includes(row.key)}
                onTick={props.onTick && (() => props.onTick!(row.key))}
              />
            )}
          </For>
        </ul>
      </Match>
      <Match when={true}>
        <ul class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          <For each={props.rows}>
            {(row) => {
              const title = () => row.edit?.title || row.viewer?.title.trim() || t("Untitled clip");
              const by = () => row.viewer?.by || row.edit?.viewer?.by;
              const seconds = () => (row.edit ? clipLength(row.edit) : (row.viewer?.duration ?? 0));
              const current = () => !!row.edit && props.active === row.edit.id;
              return (
                <li class="group relative">
                  <button
                    type="button"
                    aria-current={current() ? "true" : undefined}
                    title={by() ? t("Clipped by {name}", { name: by()! }) : undefined}
                    class="flex w-full items-stretch gap-2.5 rounded-lg p-1.5 pr-8 text-left outline-none press focus-ring"
                    classList={{ "bg-(--plane-layer-2)": current(), "hover:bg-(--plane-layer-1)": !current() }}
                    onClick={() => (row.edit ? props.onOpen(row.edit.id) : row.viewer && props.onOpenViewer?.(row.viewer))}
                  >
                    <span class="relative w-[clamp(96px,38%,144px)] shrink-0">
                      <StoryboardThumb board={row.viewer?.thumb ? null : props.board} seconds={row.start + seconds() / 2} still={row.viewer?.thumb ?? undefined} class="w-full" />
                      <span class="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px] font-medium tabular-nums text-white">{Math.round(seconds())}s</span>
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col justify-between gap-0.5 pb-1">
                      <span class="line-clamp-2 text-xs font-medium text-foreground">{title()}</span>
                      <span class="flex items-center gap-1.5 text-xxs text-muted-foreground tabular-nums">
                        {props.order === "time" ? clock(row.start) : viewCount(row.views)}
                        <Show when={row.edit?.scheduled}>
                          <Icon name="circle-check" class="size-3.5 text-primary" aria-label={t("Sent to New post")} />
                        </Show>
                        <Show when={row.edit?.downloaded}>
                          <Icon name="download" class="size-3.5" aria-label={t("Downloaded")} />
                        </Show>
                      </span>
                    </span>
                  </button>
                  <Show when={row.edit}>
                    {(edit) => (
                      <DropdownMenu placement="bottom-end">
                        <DropdownMenuTrigger
                          as="button"
                          type="button"
                          aria-label={t("More")}
                          class="absolute top-1.5 right-1 grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 outline-none press group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-ring focus-visible:opacity-100 data-[expanded]:opacity-100 max-md:opacity-100 pointer-coarse:top-0.5 pointer-coarse:size-8"
                        >
                          <Icon name="more-three-dots-small-horizontal" class="size-5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuPortal>
                          <DropdownMenuContent class="w-40">
                            <DropdownMenuItem tone="neutral" onSelect={() => props.onDuplicate(edit().id)}>
                              {t("Duplicate")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenuPortal>
                      </DropdownMenu>
                    )}
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Match>
    </Switch>
  );
}

/** Under the best clips: the next weaker pick, faded, to open the rest; once open, a heading over them to fold them away. */
function MoreMoments(props: { clips: ClipEdit[]; open: boolean; vod: string | undefined; board: Storyboard | null | undefined; onToggle(): void }) {
  const next = () => props.clips[0]!;
  return (
    <li data-more-moments class="col-span-full">
      <Show
        when={!props.open}
        fallback={
          <div class="flex h-6 items-center gap-1.5 pt-2 pl-1">
            <h3 class="text-xs font-semibold text-foreground">{t("More moments")}</h3>
            <span class="text-[11px] text-muted-foreground tabular-nums">{props.clips.length}</span>
            <button
              type="button"
              aria-expanded="true"
              class="-mr-1 ml-auto flex h-6 items-center gap-0.5 rounded-md pr-1 pl-2 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring"
              onClick={() => props.onToggle()}
            >
              {t("Hide")}
              <PlaneIcon name="chevron-down" class="size-3.5 rotate-180" />
            </button>
          </div>
        }
      >
        <div class="relative aspect-[16/5] cursor-pointer overflow-hidden rounded-lg" onClick={() => props.onToggle()}>
          <div aria-hidden="true" class="absolute inset-x-0 top-0 aspect-video saturate-60 brightness-70">
            <StoryboardThumb board={next().thumb ? null : props.board} seconds={pictureMoment(next())} still={next().thumb} class="absolute inset-0 size-full rounded-none" />
            <Show when={(!next().thumb || next().thumb!.startsWith("data:")) && props.vod}>{(vod) => <Still vod={vod()} seconds={pictureMoment(next())} />}</Show>
            <Show when={typeof next().score === "number"}>
              <ScoreBadge score={next().score!} class="top-2 left-2" />
            </Show>
          </div>
          <span class="pointer-events-none absolute inset-0 bg-linear-to-b from-(--plane-surface-1)/10 to-(--plane-surface-1) to-85%" />
          <Button
            variant="secondary"
            aria-expanded="false"
            class="absolute bottom-3 left-1/2 h-8 -translate-x-1/2 text-xs!"
            onClick={(event) => {
              event.stopPropagation();
              props.onToggle();
            }}
          >
            {t("Show {count, plural, one {# more moment} other {# more moments}}", { count: props.clips.length })}
          </Button>
        </div>
      </Show>
    </li>
  );
}
