/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useTrait, useWorld } from "@plan.video/koota-solid";
import { Name } from "@plan.video/runtime";
import ArrowUpLucide from "lucide-solid/icons/arrow-up";
import CaptionsLucide from "lucide-solid/icons/captions";
import CircleAlertLucide from "lucide-solid/icons/circle-exclamation-point";
import CheckLucide from "lucide-solid/icons/check";
import MousePointerLucide from "lucide-solid/icons/mouse-pointer-2";
import HistoryLucide from "lucide-solid/icons/rotate-ccw-clock";
import ScissorsLucide from "lucide-solid/icons/scissors";
import SquareLucide from "lucide-solid/icons/square";
import SquarePenLucide from "lucide-solid/icons/square-pen";
import TrashLucide from "lucide-solid/icons/trash";
import TypeLucide from "lucide-solid/icons/type";
import UndoLucide from "lucide-solid/icons/undo-2";
import ZapLucide from "lucide-solid/icons/zap";
import { For, Index, Match, Show, Switch, createEffect, createMemo, onMount, type JSX } from "solid-js";

import { relativeTime } from "@/agent-chat/history-menu";
import { assistantToolLabel } from "@/ai-editor/assistant-tools";
import { Conversation } from "@/ai-editor/elements";
import { grouped, Prose, Steps, type AnswerGroup, type ShownPart, type StepView } from "@/components/assistant-parts";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { useSelection } from "@/engine/hooks";
import { getClipFallbackName } from "@/engine/timeline";
import {
  canTakeBack,
  deleteSavedChat,
  editorChat,
  editorChatDraft,
  editorChatItems,
  newEditorChat,
  openSavedChat,
  retryEditorChat,
  sendToEditorChat,
  setEditorChatDraft,
  setEditorChatOpen,
  stopEditorChat,
  takeBack,
  type EditorChatItem,
  type EditorChatSummary,
} from "@/lib/editor-chat";
import { askForAccount } from "@/lib/guest";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";

import { PANEL_HEADER_HEIGHT } from "./panel-tabs";

const MAX_INPUT_HEIGHT = 160;

const STARTERS = [
  { icon: CaptionsLucide, text: msg("Add captions") },
  { icon: ScissorsLucide, text: msg("Cut the long pauses") },
  { icon: TypeLucide, text: msg("Add a title at the start") },
  { icon: ZapLucide, text: msg("Make it more engaging") },
] as const;

