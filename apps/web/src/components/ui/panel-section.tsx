/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createContext, createEffect, createSignal, onCleanup, useContext, type Accessor, type JSX } from "solid-js";
import { Show, splitProps, untrack } from "solid-js";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { playFold } from "@/lib/motion";

export const foldSearch = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// `query` is already folded. Each section that matches counts itself in, so the panel knows when nothing does.
export const PanelSearchContext = createContext<{
  query: Accessor<string>;
  count(change: number): void;
  /** A section, or a row in it, to open and point out once. `msg` ids. */
  wanted?: Accessor<{ section: string; row?: string } | null>;
  found?(): void;
}>({
  query: () => "",
  count: () => {},
});

function pointOut(element: HTMLElement) {
  element.scrollIntoView({ block: "center" });
  const color = "color-mix(in srgb, var(--primary) 28%, transparent)";
  const shown = { backgroundColor: color, boxShadow: `0 0 0 4px ${color}`, borderRadius: "4px" };
  element.animate([shown, { ...shown, offset: 0.6 }, { backgroundColor: "transparent", boxShadow: "0 0 0 4px transparent", borderRadius: "4px" }], { duration: 1800, easing: "ease-out" });
}

/** The section's own row holding this label. */
function rowNamed(body: HTMLElement | undefined, label: string): HTMLElement | undefined {
  const wanted = foldSearch(label);
  const named = [...(body?.querySelectorAll<HTMLElement>("span, h3, button") ?? [])].find((element) => foldSearch(element.textContent ?? "") === wanted);
  return [...(body?.children ?? [])].find((row): row is HTMLElement => !!named && row.contains(named));
}

/** Points out the control with this label, in a panel without sections. */
export function pointOutLabel(panel: HTMLElement | null, label: string) {
  const wanted = foldSearch(label);
  const named = [...(panel?.querySelectorAll<HTMLElement>("span") ?? [])].find((element) => foldSearch(element.textContent ?? "") === wanted);
  if (named?.parentElement) pointOut(named.parentElement);
}

/** Points out the tile with this name. */
export function pointOutTile(panel: HTMLElement | null, name: string) {
  const tile = [...(panel?.querySelectorAll<HTMLElement>("button[title]") ?? [])].find((element) => element.title === name);
  if (tile) pointOut(tile);
}

type PanelSectionProps = {
  title: string | JSX.Element;
  subtitle?: JSX.Element;
  /** Words the search finds this section by, beyond what it shows: the options still behind its add button. */
  keywords?: string;
  /** Brings up a row that isn't there until it's asked for, before it is pointed out. */
  onWanted?(row: string): void;
  actions?: JSX.Element;
  empty?: boolean;
  children?: JSX.Element;
  class?: string;
  ref?: HTMLDivElement;
};

export function PanelSection(props: PanelSectionProps) {
  const [local] = splitProps(props, [
    "title",
    "subtitle",
    "actions",
    "keywords",
    "empty",
    "children",
    "ref",
    "class",
  ]);
  const search = useContext(PanelSearchContext);
  const searching = () => search.query() !== "";
  const [collapsed, setCollapsed] = createSignal(false);
  const [found, setFound] = createSignal(true);
  /** Sliding shut: already closed to the person, still on the page. */
  const [closing, setClosing] = createSignal(false);
  const open = () => local.empty || (!collapsed() && !closing()) || searching();
  const toggle = () => {
    if (collapsed() || closing()) {
      setClosing(false);
      setCollapsed(false);
      playFold(bodyEl, true);
      return;
    }
    setClosing(true);
    playFold(bodyEl, false, () => {
      if (closing()) setCollapsed(true);
      setClosing(false);
    });
  };

  let headerEl: HTMLDivElement | undefined;
  let titleEl: HTMLDivElement | undefined;
  let bodyEl: HTMLDivElement | undefined;

  // Reads the words on screen, so a section is found by its rows' labels and values too.
  createEffect(() => {
    const query = search.query();
    const text = query ? foldSearch(`${titleEl?.textContent} ${local.keywords ?? ""} ${bodyEl?.textContent ?? ""}`) : "";
    const matches = text.includes(query);
    setFound(matches);
    if (!query || !matches) return;
    search.count(1);
    onCleanup(() => search.count(-1));
  });

  createEffect(() => {
    const wanted = search.wanted?.();
    if (!wanted) return;
    const title = typeof local.title === "string" ? local.title : (titleEl?.textContent ?? "");
    if (foldSearch(title) !== foldSearch(t(wanted.section))) return;
    untrack(() => {
      search.found?.();
      setClosing(false);
      setCollapsed(false);
      if (wanted.row) props.onWanted?.(wanted.row);
    });
    requestAnimationFrame(() => {
      const element = (wanted.row && rowNamed(bodyEl, t(wanted.row))) || headerEl;
      if (element?.isConnected) pointOut(element);
    });
  });

  const setHeader = (element: HTMLDivElement) => {
    headerEl = element;
    // A `ref` handed to a component arrives as a function.
    (local.ref as unknown as ((element: HTMLDivElement) => void) | undefined)?.(element);
  };

  return (
    <>
      <div class="flex items-center justify-between h-10 border-t border-border px-4" ref={setHeader} hidden={!found()}>
        <div class="flex min-w-0 items-center gap-1 text-xs font-450" ref={titleEl}>
          <Show
            when={typeof local.title === "string"}
            fallback={local.title}
          >
            {local.title}
          </Show>
          {local.subtitle}
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Show when={open() && local.actions != null}>
            {local.actions}
          </Show>
          <Show when={!local.empty && !searching()}>
            <Tooltip>
              <TooltipTrigger
                as={Button}
                size="icon"
                variant="ghost"
                class="text-muted-foreground"
                aria-expanded={open()}
                aria-label={open() ? t("Close section") : t("Open section")}
                onClick={toggle}
              >
                <Icon name={open() ? "minus" : "plus-add"} />
              </TooltipTrigger>
              <TooltipContent>{open() ? t("Close") : t("Open")}</TooltipContent>
            </Tooltip>
          </Show>
        </div>
      </div>

      <Show when={open() || closing()}>
        <div
          ref={bodyEl}
          hidden={!found()}
          class={cx(
            "[&:has(>*)]:pb-3 gap-2 w-full max-w-full min-w-0 px-4 flex flex-col data-[grid=true]:grid *:min-w-0 grid-cols-[1fr_1fr]",
            local.class
          )}
        >
          {local.children}
        </div>
      </Show>
    </>
  );
}
