/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Maximize2Lucide from "lucide-solid/icons/maximize-2";
import { For, Show, createEffect, createSignal, on, onCleanup, onMount, untrack, type JSX } from "solid-js";

import { AssistantChat } from "@/components/dashboard/agent-view";
import { WhatsNewList } from "@/components/dashboard/whats-new";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { agentChat, chatShownBy, newAgentChat, openAgentChat, setAssistantPage, setBringUpChat } from "@/lib/agent-chat";
import { changelogSeenId, changelogUnread, loadRecentChangelog, markChangelogSeen, recentChangelog, watchChangelog } from "@/lib/changelog-seen";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { site } from "@/lib/site";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

const HEADER_BUTTON =
  "grid size-7 place-items-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring disabled:pointer-events-none disabled:opacity-40 data-expanded:bg-(--plane-layer-transparent-active) data-expanded:text-(--plane-text-primary)";
const RECENT_CHATS = 8;

const [open, setOpen] = createSignal(false);
type Tab = "assistant" | "news";
const [tab, setTab] = createSignal<Tab>("assistant");

/** Without the site there's no What's new, and the panel is the Assistant alone. */
const hasNews = !!site;

function TabButton(props: { value: Tab; ref(el: HTMLButtonElement): void; children: JSX.Element }) {
  const active = () => tab() === props.value;
  return (
    <button
      ref={props.ref}
      type="button"
      role="tab"
      aria-selected={active()}
      class={cx(
        "relative flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] leading-5 font-medium outline-none transition-colors duration-200 focus-ring",
        active() ? "text-(--plane-text-primary)" : "text-(--plane-text-tertiary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
      )}
      onClick={() => setTab(props.value)}
    >
      {props.children}
    </button>
  );
}

/** One highlight behind the tabs that slides to the picked one, instead of each tab lighting up on its own. */
function TabList() {
  const buttons = new Map<Tab, HTMLButtonElement>();
  const [pill, setPill] = createSignal<{ x: number; width: number }>();
  const measure = () => {
    const button = buttons.get(tab());
    if (button?.offsetWidth) setPill({ x: button.offsetLeft, width: button.offsetWidth });
  };
  createEffect(on(tab, measure));
  onMount(() => {
    // Also catches the panel reopening and the unread dot coming and going, which change the tabs' sizes.
    const observer = new ResizeObserver(measure);
    for (const button of buttons.values()) observer.observe(button);
    onCleanup(() => observer.disconnect());
  });
  const keep = (value: Tab) => (el: HTMLButtonElement) => buttons.set(value, el);

  return (
    <div role="tablist" aria-label={t("Assistant")} class="relative flex min-w-0 flex-1 items-center gap-0.5">
      <Show when={pill()}>
        {(at) => (
          <span
            aria-hidden="true"
            class="absolute top-1/2 left-0 h-7 rounded-md bg-(--plane-layer-transparent-active) transition-[translate,width] duration-200 ease-out motion-reduce:transition-none"
            style={{ translate: `${at().x}px -50%`, width: `${at().width}px` }}
          />
        )}
      </Show>
      <TabButton value="assistant" ref={keep("assistant")}>
        {t("Assistant")}
      </TabButton>
      <TabButton value="news" ref={keep("news")}>
        {t("What's new")}
        <Show when={changelogUnread() && tab() !== "news"}>
          <span role="img" aria-label={t("Unread")} class="size-1.5 rounded-full bg-(--plane-accent-primary)" />
        </Show>
      </TabButton>
    </div>
  );
}

