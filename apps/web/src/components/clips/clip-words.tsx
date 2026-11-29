/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import {
  MOST_CHAT_COMMANDS,
  MOST_CHAT_COMMAND_LETTERS,
  MOST_CLIP_WORDS,
  MOST_CLIP_WORD_LETTERS,
  addChatCommand,
  addClipWord,
  chatCommands,
  clipWords,
  listenForClipWords,
  listeningForClipWords,
  loadClipWords,
  removeChatCommand,
  removeClipWord,
  type ClipWord,
} from "@/lib/clip-words";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { loadTwitch, saveTwitchSettings, setTwitchChannel, twitchChannel } from "@/lib/twitch-live";

import { TwitchBotBlock } from "./twitch-bot";


/** The live bot answers the same commands a scan looks for; only a change made here is sent, never a default. */
function pushCommands() {
  const channel = twitchChannel();
  if (!channel) return;
  const commands = chatCommands().map((command) => command.text);
  void saveTwitchSettings({ commands }).then(
    (saved) => setTwitchChannel(saved),
    () => toast.error(t("Your Twitch chat didn't get the new commands. Try again.")),
  );
}

/** The button for what the streamer says on stream, not a voiceover. */
const VOICE = msg({ message: "Voice", context: "said on stream" });

const triggerClass = "button-type mr-1 h-8 shrink-0 gap-1.5 rounded-full px-2.5 text-[13px] text-muted-foreground hover:bg-(--plane-layer-2) hover:text-foreground";

/** Voice: the words a streamer says on stream to ask for a clip, and whether a scan listens for them. */
export function VoiceWords() {
  const auth = useAuth();
  createEffect(() => loadClipWords(auth.user()?.id));
  const [draft, setDraft] = createSignal("");
  const add = () => {
    if (addClipWord(draft())) setDraft("");
  };

  return (
    <Popover placement="bottom-end">
      <PopoverTrigger as={Button} type="button" variant="ghost" class={cx(triggerClass, listeningForClipWords() && "text-primary hover:text-primary")} aria-label={t(VOICE)}>
        <Icon name="mic" class="size-4" />
        <span class="max-sm:hidden">{t(VOICE)}</span>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="z-[10000] flex w-80 flex-col gap-3 rounded-xl p-3">
          <Toggle class="flex items-center gap-3" checked={listeningForClipWords()} onChange={listenForClipWords}>
            <SwitchInput />
            <SwitchLabel class="flex-1 text-sm font-medium text-foreground">{t("Listen for clip words")}</SwitchLabel>
            <SwitchControl>
              <SwitchThumb />
            </SwitchControl>
          </Toggle>
          <p class="text-xs text-muted-foreground">{t("Say one while you stream, like “clip that”, and plan.video makes a clip of that moment.")}</p>
          <Chips list={clipWords()} onRemove={removeClipWord} />
          <Show when={clipWords().length < MOST_CLIP_WORDS}>
            <AddField value={draft()} onInput={setDraft} onAdd={add} maxLength={MOST_CLIP_WORD_LETTERS} label={t("Add a word or phrase")} />
          </Show>
          <p class="text-xs text-muted-foreground">{t("To hear them, plan.video listens to the whole stream, so longer streams count for more.")}</p>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/** Chat: the commands chat types to ask for a clip, and the Twitch bot that clips them live. */
export function ChatClips() {
  const auth = useAuth();
  createEffect(() => loadClipWords(auth.user()?.id));
  createEffect(() => void loadTwitch(auth.user()?.id));
  const [command, setCommand] = createSignal("");
  const addCommand = () => {
    if (!addChatCommand(command())) return;
    setCommand("");
    pushCommands();
  };
  const dropCommand = (id: string) => {
    removeChatCommand(id);
    pushCommands();
  };

  return (
    <Popover placement="bottom-end">
      <PopoverTrigger as={Button} type="button" variant="ghost" class={triggerClass} aria-label={t("Chat")}>
        <Icon name="ask-chat" class="size-4" />
        <span class="max-sm:hidden">{t("Chat")}</span>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent class="z-[10000] flex max-h-[min(640px,calc(var(--kb-popper-content-available-height)-8px))] w-[380px] max-w-[calc(100vw-32px)] flex-col gap-3 overflow-y-auto rounded-xl p-3">
          <p class="text-sm font-medium text-foreground">{t("Chat commands")}</p>
          <p class="-mt-1.5 text-xs text-muted-foreground">{t("When anyone types one in your chat while you stream, plan.video clips that moment, even with listening off.")}</p>
          <Chips list={chatCommands()} onRemove={chatCommands().length > 1 ? dropCommand : undefined} />
          <Show when={chatCommands().length < MOST_CHAT_COMMANDS}>
            <AddField
              value={command()}
              onInput={(value) => setCommand(value.replace(/\s/g, ""))}
              onAdd={addCommand}
              maxLength={MOST_CHAT_COMMAND_LETTERS}
              label={t("Add a command")}
              placeholder="!clipit"
            />
          </Show>
          <TwitchBotBlock />
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/** Saved words as chips; without `onRemove` they can't be removed. */
function Chips(props: { list: ClipWord[]; onRemove?: (id: string) => void }) {
  return (
    <Show when={props.list.length}>
      <ul class="flex flex-wrap gap-1.5">
        <For each={props.list}>
          {(word) => (
            <li class={cx("flex h-7 items-center gap-0.5 rounded-md border border-(--plane-border-subtle) bg-(--plane-layer-2) pl-2 text-xs text-foreground", props.onRemove ? "pr-0.5" : "pr-2")}>
              <span class="max-w-52 truncate">{word.text}</span>
              <Show when={props.onRemove}>
                {(remove) => (
                  <button
                    type="button"
                    class="grid size-6 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                    aria-label={t("Remove {name}", { name: word.text })}
                    onClick={() => remove()(word.id)}
                  >
                    <Icon name="close-remove-small" class="size-4" />
                  </button>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function AddField(props: { value: string; onInput: (value: string) => void; onAdd: () => void; maxLength: number; label: string; placeholder?: string }) {
  return (
    <form
      class="flex gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        props.onAdd();
      }}
    >
      <input
        class={cx(fieldControl, "flex-1")}
        value={props.value}
        maxLength={props.maxLength}
        placeholder={props.placeholder ?? props.label}
        aria-label={props.label}
        onInput={(event) => {
          props.onInput(event.currentTarget.value);
          if (event.currentTarget.value !== props.value) event.currentTarget.value = props.value;
        }}
      />
      <Button type="submit" variant="secondary" disabled={!props.value.trim()}>
        {t("Add")}
      </Button>
    </form>
  );
}
