/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createEffect, createMemo, createSignal, mapArray, on, onCleanup, type JSX } from "solid-js";
import Film from "lucide-solid/icons/film";

import { CardAction, StreamThumb } from "@/components/clips/channels";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { StreamWall, StreamWallSkeleton } from "@/components/dashboard/page-skeleton";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import { Button } from "@/components/ui/button";
import { DropdownMenuContent, DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem, DropdownMenuPortal } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { streamPicture, quietTitle, shortTitle } from "@/lib/stream-clips";
import { MOST_CHANNELS, clockOf, daysLeft, momentsLeft, twitchChannelInfo, type TwitchBroadcast, type VodChannel, type VodStream } from "@/lib/vod-studio";
import { countParts, streamRows, type StreamRow } from "@/lib/vod-workspace";

import { ChannelPicture } from "./vod-bits";
import { FollowBox, LIT, ScanNote, Streamers, type Adding } from "./vod-follow";
import { createHearingLeft, heardShare } from "./vod-moments";
import { statusOf } from "./vod-parts";
import { agoOf, channelName, dayName, useVods } from "./vod-shared";
import { VOD_PAGE, VOD_TOP, VodTitle } from "./vod-title";

/** Twitch deletes a stream this soon, in days: from here on its row says so. */
const SOON = 3;

/** A streamer's past streams on Twitch: `loading` until there's a first answer. */
export type Listing = { loading: boolean; error: string | null; streams: TwitchBroadcast[] };
const UNREAD: Listing = { loading: true, error: null, streams: [] };

/** Who's live is read again this often while the page is looked at. */
const LISTING_MS = 5 * 60_000;
const listingsRead = new Map<string, { at: number; streams: TwitchBroadcast[] }>();

/** Each streamer's listing by itself, so one Twitch is slow or fails with holds up nobody else's. */
export function createListings(logins: () => string[]) {
  const [listings, setListings] = createSignal<Record<string, Listing>>({});
  const put = (login: string, listing: Listing) => setListings((all) => ({ ...all, [login]: listing }));
  const asking = new Set<string>();
  const read = async (login: string, again = false) => {
    const kept = listingsRead.get(login);
    if (kept) put(login, { loading: false, error: null, streams: kept.streams });
    if (asking.has(login) || (kept && !again && Date.now() - kept.at < LISTING_MS)) return;
    if (!kept) put(login, UNREAD);
    asking.add(login);
    try {
      const { streams } = await twitchChannelInfo(login);
      listingsRead.set(login, { at: Date.now(), streams });
      put(login, { loading: false, error: null, streams });
    } catch (error) {
      put(login, { loading: false, error: error instanceof Error ? error.message : t("Twitch didn't answer. Try again in a moment."), streams: kept?.streams ?? [] });
    } finally {
      asking.delete(login);
    }
  };
  const wanted = createMemo(logins, undefined, { equals: (a, b) => a.join() === b.join() });
  createEffect(
    on(wanted, (all) => {
      for (const login of all) void read(login);
      const timer = setInterval(() => document.visibilityState === "visible" && all.forEach((login) => void read(login)), 60_000);
      onCleanup(() => clearInterval(timer));
    }),
  );
  return {
    of: (login: string | undefined): Listing => (login && listings()[login]) || UNREAD,
    retry: (login: string) => void read(login, true),
  };
}
export type Listings = ReturnType<typeof createListings>;

/** A streamer's streams, on Twitch or only here, newest first. */
export function rowsOf(vods: ReturnType<typeof useVods>, listings: Listings, channel: VodChannel | null): StreamRow[] {
  if (!channel) return [];
  const here = <T extends { channel_id: string }>(all: T[]) => all.filter((one) => one.channel_id === channel.id);
  return streamRows(listings.of(channel.twitch_login).streams, here(vods.parts()), here(vods.streams()));
}

/** By id, so a refresh doesn't make every row again. */
const createStreamIds = (rows: () => StreamRow[]) => createMemo(() => rows().map((row) => row.vod), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });

