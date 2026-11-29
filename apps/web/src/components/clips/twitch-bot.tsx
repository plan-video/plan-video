/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createEffect, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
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

type Choice<T> = { value: T; name: string };

function ChoiceSelect<T extends string | number>(props: { label: string; value: T; choices: Choice<T>[]; onChange: (value: T) => void }) {
  return (
    <Select<Choice<T>>
      class="w-40 shrink-0"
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

function Row(props: { title: string; description: string; children: JSX.Element }) {
  return (
    <div class="flex items-center gap-3 py-2.5">
      <div class="min-w-0 flex-1">
        <p class="text-xs text-foreground">{props.title}</p>
        <p class="mt-0.5 text-xxs text-muted-foreground">{props.description}</p>
      </div>
      {props.children}
    </div>
  );
}

function SwitchRow(props: { title: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Toggle checked={props.checked} onChange={props.onChange} class="flex items-center gap-3 py-2.5">
      <SwitchLabel class="min-w-0 flex-1 cursor-pointer text-xs font-normal">
        <span class="block text-foreground">{props.title}</span>
        <span class="mt-0.5 block text-xxs text-muted-foreground">{props.description}</span>
      </SwitchLabel>
      <SwitchInput aria-label={props.title} />
      <SwitchControl variant="compact">
        <SwitchThumb variant="compact" />
      </SwitchControl>
    </Toggle>
  );
}

const seconds = (count: number) => (count < 60 ? t("{count, plural, one {# second} other {# seconds}}", { count }) : t("{count, plural, one {# minute} other {# minutes}}", { count: count / 60 }));

/** Stream Clipper's "Twitch bot" button: connect the channel, and how the bot behaves in its chat. */
export function TwitchBotPanel() {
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

  return (
    <Show when={!inGuestMode() && twitchAvailable() && twitchChannel() !== undefined}>
      <Popover placement="bottom-end">
        <PopoverTrigger as={Button} type="button" variant="ghost" class="gap-1.5 px-2.5">
          <SourceMark id="twitch" class="size-4 rounded-[4px]" />
          {t("Twitch bot")}
          <Show when={twitchChannel()?.settings.paused}>
            <span class="text-muted-foreground">· {t("Paused")}</span>
          </Show>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent class="z-[10000] flex w-[380px] max-w-[calc(100vw-32px)] flex-col rounded-xl p-0">
            <div class="flex items-center gap-2.5 p-3">
              <ChannelPicture channel={twitchChannel()} />
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <p class="truncate text-sm font-medium text-foreground">{twitchChannel()?.name ?? t("Clip live on Twitch")}</p>
                <p class="text-xxs text-muted-foreground">
                  {twitchChannel()
                    ? t("When chat types {commands} while you're live, plan.video clips it. Change the commands under Clip words.", {
                        commands: (twitchChannel()?.commands ?? []).join(", "),
                      })
                    : t("Clips the moment a command is typed and replies in chat with the link.")}
                </p>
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
                <div class="flex flex-col divide-y divide-(--plane-border-subtle) border-t border-(--plane-border-subtle) px-3">
                  <SwitchRow
                    title={t("Pause the bot")}
                    description={t("Chat commands do nothing until you turn this off. Your channel stays connected.")}
                    checked={settings().paused}
                    onChange={(paused) => void change({ paused })}
                  />
                  <Row title={t("Who can clip")} description={t("You can always clip in your own chat.")}>
                    <ChoiceSelect
                      label={t("Who can clip")}
                      value={settings().who}
                      choices={[
                        { value: "everyone", name: t("Everyone") },
                        { value: "members", name: t("Subscribers, VIPs and mods") },
                        { value: "mods", name: t("Mods only") },
                      ]}
                      onChange={(who) => void change({ who })}
                    />
                  </Row>
                  <Row title={t("Time between clips")} description={t("Asking again within this time doesn't make another clip.")}>
                    <ChoiceSelect
                      label={t("Time between clips")}
                      value={settings().cooldown}
                      choices={([15, 30, 60, 120] as const).map((value) => ({ value, name: seconds(value) }))}
                      onChange={(cooldown) => void change({ cooldown })}
                    />
                  </Row>
                  <Row title={t("Clip length")} description={t("How far back each clip reaches.")}>
                    <ChoiceSelect
                      label={t("Clip length")}
                      value={settings().clipSeconds}
                      choices={([15, 30, 60] as const).map((value) => ({ value, name: seconds(value) }))}
                      onChange={(clipSeconds) => void change({ clipSeconds })}
                    />
                  </Row>
                  <SwitchRow
                    title={t("Reply in chat")}
                    description={t("The bot answers with the clip's link. Off, clips are still made and show up in Stream Clipper.")}
                    checked={settings().replies}
                    onChange={(replies) => void change({ replies })}
                  />
                </div>
              )}
            </Show>
          </PopoverContent>
        </PopoverPortal>
      </Popover>
    </Show>
  );
}
