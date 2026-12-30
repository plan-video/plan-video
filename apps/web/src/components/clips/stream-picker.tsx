/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Adding a stream beside the ones already there: a streamer's past streams as pictures to press, from one field
// that takes a name, a channel's link or a stream's own.

import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { agoOf, daysAgo } from "@/components/vods/vod-shared";
import { clock, inMore, isUntouched, type ClipStream } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { channelOfStream, loadStreamChannels, refreshStreamChannel, streamChannelId, streamChannels, type StreamChannel } from "@/lib/stream-channels";
import { ClipsRefused, fetchChannel, quietTitle, type ChannelStream, type StreamSource } from "@/lib/stream-clips";

import { queuedScans, type Scan } from "./background-scan";
import { ChannelPicture, StreamThumb, keepListing, listingOf } from "./channels";
import { PLATFORMS, SourceGlyph } from "./source-mark";
import { SOURCE_NAMES, linkSource, sourceUrl } from "./sources";
import { StreamerInput, StreamerList, createStreamerSuggestions } from "./streamer-suggest";
import { UploadClipsButton } from "./upload-clips";

type Channel = Omit<StreamChannel, "createdAt">;
const MOST_RECENT = 6;

/** Kept until the page is reloaded, so coming back to add another stream finds the same streamer. */
const [picked, setPicked] = createSignal<string>();
const [searched, setSearched] = createSignal<Channel | null>(null);
/** Pictures of channels that aren't saved, once their streams have been read. */
const [pictures, setPictures] = createSignal<Record<string, string | null>>({});

