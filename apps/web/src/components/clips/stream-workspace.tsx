/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A stream in Clip Studio, while its clips are being found and after: the person's streams on the left, the
// broadcast with its timeline and search in the middle, and the clips on the right.

import { For, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack, type JSX } from "solid-js";
import Scissors from "lucide-solid/icons/scissors";
import SkipBack from "lucide-solid/icons/skip-back";
import SkipForward from "lucide-solid/icons/skip-forward";
import X from "lucide-solid/icons/x";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CLIP_CARDS, CLIP_SIDE_WIDTH, CLIP_TIMELINE_HEIGHT, PictureStage } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { agoOf } from "@/components/vods/vod-shared";
import { LEAST_CLIP_SECONDS, MOST_CLIP_SECONDS, clock, heardOf, inMore, isUntouched, mergeHeard, viewerKey, type ClipEdit, type ClipStream } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { markedStretch, type Marked } from "@/lib/stream-timeline";
import { streamTrack } from "@/lib/stream-track";
import { shortTitle, streamPicture, type EarlyClip, type Heard, type ScanRange, type StreamMoment, type StreamVideo, type ViewerClip } from "@/lib/stream-clips";
import { isInputTarget } from "@/utils";

import { queuedScans, unqueueScan, type Scan } from "./background-scan";
import { ClipCard } from "./clip-card";
import { SMALL_MENU, StoryboardThumb } from "./clip-list";
import { scanProgress } from "./scan-queue";
import type { StreamShown } from "./find-clips";
import { vodOf } from "./sources";
import { PlayMenu, QUALITIES, SPEEDS, StreamScreen, createStreamPlayer, quality, setQuality, type StreamPlayer } from "./stream-player";
import { StreamSearch } from "./stream-search";
import { StreamTimeline, ZoomButtons, type TimelineZoom } from "./stream-timeline";

const LENGTHS = ["15", "30", "60", "90"] as const;
type Length = (typeof LENGTHS)[number];
const NO_WORDS: Heard = { words: [], spans: [] };

/** A stream only flicked past isn't read for its sound: the server reads one at a time, and scans wait in the same line. */
const SOUND_AFTER_MS = 2000;

const PANEL = "rounded-lg bg-(--plane-surface-1) max-lg:rounded-none";

/** A clip found so far by a scan still running, by an id that lasts until the scan's result replaces it. */
type Early = EarlyClip & { id: string };
const earlyId = (clip: { start: number }) => `early:${clip.start}`;
const isWhole = (clip: EarlyClip | undefined): clip is StreamMoment => !!clip?.words;

/** What's being watched: a clip of the person's by id, or a viewer's by viewerKey. */
export type Watched = { clip?: string; viewer?: string };
/** A clip pointed at: it plays in the picture, and the timeline stays where it is. */
type Peek = Watched & { start: number; end: number };

/** Where each stream was left, so opening a clip and coming back finds it there. */
const positions = new Map<string, number>();
const [watching, setWatching] = createSignal<Record<string, Watched>>({});
const [length, setLength] = createSignal<Length>("30");

const bareLink = (link: string) => link.replace(/^https?:\/\/(www\.)?/, "");

export type ClipPanel = {
  watched(): Watched;
  /** No clip of this stream has been selected yet. */
  untouched(): boolean;
  /** Selects a clip and plays it, or lets go of the one selected. */
  onPress(id: string): void;
  onPeek(id: string): void;
  onPressViewer(viewer: ViewerClip): void;
  onPeekViewer(viewer: ViewerClip): void;
};

