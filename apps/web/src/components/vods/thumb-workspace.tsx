/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Info from "lucide-solid/icons/info";
import { For, Show, type JSX } from "solid-js";

import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

/** A section's heading. */
export const LABEL = "text-[11px] leading-4 font-semibold text-foreground";
export const NOTE = "text-[11px] leading-4 text-muted-foreground";
export const SECTION = "flex flex-col gap-2 border-t border-(--plane-border-subtle) pt-3 first:border-t-0 first:pt-0";
export const TOOL = "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-9";
/** A tool with its name beside it. */
export const NAMED_TOOL = "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11px] whitespace-nowrap text-foreground outline-none transition-colors hover:bg-accent focus-ring pointer-coarse:h-9";
/** A quiet button as wide as its column. */
export const ACTION =
  "flex h-7 w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-foreground/6 px-2 text-[11px] font-medium text-foreground outline-none transition-colors hover:bg-foreground/10 focus-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-9";
/** The button that ends the editing, beside Download. */
export const DONE = "h-7 min-w-0 px-2 text-[11px]! pointer-coarse:h-9";
export const mod = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform) ? "⌘" : "Ctrl+";

const PANEL = "flex min-h-0 shrink-0 flex-col bg-(--plane-surface-1) @min-[800px]/work:overflow-hidden @min-[800px]/work:rounded-lg";
const PANE = "flex min-h-0 flex-1 flex-col gap-3 p-3 @min-[800px]/work:overflow-y-auto";

export type ThumbView = "edit" | "youtube";
const VIEWS: { value: ThumbView; label: string }[] = [
  { value: "edit", label: msg("Edit") },
  { value: "youtube", label: msg("On YouTube") },
];

/**
 * A thumbnail editor's page, in panels of its own as a stream's is: `left` and `right` beside the thumbnail, `dock` under
 * it, and `actions` at the right's foot. In a narrow window they stack, the thumbnail first.
 */
export function Workspace(props: {
  left: JSX.Element;
  right: JSX.Element;
  /** Over the thumbnail, such as undo. */
  tools: JSX.Element;
  /** A word about the thumbnail, beside its tools. */
  note?: string | null;
  view: ThumbView;
  onView(view: ThumbView): void;
  children: JSX.Element;
  youtube: JSX.Element;
  dock?: JSX.Element;
  actions: JSX.Element;
  /** A press beside the thumbnail. */
  onAway(): void;
}): JSX.Element {
  const away = (event: PointerEvent) => event.target === event.currentTarget && props.onAway();
  return (
    <div class="@container/work flex min-h-0 flex-1 flex-col bg-(--plane-canvas)">
      <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto @min-[800px]/work:grid @min-[800px]/work:grid-cols-[264px_minmax(0,1fr)] @min-[800px]/work:grid-rows-[minmax(0,1fr)_280px] @min-[800px]/work:overflow-hidden @min-[1080px]/work:grid-cols-[clamp(264px,16vw,384px)_minmax(0,1fr)_clamp(264px,16vw,384px)] @min-[1080px]/work:grid-rows-1">
        <div class="contents @min-[800px]/work:flex @min-[800px]/work:min-h-0 @min-[800px]/work:min-w-0 @min-[800px]/work:flex-col @min-[800px]/work:gap-2 @min-[800px]/work:col-start-2 @min-[800px]/work:row-start-1">
          <section class={cx(PANEL, "min-w-0 overflow-hidden @min-[800px]/work:h-auto @min-[800px]/work:flex-1", props.view === "edit" && "sticky top-0 z-20 h-[calc(56.25cqw+40px)] @min-[800px]/work:static")}>
            <div class="relative z-10 flex h-10 shrink-0 items-center gap-0.5 bg-(--plane-surface-1) px-1.5" onPointerDown={away}>
              <Show when={props.view === "edit"}>
                {props.tools}
                <Show when={props.note}>
                  {(note) => (
                    <p class="flex min-w-0 flex-1 items-center justify-center gap-1.5 px-2 text-[11px] text-muted-foreground" role="status">
                      <Info class="size-3.5 shrink-0" />
                      <span class="truncate" title={note()}>
                        {note()}
                      </span>
                    </p>
                  )}
                </Show>
              </Show>
              <Segmented class="ml-auto shrink-0" label={t("View")} options={VIEWS} value={props.view} onChange={props.onView} />
            </div>
            <Show
              when={props.view === "edit"}
              fallback={
                <div class="grid min-h-0 flex-1 place-items-center overflow-y-auto">
                  <div class="w-full max-w-[calc((100dvh-160px)*16/9)]">{props.youtube}</div>
                </div>
              }
            >
              <div class="min-h-0 flex-1 @min-[800px]/work:px-3 @min-[800px]/work:pb-3" onPointerDown={away}>
                <div class="[container-type:size] grid size-full place-items-center" onPointerDown={away}>
                  <div style={{ width: "min(100cqw, calc(100cqh * 16 / 9))" }}>{props.children}</div>
                </div>
              </div>
            </Show>
          </section>
          <Show when={props.view === "edit" && props.dock}>{(dock) => <div class={cx(PANEL, "p-3 pt-2")}>{dock()}</div>}</Show>
        </div>

        <aside class={cx(PANEL, "@min-[800px]/work:col-start-1 @min-[800px]/work:row-span-2 @min-[800px]/work:row-start-1 @min-[800px]/work:shrink @min-[1080px]/work:row-span-1")}>
          <div class={PANE}>{props.left}</div>
        </aside>

        <aside class={cx(PANEL, "@min-[800px]/work:col-start-2 @min-[800px]/work:row-start-2 @min-[800px]/work:shrink @min-[1080px]/work:col-start-3 @min-[1080px]/work:row-start-1")}>
          <div class={PANE}>{props.right}</div>
          <div class="grid shrink-0 grid-cols-2 gap-1.5 border-t border-(--plane-border-subtle) p-2">{props.actions}</div>
        </aside>
      </div>
    </div>
  );
}