export function StreamPicker(props: {
  /** The page's bar, on top of the panel. */
  head?: () => JSX.Element;
  userId: string | undefined;
  /** The person's found broadcasts, newest first. */
  streams: ClipStream[];
  /** The one they came from: its channel's streams show first. */
  from: ClipStream | undefined;
  running: Scan | null;
  uploading: boolean;
  /** Whether the text is one stream's link, rather than a channel. */
  isStream(text: string): boolean;
  onFind(link: string): void;
  onFindStream(stream: ChannelStream, channel: Pick<StreamChannel, "name" | "source" | "login">): void;
  onOpenScan(): void;
  onUpload(files: File[]): void;
  onClose(): void;
}) {
  createEffect(() => loadStreamChannels(props.userId));
  const channels = createMemo<Channel[]>(() => {
    const list = new Map<string, Channel>();
    const found = searched();
    if (found) list.set(found.id, found);
    for (const channel of streamChannels()) list.set(channel.id, channel);
    const room = list.size + MOST_RECENT;
    for (const stream of props.streams) {
      const channel = channelOfStream(stream.video);
      const id = channel && streamChannelId(channel.source, channel.login);
      if (id && !list.has(id) && list.size < room) list.set(id, { ...channel, id, picture: pictures()[id] ?? null });
    }
    return [...list.values()];
  });
  const start = () => {
    const channel = props.from && channelOfStream(props.from.video);
    return channel ? streamChannelId(channel.source, channel.login) : undefined;
  };
  const channel = createMemo(() => {
    const find = (id: string | undefined) => channels().find((entry) => entry.id === id);
    return find(picked()) ?? find(start()) ?? channels()[0];
  });

  // Keyed by id: a fresh name or picture is the same channel, not a new listing.
  const [listing, { refetch }] = createResource(
    () => (inGuestMode() ? undefined : channel()?.id),
    () => listingOf(channel()!),
  );
  createEffect(
    on(
      () => listing.state === "ready" && listing(),
      (now) => {
        if (!now) return;
        refreshStreamChannel(now.channel);
        setPictures((all) => ({ ...all, [streamChannelId(now.channel.source, now.channel.login)]: now.channel.picture }));
      },
    ),
  );
  const streams = () => (listing.state === "ready" ? listing().streams : []);

  const [text, setText] = createSignal("");
  const [source, setSource] = createSignal<StreamSource>("twitch");
  const [looking, setLooking] = createSignal(false);
  const [error, setError] = createSignal("");
  let run = 0;
  const suggest = createStreamerSuggestions({
    text,
    source,
    onPick: ({ source, login, name, picture }) => {
      run++;
      const id = streamChannelId(source, login);
      setLooking(false);
      setError("");
      setText("");
      setSearched({ id, source, login, name, picture });
      setPicked(id);
    },
  });
  /** A name is looked for on the platform picked first, then on the others; a link only on its own. */
  const search = async () => {
    const typed = text().trim();
    if (!typed || looking()) return;
    if (props.isStream(typed)) return props.onFind(typed);
    const linked = linkSource(typed);
    const mine = ++run;
    setLooking(true);
    setError("");
    try {
      for (const place of linked ? [linked] : [source(), ...PLATFORMS.filter((id) => id !== source())]) {
        try {
          const found = await fetchChannel(place, typed);
          if (mine !== run) return;
          const id = streamChannelId(found.channel.source, found.channel.login);
          keepListing(id, found);
          setSearched({ ...found.channel, id });
          setPicked(id);
          setText("");
          return;
        } catch (failure) {
          if (mine !== run) return;
          const missing = failure instanceof ClipsRefused && (failure.status === 404 || failure.status === 400);
          if (missing && !linked) continue;
          setError(failure instanceof ClipsRefused ? failure.message : t("This channel couldn't be read. Try again in a moment."));
          return;
        }
      }
      setError(t("There's no channel called “{name}” on Twitch, Kick or YouTube.", { name: typed }));
    } finally {
      if (mine === run) setLooking(false);
    }
  };
  onCleanup(() => run++);

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || (event.target as HTMLElement).closest('[role="menu"], [role="dialog"], [role="listbox"]')) return;
      event.preventDefault();
      if (text()) setText("");
      else props.onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  return (
    <section aria-label={t("Add a stream")} class="flex min-h-0 min-w-0 flex-1 flex-col rounded-lg bg-(--plane-surface-1) max-lg:rounded-none">
      {props.head?.()}
      <div class="flex shrink-0 flex-wrap items-center gap-2 p-2">
        <form
          class="relative flex h-8 w-88 min-w-0 items-center gap-1 rounded-md bg-foreground/6 pr-1 pl-2.5 transition-colors focus-within:inset-ring-1 focus-within:inset-ring-ring hover:bg-foreground/8 max-md:flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <Icon name={looking() ? "spinner-loader" : "search"} class={cx("size-3.5 shrink-0 text-muted-foreground", looking() && "animate-spin")} />
          <StreamerInput
            ref={(input) => window.matchMedia("(pointer: fine)").matches && requestAnimationFrame(() => input.focus())}
            suggest={suggest}
            label={t("Streamer or stream link")}
            placeholder={t("Streamer or stream link")}
            value={text()}
            class="h-full min-w-0 flex-1 bg-transparent px-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
            onText={(typed) => {
              setText(typed);
              setError("");
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData?.getData("text").trim() ?? "";
              if (text().trim() || !props.isStream(pasted)) return;
              event.preventDefault();
              setText(pasted);
              props.onFind(pasted);
            }}
          />
          <div role="group" aria-label={t("Platform")} class="flex shrink-0 items-center">
            <For each={PLATFORMS}>
              {(id) => (
                <button
                  type="button"
                  aria-pressed={(linkSource(text()) ?? source()) === id}
                  aria-label={SOURCE_NAMES[id]}
                  title={SOURCE_NAMES[id]}
                  class={cx("grid size-6 place-items-center rounded-sm outline-none transition-opacity focus-ring", (linkSource(text()) ?? source()) === id ? "bg-foreground/10" : "opacity-45 hover:opacity-100")}
                  onClick={() => {
                    setSource(id);
                    void search();
                  }}
                >
                  <SourceGlyph id={id} class="size-3" />
                </button>
              )}
            </For>
          </div>
          <StreamerList suggest={suggest} />
        </form>
        <div role="group" aria-label={t("Channels")} class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] max-md:order-last max-md:basis-full">
          <For each={channels()}>
            {(entry) => (
              <button
                type="button"
                aria-pressed={channel()?.id === entry.id}
                title={`${entry.name} · ${SOURCE_NAMES[entry.source]}`}
                class={cx(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-md pr-2.5 pl-1.5 text-[11px] font-medium outline-none transition-colors focus-ring",
                  channel()?.id === entry.id ? "bg-(--plane-layer-transparent-active) text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
                onClick={() => setPicked(entry.id)}
              >
                <ChannelPicture channel={{ ...entry, picture: entry.picture ?? pictures()[entry.id] ?? null }} />
                <span class="max-w-36 truncate">{entry.name}</span>
              </button>
            )}
          </For>
        </div>
        <UploadClipsButton look="words" busy={props.uploading} onFiles={props.onUpload} />
        <button type="button" aria-label={t("Close")} title={`${t("Close")} (Esc)`} class="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring" onClick={() => props.onClose()}>
          <Icon name="close-remove-small" class="size-5" />
        </button>
        <Show when={error()}>
          <p class="order-last basis-full px-1 text-[11px] text-destructive" role="alert">
            {error()}
          </p>
        </Show>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-2 pt-0">
        <Switch>
          <Match when={!channel() || inGuestMode()}>
            <p class="px-4 py-16 text-center text-xs text-muted-foreground">{t("Search for a streamer to see their past streams, or paste a stream’s link.")}</p>
          </Match>
          <Match when={listing.error}>
            <div class="flex flex-col items-center gap-3 px-4 py-16 text-center">
              <p class="text-xs text-muted-foreground" role="alert">
                {listing.error instanceof ClipsRefused ? listing.error.message : t("This channel couldn't be read. Try again in a moment.")}
              </p>
              <Button variant="secondary" class="text-[11px]!" onClick={() => void refetch()}>
                {t("Try again")}
              </Button>
            </div>
          </Match>
          <Match when={listing.loading}>
            <div class={GRID} aria-hidden="true">
              <For each={Array.from({ length: 12 })}>{() => <span class="aspect-video rounded-lg bg-(--plane-layer-1)" />}</For>
            </div>
          </Match>
          <Match when={!streams().length}>
            <p class="px-4 py-16 text-center text-xs text-muted-foreground">{t("{name} has no past streams on {platform}.", { name: channel()!.name, platform: SOURCE_NAMES[channel()!.source] })}</p>
          </Match>
          <Match when={true}>
            <ul class={GRID}>
              <For each={streams()}>
                {(stream) => {
                  const link = sourceUrl(stream.id, stream.source);
                  const found = () => props.streams.find((entry) => entry.video.id === stream.id && !isUntouched(entry));
                  const scanning = () => props.running?.video?.id === stream.id || props.running?.link === link;
                  const queued = () => queuedScans().some((entry) => entry.link === link);
                  return (
                    <StreamCard
                      stream={stream}
                      done={!!found() && !scanning()}
                      queued={queued()}
                      state={
                        scanning()
                          ? t("Finding clips")
                          : queued()
                            ? t("Up next")
                            : found()
                              ? t("{count, plural, one {# clip} other {# clips}}", { count: found()!.clips.filter((clip) => !clip.hidden && !inMore(clip)).length })
                              : undefined
                      }
                      onClick={() => (scanning() ? props.onOpenScan() : props.onFindStream(stream, channel()!))}
                    />
                  );
                }}
              </For>
            </ul>
          </Match>
        </Switch>
      </div>
    </section>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,232px),1fr))] gap-x-2 gap-y-4";
