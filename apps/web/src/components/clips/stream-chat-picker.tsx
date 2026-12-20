/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createMemo, createResource, createSignal } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { fieldControl, SwitchRow } from "@/components/publish/controls";
import { clipCuts } from "@/lib/clip-cuts";
import { clock, newImageId, type ClipEdit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { CHAT_DELAY, chatStretch, chatTimes, fetchStreamChat, filterStreamChat, nameColor, type StreamChatMessage } from "@/lib/stream-chat";

import { Section } from "./inspector-parts";

import type { StreamVideo } from "@/lib/stream-clips";

type PickerProps = {
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  onSeek?(at: number): void;
};

/** A message read from chat, with `at`: the broadcast second it shows on the clip. */
type Showable = StreamChatMessage & { at: number };

const keyOf = (message: { at: number; name: string; text: string }) => `${message.at}|${message.name}|${message.text}`;

/** A message's words, its emotes as their pictures. */
export function Said(props: { message: StreamChatMessage }) {
  return (
    <For each={props.message.text.split(/(\s+)/)}>
      {(word) => (
        <Show when={props.message.emotes?.[word]} fallback={word}>
          {(src) => <img src={src()} alt={word} title={word} draggable={false} class="inline h-5 max-w-12 object-contain align-text-bottom" />}
        </Show>
      )}
    </For>
  );
}

/** Keys typed here stay out of the clip editor's shortcuts. */
const keepKeys = (event: KeyboardEvent) => event.stopPropagation();

/** The stream's own chat about the clip, to read through, filter and put on it, each message landing on what it reacted to. */
export function StreamChatPicker(props: PickerProps) {
  const [search, setSearch] = createSignal("");
  const [hideNoise, setHideNoise] = createSignal(true);
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set());

  const stretch = createMemo(() => chatStretch(props.clip.start + CHAT_DELAY, props.clip.end + CHAT_DELAY), undefined, { equals: (a, b) => a.from === b.from && a.to === b.to });
  const [chat, { refetch }] = createResource(
    () => ({ vod: props.video.id, ...stretch() }),
    ({ vod, from, to }) => fetchStreamChat(vod, from, to),
  );

  /** Reading a failed resource throws; until it's read again there's nothing to list. */
  const read = () => (chat.error ? undefined : chat.latest);

  const timed = createMemo((): Showable[] => {
    const messages = read() ?? [];
    const times = chatTimes(messages);
    return messages.map((message, i) => ({ ...message, at: times[i]! }));
  });
  const inClip = createMemo(() => {
    const cuts = clipCuts(props.clip);
    return timed().filter((message) => message.at >= props.clip.start && message.at < props.clip.end && !cuts.some(([from, to]) => message.at >= from && message.at < to));
  });
  const shown = createMemo(() => filterStreamChat(inClip(), { search: search(), hideNoise: hideNoise() }));
  const added = createMemo(() => new Set((props.clip.chats ?? []).map((chat) => keyOf({ at: chat.at, name: chat.name ?? "", text: chat.text }))));
  const choosable = () => shown().filter((message) => !added().has(keyOf(message)));
  const chosen = () => choosable().filter((message) => picked().has(keyOf(message)));

  const toggle = (message: Showable) =>
    setPicked((before) => {
      const next = new Set(before);
      const key = keyOf(message);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const allPicked = () => choosable().length > 0 && chosen().length === choosable().length;
  const pickAll = () => setPicked(allPicked() ? new Set<string>() : new Set(choosable().map(keyOf)));

  const add = () => {
    const messages = chosen();
    if (!messages.length) return;
    props.update((clip) => {
      clip.chats = [
        ...(clip.chats ?? []),
        ...messages.map((message) => ({
          id: newImageId(),
          text: message.text,
          at: message.at,
          x: null,
          y: null,
          ...(message.name ? { name: message.name } : {}),
          ...(message.color ? { color: message.color } : {}),
          badges: message.badges,
          ...(message.emotes ? { emotes: message.emotes } : {}),
        })),
      ];
    });
    setPicked(new Set<string>());
  };

  const row = "flex min-h-8 shrink-0 items-start gap-1 rounded-md py-1 pl-1 pr-1.5";

  return (
    <Section
      title={t("From the stream's chat")}
      trailing={
        <Show when={choosable().length}>
          <button type="button" class="rounded px-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={pickAll}>
            {allPicked() ? t("Clear") : t("Select all")}
          </button>
        </Show>
      }
    >
      <Switch>
        <Match when={chat.loading && !read()}>
          <div class="flex h-16 items-center justify-center gap-2 text-xs text-muted-foreground">
            <Icon name="spinner-loader" class="size-4 animate-spin" />
            {t("Reading chat…")}
          </div>
        </Match>
        <Match when={chat.error as unknown}>
          {(error) => (
            <div class="flex flex-col items-start gap-2 text-xs text-muted-foreground">
              <span>{error() instanceof Error ? (error() as Error).message : t("Chat couldn't be read.")}</span>
              <button type="button" class="rounded-md bg-accent px-2 py-1 text-foreground outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring" onClick={() => void refetch()}>
                {t("Try again")}
              </button>
            </div>
          )}
        </Match>
        <Match when={!inClip().length}>
          <p class="text-xs text-muted-foreground">{t("Nobody typed in chat during this clip.")}</p>
        </Match>
        <Match when={true}>
          <div class="relative">
            <Icon name="search" class="pointer-events-none absolute left-1 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search()}
              placeholder={t("Search chat")}
              aria-label={t("Search chat")}
              autocomplete="off"
              class={cx(fieldControl, "pl-7")}
              onKeyDown={keepKeys}
              onInput={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          <SwitchRow label={t("Hide bots, commands and links")} checked={hideNoise()} onChange={setHideNoise} />
          <Show when={shown().length} fallback={<p class="text-xs text-muted-foreground">{t("No messages match.")}</p>}>
            <ul class="-mx-1 flex max-h-72 flex-col overflow-y-auto" aria-label={t("Chat during this clip")}>
              <For each={shown()}>
                {(message) => {
                  const isAdded = () => added().has(keyOf(message));
                  const isPicked = () => isAdded() || picked().has(keyOf(message));
                  return (
                    <li class={cx(row, "hover:bg-accent")}>
                      <button
                        type="button"
                        class="h-5 shrink-0 rounded px-1 text-xs tabular-nums text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                        title={t("Go to it")}
                        onClick={() => props.onSeek?.(message.at)}
                      >
                        {clock(Math.max(0, message.at - props.clip.start), true)}
                      </button>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isPicked()}
                        disabled={isAdded()}
                        title={isAdded() ? t("On this clip") : undefined}
                        class="flex min-w-0 flex-1 items-start gap-2 rounded text-left text-xs leading-5 outline-none focus-ring disabled:opacity-60"
                        onClick={() => toggle(message)}
                      >
                        <span class="min-w-0 flex-1 break-words text-foreground">
                          <Show when={message.name}>
                            <span class="font-semibold" style={{ color: nameColor(message.color) }}>
                              {message.name}
                            </span>
                            <span class="text-muted-foreground">: </span>
                          </Show>
                          <Said message={message} />
                        </span>
                        <span
                          aria-hidden="true"
                          class="mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors"
                          classList={{ "border-primary bg-primary text-primary-foreground": isPicked(), "border-(--plane-border-strong)": !isPicked() }}
                        >
                          <Show when={isPicked()}>
                            <Icon name="confirm-check" class="size-3.5" />
                          </Show>
                        </span>
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
          </Show>
          <button
            type="button"
            disabled={!chosen().length}
            class="flex h-8 w-full min-w-0 items-center justify-center gap-1 rounded-md bg-primary px-2 text-xs font-450 text-primary-foreground transition-colors hover:bg-primary-hover focus-ring disabled:opacity-60"
            onClick={add}
          >
            <Icon name="plus" class="size-3.5 shrink-0" />
            <span class="min-w-0 truncate">{chosen().length ? t("{count, plural, one {Add # message} other {Add # messages}}", { count: chosen().length }) : t("Pick messages to add")}</span>
          </button>
        </Match>
      </Switch>
    </Section>
  );
}