export function Segmented<T extends string>(props: { label: string; options: { value: T; label: string }[]; value: T; class?: string; onChange(value: T): void }): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class={cx("grid h-7 gap-0.5 rounded-md bg-foreground/6 p-[3px] pointer-coarse:h-9", props.class)} style={{ "grid-template-columns": `repeat(${props.options.length}, minmax(0, 1fr))` }}>
      <For each={props.options}>
        {(one) => (
          <button
            type="button"
            aria-pressed={props.value === one.value}
            class={cx("min-w-0 truncate rounded-sm px-2 text-[11px] font-medium outline-none focus-ring", props.value === one.value ? "bg-foreground/12 text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)")}
            onClick={() => props.onChange(one.value)}
          >
            {t(one.label)}
          </button>
        )}
      </For>
    </div>
  );
}

const OPTION = "flex h-7 min-w-0 cursor-pointer items-center justify-center rounded-md px-1 text-[11px] outline-none transition-colors focus-ring pointer-coarse:h-9";
export const optionClass = (on: boolean) =>
  cx(OPTION, on ? "bg-foreground/12 font-medium text-foreground" : "text-(--plane-text-secondary) inset-ring inset-ring-(--plane-border-subtle) hover:bg-foreground/6 hover:text-foreground");

/** One of a few choices, in equal cells across the column. */
export function OptionGrid<T extends string>(props: { label: string; options: { value: T; label: string }[]; value: T; columns?: number; onChange(value: T): void }): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class="grid gap-1.5" style={{ "grid-template-columns": `repeat(${props.columns ?? props.options.length}, minmax(0, 1fr))` }}>
      <For each={props.options}>
        {(one) => (
          <button type="button" aria-pressed={props.value === one.value} title={t(one.label)} class={optionClass(props.value === one.value)} onClick={() => props.onChange(one.value)}>
            <span class="truncate">{t(one.label)}</span>
          </button>
        )}
      </For>
    </div>
  );
}