/** `strong`: it wants something of the person. `done`: nothing is left to do in it, its videos `made` or all `dismissed`. */
type Note = { text: string; strong: boolean; done?: "made" | "dismissed" };

const DONE_ICON = { made: "confirm-check", dismissed: "eye-off" } as const;

/** Where a stream is up to, in a few words. */
function createNote(vod: string, channel: () => VodChannel | null) {
  const vods = useVods();
  const heard = createMemo(() => vods.streams().find((one) => one.vod === vod && one.channel_id === channel()?.id));
  const listening = () => {
    const one = heard();
    return one && one.state !== "ready" && one.state !== "failed" ? one : undefined;
  };
  const left = createHearingLeft(listening);
  const mine = createMemo(() => vods.parts().filter((part) => part.vod === vod && part.channel_id === channel()?.id));
  const count = createMemo(() => countParts(vod, mine()));
  const unsent = createMemo(() => mine().some((part) => part.state === "done" && statusOf(part).failed));
  const moments = createMemo(() => (heard() ? momentsLeft(heard()!, vods.moments(), vods.parts()).length : 0));
  const note = (row: StreamRow): Note | null => {
    const now = listening();
    if (now) {
      if (now.state === "waiting") return { text: t("Next in line"), strong: false };
      if (now.state === "finding") return { text: t("Picking the moments"), strong: false };
      return { text: left() ? `${t("Transcribing")} · ${t("{count} min left", { count: left()! })}` : t("Transcribing"), strong: false };
    }
    const { ready, going, sent, dismissed } = count();
    if (ready) return { text: t("{count} to publish", { count: ready }), strong: true };
    if (unsent()) return { text: t("Didn't go out"), strong: true };
    if (going) return { text: t("{count} on the way", { count: going }), strong: false };
    // A stream still live goes on past the videos made of it so far.
    if (sent) return { text: t("{count, plural, one {# video} other {# videos}}", { count: sent }), strong: false, done: row.live ? undefined : "made" };
    if (dismissed && !moments() && !row.live) return { text: t("Dismissed"), strong: false, done: "dismissed" };
    if (heard()?.state === "failed") return { text: t("Couldn't be heard"), strong: false };
    if (moments()) return { text: momentsFound(moments()), strong: true };
    if (row.live && channel()?.publish) return { text: t("Publishes when it ends"), strong: false };
    if (row.live && channel()?.automatic) return { text: t("Starts when it ends"), strong: false };
    const days = daysLeft(row.facts.expiresAt);
    return days !== null && days <= SOON ? { text: t("{count, plural, one {# day left} other {# days left}}", { count: days }), strong: true } : null;
  };
  return { listening, note };
}

const momentsFound = (count: number) => t("{count, plural, one {# moment} other {# moments}}", { count });

/** What an open stream's name opens: the channel's other streams, the ones with something to do first. */
export function StreamsMenu(props: { rows: StreamRow[]; open: string }) {
  return (
    <DropdownMenuPortal>
      <DropdownMenuContent class="max-h-[min(640px,var(--kb-popper-content-available-height))] w-[min(460px,calc(100vw-24px))] gap-0! overflow-hidden p-0!">
        <StreamsMenuList rows={props.rows} open={props.open} />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  );
}

