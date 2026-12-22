/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Info from "lucide-solid/icons/info";
import { For, Show, type JSX } from "solid-js";

import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

export const LABEL = "text-[13px] leading-5 text-(--plane-text-tertiary)";
export const SECTION = "flex flex-col gap-2.5";
export const TOOL = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";
/** A quiet button as wide as its column. */
export const ACTION =
  "flex h-9 w-full min-w-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-[13px] text-foreground outline-none inset-ring inset-ring-(--border-input) transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring disabled:pointer-events-none disabled:opacity-50";
export const mod = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform) ? "⌘" : "Ctrl+";

const PANEL = "flex min-h-0 flex-col rounded-xl bg-(--plane-surface-1) inset-ring inset-ring-(--plane-border-subtle)";
const PANE = "flex min-h-0 flex-1 flex-col gap-6 p-5 @min-[800px]/work:overflow-y-auto";
/** A quiet transparency grid, so the thumbnail's own edges show whatever it's made of. */
const GRID: JSX.CSSProperties = {
  "--check": "color-mix(in srgb, var(--plane-layer-3) 60%, var(--plane-layer-1))",
  "background-image": "conic-gradient(var(--check) 25%, transparent 0 50%, var(--check) 0 75%, transparent 0)",
  "background-size": "20px 20px",
};

export type ThumbView = "edit" | "youtube";
const VIEWS: { value: ThumbView; label: string }[] = [
  { value: "edit", label: msg("Edit") },
  { value: "youtube", label: msg("On YouTube") },
];

/**
 * A thumbnail editor's page: `left` and `right` beside the thumbnail, which sits on a grid with `dock` under it, and
 * `actions` at the right's foot. In a narrow window they stack, the thumbnail first.
 */
export function Workspace(props: {
  left: JSX.Element;
  right: JSX.Element;
  /** On the thumbnail's top left, such as undo. */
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
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 @min-[800px]/work:grid @min-[800px]/work:grid-cols-[320px_minmax(0,1fr)] @min-[800px]/work:grid-rows-[minmax(0,1fr)_280px] @min-[800px]/work:overflow-hidden @min-[1100px]/work:grid-cols-[minmax(300px,17%)_minmax(0,1fr)_minmax(300px,17%)] @min-[1100px]/work:grid-rows-1">
        <div class="contents @min-[800px]/work:flex @min-[800px]/work:min-h-0 @min-[800px]/work:min-w-0 @min-[800px]/work:flex-col @min-[800px]/work:gap-3 @min-[800px]/work:col-start-2 @min-[800px]/work:row-start-1">
          <section
            class={cx(
              "flex min-w-0 shrink-0 flex-col overflow-hidden rounded-xl bg-(--plane-layer-1) inset-ring inset-ring-(--plane-border-subtle) @min-[800px]/work:h-auto @min-[800px]/work:min-h-0 @min-[800px]/work:flex-1",
              props.view === "edit" && "h-[calc(56.25cqw+56px)]",
            )}
            style={props.view === "edit" ? GRID : undefined}
          >
            <div class="z-10 flex shrink-0 items-center gap-2 p-3" onPointerDown={away}>
              <Show when={props.view === "edit"}>
                <div class="flex shrink-0 items-center gap-0.5 rounded-lg bg-(--plane-surface-1) inset-ring inset-ring-(--plane-border-subtle)">{props.tools}</div>
                <Show when={props.note}>
                  {(note) => (
                    <p class="flex h-8 min-w-0 items-center gap-1.5 rounded-lg bg-(--plane-surface-1) px-2.5 text-[13px] text-muted-foreground inset-ring inset-ring-(--plane-border-subtle)" role="status">
                      <Info class="size-4 shrink-0" />
                      <span class="truncate" title={note()}>
                        {note()}
                      </span>
                    </p>
                  )}
                </Show>
              </Show>
              <Segmented class="ml-auto shrink-0 bg-(--plane-surface-1) inset-ring inset-ring-(--plane-border-subtle)" label={t("View")} options={VIEWS} value={props.view} onChange={props.onView} />
            </div>
            <Show
              when={props.view === "edit"}
              fallback={
                <div class="grid min-h-0 flex-1 place-items-center overflow-y-auto">
                  <div class="w-full max-w-[calc((100dvh-160px)*16/9)]">{props.youtube}</div>
                </div>
              }
            >
              <div class="min-h-0 flex-1 px-3 pb-3 @min-[800px]/work:px-8 @min-[800px]/work:pb-8" onPointerDown={away}>
                <div class="[container-type:size] grid size-full place-items-center" onPointerDown={away}>
                  <div style={{ width: "min(100cqw, calc(100cqh * 16 / 9))" }}>{props.children}</div>
                </div>
              </div>
            </Show>
          </section>
          <Show when={props.view === "edit" && props.dock}>{(dock) => <div class={cx(PANEL, "shrink-0 p-4")}>{dock()}</div>}</Show>
        </div>

        <aside class={cx(PANEL, "shrink-0 @min-[800px]/work:col-start-1 @min-[800px]/work:row-span-2 @min-[800px]/work:row-start-1 @min-[800px]/work:shrink @min-[1100px]/work:row-span-1")}>
          <div class={PANE}>{props.left}</div>
        </aside>

        <aside class={cx(PANEL, "shrink-0 @min-[800px]/work:col-start-2 @min-[800px]/work:row-start-2 @min-[800px]/work:shrink @min-[1100px]/work:col-start-3 @min-[1100px]/work:row-start-1")}>
          <div class={PANE}>{props.right}</div>
          <div class="grid shrink-0 grid-cols-2 gap-2 border-t border-(--plane-border-subtle) p-4 [&>button]:rounded-lg">{props.actions}</div>
        </aside>
      </div>
    </div>
  );
}

export function Segmented<T extends string>(props: { label: string; options: { value: T; label: string }[]; value: T; class?: string; onChange(value: T): void }): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class={cx("grid h-8 gap-0.5 rounded-lg bg-(--plane-layer-3) p-[3px]", props.class)} style={{ "grid-template-columns": `repeat(${props.options.length}, minmax(0, 1fr))` }}>
      <For each={props.options}>
        {(one) => (
          <button
            type="button"
            aria-pressed={props.value === one.value}
            class={cx("rounded-[5px] px-2.5 text-[13px] font-medium whitespace-nowrap outline-none focus-ring", props.value === one.value ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)")}
            onClick={() => props.onChange(one.value)}
          >
            {t(one.label)}
          </button>
        )}
      </For>
    </div>
  );
}

const OPTION = "flex h-9 min-w-0 cursor-pointer items-center justify-center rounded-lg px-1 text-[13px] outline-none transition-colors focus-ring";
export const optionClass = (on: boolean) =>
  cx(OPTION, on ? "bg-(--plane-layer-transparent-selected) text-foreground" : "text-(--plane-text-secondary) inset-ring inset-ring-(--border-input) hover:bg-(--plane-layer-transparent-hover) hover:text-foreground");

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
