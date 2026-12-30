/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The person's own channels, as tabs beside Recent: each one's latest past streams, to find clips
// in with one click, and what viewers clipped this month, to turn vertical in the clip editor.

import { For, Match, Show, Switch, createEffect, createResource, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { CLIPS_SHOWN_KEY } from "@/components/dashboard/page-skeleton";
import { CardAction, DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { Field, FieldGroup, Segmented, fieldControl } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clock, inMore, isUntouched, type ClipStream } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { MOST_CHANNELS, refreshStreamChannel, removeStreamChannel, restoreStreamChannel, saveStreamChannel, streamChannelId, type StreamChannel } from "@/lib/stream-channels";
import { ClipsRefused, fetchChannel, sharpPicture, youtubeStandIn, type ChannelClip, type ChannelListing, type ChannelStream, type StreamSource } from "@/lib/stream-clips";

import { queuedScans, runningScan } from "./background-scan";
import { PLATFORMS, SourceGlyph, SourceMark } from "./source-mark";
import { SOURCE_NAMES, sourceUrl } from "./sources";
import { StreamerInput, StreamerList, createStreamerSuggestions } from "./streamer-suggest";

/** A channel's listing is asked for again after this long. */
const FRESH_MS = 5 * 60_000;
const listings = new Map<string, { listing: ChannelListing; at: number }>();

export const keepListing = (id: string, listing: ChannelListing) => void listings.set(id, { listing, at: Date.now() });

export async function listingOf(channel: Pick<StreamChannel, "id" | "source" | "login">, freshMs = FRESH_MS): Promise<ChannelListing> {
  const kept = listings.get(channel.id);
  if (kept && Date.now() - kept.at < freshMs) return kept.listing;
  const listing = await fetchChannel(channel.source, channel.login);
  keepListing(channel.id, listing);
  return listing;
}

export const SHOWS = [
  { id: "streams", label: msg("Streams") },
  { id: "clips", label: msg("Clips") },
] as const;
export type Shows = (typeof SHOWS)[number]["id"];

export const CHANNEL_ORDERS = {
  streams: [
    { id: "newest", label: msg("Newest first") },
    { id: "oldest", label: msg("Oldest first") },
    { id: "longest", label: msg("Longest") },
  ],
  clips: [
    { id: "views", label: msg("Popular") },
    { id: "newest", label: msg("Newest first") },
    { id: "longest", label: msg("Longest") },
  ],
} as const;
type ChannelOrderOption = (typeof CHANNEL_ORDERS)[Shows][number];
export type ChannelOrder = ChannelOrderOption["id"];

function sorted<T extends ChannelStream>(list: readonly T[], order: ChannelOrder): T[] {
  const time = (item: ChannelStream) => Date.parse(item.createdAt ?? "") || 0;
  const views = (item: ChannelStream) => ("views" in item ? (item as ChannelClip).views : 0);
  if (order === "newest") return [...list].sort((a, b) => time(b) - time(a));
  if (order === "oldest") return [...list].sort((a, b) => time(a) - time(b));
  if (order === "longest") return [...list].sort((a, b) => b.seconds - a.seconds);
  return [...list].sort((a, b) => views(b) - views(a));
}

/** The same grid as Recent. */
export const CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start items-start gap-x-0.5 gap-y-3 max-sm:grid-cols-1";
/** With `CARD_GRID`, a single row of cards grows to the page's edge. For four or more: fewer would be huge. */
export const FILLED_ROW = "grid-cols-[repeat(auto-fit,minmax(300px,1fr))]";
/** The box a Clip Studio page starts with, under its title. */
export const START_BOX = "flex items-center gap-2 rounded-2xl border px-3";

export const tabClass = (active: boolean) =>
  cx(
    "flex h-7 shrink-0 items-center rounded-md text-sm outline-none transition-colors focus-ring",
    active ? "bg-(--plane-layer-transparent-active) text-foreground" : "text-muted-foreground hover:bg-(--plane-layer-transparent-hover) hover:text-foreground",
  );

export function removeChannel(channel: StreamChannel) {
  removeStreamChannel(channel.id);
  toast(t("{name} removed", { name: channel.name }), { action: { label: t("Undo"), onClick: () => restoreStreamChannel(channel) } });
}

export function ChannelTab(props: { channel: StreamChannel; active: boolean; onSelect(): void }) {
  return (
    <span class={tabClass(props.active)}>
      <button
        type="button"
        role="tab"
        aria-selected={props.active}
        title={`${props.channel.name} · ${SOURCE_NAMES[props.channel.source]}`}
        class="flex h-full items-center gap-1.5 rounded-md pr-2 pl-1 outline-none focus-ring"
        onClick={() => props.onSelect()}
      >
        <ChannelPicture channel={props.channel} />
        <span class="max-w-36 truncate">{props.channel.name}</span>
        <SourceGlyph id={props.channel.source} class="size-3" />
      </button>
      <Show when={props.active}>
        <button
          type="button"
          class="-ml-1 mr-0.5 grid size-5 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-ring"
          aria-label={t("Remove {name}", { name: props.channel.name })}
          title={t("Remove {name}", { name: props.channel.name })}
          onClick={() => removeChannel(props.channel)}
        >
          <Icon name="close-remove-small" class="size-3.5" />
        </button>
      </Show>
    </span>
  );
}

export function ShowsToggle(props: { value: Shows; onChange(value: Shows): void }) {
  return <PageToggle label={t("Show")} options={SHOWS.map((entry) => ({ value: entry.id, label: entry.label }))} value={props.value} onChange={props.onChange} />;
}

/** A toolbar choice sized to its words, like the calendar's post filter. A filter is lit while it hides something. */
export function ToolbarMenu<T extends string>(props: {
  name: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange(value: T): void;
  filter?: boolean;
}) {
  const current = () => props.options.find((option) => option.id === props.value) ?? props.options[0];
  /** A filter that hides nothing is only its icon. */
  const idle = () => !!props.filter && current()?.id === props.options[0]?.id;
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger
        as={PlaneButton}
        variant={props.filter && !idle() ? "tertiary" : "ghost"}
        size="lg"
        title={idle() ? props.name : undefined}
        class={cx("shrink-0 gap-1", idle() ? "min-w-7 px-1.5" : "pr-1.5 max-md:min-w-0 max-md:shrink")}
      >
        <Show when={props.filter}>
          <PlaneIcon name="preferences" class={cx(idle() ? "size-4" : "size-3.5", "text-(--plane-text-tertiary)")} />
        </Show>
        <span class="sr-only">{props.name}</span>
        <Show when={!idle()}>
          <span class="truncate">{current()?.label}</span>
          <PlaneIcon name="chevron-down" class="size-3.5 text-(--plane-text-placeholder)" />
        </Show>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="min-w-40">
          <For each={props.options}>
            {(option) => (
              <DropdownMenuItem tone="neutral" onSelect={() => props.onChange(option.id)}>
                <span class="flex-1">{option.label}</span>
                <Show when={option.id === props.value}>
                  <PlaneIcon name="check" class="size-3.5" />
                </Show>
              </DropdownMenuItem>
            )}
          </For>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

export function ChannelSort(props: { shows: Shows; value: ChannelOrder; onChange(value: ChannelOrder): void }) {
  return (
    <ToolbarMenu<ChannelOrder>
      name={props.shows === "clips" ? t("Sort clips") : t("Sort streams")}
      options={CHANNEL_ORDERS[props.shows].map((option) => ({ id: option.id, label: t(option.label) }))}
      value={props.value}
      onChange={props.onChange}
    />
  );
}

/** One channel's latest past streams, or its viewers' clips of the last month. */
export function ChannelGrid(props: {
  channel: StreamChannel;
  shows: Shows;
  order: ChannelOrder;
  view: "grid" | "list";
  streams: ClipStream[];
  onFindStream(stream: ChannelStream, channel: StreamChannel): void;
  onOpenClip(clip: ChannelClip): void;
}) {
  // Keyed by id: a fresh name or picture is the same channel, not a new listing.
  const [listing, { refetch }] = createResource(() => props.channel.id, () => listingOf(props.channel));
  // A channel's name and picture are kept as the platform last gave them.
  createEffect(
    on(
      () => listing.state === "ready" && listing(),
      (now) => {
        if (now) refreshStreamChannel(now.channel);
      },
    ),
  );
  const found = (id: string) => props.streams.find((stream) => stream.video.id === id);
  const items = () => {
    const now = listing.state === "ready" ? listing() : undefined;
    return now ? (props.shows === "clips" ? now.clips : now.streams) : [];
  };
  const clips = () => sorted(listing()?.clips ?? [], props.order);
  const pastStreams = () => sorted(listing()?.streams ?? [], props.order);
  const layout = () => (props.view === "list" ? "flex flex-col gap-0.5" : CARD_GRID);
  createEffect(() => {
    if (listing.state !== "ready") return;
    try {
      localStorage.setItem(CLIPS_SHOWN_KEY, String(items().length));
    } catch {
      // Only the loading skeleton reads it.
    }
  });

  return (
    <Switch>
      <Match when={listing.error}>
        <div class="flex flex-col items-center gap-3 px-2 py-12 text-center">
          <p class="text-sm text-muted-foreground" role="alert">
            {listing.error instanceof ClipsRefused ? listing.error.message : t("This channel couldn't be read. Try again in a moment.")}
          </p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t("Try again")}
          </Button>
        </div>
      </Match>
      <Match when={listing.loading}>
        <div class={layout()} aria-hidden="true">
          <For each={[0, 1, 2, 3, 4, 5]}>
            {() => (
              <Show
                when={props.view === "list"}
                fallback={
                  <div class="flex flex-col gap-3 px-2 pt-2 pb-3">
                    <span class="aspect-video w-full rounded-md bg-(--plane-layer-2)" />
                    <span class="mx-2 h-3 w-2/3 rounded bg-(--plane-layer-2)" />
                    <span class="mx-2 h-2.5 w-1/3 rounded bg-(--plane-layer-2)" />
                  </div>
                }
              >
                <div class="flex items-center gap-4 px-2 py-2">
                  <span class="aspect-video w-28 shrink-0 rounded-md bg-(--plane-layer-2)" />
                  <span class="flex flex-1 flex-col gap-2">
                    <span class="h-3 w-1/2 rounded bg-(--plane-layer-2)" />
                    <span class="h-2.5 w-20 rounded bg-(--plane-layer-2)" />
                  </span>
                </div>
              </Show>
            )}
          </For>
        </div>
      </Match>
      <Match when={!items().length}>
        <p class="px-2 py-12 text-center text-sm text-muted-foreground">
          {props.shows === "clips"
            ? t("No clips of {name} from the last month.", { name: props.channel.name })
            : t("{name} has no past streams on {platform}.", { name: props.channel.name, platform: SOURCE_NAMES[props.channel.source] })}
        </p>
      </Match>
      <Match when={props.shows === "clips"}>
        <div class={layout()}>
          <For each={clips()}>
            {(clip) => (
              <ChannelCard
                item={clip}
                list={props.view === "list"}
                detail={[viewCount(clip.views), clock(clip.seconds), dated(clip.createdAt)]}
                action={t("Edit")}
                badge={found(clip.id) ? t("Opened") : undefined}
                onClick={() => props.onOpenClip(clip)}
              />
            )}
          </For>
        </div>
      </Match>
      <Match when={true}>
        <div class={layout()}>
          <For each={pastStreams()}>
            {(stream) => {
              const clips = () => {
                const now = found(stream.id);
                return now && !isUntouched(now) ? now.clips.filter((clip) => !clip.hidden && !inMore(clip)).length : undefined;
              };
              const link = sourceUrl(stream.id, stream.source);
              const scanning = () => runningScan()?.video?.id === stream.id || [runningScan(), ...queuedScans()].some((scan) => scan?.link === link);
              return (
                <ChannelCard
                  item={stream}
                  list={props.view === "list"}
                  detail={[dated(stream.createdAt), clock(stream.seconds)]}
                  action={clips() === undefined && !scanning() ? t("Find clips") : t("Open")}
                  live={stream.live}
                  done={clips() !== undefined && !scanning()}
                  badge={[stream.live ? t("Live") : "", clips() !== undefined ? t("{count, plural, one {# clip} other {# clips}}", { count: clips()! }) : ""].filter(Boolean).join(" · ") || undefined}
                  onClick={() => props.onFindStream(stream, props.channel)}
                />
              );
            }}
          </For>
        </div>
      </Match>
    </Switch>
  );
}

const dated = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(intlLocale(), { day: "numeric", month: "short" }) : "");