function StreamsMenuList(props: { rows: StreamRow[]; open: string }) {
  const vods = useVods();
  const ids = createStreamIds(() => props.rows);
  const entries = mapArray(ids, (id) => {
    const row = createMemo((last?: StreamRow) => props.rows.find((one) => one.vod === id) ?? last!);
    const { listening, note } = createNote(id, vods.channel);
    return { id, row, listening, note: createMemo(() => note(row())) };
  });
  const waiting = createMemo(() => entries().filter((entry) => entry.note()?.strong));
  const rest = createMemo(() => entries().filter((entry) => !entry.note()?.strong));
  const list = (of: () => ReturnType<typeof entries>) => (
    <For each={of()}>
      {(entry) => (
        <DropdownMenuItem
          tone="neutral"
          aria-current={props.open === entry.id ? "true" : undefined}
          textValue={quietTitle(entry.row().facts.title || t("Stream"))}
          title={entry.row().facts.title}
          class={cx("h-auto shrink-0 gap-2.5 p-1.5", props.open === entry.id && "bg-accent!")}
          onSelect={() => vods.go({ stream: entry.id })}
        >
          <span class="relative block aspect-video w-18 shrink-0 overflow-hidden rounded-md bg-(--plane-layer-2)">
            <Show when={streamPicture(entry.row().facts.thumb, 320)}>{(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}</Show>
            <Show when={entry.row().live}>
              <span class="absolute top-0.5 left-0.5 rounded-xs bg-destructive px-1 text-[9px] leading-3.5 font-semibold text-white">{t("Live")}</span>
            </Show>
            <Show
              when={entry.listening()}
              fallback={<Show when={entry.row().facts.seconds}>{(seconds) => <span class="absolute right-0.5 bottom-0.5 rounded-xs bg-black/70 px-1 text-[9px] leading-3.5 font-medium text-white tabular-nums">{clockOf(seconds())}</span>}</Show>}
            >
              {(heard) => (
                <span class="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                  <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${heardShare(heard()) * 100}%` }} />
                </span>
              )}
            </Show>
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[11px] leading-4 font-semibold text-foreground">{quietTitle(entry.row().facts.title || t("Stream"))}</span>
            <span class="block truncate text-[10px] leading-4 text-muted-foreground tabular-nums first-letter:uppercase">{[dayName(entry.row().facts.createdAt), entry.row().facts.game].filter(Boolean).join(" · ")}</span>
          </span>
          <Show when={entry.note()}>
            {(says) => (
              <span class={cx("flex shrink-0 items-center gap-1 pr-1 text-[10px] tabular-nums", says().strong ? "font-medium text-foreground" : "text-muted-foreground")}>
                <Show when={says().done}>{(how) => <Icon name={DONE_ICON[how()]} class="size-3" />}</Show>
                {says().text}
              </span>
            )}
          </Show>
        </DropdownMenuItem>
      )}
    </For>
  );
  const label = "my-0 px-1.5 pt-2.5 pb-1 text-[10px]";
  return (
    <>
      {/* The menu only scrolls its own box after the arrow keys, not one inside it. */}
      <div class="min-h-0 flex-1 overflow-y-auto p-1.5" onFocusIn={(event) => event.target.matches(":focus-visible") && event.target.scrollIntoView({ block: "nearest" })}>
        <Show when={waiting().length} fallback={list(rest)}>
          <DropdownMenuGroup>
            <DropdownMenuGroupLabel class={cx(label, "pt-1")}>{t("Needs you")}</DropdownMenuGroupLabel>
            {list(waiting)}
          </DropdownMenuGroup>
          <Show when={rest().length}>
            <DropdownMenuGroup>
              <DropdownMenuGroupLabel class={label}>{t("Everything else")}</DropdownMenuGroupLabel>
              {list(rest)}
            </DropdownMenuGroup>
          </Show>
        </Show>
      </div>
      <div class="shrink-0 border-t border-(--plane-border-subtle) p-1.5">
        <DropdownMenuItem tone="neutral" class="text-[11px]! font-medium" onSelect={() => vods.go({ tab: "streams", stream: null })}>
          {t("All streams")}
          <span class="ml-auto font-normal text-muted-foreground tabular-nums">{ids().length}</span>
        </DropdownMenuItem>
      </div>
    </>
  );
}

type Shelved = StreamRow & { channel: VodChannel };
type Entry = { row(): Shelved; says(): Note | null; listening(): VodStream | undefined };

const nameOfRow = (row: Shelved) => shortTitle(row.facts.title || t("Stream"), channelName(row.channel));

/** Its whole title, then when, how long and every category it went through. */
const factsOfRow = (row: Shelved) =>
  [
    row.facts.title,
    [dayName(row.facts.createdAt), row.facts.seconds ? clockOf(row.facts.seconds) : "", row.listed?.games?.map((game) => game.name).join(", ") || row.facts.game].filter(Boolean).join(" · "),
  ]
    .filter(Boolean)
    .join("\n");

/** A stream as its picture, with its words on it. `whose`: everyone's streams are on the page, so it says whose this is. `big`: one of the row on top. */
function StreamPicture(props: { entry: Entry; whose: boolean; big?: boolean }) {
  const vods = useVods();
  const row = () => props.entry.row();
  const says = () => props.entry.says();
  const detail = () => [
    props.whose ? channelName(row().channel) : "",
    row().live || props.entry.listening() ? "" : agoOf(row().facts.createdAt),
    says() && !says()!.strong ? says()!.text : props.whose && !row().live ? "" : row().facts.game,
  ];
  return (
    <button
      type="button"
      title={factsOfRow(row())}
      class="group relative block size-full overflow-hidden rounded-xl bg-black text-left text-[#fff] outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onClick={() => vods.go({ stream: row().vod, channel: row().channel.id })}
    >
      <span class={cx("absolute inset-0 transition-opacity motion-reduce:transition-none", says()?.done && "opacity-45 group-hover:opacity-100 group-focus-visible:opacity-100")}>
        <StreamThumb item={{ thumb: row().facts.thumb ?? null, source: "twitch" }} width={1920} markClass="size-9" />
      </span>
      <CardAction label={t("Open")} />
      <Show when={row().live}>
        <span class="absolute top-2.5 left-2.5 rounded-md bg-destructive px-1.5 py-0.5 text-[11px] leading-4 font-medium">{t("Live")}</span>
      </Show>
      <Show when={says()?.strong}>
        <span class="absolute top-2.5 right-2.5 rounded-md bg-primary px-1.5 py-0.5 text-[11px] leading-4 font-medium tabular-nums">{says()!.text}</span>
      </Show>
      <span class="absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-linear-to-t from-[#000]/90 via-[#000]/50 to-transparent px-3.5 pt-14 pb-3.5">
        <Show when={props.whose}>
          <ChannelPicture channel={row().channel} class={cx("shrink-0", props.big ? "size-9" : "size-7.5")} />
        </Show>
        <span class="min-w-0 flex-1">
          <span class={cx("block truncate font-medium", props.big ? "text-[16px] leading-5.5 tracking-[-0.01em]" : "text-[14px] leading-5")}>{nameOfRow(row())}</span>
          <span class={cx("block truncate text-[#fff]/75 tabular-nums", props.big ? "text-[13px] leading-4.5" : "text-[12px] leading-4")}>
            <Show when={says()?.done}>{(how) => <Icon name={DONE_ICON[how()]} class="mr-1 inline-block size-3 align-[-2px]" />}</Show>
            {detail().filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
      <Show when={props.entry.listening()}>
        {(heard) => (
          <span class="absolute inset-x-0 bottom-0 h-1 bg-[#000]/50" aria-hidden="true">
            <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${heardShare(heard()) * 100}%` }} />
          </span>
        )}
      </Show>
      <span class={LIT} />
    </button>
  );
}

/** The row on top needs its three: with fewer it's one stream in the middle. */
const ON_WALL = 3;
/** How many more show, and how many "Show more" brings. */
const SHOWN = 12;

/** Everyone's streams, or one streamer's, newest first: the latest three on a curve, then the rest. */
export function VodStreams(props: Adding & { listings: Listings; focus: boolean; onFocus(): void; fresh: string | null; onFresh(): void }) {
  const vods = useVods();
  const shown = createMemo(() => (vods.picked() ? [vods.picked()!] : vods.channels()));
  const rows = createMemo<Shelved[]>(() =>
    shown()
      .flatMap((channel) => rowsOf(vods, props.listings, channel).map((row) => ({ ...row, channel })))
      .sort((a, b) => Number(BigInt(b.vod) - BigInt(a.vod))),
  );
  const ids = createStreamIds(rows);
  const entries = mapArray(ids, (id) => {
    const row = createMemo((last?: Shelved) => rows().find((one) => one.vod === id) ?? last!);
    const { listening, note } = createNote(id, () => row().channel);
    return { row, listening, says: createMemo(() => note(row())) };
  });
  const full = () => entries().length >= ON_WALL;
  const more = () => entries().slice(full() ? ON_WALL : 1);
  const [most, setMost] = createSignal(SHOWN);
  createEffect(on(() => vods.picked()?.id, () => setMost(SHOWN)));
  const listed = (channel: VodChannel) => props.listings.of(channel.twitch_login);
  const loading = () => shown().some((channel) => listed(channel).loading);
  const broken = () => shown().filter((channel) => listed(channel).error);
  const retry = () => broken().forEach((channel) => props.listings.retry(channel.twitch_login));
  const whose = () => !vods.picked();
  const notice = (children: JSX.Element) => <div class="flex min-h-[36vh] items-center justify-center px-6">{children}</div>;
  return (
    <div class={VOD_PAGE}>
      <div class={cx(VOD_TOP, "relative z-10")}>
        <VodTitle />
        <Show when={vods.channels().length < MOST_CHANNELS}>
          <div class="mt-5 flex w-full justify-center">
            <FollowBox onAdded={props.onAdded} onOpen={props.onOpen} focus={props.focus} onFocus={props.onFocus} />
          </div>
        </Show>
        <div class="mt-4 max-w-full">
          <Streamers live={(channel) => listed(channel).streams.some((stream) => stream.live)} count={(channel) => rowsOf(vods, props.listings, channel).length} fresh={props.fresh} onFresh={props.onFresh} />
        </div>
        <ScanNote class="mt-1.5" />
        <Show when={rows().length && broken().length}>
          <p class="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[13px] leading-5 text-destructive" role="alert">
            {t("{names}: the latest streams couldn't be read.", { names: broken().map(channelName).join(", ") })}
            <button type="button" class="rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={retry}>
              {t("Try again")}
            </button>
          </p>
        </Show>
      </div>
      <div class="mt-7 pb-16">
        <Switch>
          <Match when={entries()[0]}>
            {(first) => (
              <>
                <StreamWall
                  left={<Show when={full()}><StreamPicture entry={first()} whose={whose()} big /></Show>}
                  middle={<StreamPicture entry={full() ? entries()[1]! : first()} whose={whose()} big />}
                  right={<Show when={full()}><StreamPicture entry={entries()[2]!} whose={whose()} big /></Show>}
                />
                <Show when={more().length}>
                  <section class="px-6 pt-10 max-md:px-4">
                    <h3 class="mb-3.5 text-[20px] leading-7 font-medium tracking-[-0.025em] text-foreground">{t("Earlier streams")}</h3>
                    <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-3">
                      <For each={more().slice(0, most())}>
                        {(entry) => (
                          <div class="aspect-video min-w-0">
                            <StreamPicture entry={entry} whose={whose()} />
                          </div>
                        )}
                      </For>
                    </div>
                    <Show when={more().length > most()}>
                      <div class="mt-5 flex justify-center">
                        <Button variant="secondary" class="h-9 rounded-lg px-4 text-[13px]" onClick={() => setMost((count) => count + SHOWN)}>
                          {t("Show more")}
                        </Button>
                      </div>
                    </Show>
                  </section>
                </Show>
              </>
            )}
          </Match>
          <Match when={loading()}>
            <StreamWallSkeleton />
          </Match>
          <Match when={broken()[0]}>
            {(channel) =>
              notice(
                <MediaNotice icon={Film} title={t("The streams couldn't be read")} text={listed(channel()).error ?? ""} alert>
                  <Button variant="secondary" onClick={retry}>
                    {t("Try again")}
                  </Button>
                </MediaNotice>,
              )
            }
          </Match>
          <Match when={vods.picked()}>
            {(channel) => notice(<MediaNotice icon={Film} title={t("No past streams")} text={t("{name} has no past broadcasts. Twitch only keeps them when the streamer turns that on.", { name: channelName(channel()) })} />)}
          </Match>
          <Match when={true}>{notice(<MediaNotice icon={Film} title={t("No past streams")} text={t("New ones show up here once they end.")} />)}</Match>
        </Switch>
      </div>
    </div>
  );
}
