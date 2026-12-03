/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createMemo, createSignal } from "solid-js";
import { Dynamic } from "solid-js/web";

import { SidebarTabs } from "@/agent-chat";
import { Icon } from "@/components/ui/icon";
import { EXTENSIONS, openExtension, setOpenExtension, type Extension } from "@/extensions";
import { t } from "@/lib/i18n";

import { ExtensionCard, TagBadge } from "./extension-card";

export function ExtensionsPanel() {
  return (
    <div class="relative flex min-h-0 flex-1 flex-col text-sm text-foreground">
      <Show
        when={openExtension()}
        keyed
        fallback={
          <>
            <div class="flex h-10 shrink-0 items-center gap-2 border-b border-border px-4">
              <div class="flex min-w-0 flex-1 items-center">
                <SidebarTabs />
              </div>
            </div>
            <Market />
          </>
        }
      >
        {(extension) => <OpenExtension extension={extension} />}
      </Show>
    </div>
  );
}

function OpenExtension(props: { extension: Extension }) {
  return (
    <>
      <div class="flex h-10 shrink-0 items-center gap-1 border-b border-border pl-2 pr-4">
        <button
          type="button"
          aria-label={t("Back to extensions")}
          title={t("All extensions")}
          class="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-ring"
          onClick={() => setOpenExtension(null)}
        >
          <Icon name="chevron-left" />
        </button>
        <span class="min-w-0 truncate text-[13px] font-medium text-foreground">{t(props.extension.name)}</span>
        <Show when={props.extension.tag}>{(tag) => <TagBadge tag={tag()} />}</Show>
      </div>
      <Dynamic component={props.extension.Panel} />
    </>
  );
}

function Market() {
  const [query, setQuery] = createSignal("");

  const shown = createMemo(() => {
    const words = query().toLowerCase().split(/\s+/).filter(Boolean);
    return EXTENSIONS.filter((extension) => {
      if (extension.unlisted) return false;
      const text = `${t(extension.name)} ${extension.tag ?? ""} ${t(extension.summary)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  });

  return (
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="flex flex-col gap-3 p-4">
        <label class="flex h-7 items-center gap-1 rounded-md bg-input pl-1 pr-2 focus-within:ring-1 focus-within:ring-ring">
          <Icon name="search" class="text-muted-foreground" />
          <input
            type="text"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => event.stopPropagation()}
            placeholder={t("Search extensions")}
            aria-label={t("Search extensions")}
            autocomplete="off"
            class="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>

        <Show
          when={shown().length}
          fallback={<span class="py-6 text-center text-xs text-muted-foreground">{t("No extensions match that.")}</span>}
        >
          <div class="flex min-w-0 flex-col gap-3">
            <For each={shown()}>{(extension) => <ExtensionCard extension={extension} onOpen={() => setOpenExtension(extension.id)} />}</For>
          </div>
        </Show>
      </div>
    </div>
  );
}