export function viewCount(count: number) {
  const short = new Intl.NumberFormat(intlLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(count);
  return t("{count, plural, one {{views} view} other {{views} views}}", { count, views: short });
}

export function ChannelPicture(props: { channel: Pick<StreamChannel, "source" | "picture"> }) {
  const [broken, setBroken] = createSignal(false);
  return (
    <Show when={props.channel.picture && !broken()} fallback={<SourceMark id={props.channel.source} class="size-5 rounded-full" />}>
      <img src={props.channel.picture!} alt="" class="size-5 shrink-0 rounded-full object-cover" referrerpolicy="no-referrer" onError={() => setBroken(true)} />
    </Show>
  );
}

/** A stream's picture over its whole box, or its platform's mark when it has none. */
export function StreamThumb(props: { item: Pick<ChannelStream, "thumb" | "source">; width: number; markClass: string }) {
  const [broken, setBroken] = createSignal(false);
  const [standIn, setStandIn] = createSignal<string | null>(null);
  const src = () => standIn() ?? sharpPicture(props.item.thumb!, props.width);
  return (
    <Show when={props.item.thumb && !broken()} fallback={<SourceMark id={props.item.source} class={cx("absolute top-1/2 left-1/2 -translate-1/2 rounded-lg", props.markClass)} />}>
      <img
        src={src()}
        alt=""
        loading="lazy"
        referrerpolicy="no-referrer"
        class="absolute inset-0 size-full object-cover"
        onLoad={(event) => event.currentTarget.naturalWidth <= 120 && setStandIn(youtubeStandIn(src()))}
        onError={() => (youtubeStandIn(src()) ? setStandIn(youtubeStandIn(src())) : setBroken(true))}
      />
    </Show>
  );
}

export { CardAction };

/** A picture's edge, lit from above as the homepage's are. */
export const LIT = "pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_1px_0_rgb(255_255_255/0.3),inset_0_0_0_1px_rgb(255_255_255/0.1)]";
/** A card that is all picture, with its words on it. */
export const PICTURE_CARD = "relative aspect-video gap-0 overflow-hidden rounded-xl bg-black p-0 text-[#fff]";
/** Picture cards, as many across as fit. */
export const PICTURE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-3";
/** A size-20 heading over picture cards. */
export const PICTURE_HEADING = "mb-3.5 text-[20px] leading-7 font-medium tracking-[-0.025em] text-foreground";

/** A card's words on its picture, over a fade. `big`: one of the three on top of the page. */
export function PictureWords(props: { title: JSX.Element; detail: JSX.Element[]; big?: boolean }) {
  return (
    <span class="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-[#000]/90 via-[#000]/50 to-transparent px-3.5 pt-14 pb-3.5 text-left text-[#fff]">
      <span class={cx("block truncate font-medium", props.big ? "text-[16px] leading-5.5 tracking-[-0.01em]" : "text-[14px] leading-5")}>{props.title}</span>
      <span class={cx("block truncate text-[#fff]/75 tabular-nums", props.big ? "text-[13px] leading-4.5" : "text-[12px] leading-4")}>
        <For each={props.detail.filter(Boolean)}>
          {(value, index) => (
            <>
              {index() ? " · " : ""}
              {value}
            </>
          )}
        </For>
      </span>
    </span>
  );
}

/** `accent`: the badge is news (a clip not opened yet), in the brand colour. `done`: its clips are found or its videos made, so it steps back behind the ones still to do, with a tick by its badge. */
export function ChannelCard(props: {
  item: ChannelStream;
  detail: JSX.Element[];
  action: string;
  badge?: string;
  accent?: boolean;
  live?: boolean;
  done?: boolean;
  list: boolean;
  /** All picture, with the words on it. */
  picture?: boolean;
  /** One of the three on top of the page. */
  big?: boolean;
  active?: boolean;
  marqueeIndex?: number;
  onClick(event?: MouseEvent): void;
}) {
  const thumb = () => (
    <span class={cx("absolute inset-0 transition-opacity motion-reduce:transition-none", props.done && "opacity-45 group-hover:opacity-100 group-focus-visible:opacity-100")}>
      <StreamThumb item={props.item} width={props.list ? 640 : 1920} markClass={props.list ? "size-6" : "size-9"} />
    </span>
  );
  const title = () => <p class={cx("truncate text-sm font-medium", props.done ? "text-muted-foreground group-hover:text-foreground" : "text-foreground")}>{props.item.title || t("Untitled")}</p>;
  const badge = () => (
    <Show when={props.badge}>
      <span
        class={cx(
          "absolute top-2 left-2 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
          props.accent ? "bg-primary text-primary-foreground" : props.live ? "bg-destructive text-white" : "bg-black/70 text-white",
        )}
      >
        <Show when={props.done && !props.live}>
          <Icon name="confirm-check" class="size-3 text-[#b0ec9c]" />
        </Show>
        {props.badge}
      </span>
    </Show>
  );
  return (
    <Show
      when={props.list || !props.picture}
      fallback={
        <DashboardCardButton class={cx(PICTURE_CARD, props.big && "size-full")} marqueeIndex={props.marqueeIndex} onClick={props.onClick}>
          {thumb()}
          <CardAction label={props.action} />
          {badge()}
          <PictureWords big={props.big} title={props.item.title || t("Untitled")} detail={props.detail} />
          <span class={LIT} />
        </DashboardCardButton>
      }
    >
    <Show
      when={props.list}
      fallback={
        <DashboardCardButton active={props.active} marqueeIndex={props.marqueeIndex} onClick={props.onClick}>
          <DashboardCardPreview class={props.done ? "bg-black" : undefined}>
            {thumb()}
            <CardAction label={props.action} />
            {badge()}
          </DashboardCardPreview>
          <div class="flex min-w-0 flex-col gap-0.5 px-2">
            {title()}
            <p class="truncate text-xs text-muted-foreground">
              <For each={props.detail.filter(Boolean)}>
                {(value, index) => (
                  <>
                    {index() ? " · " : ""}
                    {value}
                  </>
                )}
              </For>
            </p>
          </div>
        </DashboardCardButton>
      }
    >
      <DashboardCardButton class="flex-row items-center gap-4 py-2" active={props.active} marqueeIndex={props.marqueeIndex} onClick={props.onClick}>
        <DashboardCardPreview class={cx("w-28 shrink-0", props.done && "bg-black")}>
          {thumb()}
          <CardAction small label={props.action} />
        </DashboardCardPreview>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          {title()}
          <p class="truncate text-xs text-muted-foreground">
            <Show when={props.badge && props.accent}>
              <span class="mr-1.5 inline-block size-1.5 rounded-full bg-primary align-middle" aria-hidden="true" />
            </Show>
            <Show when={props.done && !props.live}>
              <Icon name="confirm-check" class="mr-1 inline-block size-3 align-[-2px]" />
            </Show>
            <span class={props.live ? "text-destructive" : undefined}>{props.badge}</span>
            {props.badge && props.item.game ? " · " : ""}
            {props.item.game}
          </p>
        </div>
        <For each={props.detail}>
          {(value, index) => (
            <span class={cx("w-20 shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden", index() === props.detail.length - 1 && "pr-2 text-right")}>{value}</span>
          )}
        </For>
      </DashboardCardButton>
    </Show>
    </Show>
  );
}

/** The title and line every Stream Clipper start-page popover opens with. */
export function PopoverHeading(props: { title: string; text?: string }) {
  return (
    <div class="flex flex-col gap-1">
      <p class="text-sm font-medium text-foreground">{props.title}</p>
      <Show when={props.text}>
        <p class="text-xs text-muted-foreground">{props.text}</p>
      </Show>
    </div>
  );
}

/** A channel by its name on the platform picked, or by its link on any. */
export function AddChannel(props: { onAdded(id: string): void; look: "quiet" | "icon" | "row" | "plus" }) {
  const [open, setOpen] = createSignal(false);
  const [source, setSource] = createSignal<StreamSource>("twitch");
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let field: HTMLInputElement | undefined;

  const suggest = createStreamerSuggestions({
    text: name,
    source,
    onPick: (streamer) => {
      setName(streamer.login);
      void add();
    },
  });

  async function add() {
    const typed = name().trim();
    if (!typed || busy()) return;
    setBusy(true);
    setError("");
    try {
      const listing = await fetchChannel(source(), typed);
      const id = streamChannelId(listing.channel.source, listing.channel.login);
      keepListing(id, listing);
      if (!saveStreamChannel(listing.channel)) {
        setError(t("You can add up to {count} channels.", { count: MOST_CHANNELS }));
        return;
      }
      props.onAdded(id);
      setName("");
      setOpen(false);
    } catch (failure) {
      setError(failure instanceof ClipsRefused ? failure.message : t("This channel couldn't be read. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover placement={props.look === "quiet" ? "bottom" : "bottom-start"} open={open()} onOpenChange={setOpen}>
      <Show
        when={props.look === "quiet" || props.look === "row"}
        fallback={
          <PopoverTrigger
            as={Button}
            variant="ghost"
            class={cx("shrink-0 p-0", props.look === "plus" ? "size-6 text-(--plane-text-placeholder)" : "size-7 text-muted-foreground", open() && "bg-accent text-foreground")}
            aria-label={t("Add channel")}
            title={t("Add channel")}
          >
            <Show when={props.look === "plus"} fallback={<Icon name="plus-add" class="size-5" />}>
              <PlaneIcon name="plus" class="size-3.5" />
            </Show>
          </PopoverTrigger>
        }
      >
        <PopoverTrigger as={Button} variant="ghost" class={cx("gap-1 pl-1.5 text-muted-foreground", props.look === "row" && "w-full justify-start", open() && "bg-accent text-foreground")}>
          <Icon name="channel" class="size-5" />
          {t("Add your channel")}
        </PopoverTrigger>
      </Show>
      <PopoverPortal>
        <PopoverContent
          class="z-[10000] w-80 max-w-[calc(100vw-32px)] rounded-xl p-4 shadow-none!"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            field?.focus();
          }}
        >
          <form class="flex flex-col gap-4" onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}>
            <PopoverHeading title={t("Add your channel")} />
            <FieldGroup label={t("Platform")}>
              <Segmented options={PLATFORMS.map((id) => ({ id, label: SOURCE_NAMES[id] }))} value={source()} onChange={setSource} />
            </FieldGroup>
            <div class="relative">
              <Field label={t("Channel")}>
                <StreamerInput ref={(input) => (field = input)} suggest={suggest} class={fieldControl} placeholder={t("Name or link")} value={name()} onText={setName} />
              </Field>
              <StreamerList suggest={suggest} />
            </div>
            <Show when={error()}>
              <p class="text-xs text-destructive" role="alert">
                {error()}
              </p>
            </Show>
            <Button type="submit" class="w-full" disabled={!name().trim() || busy()}>
              {busy() ? t("Looking for it…") : t("Add channel")}
            </Button>
          </form>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
