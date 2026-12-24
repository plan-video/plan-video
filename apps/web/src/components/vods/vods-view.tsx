/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { LogoMark } from "@/components/brand/logo";
import { CARD_GRID, ChannelCard, tabClass, viewCount } from "@/components/clips/channels";
import { SourceGlyph } from "@/components/clips/source-mark";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { TOOLS, ToolIcon } from "@/components/dashboard/home-tools";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { PageSkeleton, StreamCardsSkeleton, VODS_WAITING_KEY } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { askForAccount } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import {
  broadcastDetail,
  MOST_CHANNELS,
  addChannel,
  clockOf,
  daysLeft,
  dismissParts,
  lengthOf,
  loadChannels,
  loadMoments,
  loadParts,
  loadStreams,
  momentsLeft,
  monthOfStreams,
  removeChannel,
  saveChannel,
  twitchChannelInfo,
  type StreamFacts,
  type TwitchBroadcast,
  type VodChannel,
  type VodMoment,
  type VodPart,
  type VodSettings,
  type VodStream,
} from "@/lib/vod-studio";
import { designName, designsOf } from "@/lib/vod-thumbnail";
import { activeWorkspaceId, isSharedId } from "@/lib/workspaces";

import { PILL_MUTED, PILL_PRIMARY, PILL_QUIET, VodPartCard, streamLine, StretchFrame } from "./vod-parts";
import { ChannelPicture, YouTubeSelect } from "./vod-bits";
import { DEFAULT_SETTINGS, VodCtx, agoOf, momentOfCut, settingsOf, useVods, type VodContext, type VodTab } from "./vod-shared";
import { StreamFound } from "./vod-moments";
import { VodStreamView } from "./vod-stream";
import { VodThumbnails } from "./vod-thumbnails";
import { wakeVodNews } from "./vod-news";

const TABS: { id: VodTab; label: () => string }[] = [
  { id: "publish", label: () => t("To publish") },
  { id: "streams", label: () => t("Streams") },
  { id: "thumbnails", label: () => t("Thumbnails") },
];
/** While a part is on its way it's looked at this often; otherwise only for new suggestions. */
const BUSY_EVERY_MS = 5000;
const QUIET_EVERY_MS = 60_000;

/** "twitch.tv/name", a link to it, or the name alone. */
function loginOf(text: string): string {
  const trimmed = text.trim().replace(/^@/, "");
  const match = /(?:^|\/\/|\.)twitch\.tv\/([A-Za-z0-9_]{2,25})/i.exec(trimmed);
  return (match?.[1] ?? trimmed).toLowerCase();
}

const channelKey = (space: string) => `plan.vods-channel.${space}`;

function storedChannel(space: string): string | null {
  try {
    return localStorage.getItem(channelKey(space));
  } catch {
    return null;
  }
}

function rememberChannel(space: string, id: string) {
  try {
    localStorage.setItem(channelKey(space), id);
  } catch {
    // Private windows can refuse storage; the page then opens on the first channel.
  }
}

