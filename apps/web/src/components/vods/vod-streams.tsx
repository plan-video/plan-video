/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createMemo, mapArray, untrack, type JSX, type Resource } from "solid-js";
import Film from "lucide-solid/icons/film";

import { CARD_GRID, ChannelCard, viewCount } from "@/components/clips/channels";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { StreamCardsSkeleton } from "@/components/dashboard/page-skeleton";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import { Button } from "@/components/ui/button";
import { DropdownMenuContent, DropdownMenuGroup, DropdownMenuGroupLabel, DropdownMenuItem, DropdownMenuPortal } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { streamPicture, quietTitle } from "@/lib/stream-clips";
import { clockOf, daysLeft, momentsLeft, type TwitchBroadcast, type TwitchChannelInfo } from "@/lib/vod-studio";
import { countParts, streamRows, type StreamRow } from "@/lib/vod-workspace";

import { createHearingLeft, heardShare } from "./vod-moments";
import { statusOf } from "./vod-parts";
import { agoOf, dayName, useVods } from "./vod-shared";

/** Twitch deletes a stream this soon, in days: from here on its row says so. */
const SOON = 3;

export type Listing = Resource<{ channel: TwitchChannelInfo; streams: TwitchBroadcast[] }>;

/** The channel's streams, on Twitch or only here, newest first. */
export function createStreamRows(listing: Listing) {
  const vods = useVods();
  const here = <T extends { channel_id: string }>(all: T[]) => all.filter((one) => one.channel_id === vods.channel()?.id);
  // Read only once ready: a pending read suspends the whole app, and a failed one throws.
  return createMemo(() => streamRows(listing.state === "ready" || listing.state === "refreshing" ? (listing.latest?.streams ?? []) : [], here(vods.parts()), here(vods.streams())));
}

/** By id, so a refresh doesn't make every row again. */
const createStreamIds = (rows: () => StreamRow[]) => createMemo(() => rows().map((row) => row.vod), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });

/** `strong`: it wants something of the person. `done`: nothing is left to do in it, its videos `made` or all `dismissed`. */
type Note = { text: string; strong: boolean; done?: "made" | "dismissed" };

const DONE_ICON = { made: "confirm-check", dismissed: "eye-off" } as const;

/** Where a stream is up to, in a few words. */
function createNote(vod: string) {
  const vods = useVods();
  const heard = createMemo(() => vods.streams().find((one) => one.vod === vod && one.channel_id === vods.channel()?.id));
  const listening = () => {
    const one = heard();
    return one && one.state !== "ready" && one.state !== "failed" ? one : undefined;
  };
  const left = createHearingLeft(listening);
  const mine = createMemo(() => vods.parts().filter((part) => part.vod === vod && part.channel_id === vods.channel()?.id));
  const count = createMemo(() => countParts(vod, mine()));
  const unsent = createMemo(() => mine().some((part) => part.state === "done" && statusOf(part).failed));
  const note = (row: StreamRow): Note | null => {
    const now = listening();
    if (now) {
      if (now.state === "waiting") return { text: t("Next in line"), strong: false };
      if (now.state === "finding") return { text: t("Picking the moments"), strong: false };
      return { text: left() ? `${t("Listening")} · ${t("{count} min left", { count: left()! })}` : t("Listening"), strong: false };
    }
    const { ready, going, sent, dismissed } = count();
    if (ready) return { text: t("{count} to publish", { count: ready }), strong: true };
    if (unsent()) return { text: t("Didn't go out"), strong: true };
    if (going) return { text: t("{count} on the way", { count: going }), strong: false };
    // A stream still live goes on past the videos made of it so far.
    if (sent) return { text: t("{count, plural, one {# video} other {# videos}}", { count: sent }), strong: false, done: row.live ? undefined : "made" };
    const moments = heard() ? momentsLeft(heard()!, vods.moments(), vods.parts()).length : 0;
    if (dismissed && !moments && !row.live) return { text: t("Dismissed"), strong: false, done: "dismissed" };
    if (heard()?.state === "failed") return { text: t("Couldn't be heard"), strong: false };
    if (moments) return { text: t("{count, plural, one {# moment} other {# moments}}", { count: moments }), strong: true };
    const days = daysLeft(row.facts.expiresAt);
    return days !== null && days <= SOON ? { text: t("{count, plural, one {# day left} other {# days left}}", { count: days }), strong: true } : null;
  };
  return { listening, note };
}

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
    const { listening, note } = createNote(id);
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

