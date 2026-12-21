/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Index, Match, Show, Switch, createEffect, createSignal, onCleanup } from "solid-js";
import ArrowUpLucide from "lucide-solid/icons/arrow-up";
import AtSignLucide from "lucide-solid/icons/at-sign";
import CheckLucide from "lucide-solid/icons/check";
import ChevronDownLucide from "lucide-solid/icons/chevron-down";
import CircleAlertLucide from "lucide-solid/icons/circle-exclamation-point";
import CopyLucide from "lucide-solid/icons/copy";
import ImagePlusLucide from "lucide-solid/icons/image-plus";
import RefreshCwLucide from "lucide-solid/icons/refresh-cw";
import SquareLucide from "lucide-solid/icons/square";
import ThumbsDownLucide from "lucide-solid/icons/thumbs-down";
import ThumbsUpLucide from "lucide-solid/icons/thumbs-up";
import XLucide from "lucide-solid/icons/x";
import { toast } from "somoto";

import { Markdown } from "@/agent-chat/markdown";
import { AgentMoments } from "@/components/dashboard/agent-moments";
import { confirmButtons, confirmDetail, ConfirmPost, confirmTitle, TikTokConsent } from "@/components/agent-confirm";
import { Conversation, Shimmer } from "@/ai-editor/elements";
import { PlaneButton, planeButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { DashboardSidebarSection, dashboardNavItemClass } from "@/components/dashboard/sidebar";
import { AccountAvatar } from "@/components/publish/account-avatar";
import { createDropHandlers } from "@/components/publish/controls";
import { MediaPicker } from "@/components/publish/media-picker";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/auth";
import { droppedFiles } from "@/engine/asset-actions";
import {
  agentChat,
  chatItems,
  chatShownBy,
  confirmAgentAction,
  deleteAgentChat,
  draftMedia,
  draftText,
  loadAgentChats,
  newAgentChat,
  openAgentChat,
  pickedChannels,
  rateAnswer,
  regenerateLast,
  retryAgent,
  sendToAgent,
  setDraftMedia,
  setDraftText,
  stopAgent,
  toggleChannel,
  type AnswerPart,
  type ChatItem,
  type Confirmation,
} from "@/lib/agent-chat";
import { toolLabel, type StepStatus } from "@/lib/agent-tools";
import { cx } from "@/lib/cva";
import { askForAccount } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";
import { addToLibrary, loadMediaLibrary, mediaItems, type MediaItem } from "@/lib/media-library";
import { PLATFORM_IDS, type PlatformId } from "@/lib/social";
import { accountLabel, loadSocialConnections, socialConnections } from "@/lib/social-connections";

const MAX_MEDIA = 4;
const MAX_INPUT_HEIGHT = 200;
const COLUMN = "mx-auto w-full max-w-[42rem]";

const ICON_BUTTON =
  "grid size-7 place-items-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring disabled:pointer-events-none disabled:opacity-40";

function useAgent() {
  const auth = useAuth();
  createEffect(() => {
    loadSocialConnections(auth.user()?.id);
    loadAgentChats(auth.user());
  });
}

function channels() {
  const order = (platform: string) => {
    const index = (PLATFORM_IDS as readonly string[]).indexOf(platform as PlatformId);
    return index === -1 ? PLATFORM_IDS.length : index;
  };
  return [...socialConnections()].sort((a, b) => order(a.platform) - order(b.platform) || a.handle.localeCompare(b.handle));
}

/** It fills the box rather than sending, so media can go with it. */
const STARTERS: readonly { label: string; prompt: string }[] = [
  { label: msg("Plan a week of posts"), prompt: msg("Write a week of posts about our launch, one a day at 18:00") },
  { label: msg("Schedule a video"), prompt: msg("Post this to TikTok on my best days over the next two weeks") },
  { label: msg("Find my best times"), prompt: msg("Which days and times do my posts do best?") },
  { label: msg("VOD to YouTube"), prompt: msg("Find the best moments in my last Twitch stream and send them to YouTube") },
];

function Title(props: { compact?: boolean }) {
  return (
    <h1
      class={cx(
        "text-center font-medium tracking-[-0.02em] text-(--plane-text-primary)",
        props.compact ? "text-[17px] leading-6" : "text-[24px] leading-8",
      )}
    >
      {t("What should we post?")}
    </h1>
  );
}

function Starters(props: { onPick(text: string): void }) {
  return (
    <div class="flex flex-wrap justify-center gap-2">
      <For each={STARTERS}>
        {(starter) => (
          <button
            type="button"
            class="h-8 rounded-full border border-(--plane-border-subtle-1) bg-(--plane-surface-1) px-3.5 text-[13px] leading-5 text-(--plane-text-secondary) outline-none press hover:border-(--plane-border-strong) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
            onClick={() => props.onPick(t(starter.prompt))}
          >
            {t(starter.label)}
          </button>
        )}
      </For>
    </div>
  );
}

/** Nothing in it loads from elsewhere. */
function Prose(props: { text: string }) {
  return (
    <div class="assistant-prose text-(--plane-text-primary)">
      <Markdown text={props.text} local />
    </div>
  );
}

type StepView = { name: string; status: StepStatus | "thinking" };

/** Each state has its own shape, so it reads without colour. */
function StepMark(props: { status: StepView["status"] }) {
  return (
    <Switch>
      <Match when={props.status === "done"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full bg-(--plane-layer-3) text-(--plane-text-secondary)">
          <CheckLucide class="size-2.5" stroke-width={3} aria-hidden="true" />
        </span>
      </Match>
      <Match when={props.status === "error"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full bg-(--plane-danger-subtle) text-(--plane-danger-text)">
          <XLucide class="size-2.5" stroke-width={3} aria-hidden="true" />
        </span>
      </Match>
      <Match when={props.status === "running"}>
        <span class="size-4 shrink-0 animate-spin rounded-full border-[1.5px] border-(--plane-border-strong) border-t-(--plane-accent-primary) motion-reduce:animate-none" />
      </Match>
      <Match when={props.status === "waiting"}>
        <span class="grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] border-(--plane-accent-primary)">
          <span class="size-1.5 rounded-full bg-(--plane-accent-primary)" />
        </span>
      </Match>
      <Match when={props.status === "thinking"}>
        <span class="grid size-4 shrink-0 place-items-center">
          <span class="size-1.5 animate-pulse rounded-full bg-(--plane-text-tertiary) motion-reduce:animate-none" />
        </span>
      </Match>
    </Switch>
  );
}

function Steps(props: { steps: readonly StepView[] }) {
  return (
    <ol class="flex flex-col" aria-label={t("What the Assistant did")}>
      <For each={props.steps}>
        {(step, index) => {
          const moving = () => step.status === "running" || step.status === "thinking";
          return (
            <li class="relative flex h-6 items-center gap-2.5 text-[12px] leading-5">
              <StepMark status={step.status} />
              <Show when={index() < props.steps.length - 1}>
                <span aria-hidden="true" class="absolute top-5 left-[7.5px] h-2 w-px bg-(--plane-border-subtle)" />
              </Show>
              <Show
                when={moving()}
                fallback={
                  <span
                    class={cx(
                      "min-w-0 truncate",
                      step.status === "error" && "text-(--plane-danger-text)",
                      step.status === "waiting" && "text-(--plane-text-secondary)",
                      step.status === "done" && "text-(--plane-text-tertiary)",
                    )}
                  >
                    {t(toolLabel(step.name, step.status as StepStatus))}
                  </span>
                }
              >
                <span class="min-w-0 truncate">
                  <Shimmer>{step.status === "thinking" ? t("Thinking") : t(toolLabel(step.name, "running"))}</Shimmer>
                </span>
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}

/** Nothing is published, deleted, sent within minutes or put on a TikTok profile until the person says yes here. */
function ConfirmCard(props: { confirm: Confirmation }) {
  const removing = () => props.confirm.tool === "delete_post";
  const buttons = () => confirmButtons(props.confirm);
  return (
    <div role="group" aria-label={confirmTitle(props.confirm)} class="flex flex-col gap-3 rounded-lg border border-(--plane-border-subtle) bg-(--plane-layer-1) p-3.5">
      <div class="flex flex-col gap-0.5">
        <span class="text-[13px] leading-5 font-medium text-(--plane-text-primary)">{confirmTitle(props.confirm)}</span>
        <span class="text-[12px] leading-5 text-(--plane-text-tertiary)">{confirmDetail(props.confirm)}</span>
      </div>
      <div class="flex flex-col gap-1 border-t border-(--plane-border-subtle) pt-3">
        <ConfirmPost
          request={props.confirm}
          class="flex max-h-80 flex-col gap-1 overflow-y-auto"
          muted="text-[12px] leading-5 text-(--plane-text-secondary)"
          text="text-[13px] leading-6 text-(--plane-text-primary)"
        />
        <Show when={props.confirm.tiktok}>
          {(tiktok) => <TikTokConsent branded={tiktok().branded} class="text-[12px] leading-5 text-(--plane-text-tertiary)" />}
        </Show>
      </div>
      <div class="flex items-center gap-1.5">
        <PlaneButton
          variant={removing() ? "secondary" : "primary"}
          size="lg"
          class={removing() ? "text-(--plane-danger-text)" : undefined}
          onClick={() => confirmAgentAction(true)}
        >
          {buttons().yes}
        </PlaneButton>
        <PlaneButton variant="ghost" size="lg" onClick={() => confirmAgentAction(false)}>
          {buttons().no}
        </PlaneButton>
      </div>
    </div>
  );
}

function MediaThumb(props: { item: MediaItem; onRemove?: () => void }) {
  return (
    <span class="group relative block size-12 shrink-0 overflow-hidden rounded-md bg-black ring-1 ring-(--plane-border-subtle)" title={props.item.name}>
      <img src={props.item.poster} alt="" class="size-full object-cover" draggable={false} />
      <Show when={props.onRemove}>
        {(remove) => (
          <button
            type="button"
            aria-label={t("Remove {name}", { name: props.item.name })}
            class="absolute top-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-black/70 text-white opacity-0 outline-none transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => remove()()}
          >
            <XLucide class="size-3" aria-hidden="true" />
          </button>
        )}
      </Show>
    </span>
  );
}

/** plan.video's own line, not the person's: the Assistant answers it by itself. */
function Heard(props: { item: Extract<ChatItem, { kind: "heard" }> }) {
  return (
    <p class="flex items-center gap-2.5 text-[12px] leading-5 text-(--plane-text-tertiary)">
      <StepMark status={props.item.failed ? "error" : "done"} />
      <span class="min-w-0 truncate">
        {props.item.failed ? t("Couldn't listen to {title}", { title: props.item.title }) : t("Finished listening to {title}", { title: props.item.title })}
      </span>
    </p>
  );
}

function UserMessage(props: { item: Extract<ChatItem, { kind: "user" }> }) {
  const media = () => props.item.media.map((id) => mediaItems().find((item) => item.id === id)).filter((item): item is MediaItem => !!item);
  return (
    <div class="ml-auto flex max-w-[80%] flex-col items-end gap-1.5">
      <Show when={media().length}>
        <div class="flex flex-wrap justify-end gap-1.5">
          <For each={media()}>{(item) => <MediaThumb item={item} />}</For>
        </div>
      </Show>
      <div class="w-fit max-w-full rounded-xl bg-(--plane-layer-3) px-4 py-2.5 text-[14px] leading-[1.6] break-words whitespace-pre-wrap text-(--plane-text-primary)">
        {props.item.text}
      </div>
    </div>
  );
}

type AnswerGroup = { kind: "text"; text: string } | { kind: "steps"; steps: StepView[] };
type ShownPart = { kind: "text"; text: string } | { kind: "tool"; name: string; status: StepView["status"] };

function grouped(parts: readonly ShownPart[]): AnswerGroup[] {
  const groups: AnswerGroup[] = [];
  for (const part of parts) {
    const last = groups[groups.length - 1];
    if (part.kind === "text") groups.push({ kind: "text", text: part.text });
    else if (last?.kind === "steps") last.steps.push({ name: part.name, status: part.status });
    else groups.push({ kind: "steps", steps: [{ name: part.name, status: part.status }] });
  }
  return groups;
}

function Answer(props: { item: Extract<ChatItem, { kind: "answer" }>; last: boolean }) {
  const [copied, setCopied] = createSignal(false);
  const working = () => props.last && agentChat.busy;
  /** A call still running once the turn has ended never finished. */
  const parts = (): ShownPart[] => {
    const shown: ShownPart[] = props.item.parts.map((part) => {
      if (part.kind === "text" || part.status !== "running") return part;
      if (!agentChat.busy) return { ...part, status: "error" };
      return agentChat.confirm?.tool === part.name ? { ...part, status: "waiting" } : part;
    });
    if (!working()) return shown;
    if (agentChat.live.text) shown.push({ kind: "text", text: agentChat.live.text });
    const last = shown.at(-1);
    const busyStep = last?.kind === "tool" && (last.status === "running" || last.status === "waiting");
    if (agentChat.live.tool) shown.push({ kind: "tool", name: agentChat.live.tool, status: "running" });
    else if (!agentChat.live.text && !busyStep) shown.push({ kind: "tool", name: "thinking", status: "thinking" });
    return shown;
  };
  const text = () =>
    props.item.parts
      .filter((part): part is Extract<AnswerPart, { kind: "text" }> => part.kind === "text")
      .map((part) => part.text)
      .join("\n\n");
  const rating = () => agentChat.feedback[props.item.key];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // The clipboard can be refused; nothing to undo.
    }
  };

  return (
    <div class="group/answer flex flex-col gap-2.5">
      <Index each={grouped(parts())}>
        {(group) => (
          <Switch>
            <Match when={group().kind === "text" && (group() as Extract<AnswerGroup, { kind: "text" }>)}>{(entry) => <Prose text={entry().text} />}</Match>
            <Match when={group().kind === "steps" && (group() as Extract<AnswerGroup, { kind: "steps" }>)}>
              {(entry) => <Steps steps={entry().steps} />}
            </Match>
          </Switch>
        )}
      </Index>
      <For each={props.item.moments}>{(list) => <AgentMoments list={list} />}</For>
      <Show when={working() && agentChat.confirm}>{(confirm) => <ConfirmCard confirm={confirm()} />}</Show>
      <Show when={!working() && text()}>
        <div
          class={cx(
            "-mt-1 -ml-1.5 flex items-center gap-0.5",
            !props.last && "opacity-0 transition-opacity group-hover/answer:opacity-100 focus-within:opacity-100",
          )}
        >
          <Show when={props.last && !props.item.changed}>
            <button type="button" class={ICON_BUTTON} aria-label={t("Write again")} title={t("Write again")} onClick={() => void regenerateLast()}>
              <RefreshCwLucide class="size-3.5" aria-hidden="true" />
            </button>
          </Show>
          <button type="button" class={ICON_BUTTON} aria-label={t("Copy")} title={copied() ? t("Copied") : t("Copy")} onClick={() => void copy()}>
            <Show when={copied()} fallback={<CopyLucide class="size-3.5" aria-hidden="true" />}>
              <CheckLucide class="size-3.5" aria-hidden="true" />
            </Show>
          </button>
          <button
            type="button"
            class={cx(ICON_BUTTON, rating() === "up" && "text-(--plane-text-primary)")}
            aria-label={t("Good answer")}
            aria-pressed={rating() === "up"}
            title={t("Good answer")}
            onClick={() => rateAnswer(props.item.key, "up")}
          >
            <ThumbsUpLucide class="size-3.5" aria-hidden="true" fill={rating() === "up" ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            class={cx(ICON_BUTTON, rating() === "down" && "text-(--plane-text-primary)")}
            aria-label={t("Bad answer")}
            aria-pressed={rating() === "down"}
            title={t("Bad answer")}
            onClick={() => rateAnswer(props.item.key, "down")}
          >
            <ThumbsDownLucide class="size-3.5" aria-hidden="true" fill={rating() === "down" ? "currentColor" : "none"} />
          </button>
        </div>
      </Show>
    </div>
  );
}

function ChannelPicker() {
  const [, setParams] = useSearchParams();
  const picked = () => new Set(pickedChannels());
  const accounts = () => channels().filter((account) => picked().has(account.id));
  const names = () => accounts().map((account) => accountLabel(account));
  const label = () => (names().length <= 2 ? names().join(", ") : `${names().slice(0, 2).join(", ")} +${names().length - 2}`);

  return (
    <DropdownMenu placement="top-start">
      <DropdownMenuTrigger
        as="button"
        type="button"
        aria-label={t("Channels")}
        title={accounts().length ? t("Writing for {channels}", { channels: names().join(", ") }) : undefined}
        class="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-[13px] leading-5 text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring data-expanded:bg-(--plane-layer-transparent-active) data-expanded:text-(--plane-text-primary)"
      >
        <Show
          when={accounts().length}
          fallback={
            <>
              <AtSignLucide class="size-3.5 shrink-0" aria-hidden="true" />
              <span class="truncate">{t("Channels")}</span>
            </>
          }
        >
          <span class="flex shrink-0 items-center gap-1">
            <For each={accounts().slice(0, 3)}>{(account) => <AccountAvatar account={account} class="size-4" />}</For>
          </span>
          <span class="truncate">{label()}</span>
        </Show>
        <ChevronDownLucide class="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="w-60 gap-0.5">
          <For each={channels()}>
            {(account) => (
              <DropdownMenuItem tone="neutral" closeOnSelect={false} class="gap-2" onSelect={() => toggleChannel(account.id)}>
                <AccountAvatar account={account} class="size-4" />
                <span class="min-w-0 flex-1 truncate">{accountLabel(account)}</span>
                <Show when={picked().has(account.id)}>
                  <CheckLucide class="size-3.5 text-(--plane-text-secondary)" aria-hidden="true" />
                </Show>
              </DropdownMenuItem>
            )}
          </For>
          <Show when={channels().length}>
            <DropdownMenuSeparator />
          </Show>
          <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => setParams({ dashboard: "connections" })}>
            <PlaneIcon name="plus" class="size-3.5" />
            <span class="flex-1">{t("Connect a channel")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

function attach(items: readonly MediaItem[]) {
  setDraftMedia((current) => [...current, ...items.filter((item) => !current.some((row) => row.id === item.id))].slice(0, MAX_MEDIA));
}

async function attachDropped(files: File[]) {
  if (!files.length) return;
  const room = MAX_MEDIA - draftMedia().length;
  if (room <= 0) return void toast(t("A message takes up to {count} files", { count: MAX_MEDIA }));
  const { added, existing, problems } = await addToLibrary(files.slice(0, room));
  attach([...added, ...existing]);
  if (problems.length) toast.error(t("{count, plural, =1 {Couldn't add a file} other {Couldn't add # files}}", { count: problems.length }), { description: t(problems[0]!) });
}

/** Its text is the one draft the panel and the page share (lib/agent-chat). */
function Composer(props: { placeholder: string; compact?: boolean; dragging?: boolean; class?: string; ref(input: HTMLTextAreaElement): void }) {
  const auth = useAuth();
  let input: HTMLTextAreaElement | undefined;

  createEffect(() => {
    void draftText();
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  });

  createEffect(() => {
    void agentChat.id;
    queueMicrotask(() => input?.focus());
  });

  const pick = (files: File[]) => {
    attach(
      files
        .map((file) => mediaItems().find((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified))
        .filter((item): item is MediaItem => !!item),
    );
  };

  const canSend = () => !agentChat.busy && (!!draftText().trim() || draftMedia().length > 0);

  const submit = () => {
    if (!canSend()) return;
    // The agent runs on the server, for accounts: a guest is asked to make one.
    if (auth.isGuest()) return askForAccount({ reason: "agent" });
    void sendToAgent(draftText(), draftMedia());
    setDraftText("");
    setDraftMedia([]);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div class={cx("shrink-0", props.compact ? "px-3" : "px-6", props.class)}>
      <div
        class={cx(
          !props.compact && COLUMN,
          "flex flex-col rounded-xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) transition-colors focus-within:border-(--plane-border-strong)",
          props.dragging && "border-(--plane-accent-primary) focus-within:border-(--plane-accent-primary)",
        )}
      >
        <Show when={draftMedia().length}>
          <div class="flex flex-wrap gap-1.5 px-3.5 pt-3.5">
            <For each={draftMedia()}>
              {(item) => <MediaThumb item={item} onRemove={() => setDraftMedia((current) => current.filter((row) => row.id !== item.id))} />}
            </For>
          </div>
        </Show>
        <textarea
          ref={(element) => {
            input = element;
            props.ref(element);
          }}
          value={draftText()}
          rows={2}
          aria-label={t("Message the Assistant")}
          placeholder={props.placeholder}
          onInput={(event) => setDraftText(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          class="w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14px] leading-[22px] text-(--plane-text-primary) caret-(--plane-accent-primary) outline-none placeholder:text-(--plane-text-placeholder)"
        />
        <div class="flex items-center gap-0.5 px-2.5 pb-2.5">
          <MediaPicker label={t("Insert media")} kinds={["video", "image"]} max={MAX_MEDIA} onPick={pick} class={ICON_BUTTON}>
            <ImagePlusLucide class="size-4" aria-hidden="true" />
          </MediaPicker>
          <ChannelPicker />
          <div class="ml-auto shrink-0">
            <Show
              when={agentChat.busy}
              fallback={
                <button
                  type="button"
                  aria-label={t("Send")}
                  disabled={!canSend()}
                  class={planeButton({ variant: "primary", size: "lg", class: "size-7 rounded-full px-0" })}
                  onClick={submit}
                >
                  <ArrowUpLucide class="size-4" aria-hidden="true" />
                </button>
              }
            >
              <button type="button" aria-label={t("Stop")} class={planeButton({ variant: "secondary", size: "lg", class: "size-7 rounded-full px-0" })} onClick={stopAgent}>
                <SquareLucide class="size-3" fill="currentColor" aria-hidden="true" />
              </button>
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardAssistantNewChat() {
  return (
    <PlaneButton variant="secondary" size="xl" class="w-full justify-start gap-1.5" disabled={agentChat.busy} onClick={newAgentChat}>
      <PlaneIcon name="edit" class="size-4 text-(--plane-text-secondary)" />
      <span class="truncate text-sm font-medium">{t("New chat")}</span>
    </PlaneButton>
  );
}

export function DashboardAssistantChats() {
  useAgent();
  return (
    <Show when={agentChat.list.length}>
      <DashboardSidebarSection title={t("Chats")}>
        <For each={agentChat.list}>
          {(chat) => (
            <div class="group/chat relative">
              <button
                type="button"
                aria-current={agentChat.id === chat.id ? "page" : undefined}
                disabled={agentChat.busy && agentChat.id !== chat.id}
                class={cx(dashboardNavItemClass(agentChat.id === chat.id), "pr-8 disabled:opacity-60")}
                onClick={() => void openAgentChat(chat.id)}
              >
                <span class="min-w-0 truncate py-px text-sm leading-5">{chat.title}</span>
              </button>
              <button
                type="button"
                aria-label={t("Delete {title}", { title: chat.title })}
                title={t("Delete chat")}
                disabled={agentChat.busy && agentChat.id === chat.id}
                class="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-(--plane-text-tertiary) opacity-0 outline-none group-hover/chat:opacity-100 hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-visible:opacity-100 focus-ring disabled:hidden"
                onClick={() => void deleteAgentChat(chat.id)}
              >
                <PlaneIcon name="trash" class="size-3.5" />
              </button>
            </div>
          )}
        </For>
      </DashboardSidebarSection>
    </Show>
  );
}

export function AssistantChat(props: { compact?: boolean }) {
  useAgent();
  void loadMediaLibrary();

  const items = () => chatItems();
  const sent = () => items().filter((item) => item.kind !== "answer").length;
  const lastIsAnswer = () => items()[items().length - 1]?.kind === "answer";
  const canRetry = () => !agentChat.busy && !!agentChat.error && !lastIsAnswer();
  const fresh = () => !agentChat.opening && !agentChat.busy && !agentChat.error && !items().length;
  const column = () => (props.compact ? "w-full" : COLUMN);

  const [dragging, setDragging] = createSignal(false);
  const drop = createDropHandlers((files) => void attachDropped(files), setDragging, droppedFiles);

  let input: HTMLTextAreaElement | undefined;
  const suggest = (text: string) => {
    setDraftText(text);
    input?.focus();
    input?.setSelectionRange(text.length, text.length);
  };

  return (
    <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" {...drop}>
      <Show
        when={!fresh()}
        fallback={
          <Show
            when={props.compact}
            fallback={
              <div class="flex flex-1 flex-col justify-end px-6 pb-6">
                <Title />
              </div>
            }
          >
            <div class="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-4">
              <Title compact />
              <Starters onPick={suggest} />
            </div>
          </Show>
        }
      >
        <Conversation pin={() => `${agentChat.id}:${sent()}`} fade>
          <div class={cx(column(), "flex flex-col gap-6", props.compact ? "py-2" : "py-4")}>
            <Show when={!agentChat.opening} fallback={<Shimmer>{t("Opening the chat…")}</Shimmer>}>
              <For each={items()}>
                {(item, index) => (
                  <Switch>
                    <Match when={item.kind === "user" && item}>{(entry) => <UserMessage item={entry()} />}</Match>
                    <Match when={item.kind === "answer" && item}>{(entry) => <Answer item={entry()} last={index() === items().length - 1} />}</Match>
                    <Match when={item.kind === "heard" && item}>{(entry) => <Heard item={entry()} />}</Match>
                  </Switch>
                )}
              </For>
            </Show>
            <Show when={agentChat.busy && !lastIsAnswer()}>
              <Answer item={{ kind: "answer", key: "live", parts: [], changed: false, moments: [] }} last />
            </Show>
            <Show when={agentChat.error}>
              {(error) => (
                <div class="flex items-center gap-2 text-[12px] leading-5 text-(--plane-danger-text)">
                  <CircleAlertLucide class="size-3.5 shrink-0" aria-hidden="true" />
                  <span class="min-w-0">{t(error())}</span>
                  <Show when={canRetry()}>
                    <PlaneButton variant="ghost" size="base" onClick={() => void retryAgent()}>
                      {t("Try again")}
                    </PlaneButton>
                  </Show>
                </div>
              )}
            </Show>
          </div>
        </Conversation>
      </Show>
      <Composer
        compact={props.compact}
        dragging={dragging()}
        placeholder={fresh() ? t("Describe a post, or ask about your numbers…") : t("Reply…")}
        class={props.compact ? "pb-3" : fresh() ? undefined : "pb-5"}
        ref={(element) => (input = element)}
      />
      <Show when={fresh() && !props.compact}>
        <div class="flex flex-[1.3] flex-col px-6 pt-5">
          <div class={COLUMN}>
            <Starters onPick={suggest} />
          </div>
        </div>
      </Show>
    </div>
  );
}

export function DashboardAgentView() {
  onCleanup(chatShownBy(() => true));
  return <AssistantChat />;
}
