/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Command as CommandPrimitive } from "cmdk-solid";
import AppWindowIcon from "lucide-solid/icons/app-window";
import ArrowLeftRightIcon from "lucide-solid/icons/arrow-left-right";
import BookmarkIcon from "lucide-solid/icons/bookmark";
import CaptionsIcon from "lucide-solid/icons/captions";
import CheckIcon from "lucide-solid/icons/check";
import FileIcon from "lucide-solid/icons/file";
import FilmIcon from "lucide-solid/icons/film";
import LayersIcon from "lucide-solid/icons/layers";
import LayoutTemplateIcon from "lucide-solid/icons/layout-template";
import MousePointerClickIcon from "lucide-solid/icons/mouse-pointer-click";
import MoveIcon from "lucide-solid/icons/move";
import PaletteIcon from "lucide-solid/icons/palette";
import PanelLeftIcon from "lucide-solid/icons/panel-left";
import QuoteIcon from "lucide-solid/icons/quote";
import RatioIcon from "lucide-solid/icons/ratio";
import SearchIcon from "lucide-solid/icons/search";
import SettingsIcon from "lucide-solid/icons/settings";
import SlidersHorizontalIcon from "lucide-solid/icons/sliders-horizontal";
import SmartphoneIcon from "lucide-solid/icons/smartphone";
import TypeIcon from "lucide-solid/icons/type";
import Volume2Icon from "lucide-solid/icons/volume-2";
import WandIcon from "lucide-solid/icons/wand";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type Component } from "solid-js";
import { Dynamic, Portal } from "solid-js/web";

import { KeybindsDialog } from "@/components/sidebar-left/project-menu/keybinds-dialog";
import { useCaptionTranscript } from "@/components/sidebar-right/inspector/use-caption-transcript";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { store } from "@/init";
import { listWords } from "@/lib/caption-edit";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { keymapId, keysFor, shortcutLabel } from "@/lib/keymap";
import { createStoredSignal } from "@/lib/store";
import { searchRows, transcriptRows } from "@/lib/transcript-rows";

import { editorSearchOpen, setEditorSearchOpen } from "../editor-view";
import { KINDS, useSearchEntries, type SearchEntry, type SearchKind } from "./entries";
import { findMatches } from "./match";

import type { Entity } from "koota";

const ICONS: Record<SearchKind, Component<{ class?: string }>> = {
  setting: SlidersHorizontalIcon,
  action: MousePointerClickIcon,
  panel: PanelLeftIcon,
  preference: SettingsIcon,
  preview: SmartphoneIcon,
  effect: WandIcon,
  hook: WandIcon,
  transition: ArrowLeftRightIcon,
  animation: MoveIcon,
  look: PaletteIcon,
  caption: CaptionsIcon,
  text: TypeIcon,
  layout: LayoutTemplateIcon,
  template: BookmarkIcon,
  size: RatioIcon,
  overlay: AppWindowIcon,
  sound: Volume2Icon,
  emoji: AppWindowIcon,
  character: AppWindowIcon,
  scene: FilmIcon,
  layer: LayersIcon,
  file: FileIcon,
  said: QuoteIcon,
};

/** Belong to one project, so they aren't kept with the recent ones. */
const PASSING: ReadonlySet<SearchKind> = new Set(["scene", "layer", "file", "said"]);
const GROUP_SIZE = 5;
const MOST_RECENT = 5;

const SUGGESTED = [
  "action:Auto-caption the whole video",
  "setting:Time/Speed/",
  "setting:Audio/Volume/",
  "setting:Transform/Position/",
  "panel:transitions",
  "panel:layouts",
  "preference:safe-zone",
  "action:Keybinds",
];

const [recent, setRecent] = createStoredSignal(store.define<string[]>("editorSearch.recent", []));

