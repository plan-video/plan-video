/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import { createStore, produce, unwrap } from "solid-js/store";
import { toast } from "somoto";

import { LogoMark } from "@/components/brand/logo";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { CLIPS_CHANNELS_KEY, CLIPS_SHOWN_KEY, CLIPS_TAB_KEY, PageSkeleton } from "@/components/dashboard/page-skeleton";
import { DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { addedClip, clipFromMoment, clock, deleteStream, duplicateClip, heardOf, isViewerClip, loadStreams, mergeHeard, saveStream, viewerClipStream, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { captionTime } from "@/lib/caption-time";
import { chatCommands, listenedFor, listeningForClipWords } from "@/lib/clip-words";
import { MOST_CHANNELS, loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { cx } from "@/lib/cva";
import type { StreamLook } from "@/lib/facecam-find";
import { intlLocale, msg, t } from "@/lib/i18n";
import { ClipsRefused, STREAM_CAPTION_SECONDS, scanStream, type ChannelClip, type ChannelStream, type Heard, type ScanStep, type StreamVideo } from "@/lib/stream-clips";
import { fetchLiveClips, twitchChannel, unseenLiveClips } from "@/lib/twitch-live";

import { AddClip } from "./add-clip";
import { AddChannel, CARD_GRID, CHANNEL_ORDERS, ChannelGrid, ChannelSort, ChannelTab, ShowsToggle, tabClass, ToolbarMenu, type ChannelOrder, type Shows } from "./channels";
import { ClipEditor, type ClipActions } from "./clip-editor";
import { fetchAhead } from "./clip-media";
import { FindMoments } from "./find-moments";
import { ClipList, StoryboardThumb } from "./clip-list";
import { PLATFORMS, SourceGlyph, SourceMark, type Platform } from "./source-mark";
import { SOURCE_NAMES, linkSource, sourceUrl } from "./sources";
import { LiveBotButton, useTwitchLoginReturn } from "./twitch-bot";

type Scan = { link: string; video: StreamVideo | null; step: ScanStep | null; whole: boolean };

/** The broadcast a link names, as its id here, so a stream already found opens without finding it again. */
function vodOf(link: string): string | null {
  const text = link.trim();
  if (/^\d{6,12}$/.test(text)) return text;
  const twitch = /twitch\.tv\/(?:[^/]+\/v\/|videos\/)(\d{6,12})/i.exec(text)?.[1];
  if (twitch) return twitch;
  const kick = /kick\.com\/(?:video|[^/]+\/videos)\/([0-9a-f-]{36})/i.exec(text)?.[1];
  if (kick) return `kick:${kick.toLowerCase()}`;
  const youtube = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(text)?.[1];
  return youtube ? `yt:${youtube}` : null;
}

const SAVE_AFTER_MS = 400;

export function DashboardClipsView() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const userId = () => auth.user()?.id;
  const [streams, setStreams] = createSignal<ClipStream[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const [open, setOpen] = createStore<{ stream: ClipStream | null }>({ stream: null });
  const [scan, setScan] = createSignal<Scan | null>(null);
  const [error, setError] = createSignal("");
  const [link, setLink] = createSignal("");
  let abort: AbortController | null = null;
  onCleanup(() => abort?.abort());

  createEffect(
    on(userId, (uid) =>
      void loadStreams(uid).then((list) => {
        setStreams(list);
        setLoaded(true);
      }),
    ),
  );

  // Twitch: a login Twitch just sent back, then the clips chat made while live, as they come.
  useTwitchLoginReturn();
  const pullLiveClips = async () => {
    const uid = userId();
    if (!uid || !twitchChannel() || !loaded()) return;
    const clips = await fetchLiveClips().catch(() => []);
    const fresh = unseenLiveClips(uid, clips).filter((clip) => !streams().some((stream) => stream.video.id === clip.id));
    if (!fresh.length) return;
    const made = fresh.map((clip) => {
      const stream = viewerClipStream(clip, t("Clip"));
      stream.clips = stream.clips.map((edit) => ({ ...edit, typed: 1, command: clip.command }));
      return stream;
    });
    for (const stream of made) void saveStream(uid, stream).catch(() => {});
    setStreams((list) => [...made, ...list]);
    toast(t("{count, plural, one {# new clip} other {# new clips}} from your Twitch chat", { count: made.length }));
  };
  createEffect(on([twitchChannel, loaded], () => void pullLiveClips()));
  const pulling = setInterval(() => document.visibilityState === "visible" && void pullLiveClips(), 60_000);
  onCleanup(() => clearInterval(pulling));

  const vod = () => (typeof params.vod === "string" ? params.vod : undefined);
  createEffect(
    on([vod, () => streams().length], ([id]) => {
      if (!id) {
        if (open.stream) setOpen("stream", null);
        return;
      }
      if (open.stream?.video.id === id) return;
      const found = streams().find((stream) => stream.video.id === id);
      setOpen("stream", found ? structuredClone(found) : null);
    }),
  );

  let saving: ReturnType<typeof setTimeout> | undefined;
  const saveNow = () => {
    clearTimeout(saving);
    saving = undefined;
    const current = open.stream;
    if (!current) return;
    const copy: ClipStream = { ...structuredClone(unwrap(current)), updatedAt: Date.now() };
    void saveStream(userId(), copy).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
    setStreams((list) => [copy, ...list.filter((stream) => stream.video.id !== copy.video.id)]);
  };
  const persist = () => {
    clearTimeout(saving);
    saving = setTimeout(saveNow, SAVE_AFTER_MS);
  };
  onCleanup(() => saving && saveNow());

  const updateClip = (id: string) => (change: (clip: ClipEdit) => void) => {
    setOpen("stream", "clips", (clip) => clip.id === id, produce(change));
    persist();
  };

  const lookEverywhere = (videoId: string, look: StreamLook) => {
    if (open.stream?.video.id !== videoId) return;
    setOpen(
      "stream",
      "clips",
      (clip) => !clip.looked,
      produce((clip) => {
        clip.layout = look.layout;
        clip.crops = structuredClone(look.crops);
        clip.looked = true;
      }),
    );
    persist();
  };

  const clipId = () => (typeof params.clip === "string" ? params.clip : undefined);
  const selected = createMemo(() => open.stream?.clips.find((clip) => clip.id === clipId()));
  const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  // On a wide screen a stream opens on its best clip; on a phone it opens on the list.
  createEffect(() => {
    const stream = open.stream;
    if (!stream || selected() || !wide()) return;
    const best = [...stream.clips].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    if (best) setParams({ clip: best.id }, { replace: true });
  });

  const openStream = (id: string) => setParams({ vod: id, clip: undefined });
  const closeStream = () => setParams({ vod: undefined, clip: undefined });

  async function find(text: string, again = false) {
    const pasted = text.trim();
    if (!pasted || scan()) return;
    const known = vodOf(pasted);
    if (!again && known && streams().some((stream) => stream.video.id === known)) {
      openStream(known);
      return;
    }
    setError("");
    abort = new AbortController();
    const clipWords = listenedFor();
    setScan({ link: pasted, video: null, step: null, whole: clipWords.length > 0 });
    try {
      const result = await scanStream(pasted, {
        again,
        clipWords,
        chatCommands: chatCommands().map((command) => command.text),
        signal: abort.signal,
        onVideo: (video) => setScan((now) => now && { ...now, video }),
        onStep: (step) => setScan((now) => now && { ...now, step }),
      });
      const now = Date.now();
      const before = streams().find((entry) => entry.video.id === result.video.id);
      const heard = result.heard && before ? mergeHeard(heardOf(before), result.heard) : result.heard;
      const stream: ClipStream = {
        video: result.video,
        ...(result.note ? { note: result.note } : {}),
        ...(result.listened ? { listened: result.listened } : {}),
        ...(result.chatAsked ? { chatAsked: result.chatAsked } : {}),
        ...(heard ? { heard } : {}),
        clips: result.moments.map((moment) => clipFromMoment(moment, result.video)),
        createdAt: now,
        updatedAt: now,
      };
      await saveStream(userId(), stream).catch(() => {});
      setStreams((list) => [stream, ...list.filter((entry) => entry.video.id !== stream.video.id)]);
      if (open.stream?.video.id === stream.video.id) setOpen("stream", structuredClone(stream));
      setLink("");
      track("clips_found", { count: stream.clips.length, ...(result.listened ? { said: result.listened.found } : {}), ...(result.chatAsked ? { typed: result.chatAsked } : {}) });
      openStream(stream.video.id);
    } catch (failure) {
      if (!abort.signal.aborted) setError(failure instanceof ClipsRefused ? failure.message : t("Finding clips failed. Try again."));
    } finally {
      setScan(null);
      abort = null;
    }
  }

  const stop = () => {
    abort?.abort();
    setScan(null);
  };

  const findStream = (stream: ChannelStream) => void find(sourceUrl(stream.id, stream.source));

  const openClip = (clip: ChannelClip) => {
    if (streams().some((stream) => stream.video.id === clip.id)) {
      openStream(clip.id);
      return;
    }
    const stream = viewerClipStream(clip, t("Clip"));
    void saveStream(userId(), stream).catch(() => {});
    setStreams((list) => [stream, ...list]);
    track("clips_viewer_clip_opened", { source: clip.source });
    openStream(clip.id);
  };

  const removeStream = (stream: ClipStream) => {
    void deleteStream(userId(), stream.video.id);
    setStreams((list) => list.filter((entry) => entry.video.id !== stream.video.id));
    if (vod() === stream.video.id) closeStream();
    toast(isViewerClip(stream.video.id) ? t("Clip removed") : t("Stream removed"), {
      action: {
        label: t("Undo"),
        onClick: () => {
          void saveStream(userId(), stream);
          setStreams((list) => [stream, ...list]);
        },
      },
    });
  };

  const removeClip = (id: string) => {
    const stream = open.stream;
    const clip = stream?.clips.find((entry) => entry.id === id);
    if (!stream || !clip) return;
    const index = stream.clips.indexOf(clip);
    const kept = structuredClone(unwrap(clip));
    setOpen("stream", "clips", (clips) => clips.filter((entry) => entry.id !== id));
    if (clipId() === id) setParams({ clip: undefined }, { replace: true });
    persist();
    toast(t("Clip deleted"), {
      action: {
        label: t("Undo"),
        onClick: () => {
          setOpen("stream", "clips", (clips) => [...clips.slice(0, index), kept, ...clips.slice(index)]);
          persist();
        },
      },
    });
  };

  const duplicate = (id: string) => {
    const clip = open.stream?.clips.find((entry) => entry.id === id);
    if (!clip) return;
    const copy = duplicateClip(unwrap(clip));
    copy.title = t("{title} (copy)", { title: clip.title });
    setOpen("stream", "clips", (clips) => [...clips, copy]);
    persist();
    setParams({ clip: copy.id });
  };

  const addClip = (at: number, length: number) => {
    const stream = open.stream;
    if (!stream) return;
    const clip = addedClip(at, length, stream.video, t("Clip at {time}", { time: clock(at) }));
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    setParams({ clip: clip.id });
  };

  const addFound = (clip: ClipEdit) => {
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    setParams({ clip: clip.id });
  };

  const keepHeard = (heard: Heard) => {
    const stream = open.stream;
    if (!stream) return;
    setOpen("stream", "heard", mergeHeard(heardOf(unwrap(stream)), heard));
    persist();
  };

  const [clipActions, setClipActions] = createSignal<ClipActions | null>(null);

  const backToChannel = (video: ClipStream["video"]) => {
    const source = video.source ?? "twitch";
    const saved = streamChannels().find((entry) => entry.source === source && entry.login.toLowerCase() === video.login.toLowerCase());
    if (saved) remember(() => {}, CLIPS_TAB_KEY, saved.id);
    closeStream();
  };

  const crumbs = () => {
    const stream = open.stream;
    if (!stream) return undefined;
    const clip = selected();
    // A viewer's clip is its own stream, so its title would show twice.
    const viewer = isViewerClip(stream.video.id);
    return [
      { label: "Stream Clipper", icon: "clips" as const, onClick: closeStream },
      { label: viewer && clip ? stream.video.channel : `${stream.video.channel} · ${stream.video.title}`, onClick: () => backToChannel(stream.video) },
      ...(clip ? [{ label: clip.title || t("Untitled clip") }] : []),
    ];
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <DashboardPageHeader crumbs={crumbs()} noPhoneCrumbs={!!selected()}>
        <Show when={open.stream}>
          {(stream) => (
            <>
              <Show when={!isViewerClip(stream().video.id) && stream().video.id} keyed>
                <FindMoments stream={stream()} onAdd={addFound} onHeard={keepHeard} />
                <AddClip video={stream().video} onAdd={addClip} />
              </Show>
              <DropdownMenu placement="bottom-end">
                <DropdownMenuTrigger
                  as="button"
                  type="button"
                  aria-label={t("More")}
                  class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none press hover:bg-accent hover:text-foreground focus-ring"
                >
                  <Icon name="more-three-dots-small-horizontal" class="size-5" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent>
                    <Show when={clipActions()}>
                      {(actions) => (
                        <>
                          <DropdownMenuItem tone="neutral" disabled={!!actions().busy()} onSelect={() => actions().openInEditor()}>
                            {t("Open in editor")}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      )}
                    </Show>
                    <DropdownMenuItem tone="neutral" onSelect={() => window.open(sourceUrl(stream().video.id, stream().video.source, stream().video.login), "_blank", "noopener")}>
                      {t("Watch on {platform}", { platform: SOURCE_NAMES[stream().video.source ?? "twitch"] })}
                    </DropdownMenuItem>
                    <Show when={!isViewerClip(stream().video.id)}>
                      <DropdownMenuItem tone="neutral" onSelect={() => void find(stream().video.id, true)}>
                        {t("Find clips again")}
                      </DropdownMenuItem>
                    </Show>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => removeStream(unwrap(stream()))}>
                      {isViewerClip(stream().video.id) ? t("Remove clip") : t("Remove stream")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
              <Show when={clipActions()}>
                {(actions) => (
                  <Show
                    when={actions().busy()}
                    fallback={
                      <>
                        <Tooltip placement="bottom" openDelay={120}>
                          <TooltipTrigger as={Button} variant="ghost" size="icon-square" onClick={() => actions().download()} aria-label={t("Download")}>
                            <Icon name="download" class="size-4" />
                          </TooltipTrigger>
                          <TooltipContent>{t("Download")}</TooltipContent>
                        </Tooltip>
                        <Button class="px-2.5" onClick={() => actions().schedule()}>
                          {t("Schedule")}
                        </Button>
                      </>
                    }
                  >
                    <span class="flex items-center gap-1.5 text-xs text-muted-foreground max-sm:hidden">
                      <Icon name="spinner-loader" class="size-4 animate-spin" />
                      {actions().busyText()}
                    </span>
                    <Button variant="ghost" onClick={() => actions().cancel()}>
                      {t("Cancel")}
                    </Button>
                  </Show>
                )}
              </Show>
            </>
          )}
        </Show>
      </DashboardPageHeader>

      <Switch>
        <Match when={!loaded()}>
          <PageSkeleton kind="clips" />
        </Match>
        <Match when={scan()}>{(now) => <Scanning scan={now()} onStop={stop} />}</Match>
        <Match when={open.stream}>
          {(stream) => (
            <div class="flex min-h-0 flex-1 overflow-hidden">
              <aside
                class={cx(
                  "flex w-[264px] shrink-0 flex-col border-r border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-r-0",
                  selected() && "max-lg:hidden",
                )}
              >
                <Show when={stream().note}>
                  <p class="border-b border-(--plane-border-subtle) px-3 py-2 text-xs text-muted-foreground">
                    {t("Only part of the stream was checked: {reason}", { reason: stream().note! })}
                  </p>
                </Show>
                <Show when={stream().listened}>
                  {(listened) => (
                    <p class="flex gap-2 border-b border-(--plane-border-subtle) px-3 py-2 text-xs text-muted-foreground">
                      <Icon name="mic" class="size-4 shrink-0" />
                      <span>
                        <Switch>
                          <Match when={listened().until < stream().video.seconds - 1}>
                            {t("Your clip words were listened for up to {time}.", { time: clock(listened().until) })}
                          </Match>
                          <Match when={listened().found}>
                            {t("You asked for {count, plural, one {# clip} other {# clips}} by saying a clip word.", { count: listened().found })}
                          </Match>
                          <Match when={true}>{t("None of your clip words were heard in this stream.")}</Match>
                        </Switch>
                      </span>
                    </p>
                  )}
                </Show>
                <Show when={stream().chatAsked}>
                  {(count) => (
                    <p class="flex gap-2 border-b border-(--plane-border-subtle) px-3 py-2 text-xs text-muted-foreground">
                      <Icon name="ask-chat" class="size-4 shrink-0" />
                      <span>{t("Chat asked for {count, plural, one {# clip} other {# clips}} with a chat command.", { count: count() })}</span>
                    </p>
                  )}
                </Show>
                <Show
                  when={stream().clips.length}
                  fallback={<p class="px-4 py-8 text-center text-xs text-muted-foreground">{t("No clips here yet. Add one from the button above.")}</p>}
                >
                  <ClipList
                    clips={stream().clips}
                    board={stream().video.storyboard}
                    active={clipId()}
                    onOpen={(id) => setParams({ clip: id })}
                    onDuplicate={duplicate}
                    onDelete={removeClip}
                    onUpNext={(open, next) => void fetchAhead(stream().video, open, next)}
                  />
                </Show>
              </aside>
              <Show
                when={selected()?.id}
                keyed
                fallback={
                  <div class="grid flex-1 place-items-center max-lg:hidden">
                    <p class="text-xs text-muted-foreground">{t("Pick a clip to edit it.")}</p>
                  </div>
                }
              >
                {(id) => (
                  <ClipEditor
                    video={stream().video}
                    clip={stream().clips.find((clip) => clip.id === id)!}
                    update={updateClip(id)}
                    onStreamLook={(look) => lookEverywhere(stream().video.id, look)}
                    onActions={(next, gone) => setClipActions((now) => next ?? (now === gone ? null : now))}
                    onBack={() => setParams({ clip: undefined })}
                  />
                )}
              </Show>
            </div>
          )}
        </Match>
        <Match when={true}>
          <Start
            link={link()}
            onLink={setLink}
            error={error()}
            streams={streams()}
            onFind={() => void find(link())}
            onOpen={openStream}
            onRemove={removeStream}
            onFindStream={findStream}
            onOpenClip={openClip}
          />
        </Match>
      </Switch>
    </div>
  );
}


const SOURCE_FILTERS = [
  { id: "all", label: msg("All platforms"), brand: false },
  { id: "twitch", label: "Twitch", brand: true },
  { id: "kick", label: "Kick", brand: true },
  { id: "youtube", label: "YouTube", brand: true },
] as const;
const STREAM_ORDERS = [
  { id: "opened", label: msg("Last opened") },
  { id: "newest", label: msg("Newest stream") },
  { id: "clips", label: msg("Most clips") },
  { id: "name", label: msg("Name") },
] as const;
const VIEWS = [
  { id: "grid", label: msg("Grid"), icon: "view.grid" },
  { id: "list", label: msg("List"), icon: "list" },
] as const;

const optionLabel = (option: (typeof SOURCE_FILTERS)[number] | null | undefined) => (option ? (option.brand ? option.label : t(option.label)) : "");

/** A choice kept on this device; anything unknown falls back. */
function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

const RECENT = "recent";

function storedText(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember<T extends string>(set: (value: T) => void, key: string, value: T) {
  set(value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; the choice still holds for now.
  }
}

/** How many clips a stream has; a viewer's clip, or one chat made live, says what it is. */
function streamCount(stream: ClipStream) {
  if (!isViewerClip(stream.video.id)) return t("{count, plural, one {# clip} other {# clips}}", { count: stream.clips.length });
  const command = stream.clips.find((clip) => clip.typed)?.command;
  const length = clock(stream.video.seconds);
  return command ? t("{command} in chat · {length}", { command, length }) : t("Viewer clip · {length}", { length });
}

function StreamMenu(props: { stream: ClipStream; onOpen(id: string): void; onRemove(stream: ClipStream): void; children: JSX.Element }) {
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger as="div" class="contents">
        {props.children}
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent class="w-45 gap-0">
          <ContextMenuItem onSelect={() => props.onOpen(props.stream.video.id)}>{t("Open")}</ContextMenuItem>
          <ContextMenuSeparator class="my-2" />
          <ContextMenuItem onSelect={() => props.onRemove(props.stream)}>{isViewerClip(props.stream.video.id) ? t("Remove clip") : t("Remove stream")}</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenu>
  );
}

const EACH_STREAM = msg("Long or short, every stream counts as one.");
const WHOLE_STREAM = msg("With clip words on, longer streams count for more.");

function minutesOrHours(seconds: number) {
  const unit = (value: number, name: string) => new Intl.NumberFormat(intlLocale(), { style: "unit", unit: name, unitDisplay: "short", maximumFractionDigits: 1 }).format(value);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (!hours) return unit(minutes, "minute");
  return minutes % 60 ? `${unit(hours, "hour")} ${unit(minutes % 60, "minute")}` : unit(hours, "hour");
}

function resetDay() {
  const now = new Date();
  return new Intl.DateTimeFormat(intlLocale(), { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
}

/** How many more streams this month's caption time still covers. */
function CaptionsLeft() {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const [time] = createResource(
    () => {
      const id = auth.user()?.id;
      return id ? { id, level: auth.accessLevel() } : undefined;
    },
    ({ id, level }) => captionTime(id, level).catch(() => null),
  );
  const streams = () => Math.floor((time()?.left ?? 0) / STREAM_CAPTION_SECONDS);
  const left = () => minutesOrHours(time()?.left ?? 0);
  return (
    <span class="text-muted-foreground/60">
      <Switch fallback={listeningForClipWords() ? t(WHOLE_STREAM) : t(EACH_STREAM)}>
        <Match when={time() && time()!.allowance < STREAM_CAPTION_SECONDS && !time()!.trial}>
          {t("Your plan can only check part of each stream for clips.")}{" "}
          <button type="button" class="text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={() => setParams({ dashboard: "billing" })}>
            {t("Upgrade")}
          </button>
        </Match>
        <Match when={time() && listeningForClipWords()}>
          {time()!.trial
            ? t("With clip words on, plan.video listens to the whole stream. It can listen to {left} more in your free trial.", { left: left() })
            : t("With clip words on, plan.video listens to the whole stream. It can listen to {left} more this month.", { left: left() })}
        </Match>
        <Match when={time()?.trial && streams() > 0}>
          {t("You can clip about {count, plural, one {# more stream} other {# more streams}} in your free trial.", { count: streams() })}
        </Match>
        <Match when={time()?.trial && time()!.left >= 60}>{t("Your free trial can only check part of your next stream. You get more when the trial ends.")}</Match>
        <Match when={time()?.trial}>{t("Your free trial has no clipping left. You get more when the trial ends.")}</Match>
        <Match when={time() && streams() > 0}>
          {t("You can clip about {count, plural, one {# more stream} other {# more streams}} this month.", { count: streams() })}
        </Match>
        <Match when={time() && time()!.left >= 60}>{t("This month, plan.video can only check part of your next stream. It's back to full on {date}.", { date: resetDay() })}</Match>
        <Match when={time()}>{t("You've used this month's clipping. It comes back on {date}.", { date: resetDay() })}</Match>
      </Switch>
    </span>
  );
}

const GLYPH_INK: Record<Platform, string> = { twitch: "text-[#9146FF]", kick: "text-[#53FC18]", youtube: "text-[#FF0000]" };
const GLYPH_HOVER: Record<Platform, string> = { twitch: "group-hover:text-[#9146FF]", kick: "group-hover:text-[#53FC18]", youtube: "group-hover:text-[#FF0000]" };

function Start(props: {
  link: string;
  onLink(value: string): void;
  error: string;
  streams: ClipStream[];
  onFind(): void;
  onOpen(id: string): void;
  onRemove(stream: ClipStream): void;
  onFindStream(stream: ChannelStream): void;
  onOpenClip(clip: ChannelClip): void;
}) {
  const auth = useAuth();
  createEffect(() => loadStreamChannels(auth.user()?.id));
  createEffect(() => remember(() => {}, CLIPS_CHANNELS_KEY, String(streamChannels().length)));
  // "recent", or a channel's id.
  const [tab, setTab] = createSignal(storedText(CLIPS_TAB_KEY) ?? RECENT);
  const choose = (id: string) => remember(setTab, CLIPS_TAB_KEY, id);
  const channel = createMemo(() => {
    const list = streamChannels();
    return list.find((entry) => entry.id === tab()) ?? (props.streams.length ? undefined : list[0]);
  });
  const [shows, setShows] = createSignal<Shows>(stored("plan.clips-channel-shows", ["streams", "clips"] as const, "streams"));
  const [filter, setFilter] = createSignal(stored("plan.clips-filter", SOURCE_FILTERS.map((option) => option.id), "all"));
  const [order, setOrder] = createSignal(stored("plan.clips-order", STREAM_ORDERS.map((option) => option.id), "opened"));
  const [view, setView] = createSignal(stored("plan.clips-view", VIEWS.map((option) => option.id), "grid"));
  const orderKey = (of: Shows) => `plan.clips-channel-${of}-order`;
  const [channelOrders, setChannelOrders] = createSignal<Record<Shows, ChannelOrder>>({
    streams: stored(orderKey("streams"), CHANNEL_ORDERS.streams.map((option) => option.id), "newest"),
    clips: stored(orderKey("clips"), CHANNEL_ORDERS.clips.map((option) => option.id), "views"),
  });
  const channelShows = () => (channel()?.source === "youtube" ? "streams" : shows());
  const setChannelOrder = (value: ChannelOrder) => {
    const of = channelShows();
    remember((next: ChannelOrder) => setChannelOrders((now) => ({ ...now, [of]: next })), orderKey(of), value);
  };
  const dated = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(intlLocale(), { day: "numeric", month: "short" }) : "");
  const shown = createMemo(() => {
    const list = props.streams.filter((stream) => filter() === "all" || (stream.video.source ?? "twitch") === filter());
    if (order() === "newest") return list.sort((a, b) => Date.parse(b.video.createdAt ?? "") - Date.parse(a.video.createdAt ?? "") || 0);
    if (order() === "clips") return list.sort((a, b) => b.clips.length - a.clips.length);
    if (order() === "name") return list.sort((a, b) => (a.video.title || a.video.channel).localeCompare(b.video.title || b.video.channel, intlLocale()));
    return list;
  });
  createEffect(() => {
    if (channel()) return;
    try {
      if (props.streams.length) localStorage.setItem(CLIPS_SHOWN_KEY, String(shown().length));
      else localStorage.removeItem(CLIPS_SHOWN_KEY);
    } catch {
      // Only the loading skeleton reads it.
    }
  });

  const linked = createMemo(() => linkSource(props.link));
  const alone = () => !props.streams.length && !streamChannels().length;

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div class={cx("flex w-full flex-col items-center px-6 pt-16 pb-16 max-md:px-4 max-md:pt-10", alone() && "my-auto pb-[max(7rem,22vh)]")}>
        <LogoMark class="size-10 text-foreground max-md:size-8" />
        <h2 class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">
          {t("Turn a stream into clips")}
        </h2>

        <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
          <form
            class="flex h-14 items-center gap-2 rounded-2xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) pr-3 pl-6 transition-colors focus-within:border-(--plane-border-strong)"
            onSubmit={(event) => {
              event.preventDefault();
              if (props.link.trim()) props.onFind();
            }}
          >
            <input
              type="text"
              inputmode="url"
              class="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
              value={props.link}
              onInput={(event) => props.onLink(event.currentTarget.value)}
              placeholder={t("Paste a Twitch, Kick or YouTube link")}
              aria-label={t("Stream link")}
              spellcheck={false}
              autocomplete="off"
              autofocus
            />
            <Button type="submit" class="size-8 shrink-0 rounded-full p-0 disabled:bg-transparent disabled:text-(--plane-text-placeholder) disabled:opacity-100 disabled:shadow-none disabled:ring-1 disabled:ring-(--plane-border-strong)" disabled={!props.link.trim()} aria-label={t("Find clips")} title={t("Find clips")}>
              <Icon name="arrow-top" class="size-4" />
            </Button>
          </form>
          <div class="mx-4 flex min-h-10 items-center gap-3 rounded-b-xl border border-t-0 border-(--plane-border-subtle) bg-(--plane-layer-1) px-2 py-2.5 text-xs">
            <Show when={props.error} fallback={<CaptionsLeft />}>
              <span class="text-destructive" role="alert">
                {props.error}
              </span>
            </Show>
            <span class="ml-auto flex shrink-0 items-center gap-2.5">
              <For each={PLATFORMS}>
                {(id) => (
                  <Tooltip placement="top" openDelay={120}>
                    <TooltipTrigger as="span" class="group -m-1 flex p-1" aria-label={SOURCE_NAMES[id]}>
                      <SourceGlyph
                        id={id}
                        plain
                        class={cx(
                          "size-3.5 transition-[color,opacity] duration-150 group-hover:opacity-100",
                          GLYPH_HOVER[id],
                          linked() === id ? cx("opacity-100", GLYPH_INK[id]) : cx("text-muted-foreground", linked() ? "opacity-25" : "opacity-60"),
                        )}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{SOURCE_NAMES[id]}</TooltipContent>
                  </Tooltip>
                )}
              </For>
            </span>
          </div>
        </div>

        <div class="mt-5 flex flex-wrap justify-center gap-1">
          <Show when={!streamChannels().length}>
            <AddChannel onAdded={choose} look="quiet" />
          </Show>
          <LiveBotButton />
        </div>

        <Show when={props.streams.length || streamChannels().length}>
          <section class="mt-16 flex w-full flex-col gap-3 max-md:mt-12">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2">
              <Show when={streamChannels().length} fallback={<h3 class="text-base font-medium text-foreground max-sm:w-full">{t("Recent")}</h3>}>
                <div role="tablist" aria-label={t("Streams")} class="flex min-w-0 flex-wrap items-center gap-0.5">
                  <Show when={props.streams.length}>
                    <button type="button" role="tab" aria-selected={!channel()} class={cx(tabClass(!channel()), "px-2")} onClick={() => choose(RECENT)}>
                      {t("Recent")}
                    </button>
                  </Show>
                  <For each={streamChannels()}>{(entry) => <ChannelTab channel={entry} active={channel()?.id === entry.id} onSelect={() => choose(entry.id)} />}</For>
                  <Show when={streamChannels().length < MOST_CHANNELS}>
                    <AddChannel onAdded={choose} look="icon" />
                  </Show>
                </div>
              </Show>
              <div class="ml-auto flex flex-wrap items-center gap-2">
                <Show
                  when={channel()}
                  fallback={
                    <>
                      <ToolbarMenu
                        name={t("Platform")}
                        filter
                        options={SOURCE_FILTERS.map((option) => ({ id: option.id, label: optionLabel(option) }))}
                        value={filter()}
                        onChange={(id) => remember(setFilter, "plan.clips-filter", id)}
                      />
                      <ToolbarMenu
                        name={t("Sort streams")}
                        options={STREAM_ORDERS.map((option) => ({ id: option.id, label: t(option.label) }))}
                        value={order()}
                        onChange={(id) => remember(setOrder, "plan.clips-order", id)}
                      />
                    </>
                  }
                >
                  {(now) => (
                    <>
                      <ChannelSort shows={channelShows()} value={channelOrders()[channelShows()]} onChange={setChannelOrder} />
                      <Show when={now().source !== "youtube"}>
                        <ShowsToggle value={shows()} onChange={(value) => remember(setShows, "plan.clips-channel-shows", value)} />
                      </Show>
                    </>
                  )}
                </Show>
                <div role="group" aria-label={t("View")} class="flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px]">
                  <For each={VIEWS}>
                    {(entry) => (
                      <button
                        type="button"
                        aria-pressed={view() === entry.id}
                        aria-label={t(entry.label)}
                        title={t(entry.label)}
                        class={cx(
                          "grid h-full w-7 place-items-center rounded-sm outline-none focus-ring",
                          view() === entry.id
                            ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)"
                            : "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)",
                        )}
                        onClick={() => remember(setView, "plan.clips-view", entry.id)}
                      >
                        <Icon name={entry.icon} class="size-3.5" />
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </div>
            <Show
              when={channel()?.id}
              keyed
              fallback={
            <Show
              when={shown().length}
              fallback={<p class="px-2 py-12 text-center text-sm text-muted-foreground">{t("No streams from {platform} yet.", { platform: SOURCE_NAMES[filter() as Platform] ?? "" })}</p>}
            >
              <Show
                when={view() === "list"}
                fallback={
                  <div class={CARD_GRID}>
                    <For each={shown()}>
                      {(stream) => (
                        <StreamMenu stream={stream} onOpen={props.onOpen} onRemove={props.onRemove}>
                          <DashboardCardButton onClick={() => props.onOpen(stream.video.id)} onDelete={() => props.onRemove(stream)}>
                            <DashboardCardPreview>
                              <StoryboardThumb
                                board={stream.video.storyboard}
                                seconds={stream.clips[0]?.start ?? 0}
                                still={stream.clips[0]?.thumb}
                                class="absolute inset-0 size-full rounded-none"
                              />
                            </DashboardCardPreview>
                            <div class="flex min-w-0 flex-col gap-0.5 px-2">
                              <p class="truncate text-sm font-medium text-foreground">{stream.video.title || stream.video.channel}</p>
                              <p class="truncate text-xs text-muted-foreground">
                                {[stream.video.channel, streamCount(stream)].filter(Boolean).join(" · ")}
                              </p>
                            </div>
                          </DashboardCardButton>
                        </StreamMenu>
                      )}
                    </For>
                  </div>
                }
              >
                <div class="flex flex-col gap-0.5">
                  <For each={shown()}>
                    {(stream) => (
                      <StreamMenu stream={stream} onOpen={props.onOpen} onRemove={props.onRemove}>
                        <DashboardCardButton
                          class="flex-row items-center gap-4 py-2"
                          onClick={() => props.onOpen(stream.video.id)}
                          onDelete={() => props.onRemove(stream)}
                        >
                          <DashboardCardPreview class="w-28 shrink-0">
                            <StoryboardThumb
                              board={stream.video.storyboard}
                              seconds={stream.clips[0]?.start ?? 0}
                              still={stream.clips[0]?.thumb}
                              class="absolute inset-0 size-full rounded-none"
                            />
                          </DashboardCardPreview>
                          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <p class="truncate text-sm font-medium text-foreground">{stream.video.title || stream.video.channel}</p>
                            <p class="truncate text-xs text-muted-foreground">{stream.video.channel}</p>
                          </div>
                          <span class="flex w-28 shrink-0 items-center gap-2 text-xs text-muted-foreground max-md:hidden">
                            <SourceMark id={stream.video.source ?? "twitch"} class="size-4 rounded-[4px]" />
                            {SOURCE_NAMES[stream.video.source ?? "twitch"]}
                          </span>
                          <span class="w-20 shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden">
                            {streamCount(stream)}
                          </span>
                          <span class="w-20 shrink-0 pr-2 text-right text-xs text-muted-foreground tabular-nums max-sm:hidden">{dated(stream.video.createdAt)}</span>
                        </DashboardCardButton>
                      </StreamMenu>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
              }
            >
              {(id) => (
                <ChannelGrid
                  channel={channel() ?? streamChannels().find((entry) => entry.id === id)!}
                  shows={id.startsWith("youtube:") ? "streams" : shows()}
                  order={channelOrders()[id.startsWith("youtube:") ? "streams" : shows()]}
                  view={view()}
                  streams={props.streams}
                  onFindStream={props.onFindStream}
                  onOpenClip={props.onOpenClip}
                />
              )}
            </Show>
          </section>
        </Show>
      </div>
    </div>
  );
}

const STEPS = [
  { id: "open", label: msg("Opening the stream") },
  { id: "listening", label: msg("Listening to it and reading chat") },
  { id: "transcribing", label: msg("Writing down what was said in the best parts"), whole: msg("Writing down everything said, to hear your clip words") },
  { id: "picking", label: msg("Picking the best moments") },
] as const;

function Scanning(props: { scan: Scan; onStop(): void }) {
  const current = () => {
    const step = props.scan.step?.step;
    return step === "listening" ? 1 : step === "transcribing" ? 2 : step === "picking" ? 3 : 0;
  };
  const counted = () => {
    const step = props.scan.step;
    return step?.step === "transcribing" && step.total ? `${step.done}/${step.total}` : "";
  };
  const progress = () => {
    const step = props.scan.step;
    const within = step?.step === "transcribing" && step.total ? step.done / step.total : 0;
    return Math.max(0.04, (current() + within) / STEPS.length);
  };
  return (
    <div class="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-14 pb-16 max-md:pt-8">
      <div class="flex w-full max-w-[440px] flex-col overflow-hidden rounded-xl border border-(--plane-border-subtle) bg-(--plane-surface-1)">
        <div class="flex items-center gap-3.5 p-4">
          <span class="relative shrink-0">
            <StoryboardThumb board={props.scan.video?.storyboard} seconds={0} class="w-24" />
            <Show when={props.scan.video}>
              {(video) => <SourceMark id={video().source ?? "twitch"} class="absolute bottom-1 left-1 size-4 rounded-[4px]" />}
            </Show>
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="truncate text-sm font-medium text-foreground">{props.scan.video?.title || t("Finding clips…")}</span>
            <span class="truncate text-xs text-muted-foreground tabular-nums">
              {props.scan.video ? `${props.scan.video.channel} · ${clock(props.scan.video.seconds)}` : props.scan.link}
            </span>
          </div>
        </div>
        <div class="h-0.5 bg-(--plane-layer-2)">
          <div class="h-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${progress() * 100}%` }} />
        </div>
        <ol class="flex flex-col px-4 pt-4 pb-1">
          <For each={STEPS}>
            {(step, index) => (
              <li class="relative flex gap-3 pb-3.5 last:pb-3">
                <Show when={index() < STEPS.length - 1}>
                  <span
                    class={cx("absolute top-6 bottom-1 left-[9.5px] w-px", index() < current() ? "bg-primary" : "bg-(--plane-border-strong)")}
                    aria-hidden="true"
                  />
                </Show>
                <span class="grid size-5 shrink-0 place-items-center">
                  <Switch>
                    <Match when={index() < current()}>
                      <span class="grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Icon name="confirm-check" class="size-3.5" />
                      </span>
                    </Match>
                    <Match when={index() === current()}>
                      <Icon name="spinner-loader" class="size-5 animate-spin text-primary" />
                    </Match>
                    <Match when={true}>
                      <span class="size-4.5 rounded-full border-[1.5px] border-(--plane-border-strong)" />
                    </Match>
                  </Switch>
                </span>
                <span
                  class={cx(
                    "flex min-w-0 flex-1 items-baseline gap-2 pt-px text-sm",
                    index() === current() ? "font-medium text-foreground" : index() < current() ? "text-muted-foreground" : "text-(--plane-text-placeholder)",
                  )}
                >
                  {"whole" in step && props.scan.whole ? t(step.whole) : t(step.label)}
                  <Show when={index() === 2 && index() === current() && counted()}>
                    <span class="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{counted()}</span>
                  </Show>
                </span>
              </li>
            )}
          </For>
        </ol>
        <div class="flex items-center gap-4 border-t border-(--plane-border-subtle) px-4 py-3">
          <p class="flex-1 text-xs text-muted-foreground">
            {props.scan.whole
              ? t("Hearing the whole stream takes a few minutes. Keep this page open until it’s done.")
              : t("A 2-hour stream takes about a minute. Keep this page open until it’s done.")}
          </p>
          <Button variant="secondary" class="shrink-0" onClick={props.onStop}>
            {t("Stop")}
          </Button>
        </div>
      </div>
    </div>
  );
}