export function StreamWorkspace(props: {
  /** The page's bar, which sits on top of the picture. */
  head?: () => JSX.Element;
  userId: string | undefined;
  /** The found stream open here; none yet while its first scan runs. */
  stream: ClipStream | undefined;
  /** This stream's own scan, while it runs. */
  scan: Scan | undefined;
  /** The stream being opened, as the page it was picked on showed it, until the server has looked it up. */
  coming: StreamShown | undefined;
  /** The part clips are about to be looked for in, when that isn't the whole stream. */
  part: ScanRange | null;
  /** The scan under way, this stream's or another's. */
  running: Scan | null;
  /** The person's found broadcasts, newest first. */
  streams: ClipStream[];
  adding: boolean;
  onOpenStream(id: string): void;
  onRemoveStream(id: string): void;
  onOpenScan(): void;
  onStop(): void;
  /** Another stream is being picked, in place of the one open. */
  picking: boolean;
  onPick(): void;
  picker(): JSX.Element;
  /** Adds a clip, and gives its id. */
  onAdd(at: number, length: number, heard: Heard): string | undefined;
  onEdit(id: string): void;
  /** Edits a clip of the scan still running. */
  onEditEarly(clip: StreamMoment): void;
  /** Makes a clip of the scan still running a finished short. */
  onShortEarly(clip: StreamMoment): void;
  onDownloadEarly(clip: StreamMoment, id: string): void;
  /** Ids of the clips being downloaded. */
  downloading: string[];
  /** Gives the way to undo it. */
  onTrim(id: string, start: number, end: number, heard: Heard): (() => void) | undefined;
  onHide(id: string): void;
  /** The clips' ids in the order they're listed. */
  order: string[];
  /** The clips beside the stream, and what goes under them. */
  clips(panel: ClipPanel): JSX.Element;
}) {
  const video = createMemo<StreamVideo | null>(() => props.stream?.video ?? props.scan?.video ?? null);
  const watched = createMemo<Watched>(() => watching()[video()?.id ?? ""] ?? {});
  const setWatched = (next: Watched) => {
    const id = video()?.id;
    if (id) setWatching((all) => ({ ...all, [id]: next }));
  };
  let player: StreamPlayer | undefined;
  // Searching a stream again finds clips that are in its list already.
  const early = createMemo<Early[]>(() =>
    (props.scan?.clips ?? []).filter((clip) => !props.stream?.clips.some((other) => other.start < clip.end && clip.start < other.end)).map((clip) => ({ ...clip, id: earlyId(clip) })),
  );
  // The one being watched is still the one being watched once it's among the stream's own.
  createEffect(() => {
    const id = watched().clip;
    const clip = id?.startsWith("early:") ? props.stream?.clips.find((entry) => earlyId(entry) === id) : undefined;
    if (clip) setWatched({ clip: clip.id });
  });

  /** The stream with its list of clips, which stays away while the first ones are being found. */
  const listed = () => (props.scan && props.stream && isUntouched(props.stream) ? undefined : props.stream);

  const [large, setLarge] = createSignal<{ start: number; end: number }>();
  const [peek, setPeek] = createSignal<Peek>();
  /** Back to what a clip pointed at took the player from. */
  let back: (() => void) | undefined;
  const isSame = (one: Watched, other: Watched) => one.clip === other.clip && one.viewer === other.viewer;
  const watch = (next: Watched, start: number, end: number) => {
    // Pointed at and then pressed: it plays on.
    const playsOn = isSame(next, peek() ?? watched()) && player?.playing() && player.position() >= start - 0.5 && player.position() < end;
    // Before the peek ends, or the timeline would jump to the clip instead of gliding there.
    setLarge({ start, end });
    setWatched(next);
    setPeek(undefined);
    if (!playsOn) player?.play(start, end);
  };
  const deselect = () =>
    batch(() => {
      setLarge(undefined);
      setWatched({});
      player?.pause();
      // Play then goes on with the stream, past where the clip stopped.
      player?.seek(player.position());
    });
  const peekAt = (next: Watched, start: number, end: number) => {
    const at = positions.get(video()?.id ?? "") ?? -1;
    // The one selected, with the timeline on it: its playhead runs along.
    const selected = isSame(next, watched()) && at >= start - 0.5 && at <= end + 0.5;
    if (isSame(next, peek() ?? (selected ? watched() : {})) && player?.playing()) return;
    if (!peek()) back = watched().clip || watched().viewer || player?.playing() ? player?.hold() : undefined;
    const from = selected && peek() && at < end - 1 ? at : start;
    batch(() => {
      setPeek(selected ? undefined : { ...next, start, end });
      player?.play(from, end);
    });
  };
  const endPeek = () => {
    const now = peek();
    if (!now || !back) return;
    const paused = !player?.playing() && (player?.position() ?? 0) < now.end - 0.5;
    batch(() => {
      setPeek(undefined);
      back!();
      if (paused) player?.pause();
    });
  };
  const clipOf = (id: string) => props.stream?.clips.find((entry) => entry.id === id) ?? early().find((entry) => entry.id === id);
  const edit = (id: string) => {
    const clip = early().find((entry) => entry.id === id);
    if (!clip) props.onEdit(id);
    else if (isWhole(clip)) props.onEditEarly(clip);
  };
  const shortEarly = (id: string) => {
    const clip = early().find((entry) => entry.id === id);
    if (isWhole(clip)) props.onShortEarly(clip);
  };
  const downloadEarly = (id: string) => {
    const clip = early().find((entry) => entry.id === id);
    if (isWhole(clip)) props.onDownloadEarly(clip, id);
  };
  const play = (id: string) => {
    const clip = clipOf(id);
    if (clip) watch({ clip: id }, clip.start, clip.end);
  };
  const panel: ClipPanel = {
    watched,
    untouched: () => !watching()[video()?.id ?? ""],
    onPress: (id) => (watched().clip === id ? deselect() : play(id)),
    onPeek: (id) => {
      const clip = clipOf(id);
      if (clip) peekAt({ clip: id }, clip.start, clip.end);
    },
    onPressViewer: (viewer) => (watched().viewer === viewerKey(viewer) ? deselect() : watch({ viewer: viewerKey(viewer) }, viewer.start, viewer.start + viewer.duration)),
    onPeekViewer: (viewer) => peekAt({ viewer: viewerKey(viewer) }, viewer.start, viewer.start + viewer.duration),
  };

  return (
    <div class="flex min-h-0 flex-1 gap-2 overflow-hidden bg-(--plane-canvas) lg:[container-type:size] max-lg:flex-col max-lg:overflow-y-auto">
      <StreamsPanel {...props} openId={props.scan || props.picking ? undefined : props.stream?.video.id} />
      <Show when={!props.picking} fallback={props.picker()}>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-lg:contents">
        <Show when={video()?.id} keyed fallback={<Opening poster={(props.scan?.shown ?? props.coming)?.poster} head={props.head} />}>
          {(_) => (
            <Watch
              head={props.head}
              video={video()!}
              userId={props.userId}
              stream={props.stream}
              early={early()}
              scanning={!!props.scan}
              part={props.part}
              watched={watched()}
              large={large()}
              onWatch={setWatched}
              peek={peek()}
              onPeekEnd={() => setPeek(undefined)}
              onPlayer={(next) => {
                player = next;
                setPeek(undefined);
              }}
              onPlay={play}
              onDeselect={deselect}
              onAdd={props.onAdd}
              onEdit={edit}
              onTrim={props.onTrim}
              onHide={props.onHide}
              order={props.order}
            />
          )}
        </Show>
      </div>
      <aside class={cx(PANEL, CLIP_SIDE_WIDTH, "flex shrink-0 flex-col overflow-hidden max-lg:w-full max-lg:overflow-visible")} onPointerLeave={endPeek}>
        <Show when={props.scan}>{(scan) => <Progress scan={scan()} empty={!early().length && !listed()} onStop={props.onStop} onAnother={props.onPick} />}</Show>
        <Show when={early().length}>
          <EarlyClips clips={early()} vod={video()?.id} board={video()?.storyboard} watched={watched().clip} fill={!listed()} onPress={panel.onPress} onPeek={panel.onPeek} onEdit={edit} onShort={shortEarly} onDownload={downloadEarly} downloading={props.downloading} />
        </Show>
        <Show when={listed()}>{props.clips(panel)}</Show>
      </aside>
      </Show>
    </div>
  );
}