/** In the top bar: opens the search. */
export function EditorSearchField() {
  return (
    <button
      type="button"
      aria-label={t("Search the editor")}
      title={t("Search the editor")}
      class="mr-1 flex h-7 w-44 min-w-0 shrink items-center gap-2 rounded-md bg-accent px-2 text-left text-xs text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-ring max-xl:w-7 max-xl:shrink-0 max-xl:justify-center max-xl:bg-transparent max-xl:px-0 max-xl:text-foreground"
      onClick={() => setEditorSearchOpen(true)}
    >
      <SearchIcon class="size-3.5 shrink-0" stroke-width={2} />
      <span class="min-w-0 flex-1 truncate max-xl:hidden">{t("Search")}</span>
      <span class="shrink-0 text-xxs tracking-wide max-xl:hidden">{shortcutLabel("search")}</span>
    </button>
  );
}

/** Mounted with the editor, so its keys work wherever the focus is and with the panels hidden. */
export function EditorSearch() {
  const [keybinds, setKeybinds] = createSignal(false);
  const found = useSearchEntries(() => setKeybinds(true));

  onMount(() => {
    // The engine's keys leave text fields alone, and miss a tap shorter than a frame.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey)) return;
      if (!keysFor(keymapId()).search.some(([key]) => key === event.key.toLowerCase())) return;
      event.preventDefault();
      setEditorSearchOpen(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown, true));
  });
  onCleanup(() => setEditorSearchOpen(false));

  return (
    <>
      <Show when={editorSearchOpen()}>
        <SearchDialog found={found} />
      </Show>
      <KeybindsDialog open={keybinds()} onOpenChange={setKeybinds} />
    </>
  );
}

type Group = { id: string; label: string; items: SearchEntry[]; more: number };

function SearchDialog(props: { found: ReturnType<typeof useSearchEntries> }) {
  const [query, setQuery] = createSignal("");
  const [whole, setWhole] = createSignal<string[]>([]);
  const [picked, setPicked] = createSignal("");
  let dialog!: HTMLDivElement;
  let list!: HTMLDivElement;

  const entries = props.found.build();
  const byId = new Map(entries.map((item) => [item.id, item]));
  const captions = props.found.captions();
  const lines = captions ? captionLines(captions) : () => [];

  const groups = createMemo((): Group[] => {
    const typed = query().trim();
    if (!typed) {
      const known = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
      const last = known(recent());
      const suggested = known(SUGGESTED).filter((item) => !last.includes(item));
      return [
        { id: "recent", label: t("Recent"), items: last, more: 0 },
        { id: "suggested", label: t("Suggested"), items: suggested, more: 0 },
      ].filter((group) => group.items.length > 0);
    }
    const byKind = new Map<SearchKind, SearchEntry[]>();
    for (const item of findMatches(entries, typed)) {
      const same = byKind.get(item.kind);
      if (same) same.push(item);
      else byKind.set(item.kind, [item]);
    }
    if (captions && typed.length > 1) {
      const said = searchRows(lines(), typed);
      if (said.length) byKind.set("said", said.map((line) => props.found.said(captions, line)));
    }
    return [...byKind].map(([kind, items]) => {
      const shown = whole().includes(kind) || items.length <= GROUP_SIZE + 1 ? items : items.slice(0, GROUP_SIZE);
      return { id: kind, label: t(KINDS.find((entry) => entry.id === kind)!.label), items: shown, more: items.length - shown.length };
    });
  });

  // The best match is ready for Enter.
  createEffect(on(query, () => {
    setWhole([]);
    setPicked(groups()[0]?.items[0]?.id ?? "");
    list.scrollTop = 0;
  }));

  let before = document.activeElement as HTMLElement | null;
  onMount(() => {
    dialog.querySelector("input")?.focus();
    // Keys typed here are for the search alone.
    onCleanup(() => {
      if (document.activeElement === document.body && before?.isConnected) before.focus({ preventScroll: true });
    });
  });

  const close = () => setEditorSearchOpen(false);
  const choose = (item: SearchEntry) => {
    if (!PASSING.has(item.kind)) setRecent([item.id, ...recent().filter((id) => id !== item.id)].slice(0, MOST_RECENT));
    before?.blur();
    // Else the search button would take the focus back, and its ring.
    before = null;
    close();
    item.run();
  };
  const showAll = (group: Group) => {
    const next = group.items.length;
    setWhole([...whole(), group.id]);
    setPicked(groups().find((entry) => entry.id === group.id)?.items[next]?.id ?? "");
  };

  return (
    <Portal>
      <button type="button" tabIndex={-1} aria-label={t("Close search")} class="fixed inset-0 z-[200] cursor-default" onClick={close} />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("Search the editor")}
        class="fixed top-1 left-1/2 z-[201] flex w-[min(100%-2rem,560px)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border-strong bg-popover text-popover-foreground shadow-lg outline-none animate-in fade-in-0"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") close();
        }}
      >
        <Command shouldFilter={false} loop value={picked()} onValueChange={setPicked} class="flex max-h-[min(70vh,32rem)] flex-col overflow-hidden rounded-none bg-transparent">
          <div class="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
            <SearchIcon class="size-3.5 shrink-0 text-muted-foreground" stroke-width={2} />
            <CommandPrimitive.Input
              value={query()}
              onValueChange={setQuery}
              placeholder={t("Search settings, effects, layers, what's said…")}
              class="h-7 min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
            <Kbd class="h-5 px-1.5 text-xxs">esc</Kbd>
          </div>
          <CommandList ref={list} class="max-h-none min-h-0 flex-1 scroll-py-2 px-1.5 pt-0.5 pb-2">
            <CommandEmpty class="py-8 text-xs text-muted-foreground">{t("Nothing matches that.")}</CommandEmpty>
            <For each={groups()}>
              {(group) => (
                <CommandGroup
                  heading={group.label}
                  class="p-0 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-end [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-normal [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <For each={group.items}>{(item) => <SearchRow item={item} onChoose={() => choose(item)} />}</For>
                  <Show when={group.more > 0}>
                    <CommandItem value={`more:${group.id}`} onSelect={() => showAll(group)} class="h-7 cursor-default rounded-md py-0 pr-2 pl-8 text-xs text-muted-foreground data-[selected=true]:bg-accent data-[selected=true]:text-foreground">
                      {t("Show {count} more", { count: group.more })}
                    </CommandItem>
                  </Show>
                </CommandGroup>
              )}
            </For>
          </CommandList>
        </Command>
      </div>
    </Portal>
  );
}