function HeaderButton(props: { label: string; onClick(): void; disabled?: boolean; children: JSX.Element }) {
  return (
    <Tooltip placement="bottom" openDelay={120}>
      <TooltipTrigger as="button" type="button" aria-label={props.label} disabled={props.disabled} class={HEADER_BUTTON} onClick={props.onClick}>
        {props.children}
      </TooltipTrigger>
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

function RecentChats(props: { onAll(): void }) {
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger as="button" type="button" aria-label={t("Chats")} title={t("Chats")} class={HEADER_BUTTON}>
        <PlaneIcon name="clock" class="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="w-64 gap-0.5">
          <For each={agentChat.list.slice(0, RECENT_CHATS)} fallback={<span class="px-2 py-1.5 text-xs text-(--plane-text-tertiary)">{t("No chats yet")}</span>}>
            {(chat) => (
              <DropdownMenuItem
                tone="neutral"
                disabled={agentChat.busy && agentChat.id !== chat.id}
                class={cx(agentChat.id === chat.id && "bg-input")}
                onSelect={() => void openAgentChat(chat.id)}
              >
                <span class="min-w-0 flex-1 truncate">{chat.title}</span>
              </DropdownMenuItem>
            )}
          </For>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={props.onAll}>
            <Maximize2Lucide class="size-3.5" aria-hidden="true" />
            <span class="flex-1">{t("All chats")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

export function AssistantLauncher(props: {
  /** By its English name, so "this" and "here" can be read against it. */
  page: string;
  hidden: boolean;
  onExpand(): void;
}) {
  let panel: HTMLDivElement | undefined;
  /** Drawn once first opened, then kept, so a half-written message survives closing. */
  const [drawn, setDrawn] = createSignal(false);
  const shown = () => open() && !props.hidden;
  const [tip, setTip] = createSignal(false);
  /** From a press until the pointer leaves the button, the name stays away: a click inside the open
   * delay leaves Kobalte's timer running, and the press shrink can slip the button's edge from under the
   * pointer, which Kobalte reads as a fresh hover and opens on mid-press. */
  let pressed = false;
  // Opening or closing the panel, by any means, starts the name afresh, so ✕, Esc or ⌘J never leave it showing.
  createEffect(on(shown, () => setTip(false)));

  createEffect(() => setAssistantPage(props.hidden ? null : props.page));
  onCleanup(() => setAssistantPage(null));

  createEffect(() => {
    if (shown()) setDrawn(true);
  });

  onCleanup(chatShownBy(() => shown() && tab() === "assistant"));
  // Where the panel can't open, the Assistant page shows the chat.
  setBringUpChat(() => {
    if (props.hidden) return props.onExpand();
    setTab("assistant");
    setOpen(true);
  });
  onCleanup(() => setBringUpChat(null));

  onMount(() => {
    if (!hasNews) return;
    watchChangelog();
    loadRecentChangelog();
  });

  const reading = () => shown() && tab() === "news";
  /** Taken as the list opens, before it's marked read, so what's new to this person keeps its dot. */
  const [seenBefore, setSeenBefore] = createSignal<string | null>(null);
  createEffect(() => {
    if (!reading()) return setSeenBefore(null);
    const newest = recentChangelog()?.[0]?.entries[0]?.id;
    const seen = untrack(changelogSeenId);
    if (!newest || seen === newest) return;
    setSeenBefore(seen);
    markChangelogSeen(newest);
  });

  // A post waiting for a yes can't go unseen behind a closed panel.
  createEffect(
    on(
      () => agentChat.confirm,
      (confirm) => {
        if (confirm && !props.hidden) {
          setTab("assistant");
          setOpen(true);
        }
      },
      { defer: true },
    ),
  );

  createEffect(
    on(shown, (now) => {
      if (now && tab() === "assistant") queueMicrotask(() => panel?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
    }),
  );

  onMount(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      if (props.hidden) return;
      if (open() && tab() !== "assistant") return setTab("assistant");
      setTab("assistant");
      setOpen(!open());
    };
    window.addEventListener("keydown", onShortcut);
    onCleanup(() => window.removeEventListener("keydown", onShortcut));
  });

  const expand = () => {
    setOpen(false);
    props.onExpand();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    setOpen(false);
  };

  const status = () => (agentChat.confirm ? "waiting" : agentChat.busy ? "working" : hasNews && changelogUnread() ? "news" : null);

  const toggle = () => {
    if (shown()) return setOpen(false);
    // The dot says what opening shows: a post waiting for a yes comes first, then an update not yet read.
    setTab(status() === "news" ? "news" : status() ? "assistant" : tab());
    setOpen(true);
  };

  return (
    <Show when={!props.hidden}>
      <Show when={drawn()}>
        <div
          ref={panel}
          role="dialog"
          aria-label={t("Assistant")}
          onKeyDown={onKeyDown}
          // Flat, with its border only: `!` beats index.css, which floats every dashboard dialog on a shadow.
          class={cx(
            "absolute right-4 bottom-17 z-30 flex h-[min(40rem,calc(100%-6rem))] w-[25rem] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-xl border border-(--plane-border-subtle) bg-(--plane-surface-1) shadow-none!",
            shown() ? "animate-in fade-in-0 slide-in-from-bottom-2" : "hidden",
          )}
        >
          <div class={cx("flex h-11 shrink-0 items-center gap-1 border-b border-(--plane-border-subtle) pr-2", hasNews ? "pl-2" : "pl-4")}>
            <Show
              when={hasNews}
              fallback={<h2 class="min-w-0 flex-1 truncate text-[13px] leading-5 font-medium text-(--plane-text-primary)">{t("Assistant")}</h2>}
            >
              <TabList />
            </Show>
            <Show when={tab() === "assistant"}>
              <RecentChats onAll={expand} />
              <HeaderButton label={t("New chat")} disabled={agentChat.busy} onClick={newAgentChat}>
                <PlaneIcon name="plus" class="size-4" />
              </HeaderButton>
              <HeaderButton label={t("Open full page")} onClick={expand}>
                <Maximize2Lucide class="size-3.5" aria-hidden="true" />
              </HeaderButton>
            </Show>
            <HeaderButton label={t("Close")} onClick={() => setOpen(false)}>
              <PlaneIcon name="close" class="size-4" />
            </HeaderButton>
          </div>
          {/* Kept drawn behind What's new, so a half-written message survives the switch. */}
          <div class={cx("flex min-h-0 flex-1 flex-col animate-in fade-in-0 duration-200", tab() !== "assistant" && "hidden")}>
            <AssistantChat compact />
          </div>
          <Show when={tab() === "news"}>
            <div class="flex min-h-0 flex-1 flex-col animate-in fade-in-0 duration-200">
              <WhatsNewList seenBefore={seenBefore()} />
            </div>
          </Show>
        </div>
      </Show>
      <Tooltip placement="left" openDelay={120} open={tip()} onOpenChange={(now) => setTip(now && !pressed && !shown())}>
        <TooltipTrigger
          as="button"
          type="button"
          onPointerDown={() => {
            pressed = true;
            setTip(false);
          }}
          // Only a real leave ends it. Chrome sends a fresh pointerenter straight after a click, once the icon
          // under the pointer is swapped, so an enter can't. A leave while held is the press shrink, or a press
          // dragged off: wait for the release, and end it then only if the pointer is off the button.
          onPointerLeave={(event: PointerEvent) => {
            const button = event.currentTarget as HTMLElement;
            if (event.buttons === 0) pressed = false;
            else document.addEventListener("pointerup", () => (pressed = button.matches(":hover")), { once: true });
          }}
          aria-label={shown() ? t("Close the Assistant") : t("Assistant")}
          aria-expanded={shown()}
          aria-keyshortcuts="Meta+J Control+J"
          onClick={toggle}
          class={cx(
            "absolute right-4 bottom-4 z-30 grid size-10 place-items-center rounded-full border border-(--plane-border-subtle) bg-(--plane-surface-1) shadow-(--plane-shadow-overlay-200) outline-none press focus-ring",
            shown() ? "text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)",
          )}
        >
          <Show when={shown()} fallback={<PlaneIcon name="agent" class="size-5" />}>
            <PlaneIcon name="chevron-down" class="size-5" />
          </Show>
          <Show when={!shown() && status()}>
            {(now) => (
              <span
                aria-hidden="true"
                class={cx(
                  "absolute top-0 right-0 size-2.5 rounded-full ring-2 ring-(--plane-surface-1)",
                  now() !== "working" ? "bg-(--plane-accent-primary)" : "animate-pulse bg-(--plane-text-tertiary) motion-reduce:animate-none",
                )}
              />
            )}
          </Show>
        </TooltipTrigger>
        <TooltipContent shortcut={MAC ? "⌘J" : "Ctrl J"}>{t("Assistant")}</TooltipContent>
      </Tooltip>
    </Show>
  );
}
