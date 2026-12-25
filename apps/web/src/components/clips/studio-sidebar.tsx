/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, on } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { DashboardSidebarItem, DashboardSidebarSection, dashboardNavItemClass } from "@/components/dashboard/sidebar";
import { useAuth } from "@/context/auth";
import { CHAT_ID, isChat } from "@/lib/clip-chat";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { MOST_CHANNELS, loadStreamChannels, streamChannels, type StreamChannel } from "@/lib/stream-channels";
import { twitchAvailable } from "@/lib/twitch-live";

import { AddChannel, ChannelPicture, removeChannel } from "./channels";
import { readyStream } from "./scan-ready";
import { SourceGlyph } from "./source-mark";
import { SOURCE_NAMES } from "./sources";
import { ALL_STREAMS, listedStreams, readSavedStreams, savedStreams } from "./studio";

export function ClipStudioLists(props: {
  /** The list on screen, or undefined on Projects. */
  list: string | undefined;
  onProjects: boolean;
  projects: number;
  onOpenProjects(): void;
  onOpenList(list: string): void;
}) {
  const auth = useAuth();
  const user = () => auth.user()?.id;
  createEffect(() => loadStreamChannels(user()));
  // Clip Studio's own pages keep the count while they're open; a scan can finish away from them.
  createEffect(on([user, () => props.list === undefined, readyStream], ([id, away]) => away && void readSavedStreams(id)));
  const streams = () => listedStreams(user()).length;
  const chat = () => savedStreams(user()).find((stream) => isChat(stream.video.id))?.clips ?? [];
  const fresh = () => chat().filter((clip) => clip.fresh).length;

  return (
    <>
      <DashboardSidebarSection>
        <DashboardSidebarItem icon="stream" label={t("Streams")} active={props.list === ALL_STREAMS} count={streams()} onClick={() => props.onOpenList(ALL_STREAMS)} />
        <DashboardSidebarItem icon="project" label={t("Projects")} active={props.onProjects} count={props.projects} onClick={props.onOpenProjects} />
        <Show when={!inGuestMode() && (twitchAvailable() || chat().length)}>
          <DashboardSidebarItem icon="community" label={t("From chat")} active={props.list === CHAT_ID} badge={fresh() ? String(fresh()) : undefined} count={chat().length} onClick={() => props.onOpenList(CHAT_ID)} />
        </Show>
      </DashboardSidebarSection>
      <Show when={!inGuestMode()}>
        <DashboardSidebarSection
          title={t("Channels")}
          action={
            <Show when={streamChannels().length && streamChannels().length < MOST_CHANNELS}>
              <AddChannel onAdded={props.onOpenList} look="plus" />
            </Show>
          }
        >
          <Show when={streamChannels().length} fallback={<AddChannel onAdded={props.onOpenList} look="row" />}>
            <For each={streamChannels()}>{(channel) => <ChannelRow channel={channel} active={props.list === channel.id} onOpen={() => props.onOpenList(channel.id)} />}</For>
          </Show>
        </DashboardSidebarSection>
      </Show>
    </>
  );
}

function ChannelRow(props: { channel: StreamChannel; active: boolean; onOpen(): void }) {
  const remove = () => t("Remove {name}", { name: props.channel.name });
  return (
    <div class="group/channel relative">
      <button type="button" aria-current={props.active ? "page" : undefined} title={`${props.channel.name} · ${SOURCE_NAMES[props.channel.source]}`} class={dashboardNavItemClass(props.active)} onClick={props.onOpen}>
        <span class="flex min-w-0 items-center gap-2 py-px">
          <span class="-mx-0.5 flex shrink-0">
            <ChannelPicture channel={props.channel} />
          </span>
          <span class="min-w-0 truncate text-sm leading-5 font-medium">{props.channel.name}</span>
        </span>
        <SourceGlyph id={props.channel.source} class="size-3 shrink-0 pointer-fine:group-hover/channel:invisible" />
      </button>
      <button
        type="button"
        aria-label={remove()}
        title={remove()}
        class="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded-md text-(--plane-text-tertiary) opacity-0 outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-visible:opacity-100 focus-ring pointer-fine:group-hover/channel:opacity-100 pointer-coarse:hidden"
        onClick={() => removeChannel(props.channel)}
      >
        <PlaneIcon name="close" class="size-3.5" />
      </button>
    </div>
  );
}
