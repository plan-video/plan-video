/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Show, createEffect, createResource, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { DashboardDividedStack, DashboardInfoActionRow, DashboardScrollView, DashboardSurfaceSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { chatCommands, loadClipWords } from "@/lib/clip-words";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { ClipsRefused } from "@/lib/stream-clips";
import {
  disconnectTwitch,
  fetchLiveClips,
  finishTwitchLogin,
  loadTwitch,
  saveTwitchSettings,
  setTwitchChannel,
  startTwitchLogin,
  twitchAvailable,
  twitchChannel,
  type TwitchBotSettings,
  type TwitchChannel,
} from "@/lib/twitch-live";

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
            toast(t("Twitch connected. Type {command} in your chat while you're live to try it.", { command: channel.commands[0] ?? "!clip" }));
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

function ChannelPicture(props: { channel: TwitchChannel | null | undefined }) {
  return (
    <Show when={props.channel?.picture} fallback={<SourceMark id="twitch" class="size-8" />}>
      {(picture) => <img src={picture()} alt="" class="size-8 shrink-0 rounded-full" />}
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

/** The bot's settings, each as `row` lays it out: a popover's compact one or Settings' own. */
function SettingRows(props: {
  settings: TwitchBotSettings;
  row: (title: string, description: string, control: JSX.Element) => JSX.Element;
  toggle: (title: string, description: string, checked: boolean, onChange: (checked: boolean) => void) => JSX.Element;
  selectClass?: string;
}) {
  return (
    <>
      {props.toggle(t("Pause the bot"), t("Chat commands do nothing until you turn this off. Your channel stays connected."), props.settings.paused, (paused) => void change({ paused }))}
      {props.row(
        t("Who can clip"),
        t("You can always clip in your own chat."),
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
        t("Asking again within this time doesn't make another clip."),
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
        t("How far back each clip reaches."),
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
        t("The bot answers with the clip's link. Off, clips are still made and show up in Stream Clipper."),
        props.settings.replies,
        (replies) => void change({ replies }),
      )}
    </>
  );
}

const describe = (channel: TwitchChannel | null | undefined) =>
  channel
    ? t("When chat types {commands} while you're live, plan.video clips it on Twitch and replies with the link.", { commands: channel.commands.join(", ") })
    : t("Clips the moment a command is typed and replies in chat with the link.");

const WEEK_MS = 7 * 86_400_000;

/** Stream Clipper's start page: the live bot at a glance, to connect it, pause it or open its settings. */
export function LiveBotCard() {
  const { busy, connect } = useConnection();
  const navigate = useNavigate();
  const [clips] = createResource(
    () => twitchChannel()?.login,
    () => fetchLiveClips().catch(() => []),
  );
  const thisWeek = () => (clips() ?? []).filter((clip) => Date.now() - Date.parse(clip.createdAt ?? "") < WEEK_MS).length;

  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <div class="mt-5 flex w-full max-w-[600px] items-start gap-3.5 rounded-xl border border-(--plane-border-subtle) bg-(--plane-surface-1) p-4 max-sm:flex-col">
        <Show when={twitchChannel()} fallback={<SourceMark id="twitch" class="size-10 rounded-lg" />}>
          {(channel) => (
            <Show when={channel().picture} fallback={<SourceMark id="twitch" class="size-10 rounded-lg" />}>
              {(picture) => <img src={picture()} alt="" class="size-10 shrink-0 rounded-full" />}
            </Show>
          )}
        </Show>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <Show
            when={twitchChannel()}
            fallback={
              <>
                <p class="text-sm font-medium text-foreground">{t("Clip live from your Twitch chat")}</p>
                <p class="text-xs text-muted-foreground">{t("While you stream, anyone can type {command}. The plan.video bot clips that moment on Twitch, replies with the link, and the clip shows up here.", { command: chatCommands()[0]?.text ?? "!clip" })}</p>
              </>
            }
          >
            {(channel) => (
              <>
                <div class="flex min-w-0 items-center gap-2">
                  <p class="truncate text-sm font-medium text-foreground">{t("Live bot · {channel}", { channel: channel().name })}</p>
                  <span class="flex shrink-0 items-center gap-1.5 rounded-full bg-(--plane-layer-2) px-2 py-0.5 text-xxs text-muted-foreground">
                    <span class={cx("size-1.5 rounded-full", channel().settings.paused ? "bg-amber-500" : "bg-emerald-500")} />
                    {channel().settings.paused ? t("Paused") : t("On")}
                  </span>
                </div>
                <p class="text-xs text-muted-foreground">{describe(channel())}</p>
                <Show when={clips()}>
                  <p class="text-xs text-foreground">{t("{count, plural, =0 {No clips from chat in the last 7 days} one {# clip from chat in the last 7 days} other {# clips from chat in the last 7 days}}", { count: thisWeek() })}</p>
                </Show>
              </>
            )}
          </Show>
        </div>
        <div class="flex shrink-0 items-center gap-1.5 self-center max-sm:self-start">
          <Show
            when={twitchChannel()}
            fallback={
              <Button type="button" disabled={busy()} onClick={() => void connect()}>
                {t("Connect Twitch")}
              </Button>
            }
          >
            {(channel) => (
              <>
                <Button type="button" variant="secondary" onClick={() => void change({ paused: !channel().settings.paused })}>
                  {channel().settings.paused ? t("Resume") : t("Pause")}
                </Button>
                <Button type="button" variant="secondary" onClick={() => navigate("/dashboard?dashboard=twitch-bot")}>
                  {t("Settings")}
                </Button>
              </>
            )}
          </Show>
        </div>
      </div>
    </Show>
  );
}

/** The Twitch bot inside Stream Clipper's Chat popover: connect the channel, then its settings. */
export function TwitchBotBlock() {
  const { busy, connect, disconnect } = useConnection();
  const toggle = (title: string, description: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <Toggle checked={checked} onChange={onChange} class="flex items-center gap-3 py-2.5">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-xs font-normal">
        <span class="block text-foreground">{title}</span>
        <span class="mt-0.5 block text-xxs text-muted-foreground">{description}</span>
      </SwitchLabel>
      <SwitchInput aria-label={title} />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
  const row = (title: string, description: string, control: JSX.Element) => (
    <div class="flex items-center gap-3 py-2.5">
      <div class="min-w-0 flex-1">
        <p class="text-xs text-foreground">{title}</p>
        <p class="mt-0.5 text-xxs text-muted-foreground">{description}</p>
      </div>
      {control}
    </div>
  );

  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <div class="flex flex-col gap-2 border-t border-(--plane-border-subtle) pt-3">
        <p class="text-sm font-medium text-foreground">{t("Twitch bot")}</p>
        <div class="flex items-center gap-2.5">
          <ChannelPicture channel={twitchChannel()} />
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <p class="truncate text-xs font-medium text-foreground">{twitchChannel()?.name ?? t("Clip live on Twitch")}</p>
            <p class="text-xxs text-muted-foreground">{describe(twitchChannel())}</p>
          </div>
          <Show
            when={twitchChannel()}
            fallback={
              <Button type="button" variant="secondary" disabled={busy()} onClick={() => void connect()}>
                {t("Connect")}
              </Button>
            }
          >
            <Button type="button" variant="ghost" disabled={busy()} onClick={() => void disconnect()}>
              {t("Disconnect")}
            </Button>
          </Show>
        </div>
        <Show when={twitchChannel()?.settings}>
          {(settings) => (
            <div class="flex flex-col divide-y divide-(--plane-border-subtle) border-t border-(--plane-border-subtle)">
              <SettingRows settings={settings()} row={row} toggle={toggle} />
            </div>
          )}
        </Show>
      </div>
    </Show>
  );
}

/** Settings → Twitch bot: the same channel and settings as Stream Clipper's Chat popover. */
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
            <DashboardInfoActionRow
              title={twitchChannel()?.name ?? t("Clip live on Twitch")}
              leading={<ChannelPicture channel={twitchChannel()} />}
              description={
                <>
                  {describe(twitchChannel())} {twitchChannel() ? t("Change the commands under Chat in Stream Clipper.") : ""}
                </>
              }
              action={
                <Show
                  when={twitchChannel()}
                  fallback={
                    <Button type="button" variant="secondary" disabled={busy() || twitchChannel() === undefined} onClick={() => void connect()}>
                      {t("Connect")}
                    </Button>
                  }
                >
                  <Button type="button" variant="secondary" disabled={busy()} onClick={() => void disconnect()}>
                    {t("Disconnect")}
                  </Button>
                </Show>
              }
            />
            <Show when={twitchChannel()?.settings}>{(settings) => <SettingRows settings={settings()} row={row} toggle={toggle} selectClass="w-52" />}</Show>
          </DashboardDividedStack>
        </DashboardSurfaceSection>
      </Show>
    </DashboardScrollView>
  );
}
