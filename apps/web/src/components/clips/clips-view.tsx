/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Index, Match, Show, Switch, createEffect, createMemo, createResource, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { createStore, produce, unwrap } from "solid-js/store";
import { Portal } from "solid-js/web";
import MessageCircle from "lucide-solid/icons/message-circle";
import { toast } from "somoto";

import { LogoMark } from "@/components/brand/logo";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { ChatArt } from "@/components/dashboard/empty-art";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { createProjectMarquee } from "@/components/dashboard/project-marquee";
import { CLIPS_CHANNELS_KEY, CLIPS_SHOWN_KEY, CLIPS_TAB_KEY, PageSkeleton } from "@/components/dashboard/page-skeleton";
import { DashboardCardButton, DashboardCardPreview } from "@/components/dashboard/shared";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/context/auth";
import { track } from "@/lib/analytics";
import { noneTaken, type ClipWhy } from "@/lib/clip-feedback";
import { addedClip, clipOfViewer, clock, deleteStream, duplicateClip, heardOf, isViewerClip, loadStreams, saveStream, viewerClipStream, withHeard, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { clipScans } from "@/lib/clip-scans";
import { clipsOut, showClipsOut } from "@/lib/clips-allowance";
import { billingAccount, syncPlan } from "@/lib/billing";
import { takeHeldScan } from "@/lib/held-scan";
import { TRIAL_CLIP_SCANS, TRIAL_DAYS } from "@/lib/plans";
import { forgetUnusedMedia } from "@/lib/clip-media-store";
import { UPLOADS_ID, forgetUnusedFiles, isUploads, uploadsStream } from "@/lib/clip-uploads";
import { takeHandedUploads } from "@/lib/handed-uploads";
import { BETWEEN_STREAMS_MS, CHAT_ID, chatRuns, chatStream, clipOfChat, foldChatStreams, isChat, listedClipIds, videoOf, withChatClips } from "@/lib/clip-chat";
import { applyLook, loadClipTemplates, myClipTemplates, type ClipLook } from "@/lib/clip-templates";
import { chatCommands, listenedFor, listeningForClipWords } from "@/lib/clip-words";
import { MOST_CHANNELS, loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { cx } from "@/lib/cva";
import { intlLocale, msg, t } from "@/lib/i18n";
import { inGuestMode } from "@/lib/guest";
import { loadPace, secondsLeft, stepShare } from "@/lib/scan-pace";
import { fetchViewerClips, type ChannelClip, type ChannelStream, type ViewerClip } from "@/lib/stream-clips";
import { fetchLiveClips, twitchChannel, unseenLiveClips, watchLiveClips, type LiveClipEvent } from "@/lib/twitch-live";
import { isInputTarget } from "@/utils";

import { AddClip } from "./add-clip";
import { AddChannel, CARD_GRID, CHANNEL_ORDERS, ChannelCard, ChannelGrid, ChannelSort, ChannelTab, ShowsToggle, tabClass, ToolbarMenu, type ChannelOrder, type Shows } from "./channels";
import { ClipEditor, RemoveWatermark, type ClipActions } from "./clip-editor";
import { BUILT_IN_TEMPLATES, templateForNewClips } from "./clip-templates";
import { saveAhead } from "./clip-media";
import { ClipList, LIST_TOOL, StoryboardThumb, type ViewerClips } from "./clip-list";
import { PLATFORMS, SourceGlyph, SourceMark, type Platform } from "./source-mark";
import { SOURCE_NAMES, linkSource, sourceUrl } from "./sources";
import { LiveBotButton, useTwitchLoginReturn } from "./twitch-bot";
import { runningScan, scanFailure, scanStarting, seenReadyStream, startScan, stopScan, takeFoundStreams, type Scan } from "./background-scan";
import { DropHint, UploadClipsButton, clipsOfFiles, createFileDrop } from "./upload-clips";
import { FindClipsSheet, type FindAsk, type FindChoice, type StreamShown } from "./find-clips-sheet";
import { WhyNoClip, markWhyAsked, whyAsked } from "./why-no-clip";
import { ScanOffer, markScanOfferSeen, scanOfferSeen } from "./scan-offer";
import { justFoundStream, setJustFoundStream } from "./scan-ready";

/** The broadcast a link names, as its id here, so a stream already found opens without finding it again. */
function vodOf(link: string): string | null {
  const text = link.trim();
  if (/^\d{6,12}$/.test(text)) return text;
  const twitch = /twitch\.tv\/(?:[^/]+\/(?:v|video)\/|videos\/)(\d{6,12})/i.exec(text)?.[1];
  if (twitch) return twitch;
  const kick = /kick\.com\/(?:video|[^/]+\/videos)\/([0-9a-f-]{36})/i.exec(text)?.[1];
  if (kick) return `kick:${kick.toLowerCase()}`;
  const youtube = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(text)?.[1];
  return youtube ? `yt:${youtube}` : null;
}

const SAVE_AFTER_MS = 400;
/** Less time in a stream than this isn't a look at its clips, so leaving it isn't asked about. */
const LOOKED_MS = 20_000;

export function DashboardClipsView() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const userId = () => auth.user()?.id;
  const [streams, setStreams] = createSignal<ClipStream[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const [open, setOpen] = createStore<{ stream: ClipStream | null }>({ stream: null });
  const scan = runningScan;
  const [error, setError] = createSignal("");
  const [link, setLink] = createSignal("");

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

  /** Changes the From chat clips from the start page, with the way back. */
  const changeChat = (change: (clips: ClipEdit[]) => ClipEdit[], said: string) => {
    const before = streams().find((entry) => isChat(entry.video.id));
    if (!before) return;
    const after: ClipStream = { ...structuredClone(before), updatedAt: Date.now() };
    after.clips = change(after.clips);
    const put = (stream: ClipStream) => {
      void saveStream(userId(), stream).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
      setStreams((list) => list.map((entry) => (isChat(entry.video.id) ? stream : entry)));
    };
    put(after);
    toast(said, { action: { label: t("Undo"), onClick: () => put(before) } });
  };
  const chatLook = (ids: ReadonlySet<string>, look: ClipLook) =>
    changeChat((clips) => clips.map((clip) => (ids.has(clip.id) ? applyLook(clip, look) : clip)), t("{count, plural, one {Template used on # clip} other {Template used on # clips}}", { count: ids.size }));
  const chatRemove = (ids: ReadonlySet<string>) => changeChat((clips) => clips.filter((clip) => !ids.has(clip.id)), t("{count} removed", { count: ids.size }));

  const vod = () => (typeof params.vod === "string" ? params.vod : undefined);
  // Leaving a stream after a look, with none of its clips taken, asks why once per person. Runs before the
  // stream below is swapped, so `open.stream` is still the one left.
  const [askingWhy, setAskingWhy] = createSignal<ClipStream | null>(null);
  let openedAt = Date.now();
  createEffect(
    on(vod, (_id, before) => {
      const looked = Date.now() - openedAt >= LOOKED_MS;
      openedAt = Date.now();
      const uid = userId();
      if (!before || !looked || !uid || inGuestMode() || whyAsked(uid)) return;
      const left = open.stream?.video.id === before ? unwrap(open.stream) : streams().find((stream) => stream.video.id === before);
      if (!left || left.why || !noneTaken(left)) return;
      markWhyAsked(uid);
      setAskingWhy(structuredClone(left));
      track("clips_why_shown");
    }),
  );
  const answerWhy = (why: ClipWhy | null) => {
    const left = askingWhy();
    setAskingWhy(null);
    if (!left) return;
    track("clips_why_answered", { answer: why ?? "skipped" });
    const saved = streams().find((stream) => stream.video.id === left.video.id);
    if (!why || !saved) return;
    const answered: ClipStream = { ...structuredClone(saved), why };
    void saveStream(userId(), answered).catch((failure: unknown) => console.error("[clips] couldn't save", failure));
    setStreams((list) => list.map((stream) => (stream.video.id === answered.video.id ? answered : stream)));
  };
  // The start page says why a scan failed under the link box; with a stream open, that isn't on screen.
  createEffect(on(scanFailure, (said) => said && vod() && toast.error(said), { defer: true }));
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
  // On a wide screen a stream opens on its best clip; on a phone it opens on the list.
  createEffect(() => {
    const stream = open.stream;
    // Reads the clip param itself: a found stream reopening clears it while selected() stays empty, so the memo wouldn't rerun this.
    if (!stream || !wide() || stream.clips.some((clip) => clip.id === clipId())) return;
    const best = stream.clips.filter((clip) => !clip.hidden).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    if (best) setParams({ clip: best.id }, { replace: true });
  });

  const openStream = (id: string) => setParams({ vod: id, clip: undefined });
  const closeStream = () => setParams({ vod: undefined, clip: undefined });

  // A scan carries on when this page closes; while it's open, the streams found come straight here.
  onMount(() => {
    seenReadyStream();
    onCleanup(
      takeFoundStreams((stream) => {
        seenReadyStream();
        setStreams((list) => [stream, ...list.filter((entry) => entry.video.id !== stream.video.id)]);
        if (open.stream?.video.id === stream.video.id) setOpen("stream", structuredClone(stream));
        setLink("");
        openStream(stream.video.id);
      }),
    );
  });

  const [asking, setAsking] = createSignal<FindAsk | null>(null);
  const startFinding = (ask: FindAsk, choice: FindChoice = { find: "both" }) => {
    setAsking(null);
    void startScan(userId(), { link: ask.link, again: ask.again, clipWords: listenedFor(), chatCommands: chatCommands().map((command) => command.text), ...choice });
  };

  function find(text: string, again = false, video?: StreamShown) {
    const pasted = text.trim();
    if (!pasted || scan() || scanStarting()) return;
    const known = vodOf(pasted);
    const saved = known ? streams().find((stream) => stream.video.id === known) : undefined;
    if (saved && inGuestMode()) {
      openStream(saved.video.id);
      return;
    }
    setError("");
    // A guest is asked for an account by the scan itself.
    if (inGuestMode()) startFinding({ link: pasted, again });
    // A stream found before can still just be opened, unless finding again was asked for.
    else setAsking({ link: pasted, again: again || !!saved, video: video ?? saved?.video, ...(saved && !again ? { found: saved.video.id } : {}) });
  }

  // A link pasted on Home comes in the address; it waits for the saved streams so a known one just opens.
  createEffect(
    on([() => (typeof params.link === "string" ? params.link : undefined), loaded], ([pasted, ready]) => {
      if (!pasted || !ready) return;
      setParams({ link: undefined }, { replace: true });
      setLink(pasted);
      find(pasted);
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
        find(held.link, held.again);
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

  const findStream = (stream: ChannelStream) =>
    streams().some((entry) => entry.video.id === stream.id)
      ? openStream(stream.id)
      : void find(sourceUrl(stream.id, stream.source), false, { title: stream.title, seconds: stream.seconds, game: stream.game, poster: stream.thumb });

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
    setStreams((list) => list.filter((entry) => !ids.has(entry.video.id)));
    if (ids.has(vod() ?? "")) closeStream();
    const [only] = removed;
    said ??= removed.length > 1 ? t("{count} removed", { count: removed.length }) : isViewerClip(only.video.id) ? t("Clip removed") : isUploads(only.video.id) ? t("Uploads removed") : isChat(only.video.id) ? t("Clips from chat removed") : t("Stream removed");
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
    const clip = styled(withHeard(addedClip(at, length, stream.video, t("Clip at {time}", { time: clock(at) })), heardOf(unwrap(stream))));
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    setParams({ clip: clip.id });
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
  /** Newest first, in the one list of uploads, opened on the first of them. */
  const addUploadsNow = async (files: File[]) => {
    const added = (await clipsOfFiles(files)).map(styled);
    if (!added.length) return;
    track("clips_uploaded", { count: added.length });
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
    setParams({ vod: UPLOADS_ID, clip: added[0]!.id });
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

  const openViewer = (viewer: ViewerClip) => {
    const stream = open.stream;
    if (!stream) return;
    const clip = styled(clipOfViewer(viewer, unwrap(stream), t("Clip")));
    setOpen("stream", "clips", (clips) => [...clips, clip]);
    persist();
    track("clips_viewer_clip_opened", { source: stream.video.source ?? "twitch", from: "stream" });
    setParams({ clip: clip.id });
  };

  const [clipActions, setClipActions] = createSignal<ClipActions | null>(null);
  /** A clip picked from the list to open in the full editor: it goes once its own editor is up. */
  const [toFullEditor, setToFullEditor] = createSignal<string | null>(null);
  createEffect(() => {
    const actions = clipActions();
    if (!actions || actions.clip !== toFullEditor()) return;
    setToFullEditor(null);
    actions.openInEditor();
  });

  /** What "Watch on" opens: the open clip's own clip on the chat page, nothing for uploads. */
  const watched = () => {
    const stream = open.stream;
    if (!stream || isUploads(stream.video.id)) return null;
    if (!isChat(stream.video.id)) return stream.video;
    return selected()?.video ?? null;
  };

  const backToChannel = (video: ClipStream["video"]) => {
    const source = video.source ?? "twitch";
    const saved = streamChannels().find((entry) => entry.source === source && entry.login.toLowerCase() === video.login.toLowerCase());
    if (saved) remember(() => {}, CLIPS_TAB_KEY, saved.id);
    closeStream();
  };

  const findsAgain = () => {
    const video = open.stream?.video;
    return video && !isViewerClip(video.id) && !isUploads(video.id) && !isChat(video.id) ? video : undefined;
  };
  const [billing] = createResource(
    () => (!inGuestMode() && auth.user() && !auth.isPro() ? auth.user()!.id : undefined),
    () => billingAccount().catch(() => null),
  );
  /** Read as the Find sheet opens, so Free's used scan is offered there instead of refused after. */
  const [askScans] = createResource(
    () => {
      const id = userId();
      return asking() && id && !inGuestMode() ? { id, level: auth.accessLevel(), ask: asking() } : undefined;
    },
    ({ id, level }) => clipScans(id, level).catch(() => null),
  );
  const findSpent = () => {
    // Read only once it's in: reading it while it loads suspends the page, and Clip Studio's grids reload behind the sheet.
    const now = askScans.state === "ready" ? askScans() : undefined;
    return now && !billing.loading && now.left <= 0 && !now.monthly && !now.trial ? { trialDays: trialDays() } : undefined;
  };
  /** Free with a trial still to take: the offer stands where "Find clips again" was, since Free's rescans are mostly used up. */
  const trialDays = () => (auth.isPro() ? 0 : (billing()?.trialDays ?? 0));

  /** The stream whose free scan just finished, shown first as the choice between Free and the trial. */
  const [offering, setOffering] = createSignal<string | null>(null);
  createEffect(() => {
    const user = userId();
    const id = user && justFoundStream(user);
    if (!id || open.stream?.video.id !== id || inGuestMode() || offering() || billing.loading) return;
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

  const crumbs = () => {
    const stream = open.stream;
    if (!stream) return undefined;
    const clip = offered() ? undefined : selected();
    // A viewer's clip is its own stream, so its title would show twice.
    const viewer = isViewerClip(stream.video.id);
    return [
      { label: "Clip Studio", icon: "clips" as const, onClick: closeStream },
      {
        label: isUploads(stream.video.id) ? t("Uploads") : isChat(stream.video.id) ? t("Clips from chat") : viewer && clip ? stream.video.channel : `${stream.video.channel} · ${stream.video.title}`,
        onClick: () => (isChat(stream.video.id) ? setParams({ clip: undefined }) : backToChannel(stream.video)),
      },
      ...(clip ? [{ label: clip.title || t("Untitled clip") }] : []),
    ];
  };

  return (
    <div
      class="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={drop.handlers.onDragEnter}
      onDragOver={drop.handlers.onDragOver}
      onDragLeave={drop.handlers.onDragLeave}
      onDrop={drop.handlers.onDrop}
    >
      {/* The start page's link box takes the drop itself. */}
      <Show when={drop.over() && (!loaded() || scan() || open.stream)}>
        <DropHint />
      </Show>
      <DashboardPageHeader
        crumbs={crumbs()}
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
                <span class="min-w-0 truncate text-sm font-medium text-foreground">{clip().title || t("Untitled clip")}</span>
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
                  <Button variant="secondary" class="gap-1.5 px-2.5" onClick={() => actions().download()}>
                    <Icon name="download" class="size-4" />
                    <span class="max-sm:sr-only">{t("Download")}</span>
                  </Button>
                  <Button class="px-2.5" onClick={() => actions().schedule()}>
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
      <WhyNoClip stream={askingWhy()} onAnswer={answerWhy} />
      <FindClipsSheet
        ask={asking()}
        spent={findSpent()}
        onClose={() => setAsking(null)}
        onFind={startFinding}
        onOpen={(id) => {
          setAsking(null);
          setLink("");
          openStream(id);
        }}
      />

      <Switch>
        <Match when={!loaded()}>
          <PageSkeleton kind="clips" />
        </Match>
        <Match when={scan()}>{(now) => <Scanning scan={now()} onStop={stop} />}</Match>
        <Match when={offered()}>{(stream) => <ScanOffer stream={stream()} trialDays={trialDays() || TRIAL_DAYS} preview={previewing()} onFree={() => (setOffering(null), setPreviewing(false))} />}</Match>
        <Match when={open.stream}>
          {(_) => {
            // Not Match's accessor: it throws once the stream closes, and cleanups and late callbacks still read it.
            const stream = createMemo((last?: ClipStream) => open.stream ?? last!);
            return (
            <div class="flex min-h-0 flex-1 overflow-hidden">
              <aside
                class={cx(
                  "flex w-[clamp(264px,14vw,340px)] shrink-0 flex-col border-r border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-r-0",
                  selected() && "max-lg:hidden",
                )}
              >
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
                  board={stream().video.storyboard}
                  active={clipId()}
                  onOpen={(id) => {
                    setToFullEditor(null);
                    setParams({ clip: id });
                  }}
                  onDuplicate={duplicate}
                  onFullEditor={(id) => {
                    setToFullEditor(id);
                    setParams({ clip: id });
                  }}
                  onRename={(id, title) =>
                    updateClip(id)((clip) => {
                      clip.title = title;
                    })
                  }
                  onDelete={removeClip}
                  onHide={hideClip}
                  onOrder={setListed}
                  onUpNext={(open, next) => {
                    if (inGuestMode()) return;
                    const shown = stream();
                    void saveAhead((clip) => videoOf(shown, clip), open, next);
                  }}
                  viewers={viewerClips()}
                  onOpenViewer={openViewer}
                  plain={isUploads(stream().video.id) || isChat(stream().video.id)}
                  seconds={stream().video.seconds}
                  onAdd={isViewerClip(stream().video.id) ? undefined : addClip}
                  tools={
                    <>
                      <Show when={isUploads(stream().video.id)}>
                        <UploadClipsButton look="list" busy={uploading() > 0} onFiles={addUploads} />
                      </Show>
                      <Show when={!isViewerClip(stream().video.id) && !isUploads(stream().video.id) && !isChat(stream().video.id) && stream().video.id} keyed>
                        <AddClip stream={stream()} onAdd={addClip} />
                      </Show>
                      <DropdownMenu placement="bottom-end">
                        <DropdownMenuTrigger as="button" type="button" class={LIST_TOOL} aria-label={t("More")} title={t("More")}>
                          <PlaneIcon name="more" class="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuPortal>
                          <DropdownMenuContent class="w-44">
                            <Show when={trialDays() > 0 && findsAgain()}>
                              {(video) => (
                                <>
                                  <DropdownMenuItem tone="neutral" onSelect={() => find(video().id, true, video())}>
                                    {t("Find clips again")}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                </>
                              )}
                            </Show>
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
                    </>
                  }
                  empty={isChat(stream().video.id) ? t("No clips from chat yet. When someone types a chat command while you're live, the clip shows up here.") : undefined}
                />
                <Show when={findsAgain() || stream().note}>
                  <div class="shrink-0 border-t border-(--plane-border-subtle) p-2">
                    <Show
                      when={stream().note}
                      fallback={
                        <Show when={findsAgain()}>
                          {(video) => (
                            <Show
                              when={trialDays()}
                              fallback={
                                <Button variant="secondary" class="w-full" onClick={() => find(video().id, true, video())}>
                                  {t("Find clips again")}
                                </Button>
                              }
                            >
                              {(days) => <TrialNudge days={days()} />}
                            </Show>
                          )}
                        </Show>
                      }
                    >
                      {(note) => (
                        <PartlyHeard
                          note={note()}
                          trialDays={billing.loading ? undefined : trialDays()}
                          onFindAgain={findsAgain() ? () => find(findsAgain()!.id, true, findsAgain()!) : undefined}
                        />
                      )}
                    </Show>
                  </div>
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
                {(id) => {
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
            link={link()}
            onLink={setLink}
            error={error() || scanFailure()}
            starting={scanStarting()}
            streams={streams()}
            onFind={() => void find(link())}
            onOpen={openStream}
            onRemove={removeStreams}
            onFindStream={findStream}
            onOpenClip={openClip}
            onOpenChat={(clip) => setParams({ vod: CHAT_ID, clip })}
            clipping={clipping()}
            onChatLook={chatLook}
            onChatRemove={chatRemove}
            uploading={uploading() > 0}
            dropping={drop.over()}
            onUpload={addUploads}
            trial={billing.loading ? undefined : trialDays() > 0}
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

const removeLabel = (stream: ClipStream) =>
  isViewerClip(stream.video.id) ? t("Remove clip") : isUploads(stream.video.id) ? t("Remove all uploads") : isChat(stream.video.id) ? t("Remove all clips from chat") : t("Remove stream");

const streamName = (stream: ClipStream) => (isUploads(stream.video.id) ? t("Your uploads") : isChat(stream.video.id) ? t("Clips from chat") : stream.video.title || stream.video.channel);

/** How many clips a stream has; a viewer's clip, or one chat made live, says what it is. */
function streamCount(stream: ClipStream) {
  if (!isViewerClip(stream.video.id)) return t("{count, plural, one {# clip} other {# clips}}", { count: stream.clips.filter((clip) => !clip.hidden).length });
  const command = stream.clips.find((clip) => clip.typed)?.command;
  const length = clock(stream.video.seconds);
  return command ? t("{command} in chat · {length}", { command, length }) : t("Viewer clip · {length}", { length });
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
            fallback={<ContextMenuItem onSelect={() => props.onRemove()}>{t("Remove {count}", { count: props.count })}</ContextMenuItem>}
          >
            <ContextMenuItem onSelect={() => props.onOpen(props.stream.video.id)}>{t("Open")}</ContextMenuItem>
            <ContextMenuSeparator class="my-2" />
            <ContextMenuItem onSelect={() => props.onRemove()}>{removeLabel(props.stream)}</ContextMenuItem>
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
    <button type="button" class="text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={() => showClipsOut({ code: "clips_free_spent", allowance: TRIAL_CLIP_SCANS })}>
      {props.trial ? t("Start a free trial") : t("Upgrade to {plan}", { plan: t("Creator") })}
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
        <Match when={scans()?.monthly && scans()!.left > 0 && listeningForClipWords()}>
          {t("With clip words on, plan.video listens to the whole stream. It can listen to {left} more this month.", { left: minutesOrHours(scans()!.listenLeft) })}
        </Match>
        <Match when={scans()?.monthly && scans()!.left > 0}>
          {t("You can find clips in {count, plural, one {# more stream} other {# more streams}} this month.", { count: scans()!.left })}
        </Match>
        <Match when={scans()?.monthly}>{t("You've used this month's {count} streams. They come back on {date}.", { count: scans()!.allowance, date: resetDay() })}</Match>
        <Match when={scans()?.trial && scans()!.left > 0}>
          {t("You can find clips in {count, plural, one {# more stream} other {# more streams}} in your free trial.", { count: scans()!.left })}
        </Match>
        <Match when={scans()?.trial}>{t("Your free trial has no stream scans left. You get your plan's streams when it ends.")}</Match>
        <Match when={scans() && scans()!.left > 0}>{t("You can find clips in 1 stream for free.")}</Match>
        <Match when={scans()}>
          {t("You've used your free stream scan.")}{" "}
          <Show when={props.trial !== undefined}>
            <StartTrialLink trial={props.trial!} />
          </Show>
        </Match>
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
  starting: boolean;
  streams: ClipStream[];
  onFind(): void;
  onOpen(id: string): void;
  onRemove(streams: ClipStream[]): void;
  onFindStream(stream: ChannelStream): void;
  onOpenClip(clip: ChannelClip): void;
  onOpenChat(clipId: string): void;
  clipping: Clipping[];
  onChatLook(ids: ReadonlySet<string>, look: ClipLook): void;
  onChatRemove(ids: ReadonlySet<string>): void;
  uploading: boolean;
  dropping: boolean;
  onUpload(files: File[]): void;
  /** Whether a trial can still be taken; undefined until billing answers. */
  trial: boolean | undefined;
}) {
  const auth = useAuth();
  createEffect(() => loadStreamChannels(auth.user()?.id));
  createEffect(() => remember(() => {}, CLIPS_CHANNELS_KEY, String(streamChannels().length)));
  // "recent", "chat", or a channel's id.
  const [tab, setTab] = createSignal(storedText(CLIPS_TAB_KEY) ?? RECENT);
  const choose = (id: string) => remember(setTab, CLIPS_TAB_KEY, id);
  const chat = createMemo(() => props.streams.find((stream) => isChat(stream.video.id)));
  const recent = createMemo(() => props.streams.filter((stream) => !isChat(stream.video.id)));
  const chatOffered = () => !inGuestMode() && (!!twitchChannel() || !!chat()?.clips.length);
  const current = createMemo(() => {
    const list = streamChannels();
    const id = tab();
    if (id === CHAT_ID && chatOffered()) return CHAT_ID;
    if (list.some((entry) => entry.id === id)) return id;
    if (recent().length) return RECENT;
    return list[0]?.id ?? (chatOffered() ? CHAT_ID : RECENT);
  });
  const channel = createMemo(() => streamChannels().find((entry) => entry.id === current()));
  const onChat = () => current() === CHAT_ID;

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
  const shown = createMemo(() => {
    const list = recent().filter((stream) => filter() === "all" || (!isUploads(stream.video.id) && (stream.video.source ?? "twitch") === filter()));
    if (order() === "newest") return list.sort((a, b) => Date.parse(b.video.createdAt ?? "") - Date.parse(a.video.createdAt ?? "") || 0);
    if (order() === "clips") return list.sort((a, b) => b.clips.length - a.clips.length);
    if (order() === "name") return list.sort((a, b) => streamName(a).localeCompare(streamName(b), intlLocale()));
    return list;
  });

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
    if (channel() || onChat()) return;
    try {
      if (recent().length) localStorage.setItem(CLIPS_SHOWN_KEY, String(shown().length));
      else localStorage.removeItem(CLIPS_SHOWN_KEY);
    } catch {
      // Only the loading skeleton reads it.
    }
  });

  const linked = createMemo(() => linkSource(props.link));
  const alone = () => !recent().length && !streamChannels().length && !chatOffered();

  return (
    <div
      class="flex min-h-0 flex-1 flex-col overflow-y-auto"
      onPointerDown={(event) => {
        if (onChat() && (event.target as Element).closest('[data-slot="chat-clips"]')) chatMarquee.onPointerDown(event);
        else if (!channel() && !onChat() && (event.target as Element).closest('[data-slot="clip-streams"]')) marquee.onPointerDown(event);
      }}
      onClick={(event) => {
        if ((event.target as Element).closest('[data-slot="card-button"], [data-slot="chat-picked"]')) return;
        clearSelection();
        unpick();
      }}
    >
      <div class={cx("flex w-full flex-col items-center px-6 pt-16 pb-16 max-md:px-4 max-md:pt-10", alone() && "my-auto pb-[max(7rem,22vh)]")}>
        <LogoMark class="size-10 text-foreground max-md:size-8" />
        <h2 class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">
          {t("Turn streams and videos into clips")}
        </h2>

        <div class="mt-8 w-full max-w-[600px] max-md:mt-6">
          <form
            class={cx(
              "flex h-14 items-center gap-2 rounded-2xl border px-3 transition-colors",
              props.dropping ? "border-primary bg-(--plane-layer-3)" : "border-(--plane-border-subtle-1) bg-(--plane-layer-2) focus-within:border-(--plane-border-strong)",
            )}
            onSubmit={(event) => {
              event.preventDefault();
              if (props.link.trim()) props.onFind();
            }}
          >
            <UploadClipsButton look="box" busy={props.uploading} onFiles={props.onUpload} />
            <input
              type="text"
              inputmode="url"
              class="h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
              value={props.link}
              onInput={(event) => props.onLink(event.currentTarget.value)}
              placeholder={props.dropping ? t("Drop to add your videos") : t("Paste a stream link or add a video")}
              aria-label={t("Stream link")}
              spellcheck={false}
              autocomplete="off"
              autofocus
            />
            <Button type="submit" class="size-8 shrink-0 rounded-full p-0 disabled:bg-transparent disabled:text-(--plane-text-placeholder) disabled:opacity-100 disabled:shadow-none disabled:ring-1 disabled:ring-(--plane-border-strong)" disabled={!props.link.trim()} aria-busy={props.starting} aria-label={t("Find clips")} title={t("Find clips")}>
              <Icon name={props.starting ? "spinner-loader" : "arrow-top"} class={props.starting ? "size-4 animate-spin" : "size-4"} />
            </Button>
          </form>
          <div class="mx-4 flex min-h-10 items-center gap-3 rounded-b-xl border border-t-0 border-(--plane-border-subtle) bg-(--plane-layer-1) px-2 py-2.5 text-xs">
            <Show when={props.error} fallback={<ScansLeft trial={props.trial} />}>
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

        <Show when={recent().length || streamChannels().length || chatOffered()}>
          <section data-slot="clip-streams" class="mt-16 flex w-full flex-col gap-3 max-md:mt-12">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2">
              <Show when={streamChannels().length || chatOffered()} fallback={<h3 class="text-base font-medium text-foreground max-sm:w-full">{t("Recent")}</h3>}>
                <div role="tablist" aria-label={t("Streams")} class="flex min-w-0 flex-wrap items-center gap-0.5 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:py-0.5 max-md:[scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)] max-md:*:shrink-0">
                  <Show when={recent().length}>
                    <button type="button" role="tab" aria-selected={current() === RECENT} class={cx(tabClass(current() === RECENT), "px-2")} onClick={() => choose(RECENT)}>
                      {t("Recent")}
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
                  <Show when={streamChannels().length < MOST_CHANNELS}>
                    <AddChannel onAdded={choose} look="icon" />
                  </Show>
                </div>
              </Show>
              <div class="ml-auto flex flex-wrap items-center gap-2 max-md:ml-0 max-md:w-full max-md:flex-nowrap">
                <Show when={!onChat()}>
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
              </div>
            </div>
            <Show when={!onChat()} fallback={<ChatClips
                  stream={chat()}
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
              when={shown().length}
              fallback={<p class="px-2 py-12 text-center text-sm text-muted-foreground">{t("No streams from {platform} yet.", { platform: SOURCE_NAMES[filter() as Platform] ?? "" })}</p>}
            >
              <Show
                when={view() === "list"}
                fallback={
                  <div class={CARD_GRID}>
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
                              <StoryboardThumb
                                board={stream.video.storyboard}
                                seconds={stream.clips[0]?.start ?? 0}
                                still={stream.clips[0]?.thumb}
                                class="absolute inset-0 size-full rounded-none"
                              />
                            </DashboardCardPreview>
                            <div class="flex min-w-0 flex-col gap-0.5 px-2">
                              <p class="truncate text-sm font-medium text-foreground">{streamName(stream)}</p>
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
                            <StoryboardThumb
                              board={stream.video.storyboard}
                              seconds={stream.clips[0]?.start ?? 0}
                              still={stream.clips[0]?.thumb}
                              class="absolute inset-0 size-full rounded-none"
                            />
                          </DashboardCardPreview>
                          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <p class="truncate text-sm font-medium text-foreground">{streamName(stream)}</p>
                            <p class="truncate text-xs text-muted-foreground">{stream.video.channel}</p>
                          </div>
                          <span class="flex w-28 shrink-0 items-center gap-2 text-xs text-muted-foreground max-md:hidden">
                            <Show
                              when={!isUploads(stream.video.id)}
                              fallback={
                                <>
                                  <span class="grid size-4 place-items-center rounded-[4px] bg-(--plane-layer-3)">
                                    <Icon name="upload" class="size-3.5" />
                                  </span>
                                  {t("Uploaded")}
                                </>
                              }
                            >
                              <SourceMark id={stream.video.source ?? "twitch"} class="size-4 rounded-[4px]" />
                              {SOURCE_NAMES[stream.video.source ?? "twitch"]}
                            </Show>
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
          </section>
        </Show>
      </div>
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
        <div class="flex flex-col items-center gap-4 px-2 pt-8 pb-16 text-center">
          <ChatArt />
          <div class="flex flex-col gap-1">
            <h2 class="text-sm font-medium text-foreground">{t("No clips from chat yet")}</h2>
            <p class="max-w-sm text-xs text-balance text-muted-foreground">
              {t("While you're live, anyone in chat can type {command}. plan.video clips that moment on Twitch, and the clip shows up here.", { command: chatCommands()[0]?.text ?? "!clip" })}
            </p>
          </div>
        </div>
      }
    >
      <div data-slot="chat-clips" class="flex flex-col gap-6">
        <For each={groups()}>
          {(run) => (
            <section class="flex flex-col gap-2">
              <h4 class="flex items-baseline gap-2 px-2 text-sm font-medium text-foreground">
                {streamDay(run.at)}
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

/** "Today", "Yesterday", or the day, as a stream's heading; 0 (no time known) shows nothing. */
function streamDay(at: number) {
  if (!at) return "";
  const day = (time: number) => new Date(time).toDateString();
  if (day(at) === day(Date.now())) return t("Today");
  if (day(at) === day(Date.now() - 86_400_000)) return t("Yesterday");
  return new Date(at).toLocaleDateString(intlLocale(), { weekday: "short", day: "numeric", month: "short" });
}

const STEPS = [
  { id: "open", label: msg("Opening the stream"), waiting: msg("Waiting for a free spot") },
  { id: "listening", label: msg("Listening and reading chat"), sound: msg("Downloading the stream’s sound"), loudness: msg("Chat was quiet, so listening to the whole stream") },
  { id: "transcribing", label: msg("Writing down the best parts"), whole: msg("Writing down everything said"), kills: msg("Finding your highlights in the killfeed") },
  { id: "picking", label: msg("Picking the best moments") },
] as const;

function Scanning(props: { scan: Scan; onStop(): void }) {
  // Highlights alone are read off the killfeed: nothing is listened to, written down or picked.
  const highlights = () => props.scan.find === "highlights";
  const steps = () =>
    highlights()
      ? [t(STEPS[0].label), t(STEPS[2].kills)]
      : [t(STEPS[0].label), t(STEPS[1].label), t(props.scan.whole ? STEPS[2].whole : STEPS[2].label), t(STEPS[3].label)];
  const current = () => {
    const step = props.scan.step?.step;
    if (highlights()) return step === "kills" ? 1 : 0;
    return step === "listening" ? 1 : step === "transcribing" || step === "kills" ? 2 : step === "picking" ? 3 : 0;
  };
  /** What the step under way is busy with, where its name doesn't say. */
  const detail = () => {
    const now = props.scan.step;
    if (now?.step === "waiting") return [t(STEPS[0].waiting), now.ahead ? t("{count} ahead", { count: now.ahead }) : ""].filter(Boolean).join(" · ");
    if (now?.step === "listening" && (now.part === "sound" || now.part === "loudness")) return t(STEPS[1][now.part]);
    if (now?.step === "kills" && !highlights()) return t(STEPS[2].kills);
    return "";
  };

  const pace = loadPace();
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(timer));
  // Rounded, and not ticking back up by a few seconds while the guess settles.
  const left = createMemo<number | null>((shown) => {
    const guess = secondsLeft(pace, { step: props.scan.step, ranFor: (now() - props.scan.since) / 1000, whole: props.scan.whole, seconds: props.scan.video?.seconds ?? 0 });
    if (guess === null) return null;
    const rounded = guess < 60 ? Math.ceil(guess / 5) * 5 : Math.round(guess / 60) * 60;
    return shown == null || rounded < shown || rounded > shown + 10 ? rounded : shown;
  }, null);
  const leftText = () => {
    const seconds = left();
    if (props.scan.step?.step === "waiting" || seconds === null) return "";
    if (seconds <= 5) return t("Almost done");
    if (seconds < 60) return t("About {count, plural, one {# second} other {# seconds}} left", { count: seconds });
    return t("About {count, plural, one {# minute} other {# minutes}} left", { count: Math.round(seconds / 60) });
  };

  // Listening's parts each report from zero, so the bar keeps what it has shown until the step changes.
  const share = createMemo<{ step: number; share: number }>(
    (shown) => {
      const next = stepShare(pace, { step: props.scan.step, ranFor: (now() - props.scan.since) / 1000 });
      return { step: current(), share: shown.step === current() ? Math.max(shown.share, next) : next };
    },
    { step: -1, share: 0 },
  );
  const fill = (index: number) => (index < current() ? 1 : index > current() ? 0 : share().share);

  // What the person picked stands in until the server names the stream.
  const poster = () => (props.scan.video ?? props.scan.shown)?.poster;
  const [drawn, setDrawn] = createSignal(false);
  const link = () => {
    const video = props.scan.video;
    return (video ? sourceUrl(video.id, video.source, video.login) : props.scan.link).replace(/^https?:\/\/(www\.)?/, "");
  };
  const title = () => props.scan.video?.title || props.scan.shown?.title || link();
  const facts = () => {
    const video = props.scan.video;
    return [video?.channel || props.scan.shown?.channel, video?.game, video?.seconds ? clock(video.seconds) : ""].filter(Boolean).join(" · ");
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col p-4 max-sm:p-2">
      <div class="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden">
        <div class="relative flex min-h-0 flex-1 flex-col overflow-y-auto [container-type:size]">
          <div class="flex min-h-full flex-col items-center justify-center gap-[clamp(1.25rem,3.6cqh,2.25rem)] px-6 py-[clamp(1.5rem,5cqh,3.5rem)] text-center max-sm:px-4">
            <div>
              <h2 class="text-[length:clamp(2.25rem,min(1rem+3cqw,0.5rem+6.4cqh),4.25rem)] leading-[1.04] font-[500] tracking-[-0.03em] text-balance text-foreground">{t("Finding your clips")}</h2>
              <p class="mt-3 min-h-[1.5em] text-[length:clamp(1rem,0.7rem+0.5cqw,1.25rem)] text-pretty text-muted-foreground tabular-nums">{[detail(), leftText()].filter(Boolean).join(" · ")}</p>
            </div>

            <div
              class="w-[min(100%,60rem,max(18rem,calc((100cqh-23rem)*1.6)))] rounded-3xl bg-(--plane-surface-2) p-3 inset-ring inset-ring-(--plane-border-subtle) max-sm:rounded-2xl max-sm:p-2"
            >
              <div class="relative aspect-video w-full overflow-hidden rounded-lg bg-muted">
                <Show
                  when={poster()}
                  fallback={
                    <Show when={props.scan.video?.storyboard}>
                      {(board) => <StoryboardThumb board={board()} seconds={(props.scan.video?.seconds ?? 0) * 0.1} class="absolute inset-0 size-full rounded-none" />}
                    </Show>
                  }
                >
                  {(src) => <img src={src()} alt="" class={cx("absolute inset-0 size-full object-cover transition-opacity duration-500", !drawn() && "opacity-0")} onLoad={() => setDrawn(true)} />}
                </Show>
              </div>
              <div class="flex min-w-0 items-center gap-4 px-2 pt-4 text-left max-sm:px-1 max-sm:pt-3">
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[16px] font-medium text-foreground">{title()}</p>
                  <Show when={facts()}>
                    <p class="mt-0.5 truncate text-[14px] text-muted-foreground tabular-nums">{facts()}</p>
                  </Show>
                </div>
                <button
                  type="button"
                  onClick={props.onStop}
                  class="flex h-9 shrink-0 items-center rounded-full bg-muted px-4 text-[14px] font-medium text-foreground inset-ring inset-ring-(--plane-border-subtle) transition-colors hover:bg-(--plane-border-subtle)"
                >
                  {t("Stop")}
                </button>
              </div>
              <ol class="grid gap-1.5 px-2 pt-4 pb-2 max-sm:px-1 max-sm:pb-1" style={{ "grid-template-columns": `repeat(${steps().length}, minmax(0, 1fr))` }}>
                <Index each={steps()}>
                  {(label, index) => (
                    <li
                      aria-current={index === current() ? "step" : undefined}
                      class={cx("min-w-0 text-left text-[13px] font-medium transition-colors duration-500", index === current() ? "text-foreground" : index < current() ? "text-foreground/75" : "text-muted-foreground/70")}
                    >
                      <span class="block h-1 overflow-hidden rounded-full bg-foreground/10">
                        <span class="block h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${fill(index) * 100}%` }} />
                      </span>
                      <span class="mt-2.5 block truncate max-sm:hidden">{label()}</span>
                    </li>
                  )}
                </Index>
              </ol>
              <p class="px-1 pb-1 text-left text-[13px] font-medium text-foreground sm:hidden">{steps()[current()]}</p>
            </div>

            <p role="status" class="sr-only">
              {steps()[current()]}
            </p>

            <p class="text-[13px] leading-5 text-pretty text-muted-foreground">
              {t("You can leave this page: your clips will be here when they’re ready.")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
