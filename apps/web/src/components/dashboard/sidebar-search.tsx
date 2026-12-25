/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Kbd } from "@/components/ui/kbd";
import { msg, t } from "@/lib/i18n";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Command as CommandPrimitive, defaultFilter } from "cmdk-solid";
import { cx } from "@/lib/cva";
import { isInputTarget } from "@/utils";

import type { RecentItem } from "./page-history";
import { rankMatches } from "./search-rank";
import { CLOSED_VIEWS, type DashboardView } from "./types";

const GROUP =
  "p-0 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-8 [&_[cmdk-group-heading]]:items-end [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-(--plane-text-placeholder)";
const ROW =
  "group h-8 cursor-default gap-2 rounded-md py-0 pr-2 pl-1 text-sm text-(--plane-text-secondary) data-[selected=true]:bg-(--plane-layer-transparent-hover) data-[selected=true]:text-(--plane-text-primary)";
const MARK = "grid size-6 shrink-0 place-items-center overflow-clip text-(--plane-text-placeholder) group-data-[selected=true]:text-(--plane-text-secondary)";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

type SearchPage = {
  view: DashboardView;
  name: string;
  section: string;
  icon: string;
  also?: string;
};

const PAGES: SearchPage[] = [
  { view: "new-post", name: msg("New post"), section: msg("Create"), icon: "document" },
  { view: "bulk-tools", name: msg("Bulk tools"), section: msg("Create"), icon: "layers" },
  { view: "calendar", name: msg("Calendar"), section: msg("Calendar"), icon: "calendar" },
  { view: "queue", name: msg("Auto-schedule"), section: msg("Calendar"), icon: "clock", also: msg("Queue") },
  { view: "posts", name: msg("Post list"), section: msg("Calendar"), icon: "list" },
  { view: "scheduled", name: msg("Scheduled"), section: msg("Calendar"), icon: "clock" },
  { view: "drafts", name: msg("Drafts"), section: msg("Calendar"), icon: "document" },
  { view: "posted", name: msg("Posted"), section: msg("Calendar"), icon: "circle-check" },
  { view: "failed", name: msg("Failed posts"), section: msg("Calendar"), icon: "alert-warning" },
  { view: "agent", name: msg("Agent"), section: msg("Pages"), icon: "ask-chat" },
  { view: "projects", name: msg("Projects"), section: msg("Pages"), icon: "navigation.folder" },
  { view: "clips", name: "Clip Studio", section: msg("Pages"), icon: "scissors", also: msg("Stream clips") },
  { view: "vods", name: "VOD Studio", section: msg("Pages"), icon: "tv-play", also: msg("VODs, full streams, VOD channel") },
  { view: "emotes", name: msg("Emote Maker"), section: msg("Pages"), icon: "emoji", also: msg("Twitch emotes, 7TV, BTTV") },
  { view: "media", name: msg("Library"), section: msg("Pages"), icon: "navigation.folder", also: msg("Media, files, music, folders") },
  { view: "templates", name: msg("Templates"), section: msg("Library"), icon: "document" },
  { view: "vault", name: msg({ message: "Captions", context: "posts' text, not video subtitles" }), section: msg("Library"), icon: "text", also: msg("Vault, hashtags, signature") },
  { view: "plugs", name: msg("Plugs"), section: msg("Pages"), icon: "link" },
  { view: "analytics", name: msg("Analytics"), section: msg("Pages"), icon: "analytics" },
  { view: "analytics-posts", name: msg("Post analytics"), section: msg("Pages"), icon: "video" },
  { view: "analytics-platforms", name: msg("Platform analytics"), section: msg("Pages"), icon: "layers" },
  { view: "analytics-times", name: msg("Best times to post"), section: msg("Pages"), icon: "clock" },
  { view: "notifications", name: msg("Notifications"), section: msg("Pages"), icon: "bell" },
  { view: "account", name: msg("Account"), section: msg("Settings"), icon: "user" },
  { view: "emails", name: msg("Emails"), section: msg("Settings"), icon: "email", also: msg("Notifications") },
  { view: "workspace", name: msg("Workspace"), section: msg("Settings"), icon: "home" },
  { view: "connections", name: msg("Connections"), section: msg("Settings"), icon: "link" },
  { view: "vod-settings", name: "VOD Studio", section: msg("Settings"), icon: "tv-play" },
  { view: "twitch-bot", name: msg("Twitch bot"), section: msg("Settings"), icon: "scissors", also: msg("Chat commands") },
  { view: "settings", name: msg("General"), section: msg("Settings"), icon: "settings" },
  { view: "storage", name: msg("Storage"), section: msg("Settings"), icon: "cloud" },
  { view: "usage", name: msg("Usage"), section: msg("Settings"), icon: "analytics", also: msg("Limits") },
  { view: "billing", name: msg("Billing"), section: msg("Settings"), icon: "billing" },
  { view: "help", name: msg("Help"), section: msg("Settings"), icon: "help" },
];

