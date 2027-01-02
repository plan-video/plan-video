/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { tabClass } from "@/components/clips/channels";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { quietTitle } from "@/lib/stream-clips";
import {
  MOST_CHANNELS,
  loadChannels,
  loadMoments,
  loadParts,
  loadStreams,
  monthOfStreams,
  removeChannel,
  saveChannel,
  takeNewStreams,
  type VodChannel,
  type VodMoment,
  type VodPart,
  type VodPrivacy,
  type VodStream,
} from "@/lib/vod-studio";
import { designIdOf, designName, designsOf, starterOf } from "@/lib/vod-thumbnail";
import { activeWorkspaceId, isSharedId } from "@/lib/workspaces";

import { AutoPublishMark } from "./vod-auto-publish";
import { ChannelPicture } from "./vod-bits";
import { FollowStart } from "./vod-follow";
import { VodCtx, channelName, settingsOf, useVods, type VodContext, type VodTab } from "./vod-shared";
import { createListings } from "./vod-listings";
import { StreamsMenu, VodStreams, rowsOf } from "./vod-streams";
import { VodThumbnails } from "./vod-thumbnails";
import { wakeVodNews } from "./vod-news";
import { VodWorkspace } from "./vod-workspace";

const TABS: { id: VodTab; label: () => string }[] = [
  { id: "streams", label: () => t("Streams") },
  { id: "thumbnails", label: () => t("Thumbnails") },
];
/** While a part is on its way it's looked at this often; otherwise only for new suggestions. */
const BUSY_EVERY_MS = 5000;
const QUIET_EVERY_MS = 60_000;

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
  const [left, setLeft] = createSignal(0);
  const [ever, setEver] = createSignal(false);
  const [loaded, setLoaded] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);

  const [lastChannel, setLastChannel] = createSignal<string | null>(null);

  const channel = () => {
    const list = channels();
    return list.find((one) => one.id === params.channel) ?? list.find((one) => one.id === lastChannel()) ?? list[0] ?? null;
  };
  const picked = () => channels().find((one) => one.id === params.channel) ?? (channels().length === 1 ? channels()[0] : null);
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
    setLeft(Math.max(0, month.allowance - month.counted.length));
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
      if (!one) return;
      setLastChannel(one.id);
      rememberChannel(workspace(), one.id);
    }),
  );

  createEffect(() => {
    if (channels().length) wakeVodNews();
  });

  // Parts on their way move along on the server; new broadcasts arrive from auto-scanned streamers.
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
      tab: next.tab === undefined ? params.tab : next.tab === "streams" ? undefined : next.tab,
      channel: next.channel === undefined ? params.channel : (next.channel ?? undefined),
      stream: next.stream === undefined ? (next.tab ? undefined : params.stream) : (next.stream ?? undefined),
      cut: next.cut === undefined ? undefined : (next.cut ?? undefined),
      design: next.design ?? undefined,
      at: next.at ?? undefined,
    });

  const takeNew = async () => {
    await takeNewStreams();
    await refresh().catch(() => {});
  };

  const update = (id: string, patch: Partial<VodChannel>) => setChannels((list) => list.map((one) => (one.id === id ? { ...one, ...patch } : one)));

  let saving: Promise<void> = Promise.resolve();

  const context: VodContext = {
    userId,
    workspace,
    channels,
    channel,
    picked,
    parts,
    streams,
    moments,
    refresh,
    allowance,
    left,
    ever,
    go,
    async saveSettings(patch, id) {
      const current = id ? channels().find((one) => one.id === id) : channel();
      if (!current) return;
      const settings = { ...current.settings, ...patch };
      update(current.id, { settings });
      // One at a time, each with the latest: two quick changes could otherwise arrive the wrong way round.
      const saved = saving.then(() => saveChannel(current.id, { settings: channels().find((one) => one.id === current.id)?.settings ?? settings }));
      saving = saved.catch(() => {});
      await saved;
    },
    showFaces(faces, id) {
      const current = channels().find((one) => one.id === id);
      if (current) update(id, { settings: { ...current.settings, faces } });
    },
    async autoScan(one, on) {
      update(one.id, { automatic: on });
      try {
        await saveChannel(one.id, { automatic: on });
      } catch (error) {
        update(one.id, { automatic: !on });
        throw error;
      }
      if (on) void takeNew();
    },
    async autoPublish(one, publish) {
      // Sent by itself, a video needs a YouTube channel, so the first one connected is picked if none is yet.
      const accounts = connectionsFor("youtube");
      const account = publish && !accounts.some((found) => found.id === one.settings.account) ? accounts[0]?.id : undefined;
      // The first time, its thumbnail is the design New post starts from, when the person has made one.
      const thumbnail = publish && one.settings.autoThumbnail === undefined && designsOf(one.settings).length > 1 ? designIdOf(starterOf(one.settings)) : undefined;
      const settings = { ...one.settings, ...(account ? { account } : {}), ...(thumbnail ? { autoThumbnail: thumbnail } : {}) };
      const patch: { publish: VodPrivacy | null; settings?: VodChannel["settings"] } = { publish, ...(account || thumbnail ? { settings } : {}) };
      update(one.id, patch);
      try {
        await saveChannel(one.id, patch);
      } catch (error) {
        update(one.id, { publish: one.publish, settings: one.settings });
        throw error;
      }
    },
    async remove(one) {
      if (!confirm(t("Remove {name} from VOD Studio? Videos already scheduled still go out.", { name: channelName(one) }))) return;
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
  const [params] = useSearchParams<{ tab?: string; stream?: string; design?: string }>();
  const vods = createVods();
  const { loaded, failure } = vods;
  return (
    <VodCtx.Provider value={vods.context}>
      <VodPages loaded={loaded()} failure={failure()} adding={params.tab === "add"} onAdded={vods.add} />
    </VodCtx.Provider>
  );
}

function VodPages(props: { loaded: boolean; failure: string | null; adding: boolean; onAdded(channel: VodChannel): void }) {
  const [params, setParams] = useSearchParams<{ tab?: string; stream?: string; design?: string }>();
  const vods = useVods();
  const { channels, channel, workspace, go } = vods;
  const tab = (): VodTab => (params.tab === "thumbnails" ? "thumbnails" : "streams");
  const design = () => (tab() === "thumbnails" && params.design ? (designsOf(settingsOf(channel())).find((one) => one.id === params.design) ?? null) : null);

  const home = () => tab() === "streams" && !params.stream;
  const onDesigns = () => tab() === "thumbnails" && !params.stream && !design();
  // A design closes to the thumbnails it was opened from: everyone's, or one streamer's.
  let everyones = true;
  createEffect(() => {
    if (tab() === "thumbnails" && !params.design) everyones = !vods.picked();
  });
  const toDesigns = () => go({ tab: "thumbnails", ...(everyones ? { channel: null } : {}) });
  // Read for the open stream too: the menu on its name lists the channel's others.
  const listings = createListings(() => (home() || (onDesigns() && !vods.picked()) ? channels() : [channel()].filter((one) => one !== null)).map((one) => one.twitch_login));
  const rows = createMemo(() => rowsOf(vods, listings, channel()));
  const [title, setTitle] = createSignal<{ vod: string; title: string }>();
  // Memos, as a crumb made again would close the menu open on it.
  const openTitle = createMemo(() => {
    const loaded = title();
    const found = loaded && loaded.vod === params.stream ? loaded.title : rows().find((row) => row.vod === params.stream)?.facts.title;
    return quietTitle(found || t("Stream"));
  });
  const streamsMenu = () => <StreamsMenu rows={rows()} open={params.stream ?? ""} />;

  /** A stream open fills the page with its own panels, as one does in Clip Studio. */
  const onStream = createMemo(() => !!params.stream && (!props.loaded || (channels().length > 0 && !props.failure && !isSharedId(workspace()))));
  /** A thumbnail open does too. */
  const inPanels = () => onStream() || (!!params.design && tab() === "thumbnails" && (!props.loaded || !!design()));
  const onTabs = () => channels().length > 0 && !params.stream && !design();
  const crumbs = createMemo(() => {
    const list = [{ label: "VOD Studio", icon: "vods" as const, onClick: () => go({ tab: "streams", stream: null, channel: null }) }];
    const open = design();
    if (open) return [...list, { label: t("Thumbnails"), onClick: toDesigns }, { label: designName(open.design) }];
    return params.stream ? [...list, { label: openTitle(), menu: onStream() ? streamsMenu : undefined }] : list;
  });

  const open = (one: VodChannel) => go({ channel: one.id, tab: "streams", stream: null });
  const [fresh, setFresh] = createSignal<string | null>(null);
  const follow = (one: VodChannel) => {
    setFresh(one.id);
    props.onAdded(one);
  };

  /** `docked`: on top of an open stream's picture, in its panel. */
  const header = (docked = false) => (
    <DashboardPageHeader
      crumbs={crumbs()}
      bare={inPanels()}
      docked={docked}
      noPhoneCrumbs={onTabs()}
      nav={
        <Show when={onTabs()}>
          <div role="tablist" class="flex min-w-0 items-center gap-0.5 overflow-x-auto">
            <For each={TABS}>
              {(entry) => (
                <button type="button" role="tab" aria-selected={tab() === entry.id} class={cx(tabClass(tab() === entry.id), "gap-1.5 px-2")} onClick={() => go({ tab: entry.id, stream: null, ...(entry.id === "streams" ? { channel: null } : {}) })}>
                  {entry.label()}
                </button>
              )}
            </For>
          </div>
        </Show>
      }
    >
      <Show when={channels().length}>
        <div class="flex min-w-0 items-center gap-1">
          <Show when={onStream()}>
            <PlaneButton variant="ghost" class="gap-1.5 text-[11px] max-md:hidden" onClick={() => go({ tab: "thumbnails" })}>
              <PlaneIcon name="picture" class="size-3.5" />
              {t("Thumbnails")}
            </PlaneButton>
          </Show>
          <Show when={!home()}>
            <ChannelSwitch small={inPanels()} all={onDesigns()} />
          </Show>
          <SettingsButton />
        </div>
      </Show>
    </DashboardPageHeader>
  );
  const docked = () => header(true);

  return (
    <div class="flex h-full min-h-0 flex-col">
      <Show when={!onStream()}>{header()}</Show>

      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Switch>
          <Match when={!props.loaded}>
            <PageSkeleton kind={onStream() ? "vod-stream" : inPanels() ? "vod-thumbnail" : tab() === "thumbnails" ? "vod-thumbnails" : "vods"} head={onStream() ? docked : undefined} />
          </Match>
          <Match when={props.failure}>
            <Centered>
              <p class="text-sm text-destructive" role="alert">
                {props.failure}
              </p>
            </Centered>
          </Match>
          <Match when={isSharedId(workspace())}>
            <Centered>
              <p class="max-w-sm text-center text-sm text-muted-foreground">{t("VOD Studio works in your own workspaces. Switch to one of yours to send streams to YouTube.")}</p>
            </Centered>
          </Match>
          <Match when={!channels().length}>
            <FollowStart onAdded={follow} onOpen={open} />
          </Match>
          <Match when={params.stream}>{(vod) => <VodWorkspace vod={vod()} rows={rows()} onTitle={(title) => setTitle({ vod: vod(), title })} head={docked} />}</Match>
          <Match when={tab() === "thumbnails"}>
            <VodThumbnails rows={rows()} listings={listings} onClose={toDesigns} />
          </Match>
          <Match when={true}>
            <VodStreams
              listings={listings}
              onAdded={follow}
              onOpen={open}
              focus={props.adding}
              onFocus={() => setParams({ tab: undefined }, { replace: true })}
              fresh={fresh()}
              onFresh={() => setFresh(null)}
            />
          </Match>
        </Switch>
      </div>
    </div>
  );
}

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

/** `all`: the page can show everyone's at once. */
export function ChannelSwitch(props: { small?: boolean; all?: boolean }) {
  const vods = useVods();
  const everyone = () => !!props.all && !vods.picked();
  const [, setParams] = useSearchParams();
  return (
    <Show when={vods.channel()}>
      {(current) => (
        <DropdownMenu placement="bottom-end">
          <DropdownMenuTrigger as={PlaneButton} variant="ghost" size={props.small ? "base" : "lg"} class={cx("min-w-0 gap-1.5 pr-1.5 pl-1 text-(--plane-text-primary)", props.small && "text-[11px]")} title={t("Twitch channel")}>
            <Show when={!everyone()} fallback={<span class="pl-1">{t("All")}</span>}>
              <ChannelPicture channel={current()} />
              <span class="max-w-36 truncate max-md:hidden">{channelName(current())}</span>
            </Show>
            <PlaneIcon name="chevron-down" class="size-3.5 text-(--plane-text-placeholder)" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="min-w-52">
              <Show when={props.all && vods.channels().length > 1}>
                <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => vods.go({ channel: null, stream: null })}>
                  <span class="min-w-0 flex-1 truncate">{t("All")}</span>
                  <Show when={everyone()}>
                    <PlaneIcon name="check" class="size-3.5" />
                  </Show>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </Show>
              <For each={vods.channels()}>
                {(one) => (
                  <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => vods.go({ channel: one.id, stream: null })}>
                    <ChannelPicture channel={one} />
                    <span class="min-w-0 flex-1 truncate">{channelName(one)}</span>
                    <Show when={one.automatic}>
                      <span class="shrink-0 text-[11px] text-muted-foreground">{t("Auto-scan")}</span>
                    </Show>
                    <AutoPublishMark channel={one} />
                    <Show when={!everyone() && one.id === current().id}>
                      <PlaneIcon name="check" class="size-3.5" />
                    </Show>
                  </DropdownMenuItem>
                )}
              </For>
              <DropdownMenuSeparator />
              <Show when={vods.channels().length < MOST_CHANNELS}>
                <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => setParams({ dashboard: "vods", tab: "add", stream: undefined, thumbnail: undefined })}>
                  <span class="grid size-5 place-items-center"><PlaneIcon name="plus" class="size-4" /></span>
                  {t("Follow a streamer")}
                </DropdownMenuItem>
              </Show>
              <Show when={!everyone()}>
                <DropdownMenuItem variant="destructive" class="gap-2" onSelect={() => void vods.remove(current())}>
                  <span class="grid size-5 place-items-center"><PlaneIcon name="trash" class="size-4 text-destructive" /></span>
                  <span class="min-w-0 flex-1 truncate">{t("Remove {name}", { name: channelName(current()) })}</span>
                </DropdownMenuItem>
              </Show>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      )}
    </Show>
  );
}