/** The picture's place until the server has opened the stream. */
function Opening(props: { poster: string | null | undefined; head?: () => JSX.Element }) {
  return (
    <>
      <PictureStage head={props.head}>
        <div class="relative size-full">
          <Show when={streamPicture(props.poster, 1280)}>{(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-contain opacity-60" />}</Show>
          <span class="absolute inset-0 grid place-items-center">
            <Icon name="spinner-loader" class="size-7 animate-spin text-white/85" aria-label={t("Opening the stream")} />
          </span>
        </div>
      </PictureStage>
      <div class={cx(PANEL, CLIP_TIMELINE_HEIGHT, "flex-1 basis-0 max-lg:hidden")} />
    </>
  );
}

function Watch(props: {
  head?: () => JSX.Element;
  video: StreamVideo;
  userId: string | undefined;
  stream: ClipStream | undefined;
  early: Early[];
  scanning: boolean;
  part: ScanRange | null;
  watched: Watched;
  peek: Peek | undefined;
  onPeekEnd(): void;
  /** The clip selected last. */
  large: { start: number; end: number } | undefined;
  onWatch(watched: Watched): void;
  onPlayer(player: StreamPlayer | undefined): void;
  onPlay(id: string): void;
  onDeselect(): void;
  onAdd(at: number, length: number, heard: Heard): string | undefined;
  onEdit(id: string): void;
  onTrim(id: string, start: number, end: number, heard: Heard): (() => void) | undefined;
  onHide(id: string): void;
  order: string[];
}) {
  const video = untrack(() => props.video);
  const track = streamTrack(
    untrack(() => props.userId),
    video,
  );
  // A stream opened for the first time waits at its best clip: its first seconds are mostly a black screen.
  // More moments show on the stream's timeline only while they're shown in the list, or one is open.
  const folded = (clip: ClipEdit) => inMore(clip) && !props.order.includes(clip.id) && props.watched.clip !== clip.id;
  const clips = createMemo<Pick<ClipEdit, "id" | "title" | "start" | "end" | "score" | "killTimes">[]>(() => [...(props.stream?.clips ?? []).filter((clip) => !clip.hidden && !folded(clip)), ...props.early]);
  const best = () => [...clips()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0]?.start;
  const player = createStreamPlayer(() => props.video, positions.get(video.id) ?? untrack(best) ?? 0);
  props.onPlayer(player);
  onCleanup(() => props.onPlayer(undefined));
  /** Where the timeline is: it waits while a clip is only pointed at. */
  const position = createMemo<number>((last) => (props.peek ? last : player.position()), untrack(player.position));
  createEffect(() => positions.set(video.id, position()));
  // Played on past the clip's end, so it's the stream being watched now. A clip stops a moment after its end.
  createEffect(() => {
    const at = player.position();
    if (props.peek && (at < props.peek.start - 1 || at > props.peek.end + 1)) props.onPeekEnd();
  });
  const seek = (at: number) =>
    batch(() => {
      props.onPeekEnd();
      player.seek(at);
    });
  const selected = () => !!(props.watched.clip || props.watched.viewer);
  /** What the keys act on: the clip pointed at, or the one selected. */
  const current = () => (props.peek ?? props.watched).clip;
  // The first clips came in while the stream waited at its start.
  createEffect(
    on(
      () => clips().length > 0,
      (found) => {
        const at = untrack(best);
        if (found && at !== undefined && untrack(player.position) < 1 && !untrack(player.playing)) player.seek(at);
      },
    ),
  );

  const waiting = () => !!props.stream?.unscanned && !props.scanning;
  // YouTube's sound comes out of the file the scan downloads, so it's asked for once a scan is through with it.
  const soundWaits = () => video.source === "youtube" && (props.scanning || waiting());
  createEffect(() => {
    if (soundWaits()) return;
    const { seconds } = props.video;
    const timer = setTimeout(() => track.readSound(seconds), waiting() ? SOUND_AFTER_MS : 0);
    onCleanup(() => clearTimeout(timer));
  });

  const [found, setFound] = createSignal<number[]>([]);
  const [marked, setMarked] = createSignal<Marked>({});
  const [zoomer, setZoomer] = createSignal<TimelineZoom>();
  const shownClips = createMemo(() => [...clips()].sort((a, b) => a.start - b.start));
  const timelineClips = createMemo(() => shownClips().map((clip) => ({ id: clip.id, title: clip.title || t("Untitled clip"), start: clip.start, end: clip.end, active: props.watched.clip === clip.id, trims: !clip.id.startsWith("early:"), kills: clip.killTimes ?? [], score: clip.score ?? null })));
  const heard = () => (props.stream ? heardOf(props.stream) : NO_WORDS);

  const step = (by: -1 | 1) => {
    const clips = shownClips();
    const at = clips.findIndex((clip) => clip.id === current());
    const now = player.position();
    const next = at >= 0 ? clips[at + by] : by > 0 ? clips.find((clip) => clip.start > now) : clips.findLast((clip) => clip.start < now);
    if (next) props.onPlay(next.id);
  };
  /** Down the list beside the stream, or up it; the found clips' first when none of them is being watched. */
  const stepList = (by: -1 | 1) => {
    const ids = props.stream && props.order.length ? props.order : props.early.map((clip) => clip.id);
    const at = ids.indexOf(current() ?? "");
    const next = at < 0 ? ids[0] : ids[at + by];
    if (next) props.onPlay(next);
    return next;
  };
  const hide = () => {
    const id = current();
    if (!id || !props.order.includes(id)) return;
    if (!stepList(1)) stepList(-1);
    props.onHide(id);
  };
  const allHeard = () => {
    const words = track.words();
    return words ? mergeHeard(heard(), words) : heard();
  };
  const trims: (() => void)[] = [];
  const trim = (id: string, start: number, end: number) => {
    const undo = props.onTrim(id, start, end, allHeard());
    if (undo) trims.push(undo);
  };
  const mark = (end: keyof Marked) => {
    const at = player.position();
    props.onPeekEnd();
    setMarked((now) => {
      const next = { ...now, [end]: at };
      // Out before In is a new stretch being marked, not one turned around.
      return next.start !== undefined && next.end !== undefined && next.end <= next.start ? { [end]: at } : next;
    });
  };
  const anyMarked = () => marked().start !== undefined || marked().end !== undefined;
  const stretch = () => markedStretch(marked(), player.position(), Number(length()), props.video.seconds, { least: LEAST_CLIP_SECONDS, most: MOST_CLIP_SECONDS });
  const clipLabel = createMemo(() => (anyMarked() ? t("Clip {length}", { length: clock(stretch().seconds) }) : t("Clip last {count} s", { count: length() })));
  /** What the button would take, once either end is picked. */
  const shaded = (): Marked => {
    if (!anyMarked()) return {};
    const { at, seconds } = stretch();
    return { start: at, end: at + seconds };
  };
  const clipThat = () => {
    if (!props.stream) return;
    const { at, seconds } = stretch();
    const id = props.onAdd(at, seconds, allHeard());
    if (!id) return;
    setMarked({});
    props.onPeekEnd();
    props.onWatch({ clip: id });
    toast(t("Clip added"), { description: `${clock(at)} – ${clock(at + seconds)}`, action: { label: t("Edit"), onClick: () => props.onEdit(id) } });
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || isInputTarget(event)) return;
      const target = event.target as HTMLElement;
      if (target.closest('[role="menu"], [role="dialog"], [role="listbox"]')) return;
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() !== "z" || event.shiftKey || !trims.length) return;
        trims.pop()!();
        event.preventDefault();
        return;
      }
      // Space and the arrows still work whatever the keyboard has reached.
      if (event.key === " " && target.closest("button, a") && target.matches(":focus-visible")) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === " " || key === "k") !event.repeat && player.toggle();
      else if (key === "ArrowLeft") seek(player.position() - 5);
      else if (key === "ArrowRight") seek(player.position() + 5);
      else if (key === "ArrowUp") stepList(-1);
      else if (key === "ArrowDown") stepList(1);
      else if (key === "h" && !event.repeat) hide();
      else if (key === "j") seek(player.position() - 10);
      else if (key === "l") seek(player.position() + 10);
      else if (key === "m") player.setMuted(!player.muted());
      else if (key === "i") mark("start");
      else if (key === "o") mark("end");
      else if (key === "c" && !event.repeat) clipThat();
      else if (key === "Escape" && anyMarked()) setMarked({});
      else if (key === "Escape" && selected()) props.onDeselect();
      else return;
      event.preventDefault();
    };
    // A button pressed with the mouse gives the keyboard back, or Space would press it again instead of playing.
    const onClick = (event: MouseEvent) => {
      const button = (event.target as Element).closest?.("button");
      if (event.detail && button && !button.hasAttribute("aria-haspopup") && document.activeElement === button) button.blur();
    };
    // So does a menu opened with it: closing gives its button the keyboard, and Space would open it again.
    let mouse = false;
    let pressing = false;
    const onPointer = (event: PointerEvent) => {
      pressing = event.type === "pointerdown";
      mouse ||= pressing;
    };
    const onTab = (event: KeyboardEvent) => event.key === "Tab" && (mouse = false);
    const onFocus = (event: FocusEvent) => {
      const button = event.target as HTMLElement;
      if (mouse && !pressing && button.matches?.("button[aria-haspopup]")) button.blur();
    };
    const pointers = ["pointerdown", "pointerup", "pointercancel"] as const;
    for (const type of pointers) window.addEventListener(type, onPointer, true);
    window.addEventListener("keydown", onTab, true);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("click", onClick);
    onCleanup(() => {
      for (const type of pointers) window.removeEventListener(type, onPointer, true);
      window.removeEventListener("keydown", onTab, true);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("click", onClick);
    });
  });

  const icon = "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";
  const markButton = (end: keyof Marked, label: string, hint: string) => (
    <button
      type="button"
      aria-pressed={marked()[end] !== undefined}
      title={hint}
      class={cx(
        "flex h-full items-center gap-1.5 rounded-sm px-2 text-[11px] font-medium outline-none focus-ring disabled:pointer-events-none",
        marked()[end] === undefined ? "text-(--plane-text-secondary) hover:text-(--plane-text-primary)" : "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)",
      )}
      disabled={!props.stream}
      onClick={() => mark(end)}
    >
      {label}
      <Show when={marked()[end] !== undefined}>
        <span class="font-normal tabular-nums">{clock(marked()[end]!)}</span>
      </Show>
    </button>
  );

  return (
    <>
      <PictureStage head={props.head}>
        <StreamScreen video={props.video} player={player} class="size-full" />
      </PictureStage>
      <div class={cx(PANEL, CLIP_TIMELINE_HEIGHT, "@container flex flex-1 basis-0 flex-col max-lg:flex-none", waiting() && "max-lg:order-last")}>
        {/* Play stays under the middle of the picture. With less room it comes first, and with the least, clipping gets a row of its own. */}
        <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 p-1.5 max-lg:p-3 @min-[840px]:grid @min-[840px]:grid-cols-[1fr_auto_1fr]">
          {/* Search sits beside these with enough room, and has a row of its own without. */}
          <div class="contents @min-[840px]:flex @min-[840px]:min-w-0 @min-[840px]:items-center @min-[840px]:gap-2">
            <div class="ml-auto flex items-center @min-[640px]:ml-0">
              <button type="button" class={icon} aria-pressed={player.muted()} aria-label={player.muted() ? t("Unmute") : t("Mute")} title={`${player.muted() ? t("Unmute") : t("Mute")} (M)`} onClick={() => player.setMuted(!player.muted())}>
                <Icon name={player.muted() ? "volume-off" : "volume"} class="size-4" />
              </button>
              <PlayMenu label={t("Speed")} options={SPEEDS} value={player.speed()} name={(speed) => `${speed}×`} onChange={player.setSpeed} />
              <PlayMenu label={t("Preview quality")} options={QUALITIES} value={quality()} name={(lines) => `${lines}p`} onChange={setQuality} />
            </div>
            <div class="order-last w-full min-w-0 @min-[840px]:order-none @min-[840px]:max-w-60">
              <StreamSearch seconds={props.video.seconds} heard={heard()} track={track} disabled={!props.stream || !!props.stream.unscanned} onFound={setFound} onGo={seek} />
            </div>
          </div>
          <div class="flex items-center gap-1 text-[11px] tabular-nums order-first @min-[840px]:order-none">
            {/* As wide as each other, so Play doesn't move as the time grows. */}
            <span class="font-semibold text-foreground @min-[640px]:min-w-13 @min-[640px]:text-right">{clock(player.position())}</span>
            <button type="button" class={icon} aria-label={t("Previous clip")} title={t("Previous clip")} disabled={!shownClips().length} onClick={() => step(-1)}>
              <SkipBack class="size-3.5" fill="currentColor" aria-hidden="true" />
            </button>
            <button type="button" class="mx-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-background outline-none hover:opacity-90 focus-ring" aria-label={player.playing() ? t("Pause") : t("Play")} title={player.playing() ? t("Pause") : t("Play")} onClick={() => player.toggle()}>
              <Icon name={player.playing() ? "pause" : "play"} class={cx("size-5 [&_*]:fill-current", !player.playing() && "translate-x-px")} />
            </button>
            <button type="button" class={icon} aria-label={t("Next clip")} title={t("Next clip")} disabled={!shownClips().length} onClick={() => step(1)}>
              <SkipForward class="size-3.5" fill="currentColor" aria-hidden="true" />
            </button>
            <span class="text-muted-foreground @min-[640px]:min-w-13">{clock(props.video.seconds)}</span>
          </div>
          <div class="flex w-full items-center justify-between gap-1.5 @min-[640px]:ml-auto @min-[640px]:w-auto @min-[640px]:justify-end" title={props.stream ? undefined : t("You can add your own clips once plan.video has found some.")}>
            <ZoomButtons zoom={zoomer()} />
            <div role="group" aria-label={t("Clip length")} class={cx("flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-(--plane-layer-1) p-[3px]", !props.stream && "opacity-50")}>
              {markButton("start", t({ message: "Start", context: "Marking a clip" }), `${t("Start the clip here")} (I)`)}
              {markButton("end", t({ message: "End", context: "Marking a clip" }), `${t("End the clip here")} (O)`)}
              <Show when={anyMarked()}>
                <button type="button" aria-label={t("Clear")} title={`${t("Clear")} (Esc)`} class="grid h-full w-6 place-items-center rounded-sm text-(--plane-text-secondary) outline-none hover:text-(--plane-text-primary) focus-ring" onClick={() => setMarked({})}>
                  <X class="size-3" aria-hidden="true" />
                </button>
              </Show>
            </div>
            <div class="flex shrink-0">
              {/* Blue once a stretch is marked: until then Schedule is the page's next step. */}
              <Button variant={anyMarked() ? "default" : "secondary"} class={cx("gap-1.5 px-2.5 text-[11px]! tabular-nums", marked().start === undefined && "rounded-r-none")} title={`${clipLabel()} (C)`} disabled={!props.stream} onClick={clipThat}>
                <Scissors class="size-3.5" aria-hidden="true" />
                {clipLabel()}
              </Button>
              {/* From a start of its own, a clip no longer goes by a set length. */}
              <Show when={marked().start === undefined}>
                <DropdownMenu placement="bottom-end">
                  <DropdownMenuTrigger as={Button} variant={anyMarked() ? "default" : "secondary"} disabled={!props.stream} aria-label={t("Clip length")} title={t("Clip length")} class={cx("w-6 rounded-l-none px-0", anyMarked() ? "ml-px" : "-ml-px")}>
                    <Icon name="chevron-down" class="size-3" />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class={SMALL_MENU}>
                      <For each={LENGTHS}>
                        {(value) => (
                          <DropdownMenuItem tone="neutral" onSelect={() => setLength(value)}>
                            <span class="flex-1">{t("Last {count} s", { count: value })}</span>
                            <Show when={length() === value}>
                              <Icon name="confirm-check" class="size-3.5" />
                            </Show>
                          </DropdownMenuItem>
                        )}
                      </For>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
              </Show>
            </div>
          </div>
        </div>
        <StreamTimeline
          class="flex-1 basis-0 p-2 pt-1 max-lg:h-64 max-lg:flex-none max-lg:p-3 max-lg:pt-0"
          video={props.video}
          sound={track.sound()}
          soundFailed={track.soundFailed()}
          soundWaits={soundWaits() && !props.scanning}
          onReadSound={() => track.readSound(props.video.seconds)}
          chat={props.stream?.chatPace ?? track.chat()}
          clips={timelineClips()}
          said={found()}
          marked={shaded()}
          part={props.part}
          position={position()}
          large={props.large}
          selected={selected()}
          onSeek={seek}
          onPick={props.onPlay}
          onTrimming={(at) => {
            player.pause();
            seek(at);
          }}
          onTrim={trim}
          onOpen={props.onEdit}
          zoomer={setZoomer}
        />
      </div>
    </>
  );
}

