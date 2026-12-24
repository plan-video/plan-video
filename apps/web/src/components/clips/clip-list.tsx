/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { HoverCard, HoverCardContent, HoverCardPortal, HoverCardTrigger } from "@/components/ui/hover-card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clipLength } from "@/lib/clip-cuts";
import { clock, viewerKey, type ClipEdit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import { viewCount } from "./channels";
import { StreamMap, type MapClip } from "./stream-map";
import { Virality } from "./virality";

import type { Storyboard, ViewerClip } from "@/lib/stream-clips";

/** The storyboard frame nearest `seconds`, drawn from its sheet, or `still` when there's no storyboard; else a dark box. */
export function StoryboardThumb(props: { board: Storyboard | null | undefined; seconds: number; still?: string; class?: string }) {
  const style = () => {
    const board = props.board;
    if (!board) return props.still ? { "background-image": `url("${props.still}")`, "background-size": "cover", "background-position": "center" } : undefined;
    const perSheet = board.cols * board.rows;
    const index = Math.min(board.count - 1, Math.max(0, Math.round(props.seconds / board.interval)));
    const sheet = board.images[Math.floor(index / perSheet)];
    if (!sheet) return undefined;
    const within = index % perSheet;
    const col = within % board.cols;
    const row = Math.floor(within / board.cols);
    return {
      "background-image": `url("${sheet}")`,
      "background-size": `${board.cols * 100}% ${board.rows * 100}%`,
      "background-position": `${board.cols > 1 ? (col / (board.cols - 1)) * 100 : 0}% ${board.rows > 1 ? (row / (board.rows - 1)) * 100 : 0}%`,
    };
  };
  return <span class={cx("block aspect-video shrink-0 overflow-hidden rounded-md bg-(--plane-layer-2) bg-no-repeat", props.class)} style={style()} aria-hidden="true" />;
}

/** Menus beside the stream, in its small type. */
export const SMALL_MENU =
  "w-max min-w-32 gap-0! rounded-lg! [&_[role=menuitem]]:h-6 [&_[role=menuitem]]:min-h-6 [&_[role=menuitem]]:text-[11px]! pointer-coarse:[&_[role=menuitem]]:h-9";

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

type ClipListProps = {
  clips: ClipEdit[];
  board: Storyboard | null | undefined;
  active: string | undefined;
  onOpen(id: string): void;
  onDuplicate(id: string): void;
  onFullEditor(id: string): void;
  onRename(id: string, title: string): void;
  onDelete(id: string): void;
  onHide(id: string, hidden: boolean): void;
  /** The open clip, if any, and every other one in the order it's likely opened: those after it as shown, then those before. */
  onUpNext?(open: ClipEdit | null, next: ClipEdit[]): void;
  /** The found clips' ids in the order shown, hidden ones only while they're shown. */
  onOrder?(ids: string[]): void;
  viewers?: ViewerClips;
  onOpenViewer?(viewer: ViewerClip): void;
  /** Uploads and clips from chat: listed as they came, with no stream time to sort by or show. */
  plain?: boolean;
  /** Said when there are no clips, in place of the usual line. */
  empty?: string;
  /** The stream's length, to map the clips along it. */
  seconds?: number;
  /** Adds a clip at a spot picked on the map. */
  onAdd?(at: number, length: number): void;
  /** The stream's own buttons, at the header's end. */
  tools?: JSX.Element;
};

/** A small icon button in the list's header, beside the sort. */
export const LIST_TOOL =
  "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-50 data-[expanded]:bg-accent data-[expanded]:text-foreground";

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
  createEffect(on(() => props.active, () => queueMicrotask(() => lists.querySelector('ul:not(.hidden) [aria-current="true"]')?.scrollIntoView({ block: "nearest" }))));
  const sorted = createMemo(() => {
    const clips = props.clips.filter((clip) => !clip.viewer && (!clip.hidden || showHidden()));
    if (props.plain) return clips;
    if (order() === "time") return clips.sort((a, b) => a.start - b.start);
    return clips.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.start - b.start);
  });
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

  const mapped = createMemo<MapClip[]>(() => {
    if (tab() === "found") {
      return sorted().map((clip) => ({ key: clip.id, start: clip.start, end: clip.end, length: clipLength(clip), title: clip.title || t("Untitled clip"), thumb: clip.thumb, weight: clip.score === null ? undefined : clip.score / 100, active: props.active === clip.id, open: () => props.onOpen(clip.id) }));
    }
    const most = Math.max(1, ...viewerRows().map((row) => row.views));
    return viewerRows().map((row) => {
      const length = row.edit ? clipLength(row.edit) : (row.viewer?.duration ?? 0);
      return {
        key: row.key,
        start: row.start,
        end: row.edit?.end ?? row.start + length,
        length,
        title: row.edit?.title || row.viewer?.title.trim() || t("Untitled clip"),
        thumb: row.viewer?.thumb ?? undefined,
        weight: row.views / most,
        active: !!row.edit && props.active === row.edit.id,
        open: () => (row.edit ? props.onOpen(row.edit.id) : row.viewer && props.onOpenViewer?.(row.viewer)),
      };
    });
  });

  return (
    <div ref={lists} class="flex min-h-0 flex-1 flex-col">
      <div class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-(--plane-border-subtle) px-3.5">
        <Show when={props.viewers} fallback={<span class="text-xs text-muted-foreground">{t("{count, plural, one {# clip} other {# clips}}", { count: sorted().length })}</span>}>
          <div role="group" aria-label={t("Clips")} class="flex min-w-0 items-center gap-3">
            <For each={TABS}>
              {(entry) => {
                const count = () => (entry.value === "found" ? sorted().length : props.viewers?.loading && !viewerRows().length ? null : viewerRows().length);
                return (
                  <button
                    type="button"
                    aria-pressed={tab() === entry.value}
                    class="flex items-baseline gap-1 rounded-sm text-xs font-medium outline-none focus-ring"
                    classList={{ "text-foreground": tab() === entry.value, "text-muted-foreground hover:text-foreground": tab() !== entry.value }}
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
        <Show when={!props.plain}>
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
      <Show when={!props.plain && props.seconds && (mapped().length || (tab() === "found" && props.onAdd))}>
        <StreamMap clips={mapped()} seconds={props.seconds!} board={props.board} onAdd={tab() === "found" ? props.onAdd : undefined} />
      </Show>
      <Show when={tab() === "viewers"}>
        <ViewerList rows={viewerRows()} viewers={props.viewers} board={props.board} active={props.active} order={order()} onOpen={props.onOpen} onOpenViewer={props.onOpenViewer} onDuplicate={props.onDuplicate} />
      </Show>
      <Show when={tab() === "found" && !sorted().length}>
        <p class="px-4 py-8 text-center text-xs text-muted-foreground">{hiddenCount() ? t("Every clip here is hidden.") : props.empty ?? (props.plain ? t("No uploads yet. Upload a video, or drop one here.") : t("No clips here yet. Add one from the button above."))}</p>
      </Show>
      <ul class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" classList={{ hidden: tab() !== "found" || !sorted().length }}>
        <For each={sorted()}>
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
                  <StoryboardThumb board={props.board} seconds={(clip.start + clip.end) / 2} still={clip.thumb} class="w-full" />
                  <span class="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px] font-medium tabular-nums text-white">
                    {Math.round(clipLength(clip))}s
                  </span>
                </span>
                <span class="flex min-w-0 flex-1 flex-col justify-between gap-0.5 pb-1">
                  <span class="line-clamp-2 text-xs font-medium text-foreground">{clip.title || t("Untitled clip")}</span>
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
                <input
                  ref={(input) => requestAnimationFrame(() => {
                    input.focus();
                    input.select();
                  })}
                  aria-label={t("Rename")}
                  maxLength={100}
                  value={clip.title}
                  class="absolute top-1 right-8 left-[108px] h-6 rounded-md border border-ring bg-background px-1 text-xs font-medium text-foreground outline-none"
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
                  <DropdownMenuContent class="w-40" onCloseAutoFocus={(event: Event) => renaming() === clip.id && event.preventDefault()}>
                    <DropdownMenuItem tone="neutral" onSelect={() => setRenaming(clip.id)}>
                      {t("Rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem tone="neutral" onSelect={() => props.onDuplicate(clip.id)}>
                      {t("Duplicate")}
                    </DropdownMenuItem>
                    {/* The full editor refuses screens this small. */}
                    <DropdownMenuItem tone="neutral" class="too-small:hidden" onSelect={() => props.onFullEditor(clip.id)}>
                      {t("Open in full editor")}
                    </DropdownMenuItem>
                    <DropdownMenuItem tone="neutral" onSelect={() => props.onHide(clip.id, !clip.hidden)}>
                      {clip.hidden ? t("Unhide") : t("Hide")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => props.onDelete(clip.id)}>{t("Delete")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

function ViewerList(props: {
  rows: ViewerRow[];
  viewers: ViewerClips;
  board: Storyboard | null | undefined;
  active: string | undefined;
  order: ClipOrder;
  onOpen(id: string): void;
  onOpenViewer?(viewer: ViewerClip): void;
  onDuplicate(id: string): void;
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
