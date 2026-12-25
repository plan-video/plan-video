/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";
import { useLocation } from "@solidjs/router";
import ArrowLeft from "lucide-solid/icons/arrow-left";
import ArrowRight from "lucide-solid/icons/arrow-right";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { DASHBOARD_PATH, TRY_PATH, isEditorPath } from "@/hooks/use-project-route";
import { t } from "@/lib/i18n";
import { site } from "@/lib/site";

import type { DashboardView } from "./types";

const MAX_RECENT = 6;

const BUTTON =
  "flex size-7 items-center justify-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring disabled:pointer-events-none disabled:text-(--plane-text-placeholder) disabled:opacity-60";

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** The dashboard and the editor: Back stops before the login page, the homepage or another site. */
function isAppUrl(url: string | null | undefined) {
  if (!url) return false;
  const path = new URL(url).pathname;
  return isEditorPath(path) || under(path, DASHBOARD_PATH) || under(path, TRY_PATH) || (path === "/" && !site);
}

/** Chromium, Firefox 147+ and Safari 26.2+; TypeScript's DOM types don't have it yet. */
type NavigationEntry = { url: string | null; index: number };
type NavigationLike = EventTarget & { currentEntry: NavigationEntry | null; entries(): NavigationEntry[] };
const navigation = (globalThis as { navigation?: NavigationLike }).navigation;

// Without the Navigation API, the router's `_depth` (the entry's place in the tab's history) stands in.
const historyDepth = () => (history.state as { _depth?: number } | null)?._depth ?? 0;
let firstDepth: number | undefined;
let lastDepth = 0;

function useHistoryState() {
  const location = useLocation();
  const [canBack, setCanBack] = createSignal(false);
  const [canForward, setCanForward] = createSignal(false);
  let popped = false;

  const sync = () => {
    if (navigation) {
      const entries = navigation.entries();
      const index = navigation.currentEntry?.index ?? -1;
      setCanBack(index > 0 && isAppUrl(entries[index - 1]?.url));
      setCanForward(index >= 0 && isAppUrl(entries[index + 1]?.url));
      return;
    }
    const depth = historyDepth();
    firstDepth = Math.min(firstDepth ?? depth, depth);
    // Opening a new page drops whatever Forward would have reached.
    if (!popped || depth > lastDepth) lastDepth = depth;
    popped = false;
    setCanBack(depth > firstDepth);
    setCanForward(depth < lastDepth);
  };

  if (navigation) {
    navigation.addEventListener("currententrychange", sync);
    onCleanup(() => navigation.removeEventListener("currententrychange", sync));
  } else {
    const onPop = () => (popped = true);
    window.addEventListener("popstate", onPop, true);
    onCleanup(() => window.removeEventListener("popstate", onPop, true));
  }
  // The router writes the history entry a moment after the address changes.
  createEffect(on(() => location.pathname + location.search, () => setTimeout(sync)));
  return { canBack, canForward };
}

type Visit = { view: DashboardView; at: number };

function readVisits(key: string): Visit[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Visit => typeof entry?.view === "string" && typeof entry?.at === "number");
  } catch {
    return [];
  }
}

export type RecentProject = {
  key: string;
  label: string;
  openedAt: number;
  mark(): JSX.Element;
  open(): void;
};

export type RecentItem = { id: string; label: string; at: number; mark(): JSX.Element; open(): void };

function NavButton(props: { label: string; disabled?: boolean; onClick(): void; children: JSX.Element }) {
  return (
    <Tooltip placement="bottom" openDelay={120}>
      <TooltipTrigger as="button" type="button" aria-label={props.label} disabled={props.disabled} onClick={props.onClick} class={BUTTON}>
        {props.children}
      </TooltipTrigger>
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

type RecentlyViewedProps = {
  current: DashboardView;
  guest: boolean;
  projects: RecentProject[];
  /** Pages the list leaves out, such as ones this person can't open. */
  hidden?(view: DashboardView): boolean;
  pageOf(view: DashboardView): { label: string; icon: PlaneIconName };
  onOpen(view: DashboardView): void;
};

/** Remembers the pages opened, and lists them with the latest projects for the search. */
export function useRecentlyViewed(props: RecentlyViewedProps) {
  const key = () => (props.guest ? "plan.dashboard-recent-pages.guest" : "plan.dashboard-recent-pages");
  const [visits, setVisits] = createSignal<Visit[]>([]);

  createEffect(() => {
    const view = props.current;
    const storageKey = key();
    const next = [{ view, at: Date.now() }, ...readVisits(storageKey).filter((entry) => entry.view !== view)].slice(0, MAX_RECENT + 1);
    setVisits(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Storage can be off (private windows); the list then lasts the visit.
    }
  });

  return (): RecentItem[] => {
    const pages = visits()
      .filter((visit) => visit.view !== props.current && !props.hidden?.(visit.view))
      .map((visit) => {
        const page = props.pageOf(visit.view);
        return {
          id: `page:${visit.view}`,
          label: t(page.label),
          at: visit.at,
          mark: () => <PlaneIcon name={page.icon} class="size-4" />,
          open: () => props.onOpen(visit.view),
        };
      });
    const projects = props.projects.map((project) => ({ ...project, id: `project:${project.key}`, at: project.openedAt }));
    return [...pages, ...projects].sort((a, b) => b.at - a.at).slice(0, MAX_RECENT);
  };
}

/** Back and forward step through the browser's history, so they agree with the browser's own buttons and keys. */
export function DashboardPageHistory() {
  const { canBack, canForward } = useHistoryState();

  return (
    <div class="flex shrink-0 items-center gap-0.5">
      <NavButton label={t("Back")} disabled={!canBack()} onClick={() => history.back()}>
        <ArrowLeft class="size-4" stroke-width={1.75} aria-hidden="true" />
      </NavButton>
      <NavButton label={t("Forward")} disabled={!canForward()} onClick={() => history.forward()}>
        <ArrowRight class="size-4" stroke-width={1.75} aria-hidden="true" />
      </NavButton>
    </div>
  );
}