/** The clips found so far, to watch and edit while the scan looks for the rest. */
function EarlyClips(props: {
  clips: Early[];
  vod: string | undefined;
  board: StreamVideo["storyboard"] | undefined;
  watched: string | undefined;
  /** Nothing else is under them. */
  fill: boolean;
  onPress(id: string): void;
  onPeek(id: string): void;
  onEdit(id: string): void;
  onShort(id: string): void;
  onDownload(id: string): void;
  downloading: string[];
}) {
  // By id, so a card already there isn't made again when another comes.
  const ids = createMemo(() => props.clips.map((clip) => clip.id));
  return (
    <section class={cx("flex min-h-0 flex-col", props.fill ? "flex-1" : "max-h-1/2 shrink-0")}>
      <h2 class="flex h-9.5 shrink-0 items-center gap-1 px-3 text-[11px] font-semibold text-foreground">
        {props.fill ? t("Found") : t({ message: "New", context: "Clips just found" })}
        <span class="font-normal text-muted-foreground tabular-nums">{props.clips.length}</span>
      </h2>
      <ul class={cx(CLIP_CARDS, "min-h-0 flex-1 overflow-y-auto")} aria-live="polite" aria-relevant="additions">
        <For each={ids()}>
          {(id) => {
            const clip = untrack(() => props.clips.find((entry) => entry.id === id)!);
            return (
              <ClipCard
                title={clip.title}
                vod={props.vod}
                board={props.board}
                still={clip.thumb}
                start={clip.start}
                length={clip.end - clip.start}
                score={clip.score}
                why={clip.reason}
                active={props.watched === id}
                onPress={() => props.onPress(id)}
                onPeek={() => props.onPeek(id)}
                onEdit={isWhole(clip) ? () => props.onEdit(id) : undefined}
                onShort={() => props.onShort(id)}
                onDownload={() => props.onDownload(id)}
                downloading={props.downloading.includes(id)}
              />
            );
          }}
        </For>
      </ul>
    </section>
  );
}

