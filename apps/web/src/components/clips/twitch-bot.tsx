/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import { Show, createEffect, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { DashboardDividedStack, DashboardInfoActionRow, DashboardSurfaceSection } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectPortal, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchLabel, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { chatCommands, loadClipWords } from "@/lib/clip-words";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { ClipsRefused } from "@/lib/stream-clips";
import {
  disconnectTwitch,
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

function ChannelPicture(props: { channel: TwitchChannel | null | undefined }) {
  return (
    <Show when={props.channel?.picture} fallback={<SourceMark id="twitch" class="size-8" />}>
      {(picture) => <img src={picture()} alt="" class="size-8 shrink-0 rounded-full" />}
    </Show>
  );
}

/** Stream Clipper's row: connect the channel, or once it is, a way to its settings. */
export function TwitchBot() {
  const { busy, connect } = useConnection();
  const navigate = useNavigate();

  return (
    <Show when={twitchAvailable() && twitchChannel() !== undefined}>
      <div class="flex items-center gap-2.5 rounded-lg border border-(--plane-border-subtle) p-2.5">
        <ChannelPicture channel={twitchChannel()} />
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <Show
            when={twitchChannel()}
            fallback={
              <>
                <p class="text-xs font-medium text-foreground">{t("Clip live on Twitch")}</p>
                <p class="text-xxs text-muted-foreground">{t("Clips the moment a command is typed and replies in chat with the link.")}</p>
              </>
            }
          >
            {(channel) => (
              <>
                <p class="truncate text-xs font-medium text-foreground">{channel().name}</p>
                <p class="text-xxs text-muted-foreground">{channel().settings.paused ? t("Paused") : t("plan.video clips it live and replies in chat.")}</p>
              </>
            )}
          </Show>
        </div>
        <Show
          when={twitchChannel()}
          fallback={
            <Button type="button" variant="secondary" disabled={busy()} onClick={() => void connect()}>
              {t("Connect")}
            </Button>
          }
        >
          <Button type="button" variant="ghost" onClick={() => navigate("/dashboard?dashboard=settings")}>
            {t("Bot settings")}
          </Button>
        </Show>
      </div>
    </Show>
  );
}

type Choice<T> = { value: T; name: string };

function ChoiceSelect<T extends string | number>(props: { label: string; value: T; choices: Choice<T>[]; onChange: (value: T) => void }) {
  return (
    <Select<Choice<T>>
      class="w-52 shrink-0"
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

function SwitchRow(props: { title: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Toggle checked={props.checked} onChange={props.onChange} class="flex items-center gap-4">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer pr-4 text-xs font-normal">
        <span class="block text-foreground">{props.title}</span>
        <span class="mt-1 block text-muted-foreground">{props.description}</span>
      </SwitchLabel>
      <SwitchInput aria-label={props.title} />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
}

const seconds = (count: number) => (count < 60 ? t("{count, plural, one {# second} other {# seconds}}", { count }) : t("{count, plural, one {# minute} other {# minutes}}", { count: count / 60 }));

/** Settings → Twitch bot: the connected channel and how the bot behaves in its chat. */
export function TwitchBotSection() {
  useTwitchLoginReturn();
  const { busy, connect, disconnect } = useConnection();

  const change = async (changes: Partial<TwitchBotSettings>) => {
    const before = twitchChannel();
    if (!before) return;
    setTwitchChannel({ ...before, settings: { ...before.settings, ...changes } });
    try {
      setTwitchChannel(await saveTwitchSettings(changes));
    } catch (error) {
      setTwitchChannel(before);
      toast.error(error instanceof ClipsRefused ? error.message : t("That setting wasn't saved. Try again."));
    }
  };

  const row = (title: string, description: string, action: JSX.Element) => <DashboardInfoActionRow title={title} description={description} action={action} />;

  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <DashboardSurfaceSection title={t("Twitch bot")}>
        <DashboardDividedStack>
          <DashboardInfoActionRow
            title={twitchChannel()?.name ?? t("Clip live on Twitch")}
            leading={<ChannelPicture channel={twitchChannel()} />}
            description={
              twitchChannel()
                ? t("When chat types {commands} while you're live, plan.video clips it. Change the commands under Clip words in Stream Clipper.", {
                    commands: (twitchChannel()?.commands ?? []).join(", "),
                  })
                : t("Clips the moment a command is typed and replies in chat with the link.")
            }
            action={
              <Show
                when={twitchChannel()}
                fallback={
                  <Button type="button" variant="secondary" disabled={busy()} onClick={() => void connect()}>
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
          <Show when={twitchChannel()?.settings}>
            {(settings) => (
              <>
                <SwitchRow
                  title={t("Pause the bot")}
                  description={t("Chat commands do nothing until you turn this off. Your channel stays connected.")}
                  checked={settings().paused}
                  onChange={(paused) => void change({ paused })}
                />
                {row(
                  t("Who can clip"),
                  t("You can always clip in your own chat."),
                  <ChoiceSelect
                    label={t("Who can clip")}
                    value={settings().who}
                    choices={[
                      { value: "everyone", name: t("Everyone") },
                      { value: "members", name: t("Subscribers, VIPs and mods") },
                      { value: "mods", name: t("Mods only") },
                    ]}
                    onChange={(who) => void change({ who })}
                  />,
                )}
                {row(
                  t("Time between clips"),
                  t("Asking again within this time doesn't make another clip."),
                  <ChoiceSelect
                    label={t("Time between clips")}
                    value={settings().cooldown}
                    choices={([15, 30, 60, 120] as const).map((value) => ({ value, name: seconds(value) }))}
                    onChange={(cooldown) => void change({ cooldown })}
                  />,
                )}
                {row(
                  t("Clip length"),
                  t("How far back each clip reaches."),
                  <ChoiceSelect
                    label={t("Clip length")}
                    value={settings().clipSeconds}
                    choices={([15, 30, 60] as const).map((value) => ({ value, name: seconds(value) }))}
                    onChange={(clipSeconds) => void change({ clipSeconds })}
                  />,
                )}
                <SwitchRow
                  title={t("Reply in chat")}
                  description={t("The bot answers with the clip's link. Off, clips are still made and show up in Stream Clipper.")}
                  checked={settings().replies}
                  onChange={(replies) => void change({ replies })}
                />
              </>
            )}
          </Show>
        </DashboardDividedStack>
      </DashboardSurfaceSection>
    </Show>
  );
}
