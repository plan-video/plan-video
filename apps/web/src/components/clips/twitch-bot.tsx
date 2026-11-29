/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, createSignal } from "solid-js";
import { toast } from "somoto";

import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { ClipsRefused } from "@/lib/stream-clips";
import { disconnectTwitch, setTwitchChannel, startTwitchLogin, twitchAvailable, twitchChannel } from "@/lib/twitch-live";

import { SourceMark } from "./source-mark";

/** Connects the streamer's Twitch channel, so chat commands are clipped live and answered in chat. */
export function TwitchBot() {
  const [busy, setBusy] = createSignal(false);
  const failed = (error: unknown) => toast.error(error instanceof ClipsRefused ? error.message : t("Twitch isn't available right now."));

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

  return (
    <Show when={twitchAvailable() && twitchChannel() !== undefined}>
      <div class="flex items-center gap-2.5 rounded-lg border border-(--plane-border-subtle) p-2.5">
        <Show when={twitchChannel()} fallback={<SourceMark id="twitch" class="size-8" />}>
          {(channel) => (
            <Show when={channel().picture} fallback={<SourceMark id="twitch" class="size-8" />}>
              {(picture) => <img src={picture()} alt="" class="size-8 shrink-0 rounded-full" />}
            </Show>
          )}
        </Show>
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
                <p class="text-xxs text-muted-foreground">{t("plan.video clips it live and replies in chat.")}</p>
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
          <Button type="button" variant="ghost" disabled={busy()} onClick={() => void disconnect()}>
            {t("Disconnect")}
          </Button>
        </Show>
      </div>
    </Show>
  );
}