const QUIET = "flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-ring pointer-coarse:h-8";

/** How the scan is getting on, over the clips it finds: the step under way, and one bar for the whole scan. */
function Progress(props: { scan: Scan; /** No clips are under it yet. */ empty: boolean; onStop(): void; onAnother(): void }) {
  const { steps, current, detail, leftText, whole } = scanProgress(() => props.scan);
  return (
    <>
      <section aria-label={t("Finding your clips")} class="shrink-0 px-3 pt-2 pb-3">
        <div class="flex items-start gap-1">
          <h2 role="status" class="min-w-0 flex-1 py-1 text-[11px] leading-4 font-semibold text-foreground pointer-coarse:py-2">
            {detail() || steps()[current()]}
          </h2>
          <button type="button" aria-label={t("Add another stream")} title={t("Add another stream")} class={cx(QUIET, "xl:hidden lg:px-1.5")} onClick={props.onAnother}>
            <Icon name="plus-add" class="size-3.5" />
            <span class="lg:hidden">{t("Add another stream")}</span>
          </button>
          <button type="button" class={cx(QUIET, "-mr-1.5")} onClick={props.onStop}>
            {t("Stop")}
          </button>
        </div>
        <div class="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
          <span class="block h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${whole() * 100}%` }} />
        </div>
        <Show when={leftText()}>
          <p class="mt-1.5 text-[10px] leading-4 text-muted-foreground tabular-nums">{leftText()}</p>
        </Show>
      </section>
      <Show when={props.empty}>
        <p class="m-auto px-6 py-4 text-center text-[11px] text-balance text-muted-foreground">{t("You can leave, we’ll let you know")}</p>
      </Show>
    </>
  );
}