/** VOD Studio's channels, parts and allowance, for its own page and for its page in Settings. */
export function createVods() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams<{ dashboard?: string; tab?: string; channel?: string; stream?: string; cut?: string; design?: string; at?: string }>();
  const userId = () => auth.user()?.id;
  const workspace = () => activeWorkspaceId();
  const [channels, setChannels] = createSignal<VodChannel[]>([]);
  const [parts, setParts] = createSignal<VodPart[]>([]);
  const [streams, setStreams] = createSignal<VodStream[]>([]);
  const [moments, setMoments] = createSignal<VodMoment[]>([]);
  const [allowance, setAllowance] = createSignal(0);
  const [ever, setEver] = createSignal(false);
  const [loaded, setLoaded] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);

  const [lastChannel, setLastChannel] = createSignal<string | null>(null);

  const channel = () => {
    const list = channels();
    return list.find((one) => one.id === params.channel) ?? list.find((one) => one.id === lastChannel()) ?? list[0] ?? null;
  };
  const refresh = async () => {
    const person = userId();
    if (!person) return;
    const ids = channels().map((one) => one.id);
    const [found, month, heard] = await Promise.all([loadParts(ids), monthOfStreams(person), loadStreams(ids)]);
    // Unchanged parts keep their object, so their rows (and any dialog open on one) stay put.
    const before = new Map(parts().map((part) => [part.id, part]));
    setParts(found.map((part) => {
      const old = before.get(part.id);
      return old && JSON.stringify(old) === JSON.stringify(part) ? old : part;
    }));
    setAllowance(month.allowance);
    setEver(month.ever);
    setStreams(heard);
    setMoments(await loadMoments(heard.map((one) => one.id)));
  };

  createEffect(
    on([userId, workspace], async ([person, space]) => {
      setLoaded(false);
      setChannels([]);
      setParts([]);
      setStreams([]);
      setMoments([]);
      if (!person || isSharedId(space)) {
        setLoaded(true);
        return;
      }
      try {
        setLastChannel(storedChannel(space));
        setChannels(await loadChannels(space));
        await refresh();
        setFailure(null);
      } catch (error) {
        setFailure(error instanceof Error ? error.message : String(error));
      } finally {
        setLoaded(true);
      }
    }),
  );

  // A plan bought, started or changed elsewhere shows here at once.
  createEffect(on(auth.accessLevel, () => loaded() && void refresh().catch(() => {}), { defer: true }));

  createEffect(
    on(channel, (one) => {
      if (one) rememberChannel(workspace(), one.id);
    }),
  );

  createEffect(() => {
    if (channels().length) wakeVodNews();
  });

  // Parts on their way move along on the server; new broadcasts arrive for automatic channels.
  createEffect(() => {
    if (!loaded() || !channels().length) return;
    const busy = parts().some((part) => part.state === "waiting" || part.state === "cutting") || streams().some((one) => one.state !== "ready" && one.state !== "failed");
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh().catch(() => {}), busy ? BUSY_EVERY_MS : QUIET_EVERY_MS);
    onCleanup(() => clearInterval(timer));
  });

  // Settings only changes which channel it shows; anything else opens VOD Studio.
  const go: VodContext["go"] = (next) =>
    setParams({
      ...(next.tab !== undefined || next.stream || next.cut || next.design ? { dashboard: "vods" } : {}),
      tab: next.tab === undefined ? params.tab : next.tab === "publish" ? undefined : next.tab,
      channel: next.channel === undefined ? params.channel : (next.channel ?? undefined),
      stream: next.stream === undefined ? (next.tab ? undefined : params.stream) : (next.stream ?? undefined),
      cut: next.cut === undefined ? undefined : (next.cut ?? undefined),
      design: next.design ?? undefined,
      at: next.at ?? undefined,
    });

  const update = (id: string, patch: Partial<VodChannel>) => setChannels((list) => list.map((one) => (one.id === id ? { ...one, ...patch } : one)));

  const context: VodContext = {
    userId,
    workspace,
    channels,
    channel,
    parts,
    streams,
    moments,
    refresh,
    allowance,
    ever,
    go,
    async saveSettings(patch) {
      const current = channel();
      if (!current) return;
      const settings = { ...current.settings, ...patch };
      update(current.id, { settings });
      await saveChannel(current.id, { settings });
    },
    async setAutomatic(on) {
      const current = channel();
      if (!current) return;
      update(current.id, { automatic: on });
      await saveChannel(current.id, { automatic: on });
    },
    async remove(one) {
      if (!confirm(t("Remove {name} from VOD Studio? Videos already scheduled still go out.", { name: one.twitch_name || one.twitch_login }))) return;
      try {
        await removeChannel(one);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
        return;
      }
      setChannels((list) => list.filter((other) => other.id !== one.id));
      go({ channel: null, stream: null });
      await refresh().catch(() => {});
    },
  };

  return {
    context,
    loaded,
    failure,
    add(channel: VodChannel) {
      setChannels((list) => [...list, channel]);
    },
  };
}