function HeaderButton(props: { label: string; disabled?: boolean; onClick(): void; children: JSX.Element }) {
  return (
    <Tooltip placement="bottom">
      <TooltipTrigger as={Button} size="icon-square" variant="ghost" aria-label={props.label} disabled={props.disabled} class="size-7 text-muted-foreground hover:text-foreground" onClick={props.onClick}>
        {props.children}
      </TooltipTrigger>
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

function HistoryGroup(props: { label: string; chats: EditorChatSummary[] }) {
  return (
    <Show when={props.chats.length}>
      <DropdownMenuGroup>
        <DropdownMenuGroupLabel class="my-1">{props.label}</DropdownMenuGroupLabel>
        <For each={props.chats}>
          {(chat) => {
            const open = () => editorChat.id === chat.id;
            return (
              <DropdownMenuItem tone="neutral" class="group/row gap-2 pr-1" disabled={editorChat.busy} aria-current={open() ? "true" : undefined} onSelect={() => void openSavedChat(chat.id)}>
                <span class={cx("min-w-0 flex-1 truncate", open() && "font-medium")}>{chat.title}</span>
                <span class="shrink-0 pr-1 text-xxs text-muted-foreground group-hover/row:hidden">
                  <Show when={open()} fallback={relativeTime(chat.updatedAt)}>
                    <CheckLucide class="size-3.5" aria-hidden="true" />
                  </Show>
                </span>
                <button
                  type="button"
                  tabindex="-1"
                  aria-label={t("Delete {title}", { title: chat.title })}
                  title={t("Delete chat")}
                  class="hidden size-5 shrink-0 place-items-center rounded text-muted-foreground group-hover/row:grid hover:text-foreground"
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerUp={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    void deleteSavedChat(chat.id);
                  }}
                >
                  <TrashLucide class="size-3.5" aria-hidden="true" />
                </button>
              </DropdownMenuItem>
            );
          }}
        </For>
      </DropdownMenuGroup>
    </Show>
  );
}

function HistoryMenu() {
  return (
    <DropdownMenu placement="bottom-end">
      <Tooltip placement="bottom">
        <TooltipTrigger<typeof DropdownMenuTrigger>
          as={(triggerProps: object) => (
            <DropdownMenuTrigger<typeof Button>
              {...triggerProps}
              as={(buttonProps) => (
                <Button {...buttonProps} size="icon-square" variant="ghost" aria-label={t("Earlier chats")} class="size-7 text-muted-foreground hover:text-foreground">
                  <HistoryLucide class="size-3.5" aria-hidden="true" />
                </Button>
              )}
            />
          )}
        />
        <TooltipContent>{t("Earlier chats")}</TooltipContent>
      </Tooltip>
      <DropdownMenuPortal>
        <DropdownMenuContent class="max-h-[min(420px,var(--kb-popper-content-available-height))] w-72">
          <HistoryGroup label={t("This project")} chats={editorChat.list.filter((chat) => chat.here)} />
          <HistoryGroup label={t("Other projects")} chats={editorChat.list.filter((chat) => !chat.here)} />
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

function Answer(props: { item: Extract<EditorChatItem, { kind: "answer" }>; last: boolean }) {
  const working = () => props.last && editorChat.busy;
  const parts = (): ShownPart[] => {
    // A call still running once the turn has ended never finished.
    const shown: ShownPart[] = props.item.parts.map((part) => (part.kind === "tool" && part.status === "running" && !working() ? { ...part, status: "error" } : part));
    if (!working()) return shown;
    if (editorChat.live.text) shown.push({ kind: "text", text: editorChat.live.text });
    const last = shown.at(-1);
    if (editorChat.live.tool) shown.push({ kind: "tool", name: editorChat.live.tool, status: "running" });
    else if (!editorChat.live.text && !(last?.kind === "tool" && last.status === "running")) shown.push({ kind: "tool", name: "thinking", status: "thinking" });
    return shown;
  };

  return (
    <div class="flex flex-col items-start gap-2.5">
      <Index each={grouped(parts())}>
        {(group) => (
          <Switch>
            <Match when={group().kind === "text" && (group() as Extract<AnswerGroup, { kind: "text" }>)}>{(entry) => <Prose text={entry().text} />}</Match>
            <Match when={group().kind === "steps" && (group() as Extract<AnswerGroup, { kind: "steps" }>)}>
              {(entry) => <Steps steps={eachOnce(entry().steps)} label={assistantToolLabel} />}
            </Match>
          </Switch>
        )}
      </Index>
      <Show when={canTakeBack(props.item.key)}>
        <Button variant="outline" class="mt-0.5 gap-1.5" onClick={() => takeBack(props.item.key)}>
          <UndoLucide class="size-3.5" aria-hidden="true" />
          {t("Undo")}
        </Button>
      </Show>
    </div>
  );
}

function Messages() {
  const sent = () => editorChatItems().filter((item) => item.kind === "user").length;
  const lastIsAnswer = () => editorChatItems().at(-1)?.kind === "answer";

  return (
    <Conversation pin={sent} fade>
      <Index each={editorChatItems()}>
        {(item, index) => (
          <Switch>
            <Match when={item().kind === "user" && (item() as Extract<EditorChatItem, { kind: "user" }>)}>
              {(entry) => (
                <div class="ml-auto w-fit max-w-[88%] rounded-lg bg-secondary px-3 py-2 text-[12px] leading-[18px] break-words whitespace-pre-wrap text-foreground">
                  {entry().text}
                </div>
              )}
            </Match>
            <Match when={item().kind === "answer" && (item() as Extract<EditorChatItem, { kind: "answer" }>)}>
              {(entry) => <Answer item={entry()} last={index === editorChatItems().length - 1} />}
            </Match>
          </Switch>
        )}
      </Index>
      <Show when={editorChat.busy && !lastIsAnswer()}>
        <Answer item={{ kind: "answer", key: "live", parts: [] }} last />
      </Show>
      <Show when={editorChat.error}>
        {(error) => (
          <div class="flex items-center gap-2 text-xs leading-4 text-destructive">
            <CircleAlertLucide class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="min-w-0">{t(error())}</span>
            <Show when={!editorChat.busy && !lastIsAnswer()}>
              <Button variant="secondary" class="text-foreground" onClick={() => void retryEditorChat()}>
                {t("Try again")}
              </Button>
            </Show>
          </div>
        )}
      </Show>
    </Conversation>
  );
}

/** Working back and forth repeats the same few steps: each is listed once, where it was last taken. */
function eachOnce(steps: readonly StepView[]): StepView[] {
  const kind = (step: StepView) => (step.status === "thinking" ? "" : assistantToolLabel(step.name, "done"));
  return steps.filter((step, index) => !steps.slice(index + 1).some((later) => kind(later) === kind(step)));
}

/** What "this" means in a message. */
function SelectionTag() {
  const world = useWorld();
  const { nodes, first } = useSelection();
  const named = useTrait(first, Name);
  const label = createMemo(() => {
    const entity = first();
    if (!entity) return "";
    const name = named()?.value || getClipFallbackName(world, entity);
    return nodes().length > 1 ? `${name} +${nodes().length - 1}` : name;
  });

  return (
    <Show when={label()}>
      <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <MousePointerLucide class="size-3 shrink-0" stroke-width={2} aria-hidden="true" />
        <span class="truncate">{label()}</span>
      </span>
    </Show>
  );
}

function Starters(props: { onPick(text: string): void }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-3">
      <div class="mt-auto flex flex-col gap-3 pt-6 pb-3">
        <h3 class="text-center text-[13px] leading-5 font-medium text-balance text-foreground">{t("What should we change?")}</h3>
        <div class="editor-chat-box flex flex-col divide-y divide-border-strong overflow-hidden rounded-lg border border-border-strong">
          <For each={STARTERS}>
            {(starter) => (
              <button
                type="button"
                class="group flex min-h-9 items-center gap-2.5 px-3 py-2 text-left text-xs leading-4 font-450 text-foreground outline-none transition-colors hover:bg-secondary focus-visible:bg-secondary"
                onClick={() => props.onPick(t(starter.text))}
              >
                <starter.icon class="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" stroke-width={2} aria-hidden="true" />
                <span class="min-w-0">{t(starter.text)}</span>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

export default function EditorChatPanel() {
  const auth = useAuth();
  let input!: HTMLTextAreaElement;

  onMount(() => input.focus({ preventScroll: true }));

  createEffect(() => {
    void editorChatDraft();
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  });

  const send = (text: string) => {
    if (!text.trim() || editorChat.busy) return;
    if (auth.isGuest()) return askForAccount({ reason: "editor-agent" });
    setEditorChatDraft("");
    input.focus();
    void sendToEditorChat(text);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // The editor's own keys, such as Backspace deleting the selected clip, stay out of the chat.
    event.stopPropagation();
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    document.querySelector<HTMLElement>('[aria-controls="editor-chat"]')?.focus();
    setEditorChatOpen(false);
  };

  const fresh = () => !editorChat.messages.length;

  return (
    <section id="editor-chat" aria-label={t("Assistant")} onKeyDown={onKeyDown} class="editor-chat flex size-full flex-col">
      <div class="flex shrink-0 items-center gap-0.5 px-1.5" style={{ height: `${PANEL_HEADER_HEIGHT}px` }}>
        <h2 class="min-w-0 flex-1 truncate px-2 text-xs font-medium text-foreground">{t("Assistant")}</h2>
        <Show when={editorChat.list.length}>
          <HistoryMenu />
        </Show>
        <Show when={!fresh()}>
          <HeaderButton label={t("New chat")} disabled={editorChat.busy} onClick={newEditorChat}>
            <SquarePenLucide class="size-3.5" aria-hidden="true" />
          </HeaderButton>
        </Show>
        <HeaderButton label={t("Close")} onClick={() => setEditorChatOpen(false)}>
          <PlaneIcon name="close" class="size-4" />
        </HeaderButton>
      </div>
      <Show when={!fresh()} fallback={<Starters onPick={send} />}>
        <Messages />
      </Show>
      <div class="shrink-0 px-3 pb-3">
        <div class="editor-chat-box flex flex-col rounded-lg border border-border-strong transition-colors focus-within:border-border-input">
          <textarea
            ref={input}
            value={editorChatDraft()}
            rows={2}
            aria-label={t("Message the Assistant")}
            placeholder={fresh() ? t("Ask for an edit, or ask a question…") : t("Reply…")}
            onInput={(event) => setEditorChatDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
              event.preventDefault();
              send(editorChatDraft());
            }}
            class="w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[12px] leading-[18px] text-foreground caret-primary outline-none placeholder:text-muted-foreground"
          />
          <div class="flex min-h-8 items-center gap-2 pr-2 pb-2 pl-3">
            <SelectionTag />
            <Show
              when={editorChat.busy}
              fallback={
                <Button
                  size="icon-square"
                  aria-label={t("Send")}
                  disabled={!editorChatDraft().trim()}
                  class="ml-auto size-6 rounded-full disabled:bg-secondary disabled:bg-none disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none"
                  onClick={() => send(editorChatDraft())}
                >
                  <ArrowUpLucide class="size-3.5" aria-hidden="true" />
                </Button>
              }
            >
              <Button size="icon-square" variant="secondary" aria-label={t("Stop")} class="ml-auto size-6 rounded-full text-foreground" onClick={stopEditorChat}>
                <SquareLucide class="size-2.5" fill="currentColor" aria-hidden="true" />
              </Button>
            </Show>
          </div>
        </div>
      </div>
    </section>
  );
}