const ROW = "flex w-full min-w-0 items-center gap-2.5 rounded-md p-1.5 text-left outline-none focus-ring";
const NAME = "block truncate text-[11px] leading-4 font-semibold text-foreground";
const FACTS = "block truncate text-[10px] leading-4 text-muted-foreground tabular-nums";
const LENGTH = "absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-1 pt-2.5 pb-0.5 text-right text-[9px] leading-3 font-semibold text-white tabular-nums";
const REMOVE = "absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md bg-(--plane-layer-3) text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:text-foreground focus-ring focus-visible:opacity-100 pointer-coarse:opacity-100";
const PICTURE = "relative block aspect-video w-16 shrink-0 overflow-hidden rounded-md bg-(--plane-layer-2)";

function StreamsPanel(props: {
  running: Scan | null;
  scan: Scan | undefined;
  streams: ClipStream[];
  openId: string | undefined;
  adding: boolean;
  picking: boolean;
  onPick(): void;
  onOpenStream(id: string): void;
  onRemoveStream(id: string): void;
  onOpenScan(): void;
}) {
  // A stream being searched again is the scan's row, not two.
  const found = createMemo(() => props.streams.filter((stream) => !props.running || stream.video.id !== (props.running.video?.id ?? vodOf(props.running.link))));
  const queueOf = (id: string) => queuedScans().find((entry) => vodOf(entry.link) === id);
  /** Waiting streams that aren't open here, such as ones queued on another device; the rest say so on their own row. */
  const waiting = createMemo(() => queuedScans().filter((entry) => !found().some((stream) => stream.video.id === vodOf(entry.link))));
  const count = () => found().length + waiting().length + (props.running ? 1 : 0);
  const poster = (src: string | null | undefined) => <Show when={streamPicture(src, 320)}>{(url) => <img src={url()} alt="" class="absolute inset-0 size-full object-cover" />}</Show>;

  return (
    <aside class={cx(PANEL, "flex w-62 shrink-0 flex-col max-xl:hidden")}>
      <div class="flex h-9.5 shrink-0 items-center px-3 text-[11px] font-semibold text-foreground">
        {t("Streams")}
        <span class="ml-2 text-[10px] font-normal text-muted-foreground tabular-nums">{count()}</span>
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5 pt-0">
        <Show when={props.running}>
          {(scan) => {
            const progress = scanProgress(scan);
            const title = () => scan().video?.title || scan().shown?.title || bareLink(scan().link);
            return (
              <button type="button" aria-current={props.scan && !props.picking ? "true" : undefined} title={title()} class={cx(ROW, props.scan && !props.picking ? "bg-accent" : "hover:bg-accent/60")} onClick={props.onOpenScan}>
                <span class={PICTURE}>
                  {poster((scan().video ?? scan().shown)?.poster)}
                  <span class="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                    <span class="block h-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${progress.whole() * 100}%` }} />
                  </span>
                </span>
                <span class="min-w-0 flex-1">
                  <span class={NAME}>{shortTitle(title(), (scan().video ?? scan().shown)?.channel)}</span>
                  <span class={FACTS}>{progress.leftText() || t("Finding clips")}</span>
                </span>
              </button>
            );
          }}
        </Show>
        <For each={waiting()}>
          {(entry) => (
            <div class={cx(ROW, "group relative focus-within:pr-9 hover:pr-9 pointer-coarse:pr-9")} title={entry.shown?.title}>
              <span class={cx(PICTURE, "opacity-60")}>{poster(entry.shown?.poster)}</span>
              <span class="min-w-0 flex-1">
                <span class={NAME}>{shortTitle(entry.shown?.title ?? bareLink(entry.link), entry.shown?.channel)}</span>
                <span class={FACTS}>{t("Up next")}</span>
              </span>
              <button
                type="button"
                aria-label={t("Remove from queue")}
                title={t("Remove from queue")}
                class={REMOVE}
                onClick={() => void unqueueScan(entry.id)}
              >
                <Icon name="close-remove-small" class="size-4" />
              </button>
            </div>
          )}
        </For>
        <For each={found()}>
          {(stream) => {
            const open = () => stream.video.id === props.openId;
            const queued = () => queueOf(stream.video.id);
            return (
              <div class="group relative">
                <button ref={(row) => createEffect(() => open() && queueMicrotask(() => row.scrollIntoView({ block: "nearest" })))} type="button" aria-current={open() ? "true" : undefined} title={stream.video.title} class={cx(ROW, "group-focus-within:pr-9 group-hover:pr-9 pointer-coarse:pr-9", open() ? "bg-accent" : "group-hover:bg-accent/60")} onClick={() => props.onOpenStream(stream.video.id)}>
                  <span class={PICTURE}>
                    <Show when={stream.clips[0]} fallback={poster(stream.video.poster)}>
                      {(clip) => <StoryboardThumb board={stream.video.storyboard} seconds={clip().start} still={clip().thumb ?? streamPicture(stream.video.poster, 320) ?? undefined} class="absolute inset-0 size-full rounded-none" />}
                    </Show>
                    <span class={LENGTH}>{clock(stream.video.seconds)}</span>
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class={NAME}>{shortTitle(stream.video.title, stream.video.channel) || stream.video.channel}</span>
                    <span class={cx(FACTS, "first-letter:uppercase")}>{queued() ? t("Up next") : [agoOf(stream.video.createdAt), stream.video.channel].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={queued() ? t("Remove from queue") : t("Remove {name}", { name: stream.video.title || stream.video.channel })}
                  title={queued() ? t("Remove from queue") : t("Remove stream")}
                  class={REMOVE}
                  onClick={() => (queued() ? void unqueueScan(queued()!.id) : props.onRemoveStream(stream.video.id))}
                >
                  <Icon name="close-remove-small" class="size-4" />
                </button>
              </div>
            );
          }}
        </For>
      </div>
      <div class="shrink-0 p-2">
        <Button variant="secondary" class="h-8 w-full gap-1.5 rounded-lg text-[11px]!" aria-pressed={props.picking} disabled={props.adding} onClick={() => props.onPick()}>
          <Icon name={props.adding ? "spinner-loader" : "plus-add"} class={cx("size-4", props.adding && "animate-spin")} />
          <span class="min-w-0 truncate">{t("Add a stream")}</span>
        </Button>
      </div>
    </aside>
  );
}