export function DashboardVodsView() {
  const [params] = useSearchParams<{ tab?: string; stream?: string; cut?: string; design?: string }>();
  const { context, loaded, failure, add } = createVods();
  const { channels, channel, parts, workspace, go } = context;
  const tab = (): VodTab => (params.tab === "streams" || params.tab === "thumbnails" ? params.tab : "publish");
  const design = () => (tab() === "thumbnails" && params.design ? (designsOf(settingsOf(channel())).find((one) => one.id === params.design) ?? null) : null);

  const waiting = createMemo(() => {
    const here = parts().filter((part) => part.channel_id === channel()?.id);
    return here.filter((part) => part.state === "suggested").length;
  });

  const [streamDetail] = createResource(() => params.stream, (vod) => broadcastDetail(vod).catch(() => null));
  const streamName = () => (streamDetail.state === "ready" && streamDetail()?.stream.title) || t("Stream");
  const crumbs = () => {
    const list = [{ label: "VOD Studio", icon: "vods" as const, onClick: () => go({ stream: null }) }];
    const open = design();
    if (open) return [...list, { label: t("Thumbnails"), onClick: () => go({ tab: "thumbnails" }) }, { label: designName(open.design) }];
    if (!params.stream) return list;
    return params.cut ? [...list, { label: streamName(), onClick: () => go({ cut: null }) }, { label: params.cut === "new" ? t("Add a part") : momentOfCut(params.cut) ? t("Moment") : t("Change its start and end") }] : [...list, { label: streamName() }];
  };

  return (
    <VodCtx.Provider value={context}>
      <div class="flex h-full min-h-0 flex-col">
        <DashboardPageHeader
          crumbs={crumbs()}
          nav={
            <Show when={channels().length && !params.stream && !design()}>
              <div role="tablist" class="flex min-w-0 items-center gap-0.5 overflow-x-auto">
                <For each={TABS}>
                  {(entry) => (
                    <button type="button" role="tab" aria-selected={tab() === entry.id} class={cx(tabClass(tab() === entry.id), "gap-1.5 px-2")} onClick={() => go({ tab: entry.id, stream: null })}>
                      {entry.label()}
                      <Show when={entry.id === "publish" && waiting()}>
                        <span class="rounded-full bg-(--plane-layer-3) px-1.5 text-[11px] text-muted-foreground tabular-nums">{waiting()}</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          }
        >
          <Show when={channels().length}>
            <ChannelSwitch />
            <SettingsButton />
          </Show>
        </DashboardPageHeader>

        <Switch>
          <Match when={!loaded()}>
            <PageSkeleton kind="vods" />
          </Match>
          <Match when={failure()}>
            <Centered>
              <p class="text-sm text-destructive" role="alert">
                {failure()}
              </p>
            </Centered>
          </Match>
          <Match when={isSharedId(workspace())}>
            <Centered>
              <p class="max-w-sm text-center text-sm text-muted-foreground">{t("VOD Studio works in your own workspaces. Switch to one of yours to send streams to YouTube.")}</p>
            </Centered>
          </Match>
          <Match when={!channels().length || params.tab === "add"}>
            <VodSetup
              streams={context.allowance()}
              ever={context.ever()}
              onAdded={(added) => {
                add(added);
                go({ channel: added.id, tab: "streams", stream: null });
              }}
              onCancel={channels().length ? () => go({ tab: "publish" }) : undefined}
            />
          </Match>
          <Match when={params.stream}>
            {(vod) => <VodStreamView vod={vod()} />}
          </Match>
          <Match when={tab() === "streams"}>
            <VodStreams />
          </Match>
          <Match when={tab() === "thumbnails"}>
            <VodThumbnails />
          </Match>
          <Match when={true}>
            <VodInbox />
          </Match>
        </Switch>
      </div>
    </VodCtx.Provider>
  );
}

const VOD_TOOL = TOOLS.find((tool) => tool.open === "vods")!;

function Centered(props: { children: JSX.Element }) {
  return <div class="flex min-h-0 flex-1 items-center justify-center px-6 pb-[12vh]">{props.children}</div>;
}

function SettingsButton() {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  return (
    <Tooltip placement="bottom" openDelay={120}>
      <TooltipTrigger
        as="button"
        type="button"
        aria-label={t("Settings")}
        class="grid size-7 shrink-0 place-items-center rounded-md text-(--plane-text-tertiary) outline-none press hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring"
        onClick={() => setParams({ dashboard: "vod-settings", channel: vods.channel()?.id, tab: undefined, stream: undefined, cut: undefined })}
      >
        <PlaneIcon name="preferences" class="size-4" />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent>{t("Settings")}</TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

export function ChannelSwitch() {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const nameOf = (one: VodChannel) => one.twitch_name || one.twitch_login;
  return (
    <Show when={vods.channel()}>
      {(current) => (
        <DropdownMenu placement="bottom-end">
          <DropdownMenuTrigger as={PlaneButton} variant="ghost" size="lg" class="min-w-0 gap-1.5 pr-1.5 pl-1 text-(--plane-text-primary)" title={t("Twitch channel")}>
            <ChannelPicture channel={current()} />
            <span class="max-w-36 truncate max-md:hidden">{nameOf(current())}</span>
            <PlaneIcon name="chevron-down" class="size-3.5 text-(--plane-text-placeholder)" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="min-w-52">
              <For each={vods.channels()}>
                {(one) => (
                  <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => vods.go({ channel: one.id, stream: null })}>
                    <ChannelPicture channel={one} />
                    <span class="min-w-0 flex-1 truncate">{nameOf(one)}</span>
                    <Show when={one.id === current().id}>
                      <PlaneIcon name="check" class="size-3.5" />
                    </Show>
                  </DropdownMenuItem>
                )}
              </For>
              <DropdownMenuSeparator />
              <Show when={vods.channels().length < MOST_CHANNELS}>
                <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => setParams({ dashboard: "vods", tab: "add", stream: undefined, thumbnail: undefined })}>
                  <span class="grid size-5 place-items-center"><PlaneIcon name="plus" class="size-4" /></span>
                  {t("Add a Twitch channel")}
                </DropdownMenuItem>
              </Show>
              <DropdownMenuItem variant="destructive" class="gap-2" onSelect={() => void vods.remove(current())}>
                <span class="grid size-5 place-items-center"><PlaneIcon name="trash" class="size-4 text-destructive" /></span>
                <span class="min-w-0 flex-1 truncate">{t("Remove {name}", { name: nameOf(current()) })}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      )}
    </Show>
  );
}

/** The first look: which Twitch channel, sent to which YouTube channel. */
function VodSetup(props: { streams: number; ever: boolean; onAdded(channel: VodChannel): void; onCancel?: () => void }) {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const youtube = () => connectionsFor("youtube");
  const [login, setLogin] = createSignal("");
  const [account, setAccount] = createSignal<string | undefined>(youtube()[0]?.id);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  createEffect(() => !account() && youtube()[0] && setAccount(youtube()[0].id));

  const submit = async () => {
    const name = loginOf(login());
    if (!name) return;
    const person = auth.user()?.id;
    if (!person) {
      askForAccount({ reason: "vods" });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const settings: VodSettings = { ...DEFAULT_SETTINGS, account: account(), thumbnail: null };
      props.onAdded(await addChannel(person, activeWorkspaceId(), name, settings));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-16 pb-[max(7rem,22vh)] max-md:px-4 max-md:pt-10">
      <div class="my-auto flex w-full flex-col items-center">
        <LogoMark class="size-10 text-foreground max-md:size-8" />
        <h2 class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">{t("Send your streams to YouTube")}</h2>
        <p class="mt-3 max-w-md text-center text-sm text-balance text-muted-foreground">
          {t("Post full streams or just the best moments. Add the chat, make thumbnails and schedule it all here.")}
        </p>

        <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
          <form
            class="flex h-14 items-center gap-2 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) px-3 transition-colors focus-within:border-(--plane-border-strong)"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <SourceGlyph id="twitch" class="ml-1 size-4 shrink-0" />
            <input
              type="text"
              class="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
              value={login()}
              onInput={(event) => setLogin(event.currentTarget.value)}
              placeholder={t("Your Twitch channel")}
              aria-label={t("Twitch channel")}
              spellcheck={false}
              autocomplete="off"
              autofocus
            />
            <Button
              type="submit"
              class="size-8 shrink-0 rounded-full p-0 disabled:bg-transparent disabled:text-(--plane-text-placeholder) disabled:opacity-100 disabled:shadow-none disabled:ring-1 disabled:ring-(--plane-border-strong)"
              disabled={!loginOf(login()) || !account() || busy()}
              aria-busy={busy()}
              aria-label={t("Add channel")}
              title={t("Add channel")}
            >
              <Icon name={busy() ? "spinner-loader" : "arrow-top"} class={busy() ? "size-4 animate-spin" : "size-4"} />
            </Button>
          </form>
          <div class="mx-4 flex min-h-10 flex-wrap items-center gap-3 rounded-b-xl border border-t-0 border-(--plane-border-subtle) bg-(--plane-layer-1) px-2 py-2 text-xs">
            <Show
              when={youtube().length}
              fallback={
                <>
                  <span class="text-muted-foreground">{t("Connect the YouTube channel your streams go to.")}</span>
                  <button type="button" class={cx(PILL_MUTED, "ml-auto h-8 px-3.5 text-[13px]")} onClick={() => setParams({ dashboard: "connections", tab: undefined, stream: undefined, channel: undefined })}>
                    {t("Connect YouTube")}
                  </button>
                </>
              }
            >
              <span class="flex items-center gap-2 text-muted-foreground">
                <SourceGlyph id="youtube" class="size-3.5" />
                {t("Sent to")}
              </span>
              <YouTubeSelect class="w-56" accounts={youtube()} value={account()} onChange={setAccount} />
              <span class="ml-auto text-muted-foreground">{props.ever ? t("1 stream to try on Free") : t("{count} streams a month on your plan", { count: props.streams })}</span>
            </Show>
          </div>
          <Show when={error()}>
            <p class="mt-3 text-center text-xs text-destructive" role="alert">
              {error()}
            </p>
          </Show>
          <Show when={props.onCancel}>
            {(cancel) => (
              <div class="mt-4 flex justify-center">
                <button type="button" class={PILL_QUIET} onClick={() => cancel()()}>
                  {t("Cancel")}
                </button>
              </div>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}

/** Where a heard stream is up to, in a few words: strong once it has moments waiting. */
function hearingNote(heard: VodStream, moments: number): { text: string; strong: boolean } | null {
  if (heard.state === "waiting") return { text: t("Next in line"), strong: false };
  if (heard.state === "hearing") return { text: t("Listening · {percent}%", { percent: Math.floor((100 * heard.heard_s) / Math.max(1, heard.seconds)) }), strong: false };
  if (heard.state === "finding") return { text: t("Picking the moments"), strong: false };
  if (heard.state === "failed") return { text: t("Couldn't be heard"), strong: false };
  return moments ? { text: t("{count, plural, one {# moment} other {# moments}}", { count: moments }), strong: true } : null;
}

/** What's ready to go out: the streams down the side as Clip Studio lists clips, the open one's videos beside them. Moments stay on the stream's page until one is made a video. */
function VodInbox() {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const [showDismissed, setShowDismissed] = createSignal(false);
  const [picked, setPicked] = createSignal<string | null>(null);
  const unsent = (part: VodPart) => part.state !== "done";
  const mine = () => vods.parts().filter((part) => part.channel_id === vods.channel()?.id);
  const shown = () => mine().filter((part) => (showDismissed() ? part.state === "dismissed" : part.state !== "dismissed" && unsent(part)));
  const heardHere = () => (showDismissed() ? [] : vods.streams().filter((one) => one.channel_id === vods.channel()?.id));
  const heardOf = (vod: string) => heardHere().find((one) => one.vod === vod);
  const momentsOf = (vod: string) => {
    const heard = heardOf(vod);
    return heard ? momentsLeft(heard, vods.moments(), mine()) : [];
  };
  // Keyed by broadcast id, so a reload doesn't remount the cards (and close a dialog open on one).
  const streams = createMemo(
    () => [...new Set(shown().map((part) => part.vod))].sort((a, b) => Number(BigInt(b) - BigInt(a))),
    undefined,
    { equals: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]) },
  );
  const partsOf = (vod: string) => shown().filter((part) => part.vod === vod).sort((a, b) => a.start_s - b.start_s);
  const factsOf = (vod: string): StreamFacts => partsOf(vod)[0]?.stream ?? {};
  const open = () => (picked() && streams().includes(picked()!) ? picked()! : streams()[0] ?? null);
  const dismissed = () => mine().filter((part) => part.state === "dismissed").length;
  const waitingIn = (vod: string) => partsOf(vod).filter((part) => part.state === "suggested" || part.state === "failed");
  createEffect(() => {
    if (showDismissed()) return;
    const count = streams().length;
    try {
      localStorage.setItem(VODS_WAITING_KEY, String(count));
    } catch {
      // Only the loading skeleton reads it.
    }
  });

  const dismissAll = async (vod: string) => {
    const ids = waitingIn(vod).map((part) => part.id);
    try {
      await dismissParts(ids, true);
      await vods.refresh();
      toast(t("{count, plural, one {# part dismissed} other {# parts dismissed}}", { count: ids.length }), {
        action: { label: t("Undo"), onClick: () => void dismissParts(ids, false).then(vods.refresh) },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Show
      when={streams().length}
      fallback={
        <Centered>
          <div class="flex max-w-sm flex-col items-center text-center">
            <ToolIcon hue={VOD_TOOL.hue} icon={VOD_TOOL.icon} class="size-14" />
            <h2 class="mt-5 text-[24px] leading-tight font-normal tracking-[-0.02em] text-foreground">{showDismissed() ? t("Nothing dismissed") : t("Nothing to publish yet")}</h2>
            <p class="mt-2 text-sm text-balance text-muted-foreground">
              <Show when={!showDismissed()} fallback={t("Dismissed parts. Bring one back to publish it.")}>
                <Show when={vods.channel()?.automatic} fallback={t("Open a stream to pick its parts, or turn on automatic replays in Settings.")}>
                  {t("New streams wait here once they end.")}
                </Show>
              </Show>
            </p>
            <div class="mt-6 flex gap-2">
              <Show when={showDismissed()}>
                <button type="button" class={PILL_MUTED} onClick={() => setShowDismissed(false)}>
                  {t("Back to To publish")}
                </button>
              </Show>
              <Show when={!showDismissed() && dismissed()}>
                <button type="button" class={PILL_QUIET} onClick={() => setShowDismissed(true)}>
                  {t("Dismissed ({count})", { count: dismissed() })}
                </button>
              </Show>
              <Show when={!showDismissed() && !vods.channel()?.automatic}>
                <button type="button" class={PILL_MUTED} onClick={() => setParams({ dashboard: "vod-settings", tab: undefined, stream: undefined })}>
                  {t("Settings")}
                </button>
              </Show>
              <button type="button" class={PILL_PRIMARY} onClick={() => vods.go({ tab: "streams" })}>
                {t("Pick a stream")}
              </button>
            </div>
          </div>
        </Centered>
      }
    >
      <div class="flex min-h-0 flex-1 overflow-hidden">
        <aside class={cx("flex w-[clamp(264px,16vw,340px)] shrink-0 flex-col border-r border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-r-0", picked() && "max-lg:hidden")}>
          <div class="flex h-11 shrink-0 items-center gap-2 border-b border-(--plane-border-subtle) pr-2 pl-4">
            <p class="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{showDismissed() ? t("Dismissed") : t("Streams")}</p>
            <Show when={dismissed() || showDismissed()}>
              <button
                type="button"
                aria-pressed={showDismissed()}
                title={showDismissed() ? t("Back to To publish") : t("Dismissed ({count})", { count: dismissed() })}
                aria-label={showDismissed() ? t("Back to To publish") : t("Dismissed ({count})", { count: dismissed() })}
                class="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xxs text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-ring aria-pressed:bg-accent aria-pressed:text-foreground"
                onClick={() => {
                  setShowDismissed((on) => !on);
                  setPicked(null);
                }}
              >
                <Icon name={showDismissed() ? "eye-on" : "eye-off"} class="size-3.5" />
                <Show when={!showDismissed()}>{dismissed()}</Show>
              </button>
            </Show>
          </div>
          <ul class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
            <For each={streams()}>
              {(vod) => {
                const facts = () => factsOf(vod);
                const left = () => daysLeft(facts().expiresAt);
                const note = () => {
                  const heard = heardOf(vod);
                  return heard && heard.state !== "ready" ? hearingNote(heard, 0) : null;
                };
                return (
                  <li>
                    <button
                      type="button"
                      aria-current={open() === vod ? "true" : undefined}
                      class="flex w-full items-stretch gap-2.5 rounded-lg p-1.5 text-left outline-none press focus-ring"
                      classList={{ "bg-(--plane-layer-2)": open() === vod, "hover:bg-(--plane-layer-1)": open() !== vod }}
                      onClick={() => setPicked(vod)}
                    >
                      <span class="relative aspect-video w-[clamp(96px,38%,144px)] shrink-0 overflow-hidden rounded-md bg-(--plane-layer-3)">
                        <Show
                          when={facts().thumb}
                          fallback={<Show when={partsOf(vod)[0]}>{(part) => <StretchFrame vod={vod} start={part().start_s} end={part().end_s} fallback={null} />}</Show>}
                        >
                          {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" />}
                        </Show>
                        <Show when={facts().seconds}>
                          {(seconds) => <span class="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-[10px] font-medium text-white tabular-nums">{lengthOf(seconds())}</span>}
                        </Show>
                      </span>
                      <span class="flex min-w-0 flex-1 flex-col justify-between gap-0.5 pb-1">
                        <span class="line-clamp-2 text-xs font-medium text-foreground">{facts().title || t("Stream")}</span>
                        <span class="flex min-w-0 items-center gap-1.5 text-xxs text-muted-foreground tabular-nums">
                          <Show when={partsOf(vod).length}>
                            <span class="shrink-0">{t("{count, plural, one {# part} other {# parts}}", { count: partsOf(vod).length })}</span>
                          </Show>
                          <Show when={note()}>
                            {(shown) => (
                              <span class={cx("truncate", shown().strong && "font-medium text-primary")}>
                                {partsOf(vod).length ? "· " : ""}
                                {shown().text}
                              </span>
                            )}
                          </Show>
                          <Show when={left() !== null && left()! <= 7}>
                            <span class={left()! <= 3 ? "font-medium text-primary" : undefined}>· {t("{count, plural, one {# day left} other {# days left}}", { count: left()! })}</span>
                          </Show>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              }}
            </For>
          </ul>
        </aside>

        <Show when={open()}>
          {(vod) => {
            const list = () => partsOf(vod());
            const facts = () => factsOf(vod());
            const moments = () => momentsOf(vod());
            return (
              <section class={cx("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto", !picked() && "max-lg:hidden")}>
                <div class="flex items-start gap-4 px-8 pt-8 max-lg:px-4 max-lg:pt-5">
                  <div class="min-w-0 flex-1">
                    <button type="button" class="mb-3 flex items-center gap-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-ring lg:hidden" onClick={() => setPicked(null)}>
                      <Icon name="chevron-left" class="size-4" />
                      {t("Streams")}
                    </button>
                    <h2 class="line-clamp-2 text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-balance text-foreground max-lg:text-[22px]">{facts().title || t("Stream")}</h2>
                    <p class="mt-1.5 text-[15px] text-muted-foreground tabular-nums">{streamLine({ stream: facts() })}</p>
                  </div>
                  <div class="flex shrink-0 items-center gap-2 pt-1 max-sm:hidden">
                    <Show when={!showDismissed() && waitingIn(vod()).length > 1}>
                      <button type="button" class={PILL_QUIET} onClick={() => void dismissAll(vod())}>
                        {t("Dismiss all")}
                      </button>
                    </Show>
                    <button type="button" class={PILL_MUTED} onClick={() => vods.go({ stream: vod() })}>
                      {t("Cut it yourself")}
                    </button>
                  </div>
                </div>
                <div class="flex flex-col gap-6 px-8 pt-6 pb-12 max-lg:px-4">
                  <div class="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] content-start gap-x-4 gap-y-6">
                    <For each={list()}>{(part) => <VodPartCard part={part} onEdit={() => vods.go({ stream: vod(), cut: part.id })} />}</For>
                  </div>
                  <Show when={moments().length ? heardOf(vod()) : undefined}>
                    {(heard) => (
                      <StreamFound
                        heading={
                          <h3 class="flex items-center gap-2 text-[15px] font-medium text-foreground">
                            {t("Found in this stream")}
                            <span class="font-normal text-muted-foreground tabular-nums">{moments().length}</span>
                          </h3>
                        }
                        vod={vod()}
                        seconds={facts().seconds ?? 0}
                        facts={facts()}
                        heard={heard()}
                        found={vods.moments().filter((moment) => moment.stream_id === heard().id)}
                        left={moments()}
                        saved={mine().filter((part) => part.vod === vod() && part.state !== "dismissed")}
                        playsGames={false}
                      />
                    )}
                  </Show>
                </div>
              </section>
            );
          }}
        </Show>
      </div>
    </Show>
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

/** The channel's latest broadcasts on Twitch. */
function VodStreams() {
  const vods = useVods();
  const [listing] = createResource(
    () => vods.channel()?.twitch_login,
    (login) => twitchChannelInfo(login),
  );
  const noteOf = (vod: string) => {
    const heard = vods.streams().find((one) => one.vod === vod && one.channel_id === vods.channel()?.id);
    return heard ? hearingNote(heard, momentsLeft(heard, vods.moments(), vods.parts()).length) : null;
  };
  const sentOf = (vod: string) => vods.parts().filter((part) => part.vod === vod && part.channel_id === vods.channel()?.id && (part.state === "done" || part.state === "waiting" || part.state === "cutting")).length;

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-16 max-md:px-3">
      <Switch>
        <Match when={listing.loading}>
          <StreamCardsSkeleton />
        </Match>
        <Match when={listing.error}>
          <p class="text-center text-sm text-destructive" role="alert">
            {listing.error instanceof Error ? listing.error.message : t("Twitch didn't answer. Try again in a moment.")}
          </p>
        </Match>
        <Match when={listing()}>
          {(found) => (
            <Show
              when={found().streams.length}
              fallback={<p class="mx-auto max-w-sm pt-16 text-center text-sm text-muted-foreground">{t("{name} has no past broadcasts. Twitch only keeps them when the streamer turns that on.", { name: found().channel.name })}</p>}
            >
              <div class={CARD_GRID}>
                <For each={found().streams}>
                  {(stream) => {
                    const left = daysLeft(stream.expiresAt);
                    const sent = sentOf(stream.id);
                    const note = () => noteOf(stream.id);
                    return (
                      <ChannelCard
                        item={{ ...stream, source: "twitch" }}
                        list={false}
                        badge={stream.live ? t("Live") : sent ? t("{count, plural, one {# part sent} other {# parts sent}}", { count: sent }) : note() ? note()!.text : left !== null && left <= 3 ? t("{count, plural, one {# day left} other {# days left}}", { count: left }) : undefined}
                        accent={stream.live || (!sent && (note() ? note()!.strong : left !== null && left <= 3))}
                        corners={{ topLeft: clockOf(stream.seconds), bottomLeft: typeof stream.views === "number" ? viewCount(stream.views) : undefined, bottomRight: agoOf(stream.createdAt) }}
                        detail={[(stream.game || stream.games?.length) && <Categories stream={stream} />]}
                        onClick={() => vods.go({ stream: stream.id })}
                      />
                    );
                  }}
                </For>
              </div>
            </Show>
          )}
        </Match>
      </Switch>
    </div>
  );
}
