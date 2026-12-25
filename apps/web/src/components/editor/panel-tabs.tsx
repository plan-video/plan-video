/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

export const PANEL_HEADER_HEIGHT = 38;

const MARK_MOTION = "transition-[translate,width] duration-250 ease-[cubic-bezier(0.3,0.8,0.3,1)] motion-reduce:transition-none";

/** Where the picked tab is in its list, for the highlight that slides to it. */
function createMark(list: () => HTMLElement, picked: () => number) {
  const [place, setPlace] = createSignal<{ x: number; width: number } | null>(null);
  const measure = () => {
    const tab = list().querySelectorAll<HTMLElement>(":scope > [role=tab]")[picked()];
    setPlace(tab?.offsetWidth ? { x: tab.offsetLeft, width: tab.offsetWidth } : null);
  };
  onMount(() => {
    createEffect(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(list());
    for (const tab of list().children) observer.observe(tab);
    onCleanup(() => observer.disconnect());
  });
  return place;
}

/** A panel's top row: what it can show, and small controls of its own at the end. */
export function PanelTabs<T extends string>(props: {
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange?(id: T): void;
  children?: JSX.Element;
}) {
  let list!: HTMLDivElement;
  const mark = createMark(() => list, () => props.tabs.findIndex((tab) => tab.id === props.value));

  return (
    <div class="flex shrink-0 items-center gap-1 px-2" style={{ height: `${PANEL_HEADER_HEIGHT}px` }}>
      <div ref={list} class="relative flex min-w-0 items-center gap-0.5" role="tablist">
        <Show when={props.tabs.length > 1 && mark()}>
          {(at) => (
            <span
              aria-hidden="true"
              class={cx("pointer-events-none absolute left-0 h-6 rounded-md bg-secondary", MARK_MOTION)}
              style={{ translate: `${at().x}px 0`, width: `${at().width}px` }}
            />
          )}
        </Show>
        <For each={props.tabs}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              aria-selected={props.value === tab.id}
              class="relative h-6 min-w-0 truncate rounded-md px-2 text-xs font-medium outline-none transition-colors duration-200 focus-ring motion-reduce:transition-none"
              classList={{
                "text-foreground": props.value === tab.id,
                "text-muted-foreground hover:text-foreground": props.value !== tab.id,
              }}
              onClick={() => props.onChange?.(tab.id)}
            >
              {t(tab.label)}
            </button>
          )}
        </For>
      </div>
      <div class="ml-auto flex shrink-0 items-center gap-0.5">{props.children}</div>
    </div>
  );
}

/** Equal cells while every label fits. The highlight slides to the picked one. A tab's `hint` says what it means when pointed at. */
export function SwitchTabs<T extends string>(props: {
  tabs: readonly { id: T; label: string; hint?: string }[];
  value: T | null;
  onChange(id: T): void;
  label: string;
  hintSide?: "top" | "bottom";
  class?: string;
}) {
  let list!: HTMLDivElement;
  const place = createMark(() => list, () => props.tabs.findIndex((tab) => tab.id === props.value));
  /** The outer tabs' hints line up with the switch's own edges. */
  const hintPlace = (index: number) => {
    const side = props.hintSide ?? "bottom";
    return index === 0 ? (`${side}-start` as const) : index === props.tabs.length - 1 ? (`${side}-end` as const) : side;
  };

  return (
    <div
      ref={list}
      class={cx("relative flex shrink-0 gap-0.5 overflow-hidden rounded-lg bg-accent p-0.5", props.class)}
      role="tablist"
      aria-label={props.label}
    >
      <For each={props.tabs}>
        {(tab, index) => (
          <Tooltip placement={hintPlace(index())} openDelay={250} ignoreSafeArea disabled={!tab.hint}>
            <TooltipTrigger
              type="button"
              role="tab"
              aria-selected={props.value === tab.id}
              title={tab.hint ? undefined : t(tab.label)}
              class="relative z-1 flex h-6 min-w-fit flex-1 items-center justify-center rounded-md px-1.5 text-xs font-medium outline-none transition-colors duration-200 focus-ring motion-reduce:transition-none"
              classList={{
                "text-foreground": props.value === tab.id,
                "text-muted-foreground hover:text-foreground": props.value !== tab.id,
              }}
              onClick={() => props.onChange(tab.id)}
            >
              <span class="min-w-0 truncate">{t(tab.label)}</span>
            </TooltipTrigger>
            <Show when={tab.hint}>
              {(hint) => (
                <TooltipPortal>
                  <TooltipContent class="pointer-events-none whitespace-nowrap">{t(hint())}</TooltipContent>
                </TooltipPortal>
              )}
            </Show>
          </Tooltip>
        )}
      </For>
      <Show when={place()}>
        {(at) => (
          <span
            aria-hidden="true"
            class={cx("pointer-events-none absolute top-0.5 left-0 h-6 rounded-md bg-secondary-pressing", MARK_MOTION)}
            style={{ translate: `${at().x}px 0`, width: `${at().width}px` }}
          />
        )}
      </Show>
    </div>
  );
}