function captionLines(captions: Entity) {
  const { transcript } = useCaptionTranscript(() => captions);
  return createMemo(() => transcriptRows(listWords(transcript() ?? [])));
}

function SearchRow(props: { item: SearchEntry; onChoose(): void }) {
  return (
    <CommandItem value={props.item.id} onSelect={props.onChoose} class="h-8 cursor-default gap-2 rounded-md px-2 py-0 text-xs text-foreground data-[selected=true]:bg-accent data-[selected=true]:text-foreground">
      <span class="grid size-4 shrink-0 place-items-center text-muted-foreground">
        <Show when={props.item.picture} fallback={<Dynamic component={ICONS[props.item.kind]} class="size-3.5" />}>
          {(picture) => <img src={picture()} alt="" decoding="async" class="size-4 object-contain" />}
        </Show>
      </span>
      <span class={cx("min-w-0 truncate", !props.item.place && "flex-1")}>{props.item.label}</span>
      <Show when={props.item.place}>
        <span class="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{props.item.place}</span>
      </Show>
      <Show when={props.item.shortcut}>
        <span class="shrink-0 text-[11px] tracking-wide text-muted-foreground">{props.item.shortcut}</span>
      </Show>
      <Show when={props.item.on !== undefined}>
        <span class="shrink-0 text-[11px] text-muted-foreground">{props.item.on ? t("On") : t("Off")}</span>
      </Show>
      <Show when={props.item.current}>
        <CheckIcon class="size-3.5 shrink-0 text-muted-foreground" stroke-width={2} />
      </Show>
    </CommandItem>
  );
}