/** "Just Chatting +2" when the broadcast went through more categories than the one Twitch names; hovering lists them all. */
function Categories(props: { stream: TwitchBroadcast }) {
  const main = () => props.stream.game || props.stream.games?.[0]?.name || "";
  const games = () => props.stream.games ?? [];
  const more = () => games().filter((game) => game.name !== main()).length;
  return (
    <Show when={more()} fallback={main()}>
      <Tooltip placement="bottom">
        <TooltipTrigger as="span" class="cursor-default">
          {main()} +{more()}
        </TooltipTrigger>
        <TooltipPortal>
          <TooltipContent class="flex-col items-stretch gap-1 p-1.5">
            <For each={games()}>
              {(game) => (
                <span class="flex items-center gap-2.5 pr-2">
                  <Show when={game.art} fallback={<span class="aspect-[3/4] h-10 shrink-0 rounded bg-(--plane-layer-3)" />}>
                    {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="aspect-[3/4] h-10 shrink-0 rounded object-cover" />}
                  </Show>
                  <span class="text-sm">{game.name}</span>
                </span>
              )}
            </For>
          </TooltipContent>
        </TooltipPortal>
      </Tooltip>
    </Show>
  );
}

function StreamCard(props: { row: StreamRow }) {
  const vods = useVods();
  const { note } = createNote(untrack(() => props.row.vod));
  const facts = () => props.row.facts;
  const says = createMemo(() => note(props.row));
  return (
    <ChannelCard
      item={{ id: props.row.vod, source: "twitch", title: quietTitle(facts().title || t("Stream")), thumb: facts().thumb ?? null, seconds: facts().seconds ?? 0, game: facts().game ?? "", createdAt: facts().createdAt ?? null }}
      list={false}
      action={t("Open")}
      badge={props.row.live ? t("Live") : says()?.text}
      accent={props.row.live || says()?.strong}
      done={!!says()?.done}
      doneIcon={says()?.done && DONE_ICON[says()!.done!]}
      corners={{
        topLeft: facts().seconds ? clockOf(facts().seconds!) : undefined,
        bottomLeft: typeof props.row.listed?.views === "number" ? viewCount(props.row.listed.views) : undefined,
        bottomRight: agoOf(facts().createdAt),
      }}
      detail={[props.row.listed && (props.row.listed.game || props.row.listed.games?.length) ? <Categories stream={props.row.listed} /> : facts().game]}
      onClick={() => vods.go({ stream: props.row.vod })}
    />
  );
}

/** Every stream of the channel, each saying what's waiting in it. */
export function VodStreams(props: { rows: StreamRow[]; listing: Listing; onRetry(): void }) {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const ids = createStreamIds(() => props.rows);
  const says = (): string => (props.listing.error instanceof Error ? props.listing.error.message : t("Twitch didn't answer. Try again in a moment."));
  const notice = (children: JSX.Element) => <div class="flex min-h-[60vh] items-center justify-center">{children}</div>;
  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-16 max-md:px-2">
      <Switch>
        <Match when={props.listing.loading && props.listing.state !== "refreshing"}>
          <StreamCardsSkeleton />
        </Match>
        <Match when={ids().length}>
          <Show when={props.listing.error}>
            <p class="px-2 pb-3 text-sm text-destructive" role="alert">
              {says()}
            </p>
          </Show>
          <div class={CARD_GRID}>
            <For each={ids()}>
              {(id) => {
                const row = createMemo((last?: StreamRow) => props.rows.find((one) => one.vod === id) ?? last!);
                return <StreamCard row={row()} />;
              }}
            </For>
          </div>
        </Match>
        <Match when={props.listing.error}>
          {notice(
            <MediaNotice icon={Film} title={t("The streams couldn't be read")} text={says()} alert>
              <Button variant="secondary" onClick={() => props.onRetry()}>
                {t("Try again")}
              </Button>
            </MediaNotice>,
          )}
        </Match>
        <Match when={true}>
          {notice(
            <MediaNotice
              icon={Film}
              title={t("No past streams")}
              text={t("{name} has no past broadcasts. Twitch only keeps them when the streamer turns that on.", { name: vods.channel()?.twitch_name || vods.channel()?.twitch_login || "" })}
            >
              <Show when={!vods.channel()?.automatic}>
                <Button variant="secondary" onClick={() => setParams({ dashboard: "vod-settings", channel: vods.channel()?.id, tab: undefined, stream: undefined })}>
                  {t("Settings")}
                </Button>
              </Show>
            </MediaNotice>,
          )}
        </Match>
      </Switch>
    </div>
  );
}
