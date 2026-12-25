/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { LogoMark } from "@/components/brand/logo";
import { tabClass } from "@/components/clips/channels";
import { SourceGlyph } from "@/components/clips/source-mark";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipPortal, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { askForAccount } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { connectionsFor } from "@/lib/social-connections";
import { quietTitle } from "@/lib/stream-clips";
import {
  MOST_CHANNELS,
  addChannel,
  loadChannels,
  loadMoments,
  loadParts,
  loadStreams,
  monthOfStreams,
  removeChannel,
  saveChannel,
  twitchChannelInfo,
  type VodChannel,
  type VodMoment,
  type VodPart,
  type VodSettings,
  type VodStream,
} from "@/lib/vod-studio";
import { designName, designsOf } from "@/lib/vod-thumbnail";
import { activeWorkspaceId, isSharedId } from "@/lib/workspaces";

import { PILL_MUTED, PILL_QUIET } from "./vod-parts";
import { ChannelPicture, YouTubeSelect } from "./vod-bits";
import { DEFAULT_SETTINGS, VodCtx, settingsOf, useVods, type VodContext, type VodTab } from "./vod-shared";
import { StreamsMenu, VodStreams, createStreamRows } from "./vod-streams";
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
      tab: next.tab === undefined ? params.tab : next.tab === "streams" ? undefined : next.tab,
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
  const [params] = useSearchParams<{ tab?: string; stream?: string; design?: string }>();
  const vods = useVods();
  const { channels, channel, workspace, go } = vods;
  const tab = (): VodTab => (params.tab === "thumbnails" ? "thumbnails" : "streams");
  const design = () => (tab() === "thumbnails" && params.design ? (designsOf(settingsOf(channel())).find((one) => one.id === params.design) ?? null) : null);

  // Kept while a stream is open: the menu on its name lists the same ones.
  const [listing, { refetch }] = createResource(
    () => channel()?.twitch_login,
    (login) => twitchChannelInfo(login),
  );
  const rows = createStreamRows(listing);
  const [title, setTitle] = createSignal<{ vod: string; title: string }>();
  // Memos, as a crumb made again would close the menu open on it.
  const openTitle = createMemo(() => {
    const loaded = title();
    const found = loaded && loaded.vod === params.stream ? loaded.title : rows().find((row) => row.vod === params.stream)?.facts.title;
    return quietTitle(found || t("Stream"));
  });
  const streamsMenu = () => <StreamsMenu rows={rows()} open={params.stream ?? ""} />;

  /** A stream open fills the page with its own panels, as one does in Clip Studio. */
  const onStream = createMemo(() => !!params.stream && !props.adding && (!props.loaded || (channels().length > 0 && !props.failure && !isSharedId(workspace()))));
  /** A thumbnail open does too. */
  const inPanels = () => onStream() || (!!params.design && tab() === "thumbnails" && !props.adding && (!props.loaded || !!design()));
  const onTabs = () => channels().length > 0 && !props.adding && !params.stream && !design();
  const crumbs = createMemo(() => {
    const list = [{ label: "VOD Studio", icon: "vods" as const, onClick: () => go({ tab: "streams", stream: null }) }];
    const open = design();
    if (open) return [...list, { label: t("Thumbnails"), onClick: () => go({ tab: "thumbnails" }) }, { label: designName(open.design) }];
    return params.stream && !props.adding ? [...list, { label: openTitle(), menu: onStream() ? streamsMenu : undefined }] : list;
  });

  return (
    <div class="flex h-full min-h-0 flex-col">
      <DashboardPageHeader
        crumbs={crumbs()}
        bare={inPanels()}
        noPhoneCrumbs={onTabs()}
        nav={
          <Show when={onTabs()}>
            <div role="tablist" class="flex min-w-0 items-center gap-0.5 overflow-x-auto">
              <For each={TABS}>
                {(entry) => (
                  <button type="button" role="tab" aria-selected={tab() === entry.id} class={cx(tabClass(tab() === entry.id), "gap-1.5 px-2")} onClick={() => go({ tab: entry.id, stream: null })}>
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
              <PlaneButton variant="ghost" class="text-[11px] max-md:hidden" onClick={() => go({ tab: "thumbnails" })}>
                {t("Thumbnails")}
              </PlaneButton>
            </Show>
            <ChannelSwitch small={inPanels()} />
            <SettingsButton />
          </div>
        </Show>
      </DashboardPageHeader>

      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Switch>
          <Match when={!props.loaded}>
            <PageSkeleton kind={onStream() ? "vod-stream" : inPanels() ? "vod-thumbnail" : tab() === "thumbnails" && !props.adding ? "vod-thumbnails" : "vods"} />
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
          <Match when={!channels().length || props.adding}>
            <VodSetup
              streams={vods.allowance()}
              ever={vods.ever()}
              onAdded={(added) => {
                props.onAdded(added);
                go({ channel: added.id, tab: "streams", stream: null });
              }}
              onCancel={channels().length ? () => go({ tab: "streams" }) : undefined}
            />
          </Match>
          <Match when={params.stream}>{(vod) => <VodWorkspace vod={vod()} rows={rows()} onTitle={(title) => setTitle({ vod: vod(), title })} />}</Match>
          <Match when={tab() === "thumbnails"}>
            <VodThumbnails rows={rows()} listing={listing} />
          </Match>
          <Match when={true}>
            <VodStreams rows={rows()} listing={listing} onRetry={() => void refetch()} />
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

export function ChannelSwitch(props: { small?: boolean }) {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const nameOf = (one: VodChannel) => one.twitch_name || one.twitch_login;
  return (
    <Show when={vods.channel()}>
      {(current) => (
        <DropdownMenu placement="bottom-end">
          <DropdownMenuTrigger as={PlaneButton} variant="ghost" size={props.small ? "base" : "lg"} class={cx("min-w-0 gap-1.5 pr-1.5 pl-1 text-(--plane-text-primary)", props.small && "text-[11px]")} title={t("Twitch channel")}>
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
              class="size-8 shrink-0 rounded-full p-0 disabled:bg-transparent disabled:bg-none disabled:text-(--plane-text-placeholder) disabled:opacity-100 disabled:shadow-none disabled:ring-1 disabled:ring-(--plane-border-strong)"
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
