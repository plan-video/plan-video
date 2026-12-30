/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import CloudOffIcon from "lucide-solid/icons/cloud-off";

import { StreamerField } from "@/components/clips/streamer-field";
import { Segmented } from "@/components/publish/controls";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { addTwitchEmote } from "@/engine/twitch-emote";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { STICKER_NETWORKS } from "@/lib/social-stickers";
import { EMOTE_SOURCES, emoteChannel, emoteCrossOrigin, emoteUrl, loadEmoteChannel, pickEmoteChannel, twitchEmotes, type EmoteSource, type TwitchEmote } from "@/lib/twitch-emotes";

import { MovingTile } from "./klipy-tiles";
import { NearEnd } from "./near-end";

const TWITCH = STICKER_NETWORKS.find((network) => network.id === "twitch")!;

export const TwitchIcon = (props: { class?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" class={props.class} aria-hidden="true">
    <path d={TWITCH.path} />
  </svg>
);

// Kept while another tab is open.
const [source, setSource] = createSignal<EmoteSource>("twitch");

/** The emotes of the channel this workspace shows, read once `wanted` says they're needed. */
export function useTwitchEmotes(wanted: () => boolean) {
  const auth = useAuth();
  createEffect(() => void loadEmoteChannel(auth.user()?.id));
  const [found, { refetch }] = createResource(() => (wanted() && !inGuestMode() ? emoteChannel() : null), twitchEmotes);
  // Never `found()`: called while it loads, it blanks the whole editor, whose nearest Suspense is around it.
  const read = () => (emoteChannel() && found.state === "ready" ? found.latest : undefined);
  return {
    channel: () => read()?.channel ?? null,
    emotes: () => read()?.emotes ?? [],
    away: () => read()?.away ?? [],
    ready: () => found.state === "ready",
    loading: () => found.loading,
    failed: () => found.state === "errored",
    retry: () => void refetch(),
  };
}

export type TwitchEmotes = ReturnType<typeof useTwitchEmotes>;

/** Whose emotes, then the ones on Twitch, 7TV or BTTV, or all that match `search`. */
export function EmoteShelf(props: { from: TwitchEmotes; search: string }) {
  const sources = createMemo(() => EMOTE_SOURCES.filter(({ id }) => props.from.away().includes(id) || props.from.emotes().some((emote) => emote.from === id)));
  const open = () => sources().find(({ id }) => id === source())?.id ?? sources()[0]?.id;
  const words = () => props.search.trim().toLowerCase();
  const shown = createMemo(() => props.from.emotes().filter((emote) => (words() ? emote.name.toLowerCase().includes(words()) : emote.from === open())));
  return (
    <Show
      when={!inGuestMode()}
      fallback={
        <MediaNotice icon={TwitchIcon} title={t("With a free account, you can add your channel’s Twitch emotes to your video.")}>
          <Button class="px-3" onClick={() => askForAccount({ reason: "clips" })}>{t("Create a free account")}</Button>
        </MediaNotice>
      }
    >
      <div class="flex flex-col gap-2.5">
        <div class="flex">
          <StreamerField login={emoteChannel()} name={props.from.channel()?.name} picture={props.from.channel()?.picture} label={t("Your Twitch channel")} onPick={pickEmoteChannel} />
        </div>
        <Switch>
          <Match when={!emoteChannel()}>
            <MediaNotice icon={TwitchIcon} title={t("Type your channel’s name to see its emotes here.")} />
          </Match>
          <Match when={props.from.failed()}>
            <NotLoaded onRetry={props.from.retry} />
          </Match>
          <Match when={props.from.loading()}>
            <div class={GRID} aria-busy="true">
              <For each={Array.from({ length: 12 })}>{() => <span class="aspect-square rounded-md bg-accent" />}</For>
            </div>
          </Match>
          <Match when={props.from.ready() && !props.from.channel()}>
            <MediaNotice icon={TwitchIcon} title={t("Twitch has no channel with that name.")} />
          </Match>
          <Match when={props.from.ready() && !sources().length}>
            <MediaNotice icon={TwitchIcon} title={t("{name} has no emotes yet.", { name: props.from.channel()!.name })} />
          </Match>
          <Match when={sources().length}>
            <Show when={sources().length > 1 && !words()}>
              <Segmented options={sources()} value={open() ?? null} label={t("Emotes")} onChange={setSource} />
            </Show>
            <Show
              when={shown().length}
              fallback={
                <Show when={!words()} fallback={<p class="py-8 text-center text-muted-foreground">{t("Nothing matches that.")}</p>}>
                  <NotLoaded onRetry={props.from.retry} />
                </Show>
              }
            >
              <EmoteTiles emotes={shown()} />
            </Show>
          </Match>
        </Switch>
      </div>
    </Show>
  );
}

const NotLoaded = (props: { onRetry(): void }) => (
  <MediaNotice alert icon={CloudOffIcon} title={t("These couldn't be loaded.")}>
    <Button variant="secondary" class="px-3" onClick={props.onRetry}>{t("Try again")}</Button>
  </MediaNotice>
);

/** Tiles made at a time: a channel can have a thousand on 7TV. */
const TILES_STEP = 48;

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5";

/** A click puts one at the playhead. */
export function EmoteTiles(props: { emotes: TwitchEmote[] }) {
  const world = useWorld();
  const add = async (emote: TwitchEmote) => {
    try {
      if (!(await addTwitchEmote(world, emote))) toast(t("Open a project first."));
    } catch (error) {
      toast.error(t("Couldn't add {name}", { name: emote.name }), { description: (error as Error).message });
    }
  };
  const tiles = createMemo(() =>
    props.emotes.map((emote) => ({ emote, item: { kind: "stickers" as const, title: emote.name, width: 1, height: 1, still: emoteUrl(emote), crossOrigin: emoteCrossOrigin(emote), ...(emote.moving ? { moving: emoteUrl(emote, true) } : {}) } })),
  );
  const count = createMemo(() => {
    tiles();
    return createSignal(TILES_STEP);
  });
  const made = () => count()[0]();
  return (
    <>
      <div class={GRID}>
        <For each={tiles().slice(0, made())}>{({ emote, item }) => <MovingTile item={item} onAdd={() => add(emote)} />}</For>
      </div>
      <Show when={made() < tiles().length && made()} keyed>
        {(now) => <NearEnd onReach={() => count()[1](now + TILES_STEP)} />}
      </Show>
    </>
  );
}