const CHIP = "flex h-5 items-center gap-1 rounded-md px-1.5 text-[10px] font-semibold";

export { quietTitle };

/** A past stream: its picture, and under it one line of its title. */
function StreamCard(props: { stream: ChannelStream; done: boolean; queued: boolean; state: string | undefined; onClick(): void }) {
  return (
    <li>
      <button type="button" disabled={props.queued} title={props.stream.title} class="group block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => props.onClick()}>
        <span class={cx("relative block aspect-video overflow-hidden rounded-lg", props.done || props.queued ? "bg-black" : "bg-(--plane-layer-2)")}>
          <span class={cx("absolute inset-0 transition-opacity", (props.done || props.queued) && "opacity-45 group-hover:opacity-100")}>
            <StreamThumb item={props.stream} width={640} markClass="size-8" />
          </span>
          <span class="absolute top-1.5 left-1.5 flex gap-1">
            <Show when={props.stream.live}>
              <span class={cx(CHIP, "bg-destructive text-white")}>{t("Live")}</span>
            </Show>
            <Show when={props.state}>
              <span class={cx(CHIP, "bg-black/70 text-white")}>
                <Show when={props.done}>
                  <Icon name="confirm-check" class="size-3 text-[#b0ec9c]" />
                </Show>
                {props.state}
              </span>
            </Show>
          </span>
          <span class={cx(CHIP, "absolute right-1.5 bottom-1.5 bg-black/70 font-medium text-white tabular-nums")}>{clock(props.stream.seconds)}</span>
          <Show when={!props.queued}>
            <span class="absolute inset-0 m-auto h-7 w-max rounded-md bg-white px-2.5 text-[11px] leading-7 font-semibold text-black opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none pointer-coarse:hidden" aria-hidden="true">
              {t("Open")}
            </span>
          </Show>
        </span>
        <span class="block px-0.5 pt-1.5">
          <span class={cx("block truncate text-[11px] leading-4 font-medium group-hover:text-foreground", props.done || props.queued ? "text-muted-foreground" : "text-foreground")}>{quietTitle(props.stream.title) || t("Untitled")}</span>
          <span class="block truncate text-[10px] leading-4 text-muted-foreground first-letter:uppercase">{[(props.stream.source === "youtube" ? daysAgo : agoOf)(props.stream.createdAt), props.stream.game].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
    </li>
  );
}