const OPEN_PAGES = PAGES.filter((page) => !CLOSED_VIEWS.includes(page.view));

/** In English too, so the English words still find a page in another language. */
function searchValue(page: SearchPage) {
  const also = page.also ?? "";
  const english = `${page.name} ${page.section} ${also}`;
  const shown = `${t(page.name)} ${t(page.section)} ${also && t(also)}`;
  // Trimmed, as cmdk-solid trims the picked value it's compared with.
  return (shown === english ? english : `${shown} ${english}`).trim();
}

type DashboardSidebarSearchProps = {
  onNavigate(view: DashboardView): void;
  placeholder?: string;
  /** Shown until something is typed. */
  recent: RecentItem[];
};

export function DashboardSidebarSearch(props: DashboardSidebarSearchProps) {
  const [open, setOpen] = createSignal(false);
  const [built, setBuilt] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [picked, setPicked] = createSignal("");
  let input: HTMLInputElement | undefined;
  let list: HTMLDivElement | undefined;

  const sections = () => {
    const groups: { label: string; items: SearchPage[] }[] = [];
    for (const page of rankMatches(OPEN_PAGES, query(), searchValue, defaultFilter)) {
      const group = groups.find((entry) => entry.label === page.section);
      if (group) group.items.push(page);
      else groups.push({ label: page.section, items: [page] });
    }
    return groups;
  };

  const show = () => {
    // On its own first, so the box is there to focus.
    setBuilt(true);
    setOpen(true);
  };

  const choose = (view: DashboardView) => {
    setOpen(false);
    props.onNavigate(view);
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        show();
        return;
      }
      // "/" belongs to the page: it jumps to the page's own search box, when it has one.
      if (event.key !== "/" || isInputTarget(event)) return;
      const pageSearch = document.querySelector<HTMLInputElement>("[data-slot=page-search]");
      if (!pageSearch) return;
      event.preventDefault();
      pageSearch.focus();
      pageSearch.select();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));

    // Built while the page is idle and hidden between uses: building the rows on the press delays opening.
    const build = () => setBuilt(true);
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(build, { timeout: 4000 });
      onCleanup(() => window.cancelIdleCallback(idle));
    } else {
      const timer = window.setTimeout(build, 1500);
      onCleanup(() => window.clearTimeout(timer));
    }
  });

  createEffect(
    on(open, (now, before) => {
      if (now) {
        setPicked(props.recent[0]?.id ?? searchValue(OPEN_PAGES[0]!));
        input?.focus();
      } else if (before) {
        input?.blur();
        setQuery("");
        if (list) list.scrollTop = 0;
      }
    }),
  );

  return (
    <>
      <button
        type="button"
        aria-label={t("Search")}
        aria-keyshortcuts="Meta+K"
        class="flex h-7 w-80 max-w-[36vw] items-center rounded-md bg-(--plane-surface-1) px-2.5 text-left outline-none transition-colors hover:bg-(--plane-layer-1-hover) focus-ring max-md:size-9 max-md:justify-center max-md:bg-transparent max-md:px-0"
        onClick={show}
      >
        <PlaneIcon name="search" class="mr-2 size-3.5 text-(--plane-text-placeholder) max-md:mr-0 max-md:size-5 max-md:text-(--plane-text-secondary)" />
        <span class="min-w-0 flex-1 truncate text-sm text-(--plane-text-placeholder) max-md:hidden">{props.placeholder ?? t("Search")}</span>
        {/* Each key on its own, so the ⌘ glyph does not run into the letter. */}
        <Kbd class="h-5 shrink-0 gap-[3px] bg-transparent px-0 text-xxs font-medium text-(--plane-text-placeholder) max-md:hidden">
          <Show when={MAC} fallback={<span>Ctrl</span>}>
            <span class="text-xs leading-none">⌘</span>
          </Show>
          <span class="leading-none">K</span>
        </Kbd>
      </button>

      <Show when={built()}>
        <Portal>
          <button
            type="button"
            aria-label={t("Close search")}
            class={cx("fixed inset-0 z-[200] cursor-default", !open() && "invisible")}
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Search")}
            class={cx(
              "fixed top-1 left-1/2 z-[201] flex w-[min(100%-2rem,574px)] -translate-x-1/2 flex-col overflow-hidden no-depth rounded-xl border border-(--plane-border-subtle-1) bg-(--plane-surface-1) text-(--plane-text-primary) outline-none",
              !open() && "invisible",
            )}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
            }}
          >
            <Command
              shouldFilter={false}
              loop
              value={picked()}
              onValueChange={setPicked}
              class="flex max-h-[min(80vh,30rem)] flex-col overflow-hidden rounded-none bg-transparent"
            >
              <div class="flex h-10 shrink-0 items-center gap-2 border-b border-(--plane-border-subtle) px-3">
                <PlaneIcon name="search" class="size-3.5 text-(--plane-text-placeholder)" />
                <CommandPrimitive.Input
                  ref={input}
                  data-slot="command-input"
                  value={query()}
                  onValueChange={setQuery}
                  placeholder={t("Search pages")}
                  class="h-7 min-w-0 flex-1 bg-transparent text-sm text-(--plane-text-primary) outline-none placeholder:text-(--plane-text-placeholder)"
                />
                <Kbd class="h-5 bg-(--plane-layer-3) px-1.5 text-xxs text-(--plane-text-tertiary)">esc</Kbd>
              </div>
              <CommandList ref={list} class="max-h-none flex-1 scroll-py-2 px-2 pt-1 pb-3">
                <CommandEmpty class="py-8 text-sm text-(--plane-text-placeholder)">{t("No pages found")}</CommandEmpty>
                <Show when={!query().trim() && props.recent.length}>
                  <CommandGroup heading={t("Recently viewed")} class={GROUP}>
                    <For each={props.recent}>
                      {(item) => (
                        <CommandItem
                          value={item.id}
                          onSelect={() => {
                            setOpen(false);
                            item.open();
                          }}
                          class={ROW}
                        >
                          <span class={MARK}>{item.mark()}</span>
                          <span class="min-w-0 flex-1 truncate">{item.label}</span>
                          <span class="hidden text-xxs text-(--plane-text-placeholder) group-data-[selected=true]:inline">↵</span>
                        </CommandItem>
                      )}
                    </For>
                  </CommandGroup>
                </Show>
                <For each={sections()}>
                  {(group) => (
                    <CommandGroup
                      heading={t(group.label)}
                      class={GROUP}
                    >
                      <For each={group.items}>
                        {(page) => (
                          <CommandItem
                            value={searchValue(page)}
                            onSelect={() => choose(page.view)}
                            class={ROW}
                          >
                            <span class={MARK}>
                              <Icon name={page.icon} class="size-6" />
                            </span>
                            <span class="min-w-0 flex-1 truncate">{t(page.name)}</span>
                            <span class="hidden text-xxs text-(--plane-text-placeholder) group-data-[selected=true]:inline">↵</span>
                          </CommandItem>
                        )}
                      </For>
                    </CommandGroup>
                  )}
                </For>
              </CommandList>
            </Command>
          </div>
        </Portal>
      </Show>
    </>
  );
}
