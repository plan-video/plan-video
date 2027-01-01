/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Match, Show, Switch, batch, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { createStore, produce, unwrap } from "solid-js/store";
import { Portal } from "solid-js/web";
import MessageCircle from "lucide-solid/icons/message-circle";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { createProjectMarquee } from "@/components/dashboard/project-marquee";
import { CLIPS_CHANNELS_KEY, CLIPS_SHOWN_KEY, CLIPS_TAB_KEY, PageSkeleton, StreamWall, skeletonFor } from "@/components/dashboard/page-skeleton";
import { DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { PILL_BOX, PILL_BUTTON, PILL_INPUT } from "@/components/vods/vod-title";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isScreenTooSmall } from "@/components/screen-too-small";
import { canEdit } from "@/components/unsupported-browser";
import { useAuth } from "@/context/auth";
import { appRoute } from "@/hooks/use-project-route";
import { track } from "@/lib/analytics";
import { noneTaken } from "@/lib/clip-feedback";
import { askWhy, forgetLooked, lookedBefore, noteLooked, onWhyAnswered, whyAsked } from "@/lib/clip-why";
import { undoShort } from "@/lib/clip-short";
import { addedClip, clipOfViewer, clock, deleteStream, inMore, isUntouched, isViewerClip, loadStreams, openedStream, saveStream, viewerClipStream, withHeard, retrimmed, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { clipScans } from "@/lib/clip-scans";
import { clipsOut, showClipsOut, type WantedScan } from "@/lib/clips-allowance";
import { billingAccount, syncPlan } from "@/lib/billing";
import { takeHeldScan } from "@/lib/held-scan";
import { TRIAL_CLIP_SCANS, TRIAL_DAYS } from "@/lib/plans";
import { forgetUnusedMedia } from "@/lib/clip-media-store";
import { forgetUnusedTracks } from "@/lib/stream-track";
import { UPLOADS_ID, emptyProject, filledProject, forgetUnusedFiles, isUploads, needsVideo, uploadsStream } from "@/lib/clip-uploads";
import { takeHandedUploads } from "@/lib/handed-uploads";
import { BETWEEN_STREAMS_MS, CHAT_ID, chatRuns, chatStream, clipOfChat, foldChatStreams, isChat, listedClipIds, videoOf, withChatClips } from "@/lib/clip-chat";
import { applyLook, loadClipTemplates, myClipTemplates, type ClipLook } from "@/lib/clip-templates";
import { chatCommands, listenedFor, listeningForClipWords } from "@/lib/clip-words";
import { MOST_CHANNELS, loadStreamChannels, streamChannels, type StreamChannel } from "@/lib/stream-channels";
import { cx } from "@/lib/cva";
import { daysAgo } from "@/components/vods/vod-shared";
import { intlLocale, msg, t } from "@/lib/i18n";
import { site } from "@/lib/site";
import { inGuestMode } from "@/lib/guest";
import { ClipsRefused, fetchViewerClips, lookUpStream, streamPicture, type ChannelClip, type ChannelStream, type Heard, type ScanRange, type StreamMoment, type ViewerClip } from "@/lib/stream-clips";
import { fetchLiveClips, twitchAvailable, twitchChannel, unseenLiveClips, watchLiveClips, type LiveClipEvent } from "@/lib/twitch-live";
import { rememberRemoved } from "@/lib/new-streams";
import { isPhone } from "@/lib/phone";
import { isInputTarget } from "@/utils";

import { AddChannel, CARD_GRID, CardAction, CHANNEL_ORDERS, ChannelCard, ChannelGrid, ChannelSort, ChannelTab, FILLED_ROW, LIT, PICTURE_CARD, PICTURE_GRID, PICTURE_HEADING, PictureWords, ShowsToggle, tabClass, ToolbarMenu, type ChannelOrder, type Shows } from "./channels";
import { Still } from "./clip-card";
import { copyClip, downloadOriginal, renameClipProject } from "./clip-actions";
import { ClipOpening, ClipsJoining } from "./clip-opening";
import { EmptyProject, ProjectGrid } from "./clip-projects";
import { RemoveWatermark } from "@/components/remove-watermark";
import { ClipEditor, type ClipActions } from "./clip-editor";
import { BUILT_IN_TEMPLATES, templateForNewClips } from "./clip-templates";
import { saveAhead } from "./clip-media";
import { ClipList, LIST_TOOL, StoryboardThumb, clipKey, type AnyClip, type ViewerClips } from "./clip-list";
import { SourceMark, type Platform } from "./source-mark";
import { SOURCE_NAMES, linkSource, sourceUrl, vodOf } from "./sources";
import { ChatStartBox, LiveBotButton, useTwitchLoginReturn } from "./twitch-bot";
import { foundClip, queuedScans, runningScan, scanChoices, scanFailure, scanStarting, seenReadyStream, startScan, stopScan, takeFoundStreams, type Scan } from "./background-scan";
import { DropHint, UploadClipsButton, clipsOfFiles, createFileDrop } from "./upload-clips";
import { FREE_SCANS, FindClips, type FindAsk, type FindChoice, type StreamShown } from "./find-clips";
import { dayLabel } from "./why-no-clip";
import { ScanOffer, markScanOfferSeen, scanOfferSeen } from "./scan-offer";
import { justFoundStream, setJustFoundStream } from "./scan-ready";
import { RunningScan, ScanCard, ScanStrip } from "./scan-queue";
import { NewStreamCard, NewStreams, createNewStreams } from "./new-streams";
import { StreamPicker, quietTitle } from "./stream-picker";
import { ALL_STREAMS, keepSavedStreams, setPageFilled, studioListName } from "./studio";
import { ClipTitle, StudioTitle } from "./studio-title";
import { StreamWorkspace, type ClipPanel } from "./stream-workspace";

/** A whole stream, whose clips are watched in it before one is opened; the rest open straight on a clip. */
const isBroadcast = (stream: ClipStream) => !isViewerClip(stream.video.id) && !isUploads(stream.video.id) && !isChat(stream.video.id);

const SAVE_AFTER_MS = 400;
/** Less time in a stream than this isn't a look at its clips, so leaving it isn't asked about. */
const LOOKED_MS = 20_000;
/** A live stream come back to sooner than this isn't looked up again. */
const CATCH_UP_MS = 60_000;

export function DashboardClipsView() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const userId = () => auth.user()?.id;
  const [streams, setStreams] = createSignal<ClipStream[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const [open, setOpen] = createStore<{ stream: ClipStream | null }>({ stream: null });
  const scan = runningScan;
  // On the start page while a scan runs, to queue another stream or open one found before.
  const [browsing, setBrowsing] = createSignal(false);
  /** Beside the streams already there, another is being picked. */
  const [picking, setPicking] = createSignal(false);
  const [error, setError] = createSignal("");
  const [link, setLink] = createSignal("");
  /** The list the sidebar opened, which stays on screen while a scan runs. Phones have no sidebar and pick theirs on the page. */
  const list = () => (!isPhone() && typeof params.from === "string" ? params.from : undefined);
  createEffect(() => loaded() && keepSavedStreams(userId(), streams()));

  createEffect(
    on(userId, (uid) =>
      void loadStreams(uid).then(async (saved) => {
        const { streams: all, chat, folded } = foldChatStreams(saved);
        if (chat) {
          await saveStream(uid, chat).catch(() => {});
          for (const id of folded) void deleteStream(uid, id);
        }
        // Uploads have no video of their own, so with every clip gone the list is an empty card.
        const list = all.filter((stream) => !(isUploads(stream.video.id) && !stream.clips.length));
        if (list.length < all.length) void deleteStream(uid, UPLOADS_ID);
        setStreams(list);
        setLoaded(true);
        void forgetUnusedFiles(uid, list).catch(() => {});
        void forgetUnusedMedia(uid, [...listedClipIds(list)]).catch(() => {});
        void forgetUnusedTracks(uid, list.map((stream) => stream.video.id)).catch(() => {});
      }),
    ),
  );

  // Twitch: a login Twitch just sent back, then the clips chat made while live, as they come.
  useTwitchLoginReturn();
  const pullLiveClips = async () => {
    const uid = userId();
    if (!uid || !twitchChannel() || !loaded()) return;
    const clips = await fetchLiveClips().catch(() => []);
    const listed = listedClipIds(open.stream ? [unwrap(open.stream), ...streams()] : streams());
    const made = unseenLiveClips(uid, clips)
      .filter((clip) => !listed.has(clip.id))
      .map((clip) => styled(clipOfChat(clip, t("Clip"))));
    if (!made.length) return;
    if (isChat(open.stream?.video.id)) {
      const { clips: sorted, video } = withChatClips(unwrap(open.stream!), made);
      setOpen("stream", "video", video);
      setOpen("stream", "clips", sorted);
      saveNow();
    } else {
      if (saving) saveNow();
      const stream = withChatClips(structuredClone(streams().find((entry) => isChat(entry.video.id)) ?? chatStream()), made);
      await saveStream(uid, stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
      setStreams((list) => [stream, ...list.filter((entry) => !isChat(entry.video.id))]);
    }
    toast(t("{count, plural, one {# new clip} other {# new clips}} from your Twitch chat", { count: made.length }), {
      action: { label: t("Open"), onClick: () => setParams({ vod: CHAT_ID, clip: made[0]!.id }) },
    });
  };
  createEffect(on([twitchChannel, loaded], () => void pullLiveClips()));
  // A backstop: the bot tells this page about each clip the moment it's asked for (below).
  const pulling = setInterval(() => document.visibilityState === "visible" && void pullLiveClips(), 60_000);
  onCleanup(() => clearInterval(pulling));

  /** Clips chat just asked for that Twitch is still making; shown as they start, gone once they land or fail. */
  const [clipping, setClipping] = createSignal<Clipping[]>([]);
  const forget = (id: string) => setClipping((list) => list.filter((entry) => entry.id !== id));
  const heard = (event: LiveClipEvent) => {
    if (event.type === "clipping") {
      setClipping((list) => [event, ...list.filter((entry) => entry.id !== event.id)]);
      // Twitch gives up on a clip after a minute; so does this.
      setTimeout(() => forget(event.id), 75_000);
    } else if (event.type === "clip") void pullLiveClips().finally(() => forget(event.id));
    else forget(event.id);
  };
  createEffect(
    on([() => !!twitchChannel(), loaded], ([connected, ready]) => {
      if (!connected || !ready || inGuestMode()) return;
      onCleanup(watchLiveClips(heard, () => void pullLiveClips()));
    }),
  );

  /** Changes the From chat clips, or the projects, from the start page, with the way back. */
  const changeListed = (id: string, change: (clips: ClipEdit[]) => ClipEdit[], said?: string) => {
    const before = streams().find((entry) => entry.video.id === id);
    if (!before) return;
    const after: ClipStream = { ...structuredClone(before), updatedAt: Date.now() };
    after.clips = change(after.clips);
    const put = (stream: ClipStream) => {
      void saveStream(userId(), stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
      setStreams((list) => list.map((entry) => (entry.video.id === id ? stream : entry)));
    };
    put(after);
    if (said) toast(said, { action: { label: t("Undo"), onClick: () => put(before) } });
  };
  const chatLook = (ids: ReadonlySet<string>, look: ClipLook) =>
    changeListed(CHAT_ID, (clips) => clips.map((clip) => (ids.has(clip.id) ? applyLook(clip, look) : clip)), t("{count, plural, one {Template used on # clip} other {Template used on # clips}}", { count: ids.size }));
  const chatRemove = (ids: ReadonlySet<string>) => changeListed(CHAT_ID, (clips) => clips.filter((clip) => !ids.has(clip.id)), t("{count} removed", { count: ids.size }));
  const copyOf = (clip: ClipEdit, untitled: string) => copyClip(clip, t("{title} (copy)", { title: clip.title || untitled }));
  const projectDuplicate = async (id: string) => {
    const clip = streams().find((stream) => isUploads(stream.video.id))?.clips.find((entry) => entry.id === id);
    if (!clip) return;
    const copy = await copyOf(clip, t("Untitled project"));
    changeListed(UPLOADS_ID, (clips) => clips.flatMap((entry) => (entry.id === id ? [entry, copy] : [entry])));
  };
  const projectDelete = (id: string) => changeListed(UPLOADS_ID, (clips) => clips.filter((clip) => clip.id !== id), t("Project deleted"));

  const vod = () => (typeof params.vod === "string" ? params.vod : undefined);
  // Leaving a stream after a look, with none of its clips taken, asks why once per person: on going to
  // another stream or page, or on the next visit after a closed tab. Runs before the stream below is
  // swapped, so `open.stream` is still the one left.
  let looking: string | undefined;
  let openedAt = Date.now();
  let lookTimer: ReturnType<typeof setTimeout> | undefined;
  const leave = () => {
    const uid = userId();
    const id = looking;
    looking = undefined;
    clearTimeout(lookTimer);
    if (!id || !uid) return;
    forgetLooked(uid);
    if (Date.now() - openedAt < LOOKED_MS || inGuestMode()) return;
    const left = open.stream?.video.id === id ? unwrap(open.stream) : streams().find((stream) => stream.video.id === id);
    if (left && !left.why && noneTaken(left)) askWhy({ userId: uid, stream: structuredClone(left) });
  };
  /** Opened to watch, a stream isn't looked at for its clips until a scan has found them. */
  const lookedAt = createMemo(() => (streams().find((stream) => stream.video.id === vod())?.unscanned ? undefined : vod()));
  createEffect(
    on(lookedAt, (id) => {
      leave();
      const uid = userId();
      if (!id || !uid || inGuestMode() || whyAsked(uid)) return;
      looking = id;
      openedAt = Date.now();
      lookTimer = setTimeout(() => noteLooked(uid, id), LOOKED_MS);
    }),
  );
  onCleanup(leave);
  createEffect(
    on(loaded, (ready) => {
      const uid = userId();
      const before = uid && ready ? lookedBefore(uid) : null;
      if (!uid || !before || before.id === vod()) return;
      forgetLooked(uid);
      const left = streams().find((stream) => stream.video.id === before.id);
      if (left && !left.why && noneTaken(left) && !inGuestMode()) askWhy({ userId: uid, stream: structuredClone(left), lookedAt: before.at });
    }),
  );
  onCleanup(onWhyAnswered((answered) => setStreams((list) => list.map((stream) => (stream.video.id === answered.video.id ? answered : stream)))));
  // The start page says why a scan failed under the link box; with a stream open, that isn't on screen.
  createEffect(on(scanFailure, (said) => said && vod() && toast.error(said), { defer: true }));
  /** A store merges an object into the one it holds, so without clearing first a stream keeps bits of the last one. */
  const showStream = (stream: ClipStream | null) =>
    batch(() => {
      setOpen("stream", null);
      setOpen("stream", stream && structuredClone(stream));
    });
  createEffect(
    on([vod, () => streams().length], ([id]) => {
      if (!id) {
        if (open.stream) setOpen("stream", null);
        return;
      }
      if (open.stream?.video.id === id) return;
      showStream(streams().find((stream) => stream.video.id === id) ?? null);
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
  // A refresh or closed tab never fires the timer, so from pagehide on every change saves at once,
  // and a field still being typed in is blurred so it commits like Enter would.
  let leaving = false;
  const persist = () => {
    clearTimeout(saving);
    if (leaving) saveNow();
    else saving = setTimeout(saveNow, SAVE_AFTER_MS);
  };
  const flush = () => saving && saveNow();
  const onHide = () => {
    leaving = true;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    flush();
  };
  const onShow = () => (leaving = false);
  const onHidden = () => document.visibilityState === "hidden" && flush();
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  document.addEventListener("visibilitychange", onHidden);
  onCleanup(() => {
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
    document.removeEventListener("visibilitychange", onHidden);
    flush();
  });

  // A stream saved while it was live is only as long as it had got, and its own picture comes a while after it ends: it's looked up again each time it's come back to, until it has both.
  const checked = new Map<string, number>();
  const catchUp = async () => {
    const id = vod();
    const kept = streams().find((stream) => stream.video.id === id);
    const saved = kept && isBroadcast(kept) && (kept.video.recording || !kept.video.poster) ? kept.video : null;
    if (!id || !saved || inGuestMode() || Date.now() - (checked.get(id) ?? -Infinity) < CATCH_UP_MS) return;
    checked.set(id, Date.now());
    const video = await lookUpStream(sourceUrl(id, saved.source, saved.login)).catch(() => null);
    if (video?.id !== id) return void checked.delete(id);
    if (open.stream?.video.id === id) {
      setOpen("stream", "video", video);
      saveNow();
      return;
    }
    const stream = streams().find((entry) => entry.video.id === id);
    if (!stream) return;
    const longer: ClipStream = { ...stream, video };
    void saveStream(userId(), longer).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
    setStreams((list) => list.map((entry) => (entry.video.id === id ? longer : entry)));
  };
  createEffect(on([vod, loaded], () => void catchUp()));
  const onSeen = () => document.visibilityState === "visible" && void catchUp();
  document.addEventListener("visibilitychange", onSeen);
  onCleanup(() => document.removeEventListener("visibilitychange", onSeen));

  // Editor work (transcribing, finding the look) can finish after its stream was closed.
  const updateClip = (id: string) => (change: (clip: ClipEdit) => void) => {
    if (!open.stream) return;
    setOpen("stream", "clips", (clip) => clip.id === id, produce(change));
    persist();
  };

  createEffect(() => loadClipTemplates(userId()));
  const styled = (clip: ClipEdit): ClipEdit => {
    const template = templateForNewClips();
    return template ? applyLook(clip, template) : clip;
  };
  const styledStream = (stream: ClipStream): ClipStream => ({ ...stream, clips: stream.clips.map(styled) });

  const everyClip = (look: ClipLook) => {
    const stream = open.stream;
    if (!stream) return;
    const before = structuredClone(unwrap(stream.clips));
    setOpen("stream", "clips", () => true, produce((clip: ClipEdit) => void applyLook(clip, look)));
    persist();
    toast(t("{count, plural, one {Template used on # clip} other {Template used on all # clips}}", { count: before.length }), {
      action: {
        label: t("Undo"),
        onClick: () => {
          if (open.stream?.video.id !== stream.video.id) return;
          setOpen("stream", "clips", before);
          persist();
        },
      },
    });
  };

  const clipId = () => (typeof params.clip === "string" ? params.clip : undefined);
  const selected = createMemo(() => open.stream?.clips.find((clip) => clip.id === clipId()));
  // A clip from chat stops being new once it's been opened.
  createEffect(() => {
    const clip = selected();
    if (clip?.fresh) updateClip(clip.id)((edit) => void delete edit.fresh);
  });
  const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  // On a wide screen uploads and clips from chat open on the first clip; on a phone they open on the list.
  createEffect(() => {
    const stream = open.stream;
    // Reads the clip param itself: a found stream reopening clears it while selected() stays empty, so the memo wouldn't rerun this.
    if (!stream || isBroadcast(stream) || !wide() || stream.clips.some((clip) => clip.id === clipId())) return;
    const best = stream.clips.filter((clip) => !clip.hidden).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    if (best) setParams({ clip: best.id }, { replace: true });
  });

  /** A stream on its way: looked up before it opens for the first time. */
  const [lookingUp, setLookingUp] = createSignal<{ shown?: StreamShown } | null>(null);
  let lookup: AbortController | undefined;
  const stopLookup = () => {
    lookup?.abort();
    setLookingUp(null);
  };
  onCleanup(() => lookup?.abort());
  const openNew = async (link: string, shown?: StreamShown) => {
    stopLookup();
    const { signal } = (lookup = new AbortController());
    const fromPicker = picking();
    setPicking(false);
    setLookingUp({ shown });
    try {
      const video = await lookUpStream(link, { signal });
      if (signal.aborted) return;
      checked.set(video.id, Date.now());
      // A channel's link can lead to one that's here already.
      if (!streams().some((stream) => stream.video.id === video.id)) {
        const stream = openedStream(video);
        void saveStream(userId(), stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
        setStreams((list) => [stream, ...list]);
      }
      setLink("");
      openStream(video.id);
    } catch (failure) {
      if (signal.aborted) return;
      const said = failure instanceof ClipsRefused ? failure.message : t("Couldn't reach plan.video. Try again in a moment.");
      setLookingUp(null);
      setPicking(fromPicker);
      // Under the link box on the start page; anywhere else that isn't on screen.
      if (fromPicker || vod() || scanShown()) toast.error(said);
      else setError(said);
    }
  };

  const openStream = (id: string) => {
    stopLookup();
    setPicking(false);
    setParams({ vod: id, clip: undefined });
  };
  const closeStream = () => {
    stopLookup();
    if (scan()) setBrowsing(true);
    if (isUploads(vod()) && !isPhone()) setParams({ dashboard: "projects", vod: undefined, clip: undefined, make: undefined, from: undefined });
    else setParams({ vod: undefined, clip: undefined, make: undefined });
  };

  // The page's own link in the rail leads to the start, from here too.
  createEffect(
    on(
      vod,
      (id) => {
        stopLookup();
        setAsking(false);
        setPart(null);
        if (!id) setPicking(false);
      },
      { defer: true },
    ),
  );

  const scanVod = () => {
    const now = scan();
    return now ? (now.video?.id ?? vodOf(now.link)) : null;
  };
  /** The scan under way, when it's the stream on screen: its own page, or the same stream found before. */
  const scanShown = () => (scan() && (open.stream ? open.stream.video.id === scanVod() : !browsing() && !list() && (!vod() || vod() === scanVod())) ? scan()! : undefined);
  const openScan = () => {
    const id = scanVod();
    stopLookup();
    setPicking(false);
    setBrowsing(false);
    setParams({ vod: streams().some((stream) => stream.video.id === id) ? id! : undefined, clip: undefined, from: undefined });
  };
  const broadcast = () => (open.stream && isBroadcast(open.stream) ? open.stream : undefined);
  /** The person's streams, in the order they were found: editing a clip doesn't move its stream up. */
  const broadcasts = createMemo(() => streams().filter(isBroadcast).sort((a, b) => b.createdAt - a.createdAt));
  const airedAt = (stream: ClipStream) => Date.parse(stream.video.createdAt ?? "") || stream.createdAt;
  /** The list beside an open stream: the latest broadcast first. */
  const besideStream = createMemo(() => [...broadcasts()].sort((a, b) => airedAt(b) - airedAt(a)));

  // A scan carries on when this page closes; while it's open, the streams found come straight here.
  onMount(() => {
    seenReadyStream();
    onCleanup(
      takeFoundStreams((stream, found) => {
        seenReadyStream();
        setStreams((list) => [stream, ...list.filter((entry) => entry.video.id !== stream.video.id)]);
        if (open.stream?.video.id === stream.video.id) showStream(stream);
        setLink("");
        // Only where they're waiting for it: a stream being worked on stays open.
        if (!picking() && (vod() ? vod() === stream.video.id : !browsing() && !list())) setParams({ vod: stream.video.id });
        else if (found) toast(t("Your clips are ready"), { description: stream.video.title, action: { label: t("Open"), onClick: () => openStream(stream.video.id) } });
      }, flush),
    );
  });

  /** Find clips was pressed on the open stream, and asks where to look; `part`, unless that's all of it. */
  const [asking, setAsking] = createSignal(false);
  const [part, setPart] = createSignal<ScanRange | null>(null);
  let wanted = false;
  const startFinding = (ask: FindAsk, { own, ...choice }: FindChoice = { find: "both" }) => {
    setAsking(false);
    setPart(null);
    if (scan()) setLink("");
    else wanted = true;
    void startScan(userId(), { link: ask.link, again: ask.again, clipWords: listenedFor(), chatCommands: chatCommands().map((command) => command.text), ...scanChoices(userId(), own), ...choice }).finally(() => (wanted = false));
  };
  // A scan asked for now is shown once the server takes it; one from the queue starts without leaving what's open.
  createEffect(
    on(scan, (now, before) => {
      if (!now || before || !wanted) return;
      wanted = false;
      openScan();
    }),
  );

  /** Opens the stream a link names, to watch it and find clips in it there. */
  function find(text: string, shown?: StreamShown) {
    const pasted = text.trim();
    if (!pasted || scanStarting()) return;
    setError("");
    const known = vodOf(pasted);
    if (known && streams().some((stream) => stream.video.id === known)) {
      setLink("");
      openStream(known);
    } else if (known && known === scanVod()) openScan();
    // A guest is asked for an account by the scan itself.
    else if (inGuestMode()) startFinding({ link: pasted });
    else void openNew(pasted, shown);
  }

  /** Find clips on the start page or Home: with Free's scan used, the offer comes at once rather than after opening a stream. */
  const findOrOffer = (text: string) => {
    const link = text.trim();
    const id = vodOf(link);
    const has = id && (id === scanVod() || streams().some((stream) => stream.video.id === id));
    // A link that can't be read is said to be so first.
    if (!findSpent() || has || (link && !id)) return find(text);
    offerScans(id ? { link, again: false, find: "both" } : undefined);
  };
  const offerScans = (scan?: WantedScan) => void showClipsOut({ code: "clips_free_spent", allowance: FREE_SCANS }, scan);

  // A link pasted on Home comes in the address; it waits for the saved streams so a known one just opens.
  createEffect(
    on([() => (typeof params.link === "string" ? params.link : undefined), loaded], ([pasted, ready]) => {
      if (!pasted || !ready) return;
      setParams({ link: undefined }, { replace: true });
      setLink(pasted);
      findOrOffer(pasted);
    }),
  );
  // Back from Checkout: the plan is read from Stripe now, then the stream they went to pay for is clipped.
  let heldChecked = false;
  createEffect(
    on([userId, loaded], ([user, ready]) => {
      if (!user || !ready || heldChecked) return;
      heldChecked = true;
      const held = takeHeldScan(user);
      if (params.checkout !== "success") return;
      setParams({ checkout: undefined }, { replace: true });
      track("checkout_completed", { from: "clips" });
      const reopen = () => {
        if (!held) return;
        setLink(held.link);
        find(held.link);
      };
      void syncPlan()
        .then(({ level, trialRefused }) => {
          if (trialRefused) {
            toast.error(t("This payment method has had a free trial before, so the trial was stopped and nothing was charged. Pick a plan to start it today."), { duration: 12_000 });
            return;
          }
          if (!held) return;
          if (level < 2) return reopen();
          toast.success(held.trial ? t("Your free trial has started. Finding clips now.") : t("You're on Creator now. Finding clips now."));
          startFinding({ link: held.link, again: held.again }, { find: held.find, ...(held.range ? { range: held.range } : {}) });
        })
        .catch(reopen);
    }),
  );
  createEffect(
    on(loaded, (ready) => {
      const files = ready ? takeHandedUploads() : [];
      if (files.length) addUploads(files);
    }),
  );

  const stop = () => stopScan();

  const findStream = (stream: ChannelStream, channel: Pick<StreamChannel, "name" | "source" | "login">) => {
    if (streams().some((entry) => entry.video.id === stream.id)) openStream(stream.id);
    else find(sourceUrl(stream.id, stream.source), { title: stream.title, seconds: stream.seconds, game: stream.game, poster: stream.thumb, channel: channel.name, source: channel.source, login: channel.login });
  };

  const openClip = (clip: ChannelClip) => {
    if (streams().some((stream) => stream.video.id === clip.id)) {
      openStream(clip.id);
      return;
    }
    const stream = styledStream(viewerClipStream(clip, t("Clip")));
    void saveStream(userId(), stream).catch(() => {});
    setStreams((list) => [stream, ...list]);
    track("clips_viewer_clip_opened", { source: clip.source });
    openStream(clip.id);
  };

  const removeStreams = (removed: ClipStream[], said?: string) => {
    if (!removed.length) return;
    const ids = new Set(removed.map((stream) => stream.video.id));
    for (const id of ids) void deleteStream(userId(), id);
    rememberRemoved(ids);
    setStreams((list) => list.filter((entry) => !ids.has(entry.video.id)));
    if (ids.has(vod() ?? "")) closeStream();
    const [only] = removed;
    said ??= removed.length > 1 ? t("{count} removed", { count: removed.length }) : isViewerClip(only.video.id) ? t("Clip removed") : isUploads(only.video.id) ? t("Projects deleted") : isChat(only.video.id) ? t("Clips from chat removed") : t("Stream removed");
    toast(said, {
      action: {
        label: t("Undo"),
        onClick: () => {
          for (const stream of removed) void saveStream(userId(), stream);
          setStreams((list) => [...removed, ...list]);
        },
      },
    });
  };

  /** From the list beside the stream: with the open one gone, the one after it opens in its place. */
  const removeListed = (id: string) => {
    const list = besideStream();
    const at = list.findIndex((entry) => entry.video.id === id);
    if (at < 0) return;
    const isOpen = open.stream?.video.id === id;
    const next = list[at + 1] ?? list[at - 1];
    removeStreams([unwrap(isOpen ? open.stream! : list[at]!)]);
    if (isOpen && next) setParams({ vod: next.video.id, clip: undefined });
  };

  /** The stream's found clips as the list shows them: hiding or deleting the open one opens the next. */
  const [listed, setListed] = createSignal<string[]>([]);
  const nextAfter = (id: string) => {
    const ids = listed();
    const at = ids.indexOf(id);
    return at < 0 ? undefined : (ids[at + 1] ?? ids[at - 1]);
  };

  const hideClip = (id: string, hidden: boolean) => {
    const stream = open.stream;
    if (!stream?.clips.some((clip) => clip.id === id)) return;
    const wasOpen = clipId() === id;
    const next = nextAfter(id);
    const set = (on: boolean) =>
      updateClip(id)((clip) => {
        if (on) clip.hidden = true;
        else delete clip.hidden;
      });
    set(hidden);
    if (!hidden) return;
    if (wasOpen) setParams({ clip: next }, { replace: true });
    toast(t("Clip hidden"), {
      action: {
        label: t("Undo"),
        onClick: () => {
          if (open.stream?.video.id !== stream.video.id) return;
          set(false);
          if (wasOpen) setParams({ clip: id }, { replace: true });
        },
      },
    });
  };

  const removeClip = (id: string) => {
    const stream = open.stream;
    const clip = stream?.clips.find((entry) => entry.id === id);
    if (!stream || !clip) return;
    if (isUploads(stream.video.id) && stream.clips.length === 1) {
      clearTimeout(saving);
      saving = undefined;
      removeStreams([{ ...structuredClone(unwrap(stream)), updatedAt: Date.now() }], t("Clip deleted"));
      return;
    }
    const index = stream.clips.indexOf(clip);
    const kept = structuredClone(unwrap(clip));
    const wasOpen = clipId() === id;
    const next = nextAfter(id);
    setOpen("stream", "clips", (clips) => clips.filter((entry) => entry.id !== id));
    if (wasOpen) setParams({ clip: next }, { replace: true });
    persist();
    toast(t("Clip deleted"), {
      action: {
        label: t("Undo"),
        onClick: () => {
          if (open.stream?.video.id !== stream.video.id) return;
          setOpen("stream", "clips", (clips) => [...clips.slice(0, index), kept, ...clips.slice(index)]);
          persist();
          if (wasOpen) setParams({ clip: id }, { replace: true });
        },
      },
    });
  };

  const duplicate = async (id: string) => {
    const stream = open.stream?.video.id;
    const clip = open.stream?.clips.find((entry) => entry.id === id);
    if (!clip) return;
    const copy = await copyOf(structuredClone(unwrap(clip)), t("Untitled project"));
    if (open.stream?.video.id !== stream) return;
    setOpen("stream", "clips", (clips) => [...clips, copy]);
    persist();
    if (!broadcast()) setParams({ clip: copy.id });
  };

  const addClip = (at: number, length: number, heard: Heard) => {
    const stream = open.stream;
    if (!stream) return;
    const clip = styled(withHeard(addedClip(at, length, stream.video, t("Clip at {time}", { time: clock(at) })), unwrap(heard)));
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    return clip.id;
  };

  const trimClip = (id: string, start: number, end: number, heard: Heard) => {
    const stream = open.stream;
    const clip = stream?.clips.find((entry) => entry.id === id);
    if (!stream || !clip) return;
    const { start: from, end: to, range, words, heard: known, captions, edited } = structuredClone(unwrap(clip));
    const next = retrimmed(unwrap(clip), start, end, unwrap(heard), stream.video.seconds);
    updateClip(id)((edit) => void Object.assign(edit, structuredClone(next), { edited: true }));
    return () => updateClip(id)((edit) => void Object.assign(edit, { start: from, end: to, range, words, heard: known, captions, edited }));
  };

  const [uploading, setUploading] = createSignal(0);
  let uploads = Promise.resolve();
  /** One batch at a time, so a second drop waits instead of racing the first. */
  const addUploads = (files: File[]) => {
    setUploading((count) => count + 1);
    uploads = uploads
      .then(() => addUploadsNow(files))
      .catch((failure: unknown) => console.error("[clips] couldn't add uploads", failure))
      .finally(() => setUploading((count) => count - 1));
  };
  /** The open project, while it has no video. */
  const emptyOpen = () => {
    const stream = open.stream;
    const clip = selected();
    return stream && clip && needsVideo(videoOf(stream, clip), clip) ? clip : undefined;
  };
  const fillProject = (source: ClipEdit) => {
    const project = emptyOpen();
    if (!project) return;
    const filled = filledProject(structuredClone(unwrap(project)), source);
    setOpen("stream", "clips", (clips) => clips.map((clip) => (clip.id === filled.id ? filled : clip)));
    saveNow();
    track("clips_project_filled", { with: source.file ? "upload" : "clip" });
  };
  /** Each file is a project of its own, but the first goes in the empty one that's open. */
  const addUploadsNow = async (files: File[]) => {
    const made = await clipsOfFiles(files);
    if (!made.length) return;
    track("clips_uploaded", { count: made.length });
    if (emptyOpen()) fillProject(made.shift()!);
    if (made.length) await addProjects(made.map(styled));
  };
  /** One never touched is opened again rather than leaving a row of empty ones. */
  const newProject = () => {
    const list = isUploads(open.stream?.video.id) ? open.stream : streams().find((stream) => isUploads(stream.video.id));
    const untouched = list?.clips.find((clip) => needsVideo(videoOf(list, clip), clip) && !clip.edited && !clip.title);
    if (untouched) return openProject(untouched.id);
    track("clips_project_created");
    void addProjects([styled(emptyProject())]);
  };
  createEffect(
    on([() => params.start === "project", loaded], ([asked, ready]) => {
      if (!asked || !ready) return;
      setParams({ start: undefined }, { replace: true });
      newProject();
    }),
  );
  const openProject = (id: string) => {
    remember(() => {}, CLIPS_TAB_KEY, PROJECTS);
    setPicking(false);
    setParams({ vod: UPLOADS_ID, clip: id });
  };
  /** Newest first, opened on the first of them. */
  const addProjects = async (added: ClipEdit[]) => {
    await putProjects(added);
    openProject(added[0]!.id);
  };
  const putProjects = async (added: ClipEdit[]) => {
    if (isUploads(open.stream?.video.id)) {
      setOpen("stream", "clips", (clips) => [...added, ...clips]);
      saveNow();
    } else {
      if (saving) saveNow();
      const saved = streams().find((stream) => isUploads(stream.video.id));
      const stream: ClipStream = { ...(saved ? structuredClone(saved) : uploadsStream()), updatedAt: Date.now() };
      stream.clips = [...added, ...stream.clips];
      await saveStream(userId(), stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
      setStreams((list) => [stream, ...list.filter((entry) => !isUploads(entry.video.id))]);
    }
  };
  const drop = createFileDrop(addUploads);

  // Twitch and Kick keep viewers' clips of a broadcast; YouTube's aren't readable.
  const viewersOf = () => {
    const video = open.stream?.video;
    return video && !isViewerClip(video.id) && !isUploads(video.id) && !isChat(video.id) && (video.source ?? "twitch") !== "youtube" && !inGuestMode() ? video.id : null;
  };
  const [viewerList] = createResource(viewersOf, (id) => fetchViewerClips(id));
  const viewerClips = (): ViewerClips =>
    viewersOf() ? { loading: viewerList.loading, failed: !!viewerList.error, list: viewerList.state === "ready" || viewerList.state === "refreshing" ? viewerList.latest : [] } : undefined;

  /** The ticked clips on their way into one project. */
  const [joining, setJoining] = createSignal<{ video: ClipStream["video"]; clip: ClipEdit }[]>();
  const join = (picked: AnyClip[]) => {
    const stream = open.stream && unwrap(open.stream);
    if (!stream) return;
    setJoining(
      picked.map((entry) => {
        const clip = "duration" in entry ? styled(clipOfViewer(entry, stream, t("Clip"))) : structuredClone(unwrap(entry));
        return { video: videoOf(stream, clip), clip };
      }),
    );
  };

  const openViewer = (viewer: ViewerClip, make?: "short") => {
    const stream = open.stream;
    if (!stream) return;
    const clip = styled(clipOfViewer(viewer, unwrap(stream), t("Clip")));
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    track("clips_viewer_clip_opened", { source: stream.video.source ?? "twitch", from: "stream" });
    setParams({ clip: clip.id, make });
    return clip.id;
  };

  const [clipActions, setClipActions] = createSignal<ClipActions | null>(null);
  /** The editor where it runs; phones and browsers it refuses keep the small one on this page. */
  const fullEditor = canEdit() && !isScreenTooSmall();
  /** A short is made, or taken back, on its way to the editor; elsewhere the small one waits for it. */
  const make = () => (params.make === "short" || params.make === "clip" ? params.make : undefined);
  const opening = () => ((fullEditor || make()) && loaded() && !offered() ? selected()?.id : undefined);
  const returnTo = () => (broadcast() ? `${appRoute("clips")}&vod=${encodeURIComponent(broadcast()!.video.id)}` : appRoute(isUploads(open.stream?.video.id) && !isPhone() ? "projects" : "clips"));
  const leaveClip = () => (broadcast() ? setParams({ clip: undefined, make: undefined }) : closeStream());

  /** Clips being saved as the stream showed them, one after another, by clipKey. */
  const [downloads, setDownloads] = createSignal<string[]>([]);
  let lastDownload = Promise.resolve();
  const closing = new AbortController();
  onCleanup(() => closing.abort());
  const download = (clips: AnyClip[]) => {
    const scanned = scanShown()?.video;
    const stream = open.stream ? unwrap(open.stream) : scanned && openedStream(scanned);
    if (!stream) return;
    for (const picked of clips) {
      const key = clipKey(picked);
      if (downloads().includes(key)) continue;
      const clip = "duration" in picked ? clipOfViewer(picked, stream, t("Clip")) : structuredClone(unwrap(picked));
      setDownloads((now) => [...now, key]);
      lastDownload = lastDownload
        .then(async () => {
          closing.signal.throwIfAborted();
          await downloadOriginal(videoOf(stream, clip), clip, clip.title, closing.signal);
          updateClip(clip.id)((saved) => void (saved.downloaded = true));
          track("clip_downloaded", { original: true, from: "stream" });
        })
        .catch((failure: unknown) => {
          if (!closing.signal.aborted) toast.error(t("“{title}” couldn’t be downloaded", { title: clip.title || t("Untitled clip") }), { description: failure instanceof Error ? failure.message : String(failure) });
        })
        .finally(() => setDownloads((now) => now.filter((other) => other !== key)));
    }
  };

  /** What "Watch on" opens: in the lists of clips from chat and of projects, what the open one came from. */
  const watched = () => {
    const stream = open.stream;
    if (!stream) return null;
    if (!isChat(stream.video.id) && !isUploads(stream.video.id)) return stream.video;
    return selected()?.video ?? null;
  };

  const backToChannel = (video: ClipStream["video"]) => {
    if (isUploads(video.id)) remember(() => {}, CLIPS_TAB_KEY, PROJECTS);
    const source = video.source ?? "twitch";
    const saved = streamChannels().find((entry) => entry.source === source && entry.login.toLowerCase() === video.login.toLowerCase());
    if (saved) remember(() => {}, CLIPS_TAB_KEY, saved.id);
    closeStream();
    if (saved && !isPhone()) setParams({ from: saved.id });
  };

  const findsAgain = () => {
    const video = open.stream?.video;
    return video && !isViewerClip(video.id) && !isUploads(video.id) && !isChat(video.id) ? video : undefined;
  };
  const [billing] = createResource(
    () => (!inGuestMode() && auth.user() && !auth.isPro() ? auth.user()!.id : undefined),
    () => billingAccount().catch(() => null),
  );
  /** Read with the page and again as Find clips is pressed, so Free's used scan is offered there from the start instead of refused after. */
  const [askScans] = createResource(
    () => {
      const id = userId();
      const level = auth.accessLevel();
      return id && level < 2 && !inGuestMode() ? { id, level, ask: asking() } : undefined;
    },
    ({ id, level }) => clipScans(id, level).catch(() => null),
  );
  const findSpent = () => {
    // Read only once it's in, as reading it before suspends the page; the last answer stands while it's read again.
    const now = askScans.state === "ready" || askScans.state === "refreshing" ? askScans.latest : undefined;
    return !!now && now.left <= 0 && !now.monthly && !now.trial;
  };
  /** Free with a trial still to take: the offer stands where "Find clips again" was, since Free's rescans are mostly used up. */
  const trialDays = () => (auth.isPro() ? 0 : (billing()?.trialDays ?? 0));

  /** The stream whose free scan just finished, shown first as the choice between Free and the trial. */
  const [offering, setOffering] = createSignal<string | null>(null);
  createEffect(() => {
    const user = userId();
    const id = user && justFoundStream(user);
    // A clip opened while the scan ran stays open; the offer waits for the list.
    if (!id || open.stream?.video.id !== id || selected() || inGuestMode() || offering() || billing.loading) return;
    // Only the first look at these clips: if the trial no longer applies then, the step is never owed again.
    setJustFoundStream(user, null);
    if (trialDays() <= 0 || scanOfferSeen(user)) return;
    markScanOfferSeen(user);
    setOffering(id);
    track("clips_offer_shown");
  });
  /** `?offer` shows the step on the next stream opened, to see how it looks: nothing is counted and Checkout stays shut. */
  const [previewing, setPreviewing] = createSignal(false);
  createEffect(() => {
    const stream = open.stream;
    if (typeof params.offer !== "string" || !stream) return;
    setParams({ offer: undefined }, { replace: true });
    setPreviewing(true);
    setOffering(stream.video.id);
  });
  const offered = () => {
    const stream = open.stream;
    return stream && offering() === stream.video.id ? stream : undefined;
  };

  /** The stream itself, with its panels, rather than one clip or the start page. */
  const onWorkspace = () => loaded() && !offered() && (!!lookingUp() || (!selected() && (picking() || !!(broadcast() || scanShown()))));
  /** Without a stream in the address, a running scan is what opens. */
  const skeletonKind = () => (!vod() && scan() && !browsing() && !list() ? "clip-stream" : skeletonFor("clips", undefined, vod()));

  const onStart = () => loaded() && !offered() && !opening() && !onWorkspace() && !open.stream;
  createEffect(() => setPageFilled(loaded() ? !onStart() : skeletonKind() === "clip-stream" || !!vod()));
  onCleanup(() => setPageFilled(false));

  const untitled = () => (isUploads(open.stream?.video.id) ? t("Untitled project") : t("Untitled clip"));
  const toStart = () => {
    setPicking(false);
    closeStream();
  };
  const crumbs = () => {
    if (picking()) return [{ label: "Clip Studio", icon: "clips" as const, onClick: toStart }, { label: t("Add a stream") }];
    const coming = lookingUp();
    if (coming) return [{ label: "Clip Studio", icon: "clips" as const, onClick: toStart }, { label: coming.shown ? quietTitle(coming.shown.title) : t("Opening the stream") }];
    const stream = open.stream;
    const now = scanShown();
    if (!stream && now) return [{ label: "Clip Studio", icon: "clips" as const, onClick: closeStream }, { label: now.video?.title || now.shown?.title || t("Finding clips") }];
    if (!stream) return undefined;
    const clip = offered() ? undefined : selected();
    // A viewer's clip is its own stream, so its title would show twice.
    const viewer = isViewerClip(stream.video.id);
    return [
      { label: "Clip Studio", icon: "clips" as const, onClick: closeStream },
      {
        label: isUploads(stream.video.id) ? t("Projects") : isChat(stream.video.id) ? t("Clips from chat") : viewer && clip ? stream.video.channel : `${stream.video.channel} · ${quietTitle(stream.video.title)}`,
        onClick: () => (isChat(stream.video.id) || (clip && isBroadcast(stream)) ? setParams({ clip: undefined }) : backToChannel(stream.video)),
      },
      ...(clip ? [{ label: clip.title || untitled() }] : []),
    ];
  };

  const openClipEditor = (id: string) => setParams({ clip: id, make: undefined });
  const openShort = (id: string) => setParams({ clip: id, make: "short" });
  /** Opens a clip of the scan still running: it becomes one of the stream's own, marked edited so the scan's result leaves it be. */
  const openEarly = (moment: StreamMoment, make?: "short") => {
    const video = open.stream?.video ?? scanShown()?.video;
    if (!video) return;
    const clip: ClipEdit = { ...foundClip(structuredClone(moment), video, scanShown()?.styles), edited: true };
    if (open.stream) {
      setOpen("stream", "clips", (clips) => [...clips, clip]);
      saveNow();
    } else {
      const stream: ClipStream = { ...openedStream(video), clips: [clip] };
      void saveStream(userId(), stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
      setStreams((list) => [stream, ...list]);
    }
    setParams({ vod: video.id, clip: clip.id, make });
  };

  const queuedHere = (id: string) => queuedScans().some((entry) => vodOf(entry.link) === id);
  /** Find clips for the stream open: its choices are out. */
  const choosing = (stream: ClipStream) => asking() && !scanShown() && !scanStarting() && !queuedHere(stream.video.id);
  const finder = (stream: () => ClipStream, bare = false) => (
    <FindClips
      bare={bare}
      video={stream().video}
      again={!stream().unscanned}
      queued={queuedHere(stream().video.id)}
      starting={scanStarting()}
      open={choosing(stream())}
      onOpen={() => {
        const { id, source, login } = stream().video;
        // A guest is asked for an account by the scan itself.
        if (inGuestMode()) startFinding({ link: sourceUrl(id, source, login), again: !stream().unscanned });
        else setAsking(true);
      }}
      onClose={() => {
        setAsking(false);
        setPart(null);
      }}
      part={part()}
      onPart={setPart}
      spent={findSpent()}
      queueing={!!scan()}
      onFind={startFinding}
    />
  );

  /** A stream's clips and what goes under them; `panel` when they're beside the stream itself. */
  const clipsOf = (stream: () => ClipStream, panel?: ClipPanel) => (
    <>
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
      <ClipList
        clips={stream().clips}
        vod={stream().video.id}
        board={stream().video.storyboard}
        active={panel ? panel.watched().clip : clipId()}
        onOpen={(id) => (panel ? panel.onPress(id) : openClipEditor(id))}
        onPeek={panel?.onPeek}
        onEdit={panel && openClipEditor}
        onShort={(id) => openShort(id)}
        onUndoShort={(id) => updateClip(id)(undoShort)}
        onViewerShort={(viewer) => openViewer(viewer, "short")}
        showsBest={panel?.untouched()}
        onDuplicate={duplicate}
        onRename={(id, title) => {
          updateClip(id)((clip) => {
            if (clip.project) clip.project.title ??= clip.title;
            clip.title = title;
            clip.edited = true;
          });
          const renamed = stream().clips.find((clip) => clip.id === id);
          if (renamed) void renameClipProject(unwrap(renamed), title).catch((failure: unknown) => console.error("[clips] couldn't rename the project", failure));
        }}
        onDelete={removeClip}
        onHide={hideClip}
        onOrder={setListed}
        start={panel && stream().unscanned && !scanShown() ? (bare) => finder(stream, bare) : undefined}
        onUpNext={(open, next) => {
          if (inGuestMode()) return;
          const shown = stream();
          void saveAhead((clip) => videoOf(shown, clip), open, next.filter((clip) => !needsVideo(videoOf(shown, clip), clip)));
        }}
        viewers={viewerClips()}
        activeViewer={panel?.watched().viewer}
        onOpenViewer={panel ? panel.onPressViewer : (viewer) => openViewer(viewer)}
        onPeekViewer={panel?.onPeekViewer}
        onEditViewer={panel && ((viewer) => openViewer(viewer))}
        onDownload={panel && download}
        downloading={downloads()}
        onAddToTimeline={panel && fullEditor ? join : undefined}
        plain={isUploads(stream().video.id) || isChat(stream().video.id)}
        projects={isUploads(stream().video.id)}
        tools={
          <>
            <Show when={isUploads(stream().video.id)}>
              <button type="button" class={LIST_TOOL} aria-label={t("New project")} title={t("New project")} onClick={newProject}>
                <Icon name="plus-add" class="size-4" />
              </button>
              <UploadClipsButton look="list" busy={uploading() > 0} onFiles={addUploads} />
            </Show>
            {/* A stream's own page has no menu: it's removed from the list beside it. */}
            <Show when={!panel}>
              <DropdownMenu placement="bottom-end">
                <DropdownMenuTrigger as="button" type="button" class={LIST_TOOL} aria-label={t("More")} title={t("More")}>
                  <PlaneIcon name="more" class="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent class="w-44">
                    <Show when={watched()}>
                      {(video) => (
                        <>
                          <DropdownMenuItem tone="neutral" onSelect={() => window.open(sourceUrl(video().id, video().source, video().login), "_blank", "noopener")}>
                            {t("Watch on {platform}", { platform: SOURCE_NAMES[video().source ?? "twitch"] })}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      )}
                    </Show>
                    <DropdownMenuItem variant="destructive" onSelect={() => removeStreams([unwrap(stream())])}>
                      {removeLabel(stream())}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
            </Show>
          </>
        }
        empty={isChat(stream().video.id) ? t("No clips from chat yet. When someone types a chat command while you're live, the clip shows up here.") : panel && t("No clips here yet. Play the stream and press Clip to add your own.")}
      />
      <Show when={!scanShown() && !stream().unscanned && (findsAgain() || stream().note)}>
        <Show when={(stream().note || trialDays()) && !asking()} fallback={finder(stream)}>
          <div class={cx("shrink-0 p-2", !panel && "border-t border-(--plane-border-subtle)")}>
            <Show when={stream().note} fallback={<TrialNudge days={trialDays()} />}>
              {(note) => <PartlyHeard note={note()} trialDays={billing.loading ? undefined : trialDays()} onFindAgain={findsAgain() ? () => setAsking(true) : undefined} />}
            </Show>
          </div>
        </Show>
      </Show>
    </>
  );

  /** On a stream the bar is the top of the picture's panel; `docked` puts it there. */
  const docks = () => (loaded() ? onWorkspace() : skeletonKind() === "clip-stream");
  const header = (docked = false) => (
        <DashboardPageHeader
          crumbs={crumbs()}
          bare={docked}
          docked={docked}
          noPhoneCrumbs={!!selected()}
          nav={
            <Show when={!offered() && selected()}>
              {(clip) => (
                <div class="flex min-w-0 flex-1 items-center gap-1 md:hidden">
                  <button
                    type="button"
                    aria-label={t("All clips")}
                    class="-ml-1 grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground outline-none press hover:bg-accent hover:text-foreground focus-ring"
                    onClick={() => setParams({ clip: undefined })}
                  >
                    <PlaneIcon name="chevron-left" class="size-4" />
                  </button>
                  <span class="min-w-0 truncate text-sm font-medium text-foreground">{clip().title || untitled()}</span>
                </div>
              )}
            </Show>
          }
        >
          <Show when={clipActions()}>
            {(actions) => (
              <Show
                when={actions().busy()}
                fallback={
                  <>
                    <RemoveWatermark class="sm:hidden" />
                    <div class="flex items-center">
                      <Button variant="secondary" class="gap-1.5 rounded-r-none px-2.5" disabled={!!emptyOpen()} onClick={() => actions().download()}>
                        <Icon name="download" class="size-4" />
                        <span class="max-sm:sr-only">{t("Download")}</span>
                      </Button>
                      <DropdownMenu placement="bottom-end">
                        <DropdownMenuTrigger as={Button} variant="secondary" size="icon" disabled={!!emptyOpen()} aria-label={t("More ways to download")} class="-ml-px rounded-l-none text-(--plane-text-secondary)">
                          <Icon name="chevron-down" class="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuPortal>
                          <DropdownMenuContent class="w-64">
                            <DropdownMenuItem tone="neutral" class="h-auto flex-col items-start gap-0.5 py-1.5" onSelect={() => actions().downloadOriginal()}>
                              <span class="text-foreground">{t("Original video")}</span>
                              <span class="text-muted-foreground">{t("As it was streamed, at its own size, with no edits")}</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenuPortal>
                      </DropdownMenu>
                    </div>
                    <Button class="px-2.5" disabled={!!emptyOpen()} onClick={() => actions().schedule()}>
                      {t("Schedule")}
                    </Button>
                  </>
                }
              >
                {(now) => (
                  <>
                    <span
                      role="status"
                      class="relative flex h-7 items-center gap-1.5 overflow-hidden rounded-md bg-secondary px-2.5 text-xs font-450 text-foreground tabular-nums shadow-(--button-secondary-shadow) max-sm:hidden"
                    >
                      <Show when={now().progress} fallback={<Icon name="spinner-loader" class="size-4 animate-spin text-muted-foreground" />}>
                        {(progress) => <span aria-hidden="true" class="absolute inset-0 origin-left bg-primary/25" style={{ transform: `scaleX(${progress() / 100})` }} />}
                      </Show>
                      <span class="relative">{actions().busyText()}</span>
                    </span>
                    <Button variant="secondary" class="px-2.5" onClick={() => actions().cancel()}>
                      {t("Cancel")}
                    </Button>
                  </>
                )}
              </Show>
            )}
          </Show>
        </DashboardPageHeader>
  );
  const docked = () => header(true);

  return (
    <div
      class="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={drop.handlers.onDragEnter}
      onDragOver={drop.handlers.onDragOver}
      onDragLeave={drop.handlers.onDragLeave}
      onDrop={drop.handlers.onDrop}
    >
      {/* The start page's link box takes the drop itself. */}
      <Show when={drop.over() && (!loaded() || !isPhone() || scanShown() || open.stream)}>
        <DropHint />
      </Show>
      <Show when={(isPhone() || !onStart()) && !docks()}>{header()}</Show>
      <Show when={joining()}>
        {(clips) => (
          <ClipsJoining
            clips={clips()}
            update={(id, change) => updateClip(id)(change)}
            returnTo={returnTo()}
            onMade={(project) => putProjects([project])}
            onBack={() => setJoining(undefined)}
          />
        )}
      </Show>
      <Switch>
        <Match when={!loaded()}>
          <PageSkeleton kind={skeletonKind()} head={docks() ? docked : undefined} />
        </Match>
        <Match when={offered()}>{(stream) => <ScanOffer stream={stream()} trialDays={trialDays() || TRIAL_DAYS} preview={previewing()} onFree={() => (setOffering(null), setPreviewing(false))} />}</Match>
        <Match when={opening()}>
          <Show when={opening()} keyed>
            {(id) => {
              // As for the small editor below, not an accessor that goes stale with the stream.
              const clip = createMemo((last?: ClipEdit) => open.stream?.clips.find((entry) => entry.id === id) ?? last!);
              const video = createMemo((last?: ClipStream["video"]) => (open.stream ? videoOf(open.stream, clip()) : last!));
              return <ClipOpening video={video()} clip={clip()} update={updateClip(id)} make={make()} onReady={fullEditor ? undefined : () => setParams({ make: undefined }, { replace: true })} returnTo={returnTo()} onBack={leaveClip} />;
            }}
          </Show>
        </Match>
        <Match when={onWorkspace()}>
          <StreamWorkspace
            head={docked}
            userId={userId()}
            stream={lookingUp() ? undefined : broadcast()}
            scan={lookingUp() ? undefined : scanShown()}
            coming={lookingUp()?.shown}
            part={asking() ? part() : null}
            running={scan()}
            streams={besideStream()}
            adding={scanStarting()}
            onOpenStream={openStream}
            onRemoveStream={removeListed}
            onOpenScan={openScan}
            onStop={stop}
            picking={picking()}
            onPick={() => setPicking(true)}
            picker={() => (
              <StreamPicker
                head={docked}
                userId={userId()}
                streams={broadcasts()}
                from={broadcast()}
                running={scan()}
                uploading={uploading() > 0}
                isStream={(text) => !!vodOf(text)}
                onFind={(text) => find(text)}
                onFindStream={findStream}
                onOpenScan={openScan}
                onUpload={addUploads}
                onClose={() => setPicking(false)}
              />
            )}
            onAdd={addClip}
            onEdit={openClipEditor}
            onEditEarly={(moment) => openEarly(moment)}
            onShortEarly={(moment) => openEarly(moment, "short")}
            onDownloadEarly={(moment, id) => {
              const video = open.stream?.video ?? scanShown()?.video;
              if (video) download([{ ...foundClip(moment, video), id }]);
            }}
            downloading={downloads()}
            onTrim={trimClip}
            onHide={(id) => hideClip(id, true)}
            order={listed()}
            clips={(panel) => {
              const stream = createMemo((last?: ClipStream) => broadcast() ?? last!);
              return clipsOf(stream, panel);
            }}
          />
        </Match>
        <Match when={open.stream}>
          {(_) => {
            // Not Match's accessor: it throws once the stream closes, and cleanups and late callbacks still read it.
            const stream = createMemo((last?: ClipStream) => open.stream ?? last!);
            return (
            <div class="flex min-h-0 flex-1 overflow-hidden">
              <Show when={!isBroadcast(stream())}>
              <aside
                class={cx(
                  "flex w-[clamp(264px,14vw,340px)] shrink-0 flex-col border-r border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-r-0",
                  selected() && "max-lg:hidden",
                )}
              >
                {clipsOf(stream)}
              </aside>
              </Show>
              <Show
                // A project opens afresh once it has a video.
                when={selected() && `${selected()!.id}${emptyOpen() ? " empty" : ""}`}
                keyed
                fallback={
                  <div class="grid flex-1 place-items-center max-lg:hidden">
                    <p class="text-xs text-muted-foreground">{t("Pick a clip to edit it.")}</p>
                  </div>
                }
              >
                {(key) => {
                  const id = key.split(" ")[0]!;
                  // Read once per change: the editor reads its clip thousands of times a frame. From the store, not
                  // `stream()`: the editor's cleanup reads its clip after a scan starting has made that accessor stale.
                  const clip = createMemo((last?: ClipEdit) => open.stream?.clips.find((entry) => entry.id === id) ?? last!);
                  return (
                  <ClipEditor
                    video={videoOf(stream(), clip())}
                    clip={clip()}
                    update={updateClip(id)}
                    everyClip={everyClip}
                    onActions={(next, gone) => setClipActions((now) => next ?? (now === gone ? null : now))}
                    onBack={() => setParams({ clip: undefined })}
                    empty={<EmptyProject streams={streams()} busy={uploading() > 0} onFiles={addUploads} onClip={fillProject} />}
                  />
                  );
                }}
              </Show>
            </div>
            );
          }}
        </Match>
        <Match when={true}>
          <Start
            list={isPhone() ? undefined : (list() ?? ALL_STREAMS)}
            link={link()}
            onLink={setLink}
            error={error() || scanFailure()}
            starting={scanStarting()}
            streams={streams().filter((stream) => !isUntouched(stream))}
            onFind={() => findOrOffer(link())}
            onPick={findSpent() ? () => offerScans() : isPhone() || inGuestMode() ? undefined : () => setPicking(true)}
            onOpen={openStream}
            onRemove={removeStreams}
            onFindStream={findStream}
            onOpenClip={openClip}
            onOpenChat={(clip) => setParams({ vod: CHAT_ID, clip })}
            clipping={clipping()}
            onChatLook={chatLook}
            onChatRemove={chatRemove}
            uploading={uploading() > 0}
            dropping={isPhone() && drop.over()}
            onUpload={addUploads}
            onNewProject={newProject}
            onOpenProject={openProject}
            onShortProject={(id) => setParams({ vod: UPLOADS_ID, clip: id, make: "short" })}
            onDuplicateProject={projectDuplicate}
            onDeleteProject={projectDelete}
            trial={billing.loading ? undefined : trialDays() > 0}
            scan={scan()}
            onOpenScan={openScan}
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
const PROJECTS = "projects";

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

const removeLabel = (stream: ClipStream) =>
  isViewerClip(stream.video.id) ? t("Remove clip") : isUploads(stream.video.id) ? t("Delete all projects") : isChat(stream.video.id) ? t("Remove all clips from chat") : t("Remove stream");

const streamName = (stream: ClipStream) => (isChat(stream.video.id) ? t("Clips from chat") : quietTitle(stream.video.title) || stream.video.channel);

/** How many of a stream's clips have been scheduled, or nothing when none have. */
function streamScheduled(stream: ClipStream) {
  const count = isViewerClip(stream.video.id) ? 0 : stream.clips.filter((clip) => clip.scheduled && !clip.hidden).length;
  return count ? t("{count, plural, one {# scheduled} other {# scheduled}}", { count }) : "";
}

/** How many clips a stream has; a viewer's clip, or one chat made live, says what it is. */
function streamCount(stream: ClipStream) {
  if (!isViewerClip(stream.video.id)) return t("{count, plural, one {# clip} other {# clips}}", { count: stream.clips.filter((clip) => !clip.hidden && !inMore(clip)).length });
  const command = stream.clips.find((clip) => clip.typed)?.command;
  const length = clock(stream.video.seconds);
  return command ? t("{command} in chat · {length}", { command, length }) : t("Viewer clip · {length}", { length });
}

/** The stream's own picture; one saved without it shows its first clip's moment, small from the storyboard until the sharp one is there. */
function StreamPicture(props: { stream: ClipStream; width: number }) {
  const [broken, setBroken] = createSignal(false);
  const poster = () => (broken() ? null : streamPicture(props.stream.video.poster, props.width));
  const start = () => props.stream.clips[0]?.start ?? 0;
  return (
    <Show
      when={poster()}
      fallback={
        <>
          <StoryboardThumb board={props.stream.video.storyboard} seconds={start()} still={props.stream.clips[0]?.thumb} class="absolute inset-0 size-full rounded-none" />
          <Show when={props.width > 320 && isBroadcast(props.stream)}>
            <Still vod={props.stream.video.id} seconds={start()} />
          </Show>
        </>
      }
    >
      {(src) => <img src={src()} alt="" loading="lazy" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-cover" onError={() => setBroken(true)} />}
    </Show>
  );
}

/** The homepage's own streams, for a Streams page with none yet; an app built without the site does without. */
const Example = (props: { name: string }) => (
  <span class="relative block size-full overflow-hidden rounded-xl bg-black">
    <img src={`/site/hero-split/${props.name}.webp`} alt="" class="size-full object-cover" />
    <span class={LIT} />
  </span>
);

/** How many streams the curve on top of Streams holds. */
const ON_WALL = 3;

/** A stream as its picture, with its words on it. `big`: one of the three on top. */
function StreamCard(props: { stream: ClipStream; big?: boolean; active: boolean; marqueeIndex: number; onClick(event?: MouseEvent): void; onDelete(): void }) {
  return (
    <DashboardCardButton class={cx(PICTURE_CARD, props.big && "size-full")} marqueeIndex={props.marqueeIndex} onClick={props.onClick} onDelete={props.onDelete}>
      <StreamPicture stream={props.stream} width={props.big ? 1920 : 1280} />
      <CardAction label={isViewerClip(props.stream.video.id) ? t("Edit") : t("Open")} />
      <PictureWords big={props.big} title={streamName(props.stream)} detail={[props.stream.video.channel, streamCount(props.stream), streamScheduled(props.stream), daysAgo(props.stream.video.createdAt)]} />
      <span class={LIT} />
      <Show when={props.active}>
        <span class="pointer-events-none absolute inset-0 rounded-[inherit] bg-primary/15 ring-2 ring-primary ring-inset" />
      </Show>
    </DashboardCardButton>
  );
}

/** `count` is how many selected streams the menu acts on, when this one is among several. */
function StreamMenu(props: { stream: ClipStream; count: number; onOpen(id: string): void; onRemove(): void; children: JSX.Element }) {
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger as="div" class="contents">
        {props.children}
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent class="w-45 gap-0">
          <Show
            when={props.count < 2}
            fallback={<ContextMenuItem variant="destructive" onSelect={() => props.onRemove()}>{t("Remove {count}", { count: props.count })}</ContextMenuItem>}
          >
            <ContextMenuItem onSelect={() => props.onOpen(props.stream.video.id)}>{t("Open")}</ContextMenuItem>
            <ContextMenuSeparator class="my-2" />
            <ContextMenuItem variant="destructive" onSelect={() => props.onRemove()}>{removeLabel(props.stream)}</ContextMenuItem>
          </Show>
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

function StartTrialLink(props: { trial: boolean }) {
  return (
    <button type="button" class="text-left text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={() => showClipsOut({ code: "clips_free_spent", allowance: TRIAL_CLIP_SCANS })}>
      {props.trial ? t("Start a free trial") : t("Upgrade to find more clips")}
    </button>
  );
}

/** Under the clips a Free scan found: the trial, offered while they're looking at what one stream gave them. */
function TrialNudge(props: { days: number }) {
  const open = () => {
    track("clips_trial_nudge_clicked");
    showClipsOut({ code: "clips_free_spent", allowance: TRIAL_CLIP_SCANS });
  };
  return (
    <div class="flex items-center gap-3 px-1.5 py-1">
      <div class="min-w-0 flex-1">
        <p class="text-[13px] leading-5 font-medium text-foreground">{t("Got more streams?")}</p>
        <p class="text-xs leading-[18px] text-muted-foreground">{t("Clip them too, free for {days} days.", { days: props.days })}</p>
      </div>
      <Button class="shrink-0" onClick={open}>
        {t("Try free")}
      </Button>
    </div>
  );
}

/** Under a stream's clips when the listening ran out partway: why, over the way to hear the rest. */
function PartlyHeard(props: { note: string; trialDays: number | undefined; onFindAgain?: () => void }) {
  const auth = useAuth();
  const [scans] = createResource(
    () => {
      const id = auth.user()?.id;
      return id ? { id, level: auth.accessLevel() } : undefined;
    },
    ({ id, level }) => clipScans(id, level).catch(() => null),
  );
  const freeSpent = () => {
    const now = scans();
    return !!now && !(now.listenLeft > 0) && !now.monthly && !now.trial;
  };
  const offerTrial = () => freeSpent() && (props.trialDays ?? 0) > 0;
  return (
    <div class="flex flex-col gap-2">
      <div class="px-1.5 py-1">
        <p class="text-[13px] leading-5 font-medium text-foreground">{t("Only part of this stream was checked")}</p>
        <p class="text-xs leading-[18px] text-muted-foreground">
          <Switch fallback={props.note}>
            <Match when={scans() && scans()!.listenLeft > 0}>{t("The listening time ran out before the end. Find clips again to hear the rest.")}</Match>
            <Match when={scans()?.monthly}>{t("This month's listening time ran out before the end. It comes back on {date}.", { date: resetDay() })}</Match>
            <Match when={scans()?.trial}>{t("Your free trial's listening time ran out before the end. Start your plan to hear the rest.")}</Match>
            <Match when={scans()}>
              {t("Your free scan's listening time ran out before the end.")}{" "}
              <Show when={!offerTrial() && props.trialDays !== undefined}>
                <StartTrialLink trial={false} />
              </Show>
            </Match>
          </Switch>
        </p>
      </div>
      <Show
        when={offerTrial()}
        fallback={
          <Show when={props.onFindAgain}>
            {(findAgain) => (
              <Button variant="secondary" class="w-full" onClick={() => findAgain()()}>
                {t("Find clips again")}
              </Button>
            )}
          </Show>
        }
      >
        <Button class="w-full" onClick={() => showClipsOut({ code: "clips_free_spent", allowance: TRIAL_CLIP_SCANS })}>
          {t("Start a free trial")}
        </Button>
      </Show>
    </div>
  );
}

/** How many more streams Clip Studio can find clips in. */
function ScansLeft(props: { trial: boolean | undefined }) {
  const auth = useAuth();
  const [scans, { refetch }] = createResource(
    () => {
      const id = auth.user()?.id;
      return id ? { id, level: auth.accessLevel() } : undefined;
    },
    ({ id, level }) => clipScans(id, level).catch(() => null),
  );
  // A refused scan means the count here was out of date, say from another tab.
  createEffect(on(clipsOut, (out) => out && void refetch(), { defer: true }));
  return (
    <span class="text-muted-foreground/60">
      <Switch fallback={listeningForClipWords() ? t(WHOLE_STREAM) : t(EACH_STREAM)}>
        <Match when={scans.latest?.monthly && scans.latest!.left > 0 && listeningForClipWords()}>
          {t("With clip words on, plan.video listens to the whole stream. It can listen to {left} more this month.", { left: minutesOrHours(scans.latest!.listenLeft) })}
        </Match>
        <Match when={scans.latest?.monthly && scans.latest!.left > 0}>
          {t("You can find clips in {count, plural, one {# more stream} other {# more streams}} this month.", { count: scans.latest!.left })}
        </Match>
        <Match when={scans.latest?.monthly}>{t("You've used this month's {count} streams. They come back on {date}.", { count: scans.latest!.allowance, date: resetDay() })}</Match>
        <Match when={scans.latest?.trial && scans.latest!.left > 0}>
          {t("You can find clips in {count, plural, one {# more stream} other {# more streams}} in your free trial.", { count: scans.latest!.left })}
        </Match>
        <Match when={scans.latest?.trial}>{t("Your free trial has no stream scans left. You get your plan's streams when it ends.")}</Match>
        <Match when={scans.latest && scans.latest!.left > 0}>{t("You can find clips in 1 stream for free.")}</Match>
        <Match when={scans.latest}>
          {t("You've used your free stream scan.")}{" "}
          <Show when={props.trial !== undefined}>
            <StartTrialLink trial={props.trial!} />
          </Show>
        </Match>
      </Switch>
    </span>
  );
}

function Start(props: {
  /** The one list to show, picked in the sidebar; without it the page has them all, as tabs. */
  list?: string;
  link: string;
  onLink(value: string): void;
  error: string;
  starting: boolean;
  streams: ClipStream[];
  onFind(): void;
  /** Picks from a streamer's past streams, for Find clips with no link. */
  onPick?: () => void;
  onOpen(id: string): void;
  onRemove(streams: ClipStream[]): void;
  onFindStream(stream: ChannelStream, channel: StreamChannel): void;
  onOpenClip(clip: ChannelClip): void;
  onOpenChat(clipId: string): void;
  clipping: Clipping[];
  onChatLook(ids: ReadonlySet<string>, look: ClipLook): void;
  onChatRemove(ids: ReadonlySet<string>): void;
  uploading: boolean;
  dropping: boolean;
  onUpload(files: File[]): void;
  /** Projects: clips edited on their own, in the one list of them. */
  onNewProject(): void;
  onOpenProject(id: string): void;
  onShortProject(id: string): void;
  onDuplicateProject(id: string): void;
  onDeleteProject(id: string): void;
  /** Whether a trial can still be taken; undefined until billing answers. */
  trial: boolean | undefined;
  /** The scan under way: a card among the streams, in the header of the other lists, over the start on phones. */
  scan: Scan | null;
  onOpenScan(): void;
}) {
  const auth = useAuth();
  createEffect(() => loadStreamChannels(auth.user()?.id));
  createEffect(() => remember(() => {}, CLIPS_CHANNELS_KEY, String(streamChannels().length)));
  // "recent", "projects", "chat", or a channel's id.
  const [tab, setTab] = createSignal(storedText(CLIPS_TAB_KEY) ?? RECENT);
  const choose = (id: string) => remember(setTab, CLIPS_TAB_KEY, id);
  const chat = createMemo(() => props.streams.find((stream) => isChat(stream.video.id)));
  const projects = createMemo(() => props.streams.find((stream) => isUploads(stream.video.id) && stream.clips.length));
  const recent = createMemo(() => props.streams.filter((stream) => !isChat(stream.video.id) && !isUploads(stream.video.id)));
  // The sidebar lists From chat before Twitch is connected, as the way to connect it.
  const chatOffered = () => !inGuestMode() && (!!twitchChannel() || !!chat()?.clips.length || (!!props.list && twitchAvailable()));
  const current = createMemo(() => {
    const list = streamChannels();
    if (props.list) return (props.list === CHAT_ID && chatOffered()) || list.some((entry) => entry.id === props.list) ? props.list : RECENT;
    const id = tab();
    if (id === CHAT_ID && chatOffered()) return CHAT_ID;
    if (id === PROJECTS && projects()) return PROJECTS;
    if (list.some((entry) => entry.id === id)) return id;
    if (recent().length) return RECENT;
    if (projects()) return PROJECTS;
    return list[0]?.id ?? (chatOffered() ? CHAT_ID : RECENT);
  });
  const channel = createMemo(() => streamChannels().find((entry) => entry.id === current()));
  const onChat = () => current() === CHAT_ID;
  const onProjects = () => current() === PROJECTS;
  const chatEmpty = () => onChat() && !chat()?.clips.length && !props.clipping.length;

  // From chat: the clips picked to change together, in the order shown (newest first).
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set());
  let pickedFrom: string | null = null;
  const chatIds = () => chat()?.clips.map((clip) => clip.id) ?? [];
  const unpick = () => {
    if (picked().size) setPicked(new Set<string>());
  };
  createEffect(on(onChat, unpick, { defer: true }));
  const pickChat = (id: string, event?: MouseEvent) => {
    const ids = chatIds();
    if (event?.shiftKey && pickedFrom) {
      const from = ids.indexOf(pickedFrom);
      const to = ids.indexOf(id);
      if (from >= 0 && to >= 0) {
        setPicked(new Set(ids.slice(Math.min(from, to), Math.max(from, to) + 1)));
        return;
      }
    }
    if (event?.shiftKey || event?.metaKey || event?.ctrlKey) {
      const next = new Set(picked());
      if (!next.delete(id)) next.add(id);
      setPicked(next);
      pickedFrom = id;
      return;
    }
    unpick();
    props.onOpenChat(id);
  };
  const chatMarquee = createProjectMarquee({
    selection: picked,
    onChange: (indexes, base) => {
      const ids = chatIds();
      const hit = indexes.flatMap((index) => ids[Number(index)] ?? []);
      setPicked(new Set([...base, ...hit]));
      pickedFrom = hit.at(-1) ?? pickedFrom;
    },
    onRevert: (previous) => setPicked(previous),
  });
  const removePicked = () => {
    props.onChatRemove(picked());
    unpick();
  };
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
  const scanId = createMemo(() => (props.list && props.scan ? (props.scan.video?.id ?? vodOf(props.scan.link)) : null));
  const scanCard = () => {
    const now = props.list && current() === RECENT ? props.scan : null;
    return now && (filter() === "all" || (now.video?.source ?? linkSource(now.link)) === filter()) ? now : null;
  };
  const shown = createMemo(() => {
    // A stream searched again is the scan's card until it's done.
    const list = recent().filter((stream) => stream.video.id !== scanId() && (filter() === "all" || (stream.video.source ?? "twitch") === filter()));
    if (order() === "newest") return list.sort((a, b) => Date.parse(b.video.createdAt ?? "") - Date.parse(a.video.createdAt ?? "") || 0);
    if (order() === "clips") {
      const best = (stream: ClipStream) => stream.clips.filter((clip) => !inMore(clip)).length;
      return list.sort((a, b) => best(b) - best(a));
    }
    if (order() === "name") return list.sort((a, b) => streamName(a).localeCompare(streamName(b), intlLocale()));
    return list;
  });

  const onCurve = () => shown().length + (scanCard() ? 1 : 0);

  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  let anchor: string | null = null;
  const chosen = () => shown().filter((stream) => selected().has(stream.video.id));
  const choosing = (stream: ClipStream) => (selected().has(stream.video.id) ? chosen() : [stream]);
  const select = (ids: Iterable<string>, next: string | null) => {
    setSelected(new Set(ids));
    anchor = next;
  };
  const clearSelection = () => {
    if (selected().size) select([], null);
  };
  createEffect(on([filter, order, () => channel()?.id], clearSelection, { defer: true }));

  const pick = (stream: ClipStream, event?: MouseEvent) => {
    const id = stream.video.id;
    if (event?.shiftKey) {
      const ids = shown().map((entry) => entry.video.id);
      const from = ids.indexOf(anchor ?? id);
      const to = ids.indexOf(id);
      if (from >= 0 && to >= 0) {
        setSelected(new Set(ids.slice(Math.min(from, to), Math.max(from, to) + 1)));
        return;
      }
    }
    if (event?.shiftKey || event?.metaKey || event?.ctrlKey) {
      const next = new Set(selected());
      if (!next.delete(id)) next.add(id);
      select(next, id);
      return;
    }
    clearSelection();
    props.onOpen(id);
  };
  const remove = (streams: ClipStream[]) => {
    clearSelection();
    props.onRemove(streams);
  };

  let anchorBeforeDrag: string | null = null;
  const marquee = createProjectMarquee({
    selection: selected,
    onBegin: () => {
      anchorBeforeDrag = anchor;
    },
    onChange: (indexes, base) => {
      const list = shown();
      const ids = indexes.flatMap((index) => list[Number(index)]?.video.id ?? []);
      select([...base, ...ids], ids.at(-1) ?? anchorBeforeDrag);
    },
    onRevert: (previous) => select(previous, anchorBeforeDrag),
  });

  // The link box keeps focus, so ⌘A and Delete reach the grid only from elsewhere on the page.
  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInputTarget(event) || event.altKey) return;
      if (onChat()) {
        if (event.key === "Escape" && picked().size) {
          event.preventDefault();
          unpick();
        } else if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "a" && chatIds().length) {
          event.preventDefault();
          setPicked(new Set(chatIds()));
        } else if ((event.key === "Delete" || event.key === "Backspace") && !event.metaKey && !event.ctrlKey && picked().size) {
          event.preventDefault();
          removePicked();
        }
        return;
      }
      if (channel()) return;
      if (event.key === "Escape" && selected().size) {
        event.preventDefault();
        clearSelection();
      } else if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "a" && shown().length) {
        event.preventDefault();
        const ids = shown().map((stream) => stream.video.id);
        select(ids, ids[0] ?? null);
      } else if ((event.key === "Delete" || event.key === "Backspace") && !event.metaKey && !event.ctrlKey && selected().size) {
        event.preventDefault();
        remove(chosen());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });
  createEffect(() => {
    if (channel() || onChat() || onProjects()) return;
    try {
      if (recent().length) localStorage.setItem(CLIPS_SHOWN_KEY, String(shown().length));
      else localStorage.removeItem(CLIPS_SHOWN_KEY);
    } catch {
      // Only the loading skeleton reads it.
    }
  });

  const news = createNewStreams({ on: () => current() === RECENT && !inGuestMode(), streams: () => props.streams });
  // With fewer than three streams on the curve, new ones take the places left, or none when they can't fill it.
  const spare = () => (props.list && view() !== "list" && filter() === "all" && onCurve() ? Math.max(0, ON_WALL - onCurve()) : 0);
  const fills = createMemo(() => {
    const found = spare() ? news.list(spare()) : [];
    return found.length === spare() ? found : [];
  });
  const newRow = () => (
    <Show when={current() === RECENT}>
      <NewStreams news={news} skip={fills()} above={onCurve()} list={view() === "list"} picture={!!props.list} hold={!recent().length} onFindStream={props.onFindStream} />
    </Show>
  );

  /** Nothing to list, so the page is the way to start. */
  const alone = () => (props.list ? current() === RECENT && !recent().length && !props.scan : !recent().length && !projects() && !streamChannels().length && !chatOffered());
  /** Lists under the link box, or the box on its own in the middle. */
  const listed = () => !!props.list && (!alone() || news.loading() || news.list(1).length > 0);

  let linkInput!: HTMLInputElement;
  const linkBox = () => (
    <form
      class={cx(PILL_BOX, props.dropping && "ring-primary!")}
      onSubmit={(event) => {
        event.preventDefault();
        if (props.link.trim()) props.onFind();
        else if (props.onPick) props.onPick();
        else linkInput.focus();
      }}
    >
      <UploadClipsButton look="knob" busy={props.uploading} onFiles={props.onUpload} />
      <input
        ref={linkInput}
        type="text"
        inputmode="url"
        class={PILL_INPUT}
        value={props.link}
        onInput={(event) => props.onLink(event.currentTarget.value)}
        placeholder={props.dropping ? t("Drop to add your videos") : t("Paste a stream link or add a video")}
        aria-label={t("Stream link")}
        spellcheck={false}
        autocomplete="off"
        autofocus
      />
      <button type="submit" class={PILL_BUTTON} aria-busy={props.starting}>
        <Show when={props.starting}>
          <Icon name="spinner-loader" class="size-4 animate-spin" />
        </Show>
        {t("Find clips")}
      </button>
    </form>
  );
  const tools = () => (
    <>
      <Show when={!onChat() && !onProjects()}>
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
      </Show>
      <div role="group" aria-label={t("View")} class="flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px] max-md:ml-auto">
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
    </>
  );
  const cards = () => (
    <>
      <Show when={onProjects() && projects()}>
        {(stream) => <ProjectGrid stream={stream()} list={view() === "list"} onOpen={props.onOpenProject} onShort={props.onShortProject} onDuplicate={props.onDuplicateProject} onDelete={props.onDeleteProject} />}
      </Show>
      <Show when={!onProjects()}>
      <Show when={!onChat()} fallback={<ChatClips
            stream={chat()}
            page={!!props.list}
            list={view() === "list"}
            clipping={props.clipping.filter((now) => !chat()?.clips.some((clip) => clip.video?.id === now.id))}
            picked={picked()}
            onPick={pickChat}
            onUnpick={unpick}
            onLook={(look) => {
              props.onChatLook(picked(), look);
              unpick();
            }}
            onRemove={removePicked}
          />}>
      <Show
        when={channel()?.id}
        keyed
        fallback={
      <Show
        when={shown().length || scanCard()}
        fallback={<p class="px-2 py-12 text-center text-sm text-muted-foreground">{t("No streams from {platform} yet.", { platform: SOURCE_NAMES[filter() as Platform] ?? "" })}</p>}
      >
        <Show
          when={view() === "list"}
          fallback={
            <div class={cx(CARD_GRID, shown().length + (scanCard() ? 1 : 0) > 3 && FILLED_ROW)}>
              <Show when={scanCard()}>{(now) => <ScanCard scan={now()} list={false} onOpen={props.onOpenScan} />}</Show>
              <For each={shown()}>
                {(stream, index) => (
                  <StreamMenu stream={stream} count={choosing(stream).length} onOpen={props.onOpen} onRemove={() => remove(choosing(stream))}>
                    <DashboardCardButton
                      marqueeIndex={index()}
                      active={selected().has(stream.video.id)}
                      onClick={(event) => pick(stream, event)}
                      onDelete={() => remove(choosing(stream))}
                    >
                      <DashboardCardPreview>
                        <StreamPicture stream={stream} width={1280} />
                        <CardAction label={isViewerClip(stream.video.id) ? t("Edit") : t("Open")} />
                      </DashboardCardPreview>
                      <div class="flex min-w-0 flex-col gap-0.5 px-2">
                        <p class="truncate text-sm font-medium text-foreground">{streamName(stream)}</p>
                        <p class="truncate text-xs text-muted-foreground">
                          {[stream.video.channel, streamCount(stream), streamScheduled(stream), dated(stream.video.createdAt)].filter(Boolean).join(" · ")}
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
            <Show when={scanCard()}>{(now) => <ScanCard scan={now()} list onOpen={props.onOpenScan} />}</Show>
            <For each={shown()}>
              {(stream, index) => (
                <StreamMenu stream={stream} count={choosing(stream).length} onOpen={props.onOpen} onRemove={() => remove(choosing(stream))}>
                  <DashboardCardButton
                    class="flex-row items-center gap-4 py-2"
                    marqueeIndex={index()}
                    active={selected().has(stream.video.id)}
                    onClick={(event) => pick(stream, event)}
                    onDelete={() => remove(choosing(stream))}
                  >
                    <DashboardCardPreview class="w-28 shrink-0">
                      <StreamPicture stream={stream} width={320} />
                      <CardAction small label={isViewerClip(stream.video.id) ? t("Edit") : t("Open")} />
                    </DashboardCardPreview>
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p class="truncate text-sm font-medium text-foreground">{streamName(stream)}</p>
                      <p class="truncate text-xs text-muted-foreground">{[stream.video.channel, streamScheduled(stream)].filter(Boolean).join(" · ")}</p>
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
      </Show>
      </Show>
    </>
  );

  const hero = () => (
    <>
      <ClipTitle />
      <div class="mt-6 w-full max-w-[600px] max-md:mt-5">{linkBox()}</div>
      <div class="mt-3 flex min-h-5 max-w-[600px] flex-wrap items-center justify-center gap-x-3 gap-y-1 px-2 text-center text-[13px] leading-5 text-balance">
        <Show when={props.error} fallback={<ScansLeft trial={props.trial} />}>
          <span class="text-destructive" role="alert">
            {props.error}
          </span>
        </Show>
      </div>
    </>
  );

  // The newest three on a curve, as VOD Studio's: a scan under way is the first of them.
  const lead = () => (scanCard() ? 1 : 0);
  const filling = () => spare() > 0 && news.loading();
  const full = () => onCurve() >= ON_WALL || fills().length > 0 || filling();
  const more = () => shown().slice((full() ? ON_WALL : 1) - lead());
  const streamCard = (stream: ClipStream, big = false) => (
    <StreamMenu stream={stream} count={choosing(stream).length} onOpen={props.onOpen} onRemove={() => remove(choosing(stream))}>
      <StreamCard
        stream={stream}
        big={big}
        active={selected().has(stream.video.id)}
        marqueeIndex={shown().indexOf(stream)}
        onClick={(event) => pick(stream, event)}
        onDelete={() => remove(choosing(stream))}
      />
    </StreamMenu>
  );
  const slot = (place: number) => {
    if (place < lead()) return <ScanCard scan={scanCard()!} list={false} picture onOpen={props.onOpenScan} />;
    if (place < onCurve()) return streamCard(shown()[place - lead()]!, true);
    const item = fills()[place - onCurve()];
    return item ? <NewStreamCard item={item} big onFindStream={props.onFindStream} /> : <span class="block size-full rounded-xl bg-(--plane-layer-2)" aria-hidden="true" />;
  };
  const earlier = () => (order() === "opened" || order() === "newest" ? t("Earlier streams") : t("Streams with clips"));
  const wall = () => (
    <Show
      when={shown().length || scanCard()}
      fallback={
        <>
          <p class="px-2 py-12 text-center text-sm text-muted-foreground">{t("No streams from {platform} yet.", { platform: SOURCE_NAMES[filter() as Platform] ?? "" })}</p>
          <div class="px-6 max-md:px-4">{newRow()}</div>
        </>
      }
    >
      <div class="mt-12">
        <StreamWall left={full() ? slot(0) : undefined} middle={slot(full() ? 1 : 0)} right={full() ? slot(2) : undefined} />
      </div>
      <div class="px-6 max-md:px-4">{newRow()}</div>
      <Show when={more().length}>
        <section class="px-6 pt-10 max-md:px-4">
          <h3 class={PICTURE_HEADING}>{earlier()}</h3>
          <div class={PICTURE_GRID}>
            <For each={more()}>{(stream) => streamCard(stream)}</For>
          </div>
        </section>
      </Show>
    </Show>
  );

  const title = () => studioListName(current());

  return (
    <>
    <Show when={props.list}>
      <DashboardPageHeader crumbs={[{ label: title() }]}>
        <Show when={current() !== RECENT}>
          <RunningScan onOpen={props.onOpenScan} />
        </Show>
        <Show when={!alone() && !chatEmpty()}>
          <Show when={onChat() && twitchChannel()}>
            <LiveBotButton />
          </Show>
          <Show when={current() !== RECENT || recent().length || props.scan}>{tools()}</Show>
        </Show>
      </DashboardPageHeader>
    </Show>
    <div
      class="flex min-h-0 flex-1 flex-col overflow-y-auto"
      onPointerDown={(event) => {
        if (onChat() && (event.target as Element).closest('[data-slot="chat-clips"]')) chatMarquee.onPointerDown(event);
        else if (!channel() && !onChat() && !onProjects() && (event.target as Element).closest('[data-slot="clip-streams"]')) marquee.onPointerDown(event);
      }}
      onClick={(event) => {
        if ((event.target as Element).closest('[data-slot="card-button"], [data-slot="chat-picked"]')) return;
        clearSelection();
        unpick();
      }}
    >
      <Show when={!props.list && props.scan}>{(now) => <ScanStrip scan={now()} onOpen={props.onOpenScan} />}</Show>
      <Show
        when={!listed()}
        fallback={
          <Show
            when={current() === RECENT}
            fallback={
              <section data-slot="clip-streams" class="flex w-full flex-1 flex-col gap-3 px-4 pt-2 pb-8">
                <Show when={!alone()}>{cards()}</Show>
                {newRow()}
              </section>
            }
          >
            <section data-slot="clip-streams" class="flex w-full flex-1 flex-col pt-[max(1rem,3svh)] pb-16 [container-type:inline-size] max-md:pt-8">
              <div class="relative z-10 flex flex-col items-center px-6 max-md:px-4">{hero()}</div>
              <Show when={!alone()}>
                <Show when={view() === "list"} fallback={wall()}>
                  <div class="flex flex-col gap-3 px-4 pt-10">
                    <h3 class="px-2 text-sm font-medium text-foreground">{t("Streams with clips")}</h3>
                    {cards()}
                  </div>
                </Show>
              </Show>
              <Show when={view() === "list" || alone()}>
                <div class={view() === "list" ? "px-4" : "px-6 max-md:px-4"}>{newRow()}</div>
              </Show>
            </section>
          </Show>
        }
      >
      <Show
        when={!props.list}
        fallback={
          <section class="flex w-full flex-1 flex-col pt-[max(1.25rem,8svh)] pb-10 [container-type:inline-size] max-md:pt-8">
            <div class="relative z-10 flex flex-col items-center px-6 max-md:px-4">{hero()}</div>
            <Show when={site}>
              <StreamWall bleed class="mt-12 lg:mt-3" left={<Example name="tarik" />} middle={<Example name="jynxzi" />} right={<Example name="pge4" />} />
            </Show>
          </section>
        }
      >
      <div class={cx("flex w-full flex-col items-center px-6 pt-16 pb-16 max-md:px-4 max-md:pt-10", alone() && "my-auto pb-[max(7rem,22vh)]")}>
        {hero()}

        <div class="mt-5 flex flex-wrap justify-center gap-1">
          <Show when={!props.list}>
            <Button variant="ghost" class="gap-1 pl-1.5 text-[12px]! text-muted-foreground" onClick={() => props.onNewProject()}>
              <Icon name="plus-add" class="size-5" />
              {t("New project")}
            </Button>
          </Show>
          <Show when={!props.list && !streamChannels().length}>
            <AddChannel onAdded={choose} look="quiet" />
          </Show>
          <Show when={!props.list}>
            <LiveBotButton />
          </Show>
        </div>

        <Show when={!props.list && (recent().length || projects() || streamChannels().length || chatOffered())}>
          <section data-slot="clip-streams" class="mt-16 flex w-full flex-col gap-3 max-md:mt-12">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2">
              <Show when={projects() || streamChannels().length || chatOffered()} fallback={<h3 class="text-base font-medium text-foreground max-sm:w-full">{t("Scanned")}</h3>}>
                <div role="tablist" aria-label={t("Streams")} class="flex min-w-0 flex-wrap items-center gap-0.5 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:py-0.5 max-md:[scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)] max-md:*:shrink-0">
                  <Show when={recent().length}>
                    <button type="button" role="tab" aria-selected={current() === RECENT} class={cx(tabClass(current() === RECENT), "px-2")} onClick={() => choose(RECENT)}>
                      {t("Scanned")}
                    </button>
                  </Show>
                  <Show when={projects()}>
                    <button type="button" role="tab" aria-selected={onProjects()} class={cx(tabClass(onProjects()), "px-2")} onClick={() => choose(PROJECTS)}>
                      {t("Projects")}
                    </button>
                  </Show>
                  <Show when={chatOffered()}>
                    <button type="button" role="tab" aria-selected={onChat()} class={cx(tabClass(onChat()), "gap-1.5 pr-2 pl-1")} onClick={() => choose(CHAT_ID)}>
                      <span class="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                        <MessageCircle class="size-3" fill="currentColor" stroke-width={2} aria-hidden="true" />
                      </span>
                      {t("From chat")}
                      <Show
                        when={(chat()?.clips.filter((clip) => clip.fresh).length ?? 0) + props.clipping.filter((now) => !chat()?.clips.some((clip) => clip.video?.id === now.id)).length}
                        fallback={
                          <Show when={chat()?.clips.length}>
                            {(count) => <span class="text-xs text-muted-foreground tabular-nums">{count()}</span>}
                          </Show>
                        }
                      >
                        {(fresh) => (
                          <span class="rounded-full bg-primary px-1.5 text-[11px] leading-4 font-medium text-primary-foreground tabular-nums" title={t("{count, plural, one {# new clip} other {# new clips}} from your Twitch chat", { count: fresh() })}>
                            {fresh()}
                          </span>
                        )}
                      </Show>
                    </button>
                  </Show>
                  <For each={streamChannels()}>{(entry) => <ChannelTab channel={entry} active={channel()?.id === entry.id} onSelect={() => choose(entry.id)} />}</For>
                  {/* Without a channel yet, "Add your channel" above does it. */}
                  <Show when={streamChannels().length && streamChannels().length < MOST_CHANNELS}>
                    <AddChannel onAdded={choose} look="icon" />
                  </Show>
                </div>
              </Show>
              <div class="ml-auto flex flex-wrap items-center gap-2 max-md:ml-0 max-md:w-full max-md:flex-nowrap">
                <Show when={!chatEmpty()}>{tools()}</Show>
              </div>
            </div>
            {cards()}
            {newRow()}
          </section>
        </Show>
      </div>
      </Show>
      </Show>
      <Show when={marquee.rect() ?? chatMarquee.rect()}>
        {(box) => (
          <Portal>
            <div
              class="pointer-events-none fixed z-50 border border-primary bg-primary/20"
              style={{ left: `${box().x}px`, top: `${box().y}px`, width: `${box().width}px`, height: `${box().height}px` }}
            />
          </Portal>
        )}
      </Show>
    </div>
    </>
  );
}

/** How a page of Clip Studio starts: a title over one box, with `children` on the strip tucked under it. */
function StartHero(props: { title: string; box: JSX.Element; children: JSX.Element }) {
  return (
    <>
      <StudioTitle title={props.title} />
      <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
        {props.box}
        <div class="mx-4 flex min-h-10 items-center gap-3 rounded-b-xl border border-t-0 border-(--plane-border-subtle) bg-(--plane-layer-1) px-2 py-2.5 text-xs">{props.children}</div>
      </div>
    </>
  );
}

/** A clip chat just asked for, while Twitch makes it. */
type Clipping = Extract<LiveClipEvent, { type: "clipping" }>;

/**
 * The start page's From chat tab: every clip chat made, newest first, under a heading per stream, with the ones
 * Twitch is still making on top. A click opens one; shift, ⌘/Ctrl or a drag picks several to change together.
 */
function ChatClips(props: {
  stream: ClipStream | undefined;
  /** The list has the page to itself, not a tab under the link box. */
  page: boolean;
  list: boolean;
  clipping: Clipping[];
  picked: ReadonlySet<string>;
  onPick(id: string, event?: MouseEvent): void;
  onUnpick(): void;
  onLook(look: ClipLook): void;
  onRemove(): void;
}) {
  const groups = createMemo(() => {
    const clips = props.stream?.clips ?? [];
    const runs = chatRuns(clips).map((run) => ({ ...run, clipping: [] as Clipping[] }));
    if (!props.clipping.length) return runs;
    const newest = Date.parse(clips[0]?.video?.createdAt ?? "") || 0;
    if (runs[0] && Date.now() - newest < BETWEEN_STREAMS_MS) runs[0].clipping = props.clipping;
    else runs.unshift({ at: Date.now(), clips: [], clipping: props.clipping });
    return runs;
  });
  const order = createMemo(() => new Map((props.stream?.clips ?? []).map((clip, index) => [clip.id, index])));
  return (
    <Show
      when={groups().length}
      fallback={
        <Show
          when={props.page}
          fallback={
            <p class="mx-auto max-w-md px-2 py-12 text-center text-sm text-balance text-muted-foreground">
              {t("While you're live, anyone in chat can type {command}. plan.video clips that moment on Twitch, and the clip shows up here.", { command: chatCommands()[0]?.text ?? "!clip" })}
            </p>
          }
        >
          <div class="my-auto flex flex-col items-center px-2 pt-17 pb-[max(7rem,22vh)]">
            <StartHero title={t("Clip live from your Twitch chat")} box={<ChatStartBox />}>
              <span class="text-muted-foreground">{t("plan.video clips that moment on Twitch, and the clip shows up here.")}</span>
            </StartHero>
          </div>
        </Show>
      }
    >
      <div data-slot="chat-clips" class="flex flex-col gap-6">
        <For each={groups()}>
          {(run) => (
            <section class="flex flex-col gap-2">
              <h4 class="flex items-baseline gap-2 px-2 text-sm font-medium text-foreground">
                {dayLabel(run.at)}
                <span class="text-xs font-normal text-muted-foreground">{t("{count, plural, one {# clip} other {# clips}}", { count: run.clips.length + run.clipping.length })}</span>
              </h4>
              <div class={props.list ? "flex flex-col gap-0.5" : CARD_GRID}>
                <For each={run.clipping}>{(now) => <ClippingCard now={now} list={props.list} />}</For>
                <For each={run.clips}>
                  {(clip) => (
                    <ChannelCard
                      item={{ id: clip.id, source: "twitch", title: clip.title, seconds: clip.end - clip.start, createdAt: clip.video?.createdAt ?? null, game: clip.video?.game ?? "", thumb: clip.thumb ?? null }}
                      list={props.list}
                      detail={[clip.by ? t("Clipped by {name}", { name: clip.by }) : (clip.command ?? "!clip"), clock(clip.end - clip.start)]}
                      action={t("Edit")}
                      badge={clip.fresh ? t("New") : clip.scheduled ? t("Scheduled") : clip.downloaded ? t("Downloaded") : undefined}
                      accent={clip.fresh}
                      active={props.picked.has(clip.id)}
                      marqueeIndex={order().get(clip.id)}
                      onClick={(event) => props.onPick(clip.id, event)}
                    />
                  )}
                </For>
              </div>
            </section>
          )}
        </For>
      </div>
      <Show when={props.picked.size}>
        <div
          data-slot="chat-picked"
          class="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-popover p-1.5 pl-3 text-popover-foreground shadow-[0px_4px_12px_8px_rgba(0,0,0,0.12)] max-md:bottom-20"
        >
          <span class="mr-1 text-sm whitespace-nowrap tabular-nums">{t("{count, plural, one {# selected} other {# selected}}", { count: props.picked.size })}</span>
          <DropdownMenu placement="top">
            <DropdownMenuTrigger as={Button} variant="ghost" class="gap-1 px-2.5">
              {t("Templates")}
              <Icon name="chevron-down" class="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="max-h-[min(420px,var(--kb-popper-content-available-height))] min-w-52 gap-0">
                <Show when={myClipTemplates().length}>
                  <p class="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{t("Your templates")}</p>
                  <For each={myClipTemplates()}>
                    {(template) => (
                      <DropdownMenuItem tone="neutral" onSelect={() => props.onLook(template)}>
                        {template.name}
                      </DropdownMenuItem>
                    )}
                  </For>
                  <DropdownMenuSeparator class="my-1.5" />
                </Show>
                <p class="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{t("plan.video templates")}</p>
                <For each={BUILT_IN_TEMPLATES}>
                  {(template) => (
                    <DropdownMenuItem tone="neutral" onSelect={() => props.onLook(template)}>
                      {t(template.name)}
                    </DropdownMenuItem>
                  )}
                </For>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
          <Button variant="ghost" class="px-2.5 text-destructive hover:text-destructive" onClick={() => props.onRemove()}>
            {t("Remove")}
          </Button>
          <button
            type="button"
            aria-label={t("Deselect")}
            title={t("Deselect")}
            class="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring"
            onClick={() => props.onUnpick()}
          >
            <Icon name="close-remove-small" class="size-4" />
          </button>
        </div>
      </Show>
    </Show>
  );
}

/** A clip Twitch is still making, in the shape of the card it turns into. */
function ClippingCard(props: { now: Clipping; list: boolean }) {
  const line = () => (props.now.chatter ? t("Clipped by {name}", { name: props.now.chatter }) : props.now.command);
  const spinner = (size: string) => <Icon name="spinner-loader" class={cx(size, "animate-spin text-muted-foreground")} />;
  return (
    <Show
      when={props.list}
      fallback={
        <DashboardCardButton aria-disabled>
          <DashboardCardPreview>
            <span class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
              {spinner("size-6")}
              {t("Clipping…")}
            </span>
          </DashboardCardPreview>
          <div class="flex min-w-0 flex-col gap-0.5 px-2">
            <p class="truncate text-sm font-medium text-foreground">{props.now.title || t("Clipping…")}</p>
            <p class="truncate text-xs text-muted-foreground">{line()}</p>
          </div>
        </DashboardCardButton>
      }
    >
      <DashboardCardButton class="flex-row items-center gap-4 py-2" aria-disabled>
        <DashboardCardPreview class="w-28 shrink-0">
          <span class="absolute inset-0 grid place-items-center">{spinner("size-5")}</span>
        </DashboardCardPreview>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <p class="truncate text-sm font-medium text-foreground">{props.now.title || t("Clipping…")}</p>
          <p class="truncate text-xs text-muted-foreground">{line()}</p>
        </div>
      </DashboardCardButton>
    </Show>
  );
}
