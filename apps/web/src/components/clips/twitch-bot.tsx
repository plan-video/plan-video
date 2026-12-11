/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { For, Show, createEffect, createResource, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { DashboardDividedStack, DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceSection } from "@/components/dashboard/shared";
import { fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { CHAT_ID } from "@/lib/clip-chat";
import { cx } from "@/lib/cva";
import { MOST_CHAT_COMMANDS, MOST_CHAT_COMMAND_LETTERS, addChatCommand, chatCommands, loadClipWords, removeChatCommand } from "@/lib/clip-words";
import { inGuestMode } from "@/lib/guest";
import { rich, t } from "@/lib/i18n";
import { obsHotkeyScript } from "@/lib/obs-hotkey-script";
import { ClipsRefused } from "@/lib/stream-clips";
import {
  DEFAULT_REPLY,
  MOST_REPLY_LETTERS,
  disconnectTwitch,
  fetchLiveClips,
  finishTwitchLogin,
  loadTwitch,
  saveTwitchSettings,
  setTwitchChannel,
  setTwitchHotkey,
  startTwitchLogin,
  twitchAvailable,
  twitchChannel,
  type TwitchBotSettings,
  type TwitchChannel,
} from "@/lib/twitch-live";
import { downloadObject } from "@/utils/browser";

import { PopoverHeading } from "./channels";
import { SourceMark } from "./source-mark";

const failed = (error: unknown) => toast.error(error instanceof ClipsRefused ? error.message : t("Twitch isn't available right now."));

/** Finishes a Twitch login that came back to this page, once the person's chat commands are known. */
export function useTwitchLoginReturn() {
  const auth = useAuth();
  createEffect(
    on(
      () => auth.user()?.id,
      (uid) => {
        if (!uid) return;
        loadClipWords(uid);
        void loadTwitch(uid);
        void finishTwitchLogin(chatCommands().map((command) => command.text)).then(
          (channel) => {
            if (!channel) return;
            setTwitchChannel(channel);
            const command = channel.commands[0] ?? "!clip";
            if (channel.bot && !channel.moderator) {
              toast(t("Twitch connected. Type /mod {bot} in your chat so the bot can always reply, then {command} while you're live to try it.", { bot: channel.bot, command }), { duration: 15_000 });
            } else toast(t("Twitch connected. Type {command} in your chat while you're live to try it.", { command }));
          },
          (failure: unknown) => toast.error(failure instanceof ClipsRefused ? failure.message : t("Twitch wasn't connected.")),
        );
      },
    ),
  );
}

function useConnection() {
  const [busy, setBusy] = createSignal(false);
  const connect = async () => {
    setBusy(true);
    try {
      await startTwitchLogin();
    } catch (error) {
      failed(error);
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    try {
      const { revoked } = await disconnectTwitch();
      setTwitchChannel(null);
      toast(revoked ? t("Twitch disconnected") : t("Twitch disconnected. Also remove plan.video under Connections in Twitch's settings."));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };
  return { busy, connect, disconnect };
}

/** Saves a change at once, showing it meanwhile; a refusal puts the old choice back. */
async function change(changes: Partial<TwitchBotSettings>) {
  const before = twitchChannel();
  if (!before) return;
  setTwitchChannel({ ...before, settings: { ...before.settings, ...changes } });
  try {
    setTwitchChannel(await saveTwitchSettings(changes));
  } catch (error) {
    setTwitchChannel(before);
    toast.error(error instanceof ClipsRefused ? error.message : t("That setting wasn't saved. Try again."));
  }
}

/** The live bot answers the same commands a scan looks for; only a change made here is sent, never a default. */
export function pushChatCommands() {
  if (!twitchChannel()) return;
  const commands = chatCommands().map((command) => command.text);
  void saveTwitchSettings({ commands }).then(
    (saved) => setTwitchChannel(saved),
    () => toast.error(t("Your Twitch chat didn't get the new commands. Try again.")),
  );
}

/** The commands as chips, the last one kept, with a field to add another. */
function CommandsEditor() {
  const [draft, setDraft] = createSignal("");
  const add = () => {
    if (!addChatCommand(draft())) return;
    setDraft("");
    pushChatCommands();
  };
  return (
    <form
      class="flex flex-wrap items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <For each={chatCommands()}>
        {(command) => (
          <span class={cx("flex h-7 items-center gap-0.5 rounded-md bg-(--plane-layer-2) pl-2 text-xs text-foreground", chatCommands().length > 1 ? "pr-0.5" : "pr-2")}>
            <span class="max-w-40 truncate">{command.text}</span>
            <Show when={chatCommands().length > 1}>
              <button
                type="button"
                class="grid size-6 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring"
                aria-label={t("Remove {name}", { name: command.text })}
                onClick={() => {
                  removeChatCommand(command.id);
                  pushChatCommands();
                }}
              >
                <Icon name="close-remove-small" class="size-4" />
              </button>
            </Show>
          </span>
        )}
      </For>
      <Show when={chatCommands().length < MOST_CHAT_COMMANDS}>
        <input
          class={cx(fieldControl, "w-28 flex-none")}
          value={draft()}
          maxLength={MOST_CHAT_COMMAND_LETTERS}
          placeholder="!clipthis"
          aria-label={t("Add a command")}
          onInput={(event) => {
            const clean = event.currentTarget.value.replace(/\s/g, "");
            setDraft(clean);
            if (event.currentTarget.value !== clean) event.currentTarget.value = clean;
          }}
        />
        <Show when={draft().trim()}>
          <Button type="submit" variant="secondary">
            {t("Add")}
          </Button>
        </Show>
      </Show>
    </form>
  );
}

function ChannelPicture(props: { channel: TwitchChannel | null | undefined; class?: string }) {
  return (
    <Show when={props.channel?.picture} fallback={<SourceMark id="twitch" class={props.class ?? "size-8"} />}>
      {(picture) => <img src={picture()} alt="" class={cx("shrink-0 rounded-full", props.class ?? "size-8")} />}
    </Show>
  );
}

type Choice<T> = { value: T; name: string };

function ChoiceSelect<T extends string | number>(props: { label: string; value: T; choices: Choice<T>[]; onChange: (value: T) => void; class?: string }) {
  return (
    <Select<Choice<T>>
      class={cx("shrink-0", props.class ?? "w-40")}
      options={props.choices}
      value={props.choices.find((choice) => choice.value === props.value)}
      onChange={(choice) => choice && choice.value !== props.value && props.onChange(choice.value)}
      optionValue="value"
      optionTextValue="name"
      gutter={4}
      itemComponent={(itemProps) => <SelectItem item={itemProps.item}>{itemProps.item.rawValue.name}</SelectItem>}
    >
      <SelectTrigger aria-label={props.label} class="border border-(--border-input) focus-ring">
        <SelectValue<Choice<T>>>{(state) => state.selectedOption()?.name}</SelectValue>
      </SelectTrigger>
      <SelectPortal>
        <SelectContent />
      </SelectPortal>
    </Select>
  );
}

const seconds = (count: number) => (count < 60 ? t("{count, plural, one {# second} other {# seconds}}", { count }) : t("{count, plural, one {# minute} other {# minutes}}", { count: count / 60 }));

/** The bot's settings, as Settings → Twitch bot lays them out. */
function SettingRows(props: {
  settings: TwitchBotSettings;
  row: (title: string, description: string, control: JSX.Element) => JSX.Element;
  toggle: (title: string, description: string, checked: boolean, onChange: (checked: boolean) => void) => JSX.Element;
  selectClass?: string;
}) {
  return (
    <>
      {props.toggle(t("Clip from chat"), t("When off, the bot ignores chat. Your channel stays connected."), !props.settings.paused, (on) => void change({ paused: !on }))}
      <div class="flex flex-col gap-3">
        <div class="flex flex-col gap-1">
          <p class="text-xs leading-4 text-foreground">{t("Commands")}</p>
          <p class="text-xs leading-4 text-muted-foreground">{t("What chat types to make a clip.")}</p>
        </div>
        <CommandsEditor />
      </div>
      {props.row(
        t("Who can clip"),
        t("You always can."),
        <ChoiceSelect
          class={props.selectClass}
          label={t("Who can clip")}
          value={props.settings.who}
          choices={[
            { value: "everyone", name: t("Everyone") },
            { value: "members", name: t("Subscribers, VIPs and mods") },
            { value: "mods", name: t("Mods only") },
          ]}
          onChange={(who) => void change({ who })}
        />,
      )}
      {props.row(
        t("Time between clips"),
        t("So one moment isn't clipped twice."),
        <ChoiceSelect
          class={props.selectClass}
          label={t("Time between clips")}
          value={props.settings.cooldown}
          choices={([15, 30, 60, 120] as const).map((value) => ({ value, name: seconds(value) }))}
          onChange={(cooldown) => void change({ cooldown })}
        />,
      )}
      {props.row(
        t("Clip length"),
        t("Counted back from when the command was typed."),
        <ChoiceSelect
          class={props.selectClass}
          label={t("Clip length")}
          value={props.settings.clipSeconds}
          choices={([15, 30, 60] as const).map((value) => ({ value, name: seconds(value) }))}
          onChange={(clipSeconds) => void change({ clipSeconds })}
        />,
      )}
      {props.toggle(
        t("Reply in chat"),
        t("Answers in chat once the clip is made. Clips show up in Clip Studio either way."),
        props.settings.replies,
        (replies) => void change({ replies }),
      )}
      <Show when={props.settings.replies}>
        <ReplyEditor value={props.settings.reply} />
      </Show>
      <Show when={props.settings.replies && !twitchChannel()?.moderator && twitchChannel()?.bot}>
        {(bot) => (
          <p class="pb-2.5 text-xxs text-muted-foreground">
            {rich("Type <code>/mod {bot}</code> in your chat so the bot can still reply when many channels clip at once.", {
              bot: bot(),
              code: (text) => <code class="rounded bg-muted px-1 py-0.5 font-mono text-foreground">{text}</code>,
            })}
          </p>
        )}
      </Show>
    </>
  );
}

const LINK = "{link}";
const USER = "{user}";

/** The bot's message after a clip: written freely, `{link}` and `{user}` filled in, saved when the field is left. */
function ReplyEditor(props: { value: string }) {
  let field!: HTMLInputElement;
  const [text, setText] = createSignal(props.value);
  createEffect(on(() => props.value, (value) => setText(value), { defer: true }));
  // One line, and never a chat command: Twitch would run a message starting with / or a dot.
  const cleaned = () => text().replace(/\s+/g, " ").trim().replace(/^[/.]+\s*/, "");
  const save = () => {
    const next = cleaned() || DEFAULT_REPLY;
    setText(next);
    if (next !== props.value) void change({ reply: next });
  };
  const insert = (token: string) => {
    const at = field.selectionStart ?? text().length;
    const end = field.selectionEnd ?? at;
    const before = text().slice(0, at);
    const piece = `${before && !before.endsWith(" ") ? " " : ""}${token}`;
    const next = `${before}${piece}${text().slice(end)}`.slice(0, MOST_REPLY_LETTERS);
    setText(next);
    field.focus();
    field.setSelectionRange(at + piece.length, at + piece.length);
    save();
  };
  const preview = () =>
    (cleaned() || DEFAULT_REPLY)
      .replace(/\{link\}/gi, "clips.twitch.tv/…")
      .replace(/\{user\}/gi, "fan42");
  const tokenClass = "h-6 rounded-md bg-(--plane-layer-2) px-1.5 font-mono text-xxs text-foreground outline-none hover:bg-(--plane-layer-3) focus-ring";
  return (
    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-1">
        <p class="text-xs leading-4 text-foreground">{t("Message")}</p>
        <p class="text-xs leading-4 text-muted-foreground">{t("{link} is the clip's link, {user} who asked for it. Leave out {link} to post no link.", { link: LINK, user: USER })}</p>
      </div>
      <input
        ref={field}
        class={fieldControl}
        value={text()}
        maxLength={MOST_REPLY_LETTERS}
        aria-label={t("Message")}
        placeholder={DEFAULT_REPLY}
        spellcheck={false}
        onInput={(event) => setText(event.currentTarget.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") setText(props.value);
        }}
      />
      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" class={tokenClass} onMouseDown={(event) => event.preventDefault()} onClick={() => insert(LINK)}>
          {LINK}
        </button>
        <button type="button" class={tokenClass} onMouseDown={(event) => event.preventDefault()} onClick={() => insert(USER)}>
          {USER}
        </button>
        <Show when={props.value !== DEFAULT_REPLY}>
          <button type="button" class="ml-auto rounded-sm text-xxs text-muted-foreground outline-none hover:text-foreground focus-ring" onClick={() => void change({ reply: DEFAULT_REPLY })}>
            {t("Reset")}
          </button>
        </Show>
      </div>
      <p class="truncate text-xs leading-4 text-muted-foreground" title={preview()}>
        {t("Chat sees: {message}", { message: preview() })}
      </p>
    </div>
  );
}

/** A way to set the hotkey up: a title, numbered steps, and what to do first. */
function HotkeySetup(props: { title: string; steps: string[]; action?: JSX.Element; note?: string }) {
  return (
    <div class="flex flex-col gap-3">
      <div class="flex items-center gap-4">
        <p class="min-w-0 flex-1 text-xs leading-4 text-foreground">{props.title}</p>
        {props.action}
      </div>
      <ol class="flex flex-col gap-1.5">
        <For each={props.steps}>
          {(step, index) => (
            <li class="flex gap-2 text-xs leading-4 text-muted-foreground">
              <span class="w-3 shrink-0 tabular-nums">{index() + 1}.</span>
              <span class="min-w-0 flex-1">{step}</span>
            </li>
          )}
        </For>
      </ol>
      <Show when={props.note}>
        <p class="text-xxs text-muted-foreground">{props.note}</p>
      </Show>
    </div>
  );
}

/** The streamer's own clip key: a secret link that a Stream Deck, or OBS through its script, opens on a press. */
function HotkeyRows(props: { channel: TwitchChannel; toggle: (title: string, description: string, checked: boolean, onChange: (checked: boolean) => void) => JSX.Element }) {
  const [busy, setBusy] = createSignal(false);
  const name = () => t("Clip with plan.video");
  const turn = async (on: boolean, done?: string) => {
    setBusy(true);
    try {
      setTwitchChannel(await setTwitchHotkey(on));
      if (done) toast(done);
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast(t("Link copied"));
    } catch {
      toast.error(t("Couldn't copy the link. Select it and copy it yourself."));
    }
  };
  const download = (link: string) => {
    const script = obsHotkeyScript(link, {
      name: name(),
      about: t("Press your “{name}” key in OBS while you're live on Twitch, and plan.video clips that moment. Set the key in Settings → Hotkeys.", { name: name() }),
      field: t("Your hotkey link"),
      noBrowser: t("This OBS has no browser source, so the clip hotkey can't reach plan.video."),
    });
    void downloadObject(new Blob([script], { type: "text/plain" }), "plan-video-clip.lua");
  };
  return (
    <>
      {props.toggle(
        t("Clip with a key"),
        t("Press a key while you're live and plan.video clips that moment, at the clip length above. Works even with chat clipping off."),
        Boolean(props.channel.hotkey),
        (on) => void turn(on),
      )}
      <Show when={props.channel.hotkey}>
        {(link) => (
          <>
            <div class="flex flex-col gap-3">
              <div class="flex flex-col gap-1">
                <p class="text-xs leading-4 text-foreground">{t("Your hotkey link")}</p>
                <p class="text-xs leading-4 text-muted-foreground">{t("Anyone with this link can clip your stream, so keep it to yourself. Make a new one if it gets out.")}</p>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <input
                  class={cx(fieldControl, "min-w-0 basis-full font-mono sm:basis-0 sm:flex-1")}
                  value={link()}
                  readOnly
                  spellcheck={false}
                  aria-label={t("Your hotkey link")}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" variant="secondary" onClick={() => void copy(link())}>
                  {t("Copy")}
                </Button>
                <Button type="button" variant="ghost" class="text-muted-foreground" disabled={busy()} onClick={() => void turn(true, t("New link made. Put it in your hotkey again: the old one no longer works."))}>
                  {t("New link")}
                </Button>
              </div>
            </div>
            <HotkeySetup
              title={t("On your keyboard, with OBS")}
              action={
                <Button type="button" variant="secondary" class="shrink-0" onClick={() => download(link())}>
                  {t("Download script")}
                </Button>
              }
              steps={[t("Download the OBS script. Your link is already in it."), t("In OBS, open Tools → Scripts, press + and pick the file."), t("In OBS, open Settings → Hotkeys and give “{name}” a key.", { name: name() })]}
              note={t("OBS hears the key even while you're in a game. After making a new link, download the script again.")}
            />
            <HotkeySetup title={t("On a Stream Deck")} steps={[t("Add a Website action and paste your link into it."), t("Turn on “GET request in background”.")]} note={t("Streamer.bot, Touch Portal and any other app that can open a link work too.")} />
          </>
        )}
      </Show>
    </>
  );
}

const describe = (channel: TwitchChannel | null | undefined) =>
  channel
    ? t("When someone types {commands} in your chat while you're live, plan.video makes a Twitch clip of that moment.", { commands: channel.commands.join(", ") })
    : t("Clips the moment a command is typed and replies in chat with the link.");

const WEEK_MS = 7 * 86_400_000;

/** Stream Clipper's start page: a quiet button beside "Add your channel" that opens the bot's status and settings. */
export function LiveBotButton() {
  const navigate = useNavigate();
  const [clips] = createResource(
    () => twitchChannel()?.login,
    () => fetchLiveClips().catch(() => []),
  );
  const thisWeek = () => (clips() ?? []).filter((clip) => Date.now() - Date.parse(clip.createdAt ?? "") < WEEK_MS).length;
  const [open, setOpen] = createSignal(false);

  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <Popover placement="bottom" open={open()} onOpenChange={setOpen}>
        <PopoverTrigger as={Button} variant="ghost" class={cx("gap-1.5 pl-2 text-muted-foreground", open() && "bg-accent text-foreground")}>
          <Show when={twitchChannel()} fallback={<SourceMark id="twitch" class="size-4 rounded-[4px]" />}>
            {(channel) => <span class={cx("size-2 rounded-full", channel().settings.paused ? "bg-amber-500" : "bg-emerald-500")} />}
          </Show>
          {twitchChannel() ? (twitchChannel()?.settings.paused ? t("Live bot paused") : t("Live bot on")) : t("Clip live from Twitch chat")}
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            class={cx(
              "z-[10000] flex max-h-[min(640px,calc(var(--kb-popper-content-available-height)-8px))] max-w-[calc(100vw-32px)] flex-col gap-2 overflow-y-auto rounded-xl shadow-none!",
              twitchChannel() ? "w-[380px] p-3" : "w-80 p-4",
            )}
            onOpenAutoFocus={(event: Event) => event.preventDefault()}
          >
            <TwitchBotBlock alone />
            <Show when={twitchChannel()}>
              <div class="flex items-center gap-2 border-t border-(--plane-border-subtle) pt-2.5">
                <Show
                  when={thisWeek()}
                  fallback={
                    <p class="min-w-0 flex-1 text-xs text-muted-foreground">
                      <Show when={clips()}>{t("{count, plural, =0 {No clips from chat in the last 7 days} one {# clip from chat in the last 7 days} other {# clips from chat in the last 7 days}}", { count: 0 })}</Show>
                    </p>
                  }
                >
                  <button
                    type="button"
                    class="min-w-0 flex-1 rounded-sm text-left text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-ring"
                    onClick={() => {
                      setOpen(false);
                      navigate(`/dashboard?dashboard=clips&vod=${CHAT_ID}`);
                    }}
                  >
                    {t("{count, plural, =0 {No clips from chat in the last 7 days} one {# clip from chat in the last 7 days} other {# clips from chat in the last 7 days}}", { count: thisWeek() })}
                  </button>
                </Show>
                <Button
                  type="button"
                  variant="ghost"
                  class="-mr-1 text-muted-foreground"
                  onClick={() => {
                    setOpen(false);
                    navigate("/dashboard?dashboard=twitch-bot");
                  }}
                >
                  {t("Settings")}
                </Button>
              </div>
            </Show>
          </PopoverContent>
        </PopoverPortal>
      </Popover>
    </Show>
  );
}

/** Before Twitch is connected: what the bot does, and one button to connect. */
function ConnectIntro(props: { busy: boolean; onConnect: () => void }) {
  return (
    <div class="flex flex-col gap-4">
      <PopoverHeading
        title={t("Clip live from your Twitch chat")}
        text={t("While you're live, anyone in chat can type {command}. plan.video clips that moment on Twitch, and the clip shows up here.", { command: chatCommands()[0]?.text ?? "!clip" })}
      />
      <Button type="button" class="w-full" disabled={props.busy} onClick={props.onConnect}>
        {t("Connect Twitch")}
      </Button>
    </div>
  );
}

/** The connected channel and what the bot does, or a way to connect; its settings live in Settings → Twitch bot. */
export function TwitchBotBlock(props: { alone?: boolean }) {
  const { busy, connect } = useConnection();
  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <Show when={!props.alone || twitchChannel()} fallback={<ConnectIntro busy={busy()} onConnect={() => void connect()} />}>
        <div class={cx("flex flex-col gap-2", !props.alone && "border-t border-(--plane-border-subtle) pt-3")}>
          <Show when={!props.alone}>
            <p class="text-sm font-medium text-foreground">{t("Twitch bot")}</p>
          </Show>
          <div class="flex items-center gap-2.5">
            <ChannelPicture channel={twitchChannel()} />
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <p class="truncate text-xs font-medium text-foreground">{twitchChannel()?.name ?? t("Clip live on Twitch")}</p>
              <p class="text-xxs text-muted-foreground">{twitchChannel()?.settings.paused ? t("Paused. Chat commands won't make clips until you turn it back on in Settings.") : describe(twitchChannel())}</p>
            </div>
            <Show when={!twitchChannel()}>
              <Button type="button" variant="secondary" disabled={busy()} onClick={() => void connect()}>
                {t("Connect")}
              </Button>
            </Show>
          </div>
        </div>
      </Show>
    </Show>
  );
}

/** Settings → Twitch bot: the one place the bot is set up, paused or disconnected. */
export function TwitchBotSettingsView() {
  useTwitchLoginReturn();
  const { busy, connect, disconnect } = useConnection();
  const toggle = (title: string, description: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <Toggle checked={checked} onChange={onChange} class="flex items-center gap-4">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer pr-4 text-xs font-normal">
        <span class="block text-foreground">{title}</span>
        <span class="mt-1 block text-muted-foreground">{description}</span>
      </SwitchLabel>
      <SwitchInput aria-label={title} />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
  const row = (title: string, description: string, control: JSX.Element) => <DashboardInfoActionRow title={title} description={description} action={control} />;

  return (
    <DashboardScrollView>
      <Show
        when={twitchAvailable()}
        fallback={
          <DashboardSurfaceSection title={t("Twitch bot")}>
            <p class="text-xs text-muted-foreground">{t("Live clipping isn't set up on this server.")}</p>
          </DashboardSurfaceSection>
        }
      >
        <DashboardSurfaceSection title={t("Twitch bot")}>
          <DashboardDividedStack>
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div class="flex min-w-0 flex-1 items-center gap-3">
                <ChannelPicture channel={twitchChannel()} class="size-10 rounded-[10px]" />
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <p class="truncate text-sm font-medium leading-5 text-foreground">{twitchChannel()?.name ?? t("Clip live on Twitch")}</p>
                  <p class="text-xs leading-4 text-muted-foreground">{describe(twitchChannel())}</p>
                </div>
              </div>
              <Show
                when={twitchChannel()}
                fallback={
                  <Button type="button" variant="secondary" class="shrink-0" disabled={busy() || twitchChannel() === undefined} onClick={() => void connect()}>
                    {t("Connect")}
                  </Button>
                }
              >
                <Button type="button" variant="ghost" class="shrink-0 text-muted-foreground" disabled={busy()} onClick={() => void disconnect()}>
                  {t("Disconnect")}
                </Button>
              </Show>
            </div>
            <Show when={twitchChannel()?.settings}>{(settings) => <SettingRows settings={settings()} row={row} toggle={toggle} selectClass="w-44" />}</Show>
          </DashboardDividedStack>
        </DashboardSurfaceSection>
        <Show when={twitchChannel()}>
          {(channel) => (
            <DashboardSurfaceSection title={t("Clip hotkey")}>
              <DashboardDividedStack>
                <HotkeyRows channel={channel()} toggle={toggle} />
              </DashboardDividedStack>
            </DashboardSurfaceSection>
          )}
        </Show>
      </Show>
    </DashboardScrollView>
  );
}
