/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A stream in VOD Studio, the broadcast with its timeline and search, and its videos, moments and chat on the
// right. The channel's other streams are behind its name in the header (`StreamsMenu`).

import { useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, batch, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, type JSX } from "solid-js";
import Plus from "lucide-solid/icons/plus";
import Scissors from "lucide-solid/icons/scissors";
import SkipBack from "lucide-solid/icons/skip-back";
import SkipForward from "lucide-solid/icons/skip-forward";
import X from "lucide-solid/icons/x";
import { toast } from "somoto";

import { StoryboardThumb } from "@/components/clips/clip-list";
import { PlayMenu, QUALITIES, SPEEDS, StreamScreen, createStreamPlayer, quality, setQuality } from "@/components/clips/stream-player";
import { ZoomButtons, type TimelineZoom } from "@/components/clips/stream-timeline";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PictureStage, VOD_SIDE_WIDTH } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { streamPicture, type StreamVideo } from "@/lib/stream-clips";
import { markedStretch, type Marked } from "@/lib/stream-timeline";
import { chatLookOf, type ChatLook } from "@/lib/vod-chat-draw";
import { LONGEST_PART } from "@/lib/vod-rules";
import { broadcastDetail, clockOf, lengthOf, partOfMoment, type BroadcastDetail } from "@/lib/vod-studio";
import { LEAST_PART, placedEdge, splitsAt, videoAt, type StreamRow } from "@/lib/vod-workspace";
import { isInputTarget } from "@/utils";

import { ChatLayer, ChatPane, createChatReplay } from "./vod-chat";
import { createDesk, isReady, said, type DeskTab, type Picked } from "./vod-desk";
import { MomentList } from "./vod-moments";
import { nameOf } from "./vod-parts";
import { VodSearch } from "./vod-search";
import { momentOfCut, useVods } from "./vod-shared";
import { SplitForm } from "./vod-split";
import { VodTimeline, type TimelineVideo } from "./vod-timeline";
import { VideoList } from "./vod-videos";

const PANEL = "rounded-lg bg-(--plane-surface-1) max-lg:rounded-none";
const SIDE = cx(PANEL, VOD_SIDE_WIDTH, "@container flex shrink-0 flex-col overflow-hidden max-lg:w-full max-lg:overflow-visible");
/** A new video from the playhead with nothing else to go by. */
const NEW_LENGTH = 3600;

/** Where each stream was left, so coming back finds it there. */
const positions = new Map<string, number>();

/** A video or moment pointed at: it plays in the picture, and the timeline stays where it is. */
type Peek = { of: Picked; start: number; end: number };

/** `head`: the page's bar, which sits on top of the picture. */
export function VodWorkspace(props: { vod: string; rows: StreamRow[]; onTitle(title: string): void; head?: () => JSX.Element }) {
  const vods = useVods();
  const key = () => `${vods.channel()?.id}|${props.vod}`;
  return (
    <div class="flex min-h-0 flex-1 gap-2 overflow-hidden bg-(--plane-canvas) lg:[container-type:size] max-lg:flex-col max-lg:overflow-y-auto">
      <Show when={key()} keyed>
        {(_) => <Opened vod={untrack(() => props.vod)} poster={props.rows.find((row) => row.vod === props.vod)?.facts.thumb} onTitle={props.onTitle} head={props.head} />}
      </Show>
    </div>
  );
}

function Opened(props: { vod: string; poster: string | null | undefined; onTitle(title: string): void; head?: () => JSX.Element }) {
  const [detail, setDetail] = createSignal<BroadcastDetail>();
  const [failed, setFailed] = createSignal("");
  let gone = false;
  onCleanup(() => (gone = true));
  const latest = async () => {
    const found = await broadcastDetail(props.vod);
    if (gone) return;
    setDetail(found);
    props.onTitle(found.stream.title);
  };
  const open = () => {
    setFailed("");
    latest().catch((error: unknown) => !gone && setFailed(error instanceof Error ? error.message : t("Twitch didn't answer. Try again in a moment.")));
  };
  open();

  return (
    <Show
      when={detail()}
      fallback={
        <>
          <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-lg:contents">
            <PictureStage head={props.head}>
              <Show when={streamPicture(props.poster, 1280)}>{(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-contain opacity-60" />}</Show>
              <span class="absolute inset-0 grid place-items-center">
                <Show when={failed()} fallback={<Icon name="spinner-loader" class="size-7 animate-spin text-white/85" aria-label={t("Opening the stream")} />}>
                  <span role="alert" class="flex max-w-sm flex-col items-center gap-3 px-6 text-center text-[13px] text-white/85">
                    {failed()}
                    <Button variant="secondary" onClick={open}>
                      {t("Try again")}
                    </Button>
                  </span>
                </Show>
              </span>
            </PictureStage>
            <div class={cx(PANEL, "min-h-66 flex-1 basis-0 max-lg:hidden")} />
          </div>
          <aside class={SIDE} />
        </>
      }
    >
      {(found) => <Desk detail={found()} onLatest={latest} head={props.head} />}
    </Show>
  );
}

function Desk(props: { detail: BroadcastDetail; onLatest(): Promise<void>; head?: () => JSX.Element }) {
  const vods = useVods();
  const [params, setParams] = useSearchParams<{ cut?: string; at?: string }>();
  const desk = createDesk(
    () => props.detail,
    () => props.onLatest(),
  );
  const stream = () => props.detail.stream;
  const video = createMemo<StreamVideo>(() => {
    const { id, title, seconds, channel, login, game, createdAt, live, storyboard, thumb } = stream();
    return { id, source: "twitch", title, seconds, channel: channel ?? "", login: login ?? "", game: game ?? "", createdAt, recording: live, storyboard, poster: thumb };
  });
  const player = createStreamPlayer(video, positions.get(desk.vod) ?? untrack(() => desk.video()?.start_s ?? desk.moment()?.start_s) ?? 0);

  const rangeOf = (of: Picked): { start: number; end: number } | undefined => {
    if (of?.kind === "video") {
      const part = desk.saved().find((one) => one.id === of.id) ?? desk.dismissed().find((one) => one.id === of.id);
      return part && desk.edits.of(part);
    }
    const moment = desk.moments().find((one) => one.id === of?.id);
    return moment && { start: moment.start_s, end: moment.end_s };
  };
  const [large, setLarge] = createSignal<{ start: number; end: number } | undefined>(untrack(() => rangeOf(desk.picked())));
  const [peek, setPeek] = createSignal<Peek>();
  /** Back to what a video pointed at took the player from. */
  let back: (() => void) | undefined;
  const isSame = (one: Picked, other: Picked) => one?.id === other?.id && one?.kind === other?.kind;
  /** Where the timeline is: it waits while a video is only pointed at. */
  const position = createMemo<number>((last) => (peek() ? last : player.position()), untrack(player.position));
  createEffect(() => positions.set(desk.vod, position()));
  // Played on past its end, so it's the stream being watched now. It stops a moment after its end.
  createEffect(() => {
    const at = player.position();
    const now = peek();
    if (now && (at < now.start - 1 || at > now.end + 1)) setPeek(undefined);
  });
  const seek = (at: number) =>
    batch(() => {
      setPeek(undefined);
      player.seek(at);
    });
  /** Picks a video or moment and shows it large; `plays` it as well when it was pressed. */
  const pick = (next: NonNullable<Picked>, plays = true) => {
    const range = untrack(() => rangeOf(next));
    if (!range) return;
    // Pointed at and then pressed: it plays on.
    const playsOn = isSame(next, peek()?.of ?? desk.picked()) && player.playing() && player.position() >= range.start - 0.5 && player.position() < range.end;
    batch(() => {
      // Before the peek ends, or the timeline would jump there instead of gliding.
      setLarge({ start: range.start, end: range.end });
      desk.setPicked(next);
      setPeek(undefined);
      if (!plays) player.seek(range.start);
      else if (!playsOn) player.play(range.start, range.end);
    });
  };
  const deselect = () =>
    batch(() => {
      setLarge(undefined);
      desk.setPicked(null);
      player.pause();
      // Play then goes on with the stream, past where the video stopped.
      player.seek(player.position());
    });
  const press = (next: NonNullable<Picked>) => (isSame(next, desk.picked()) ? deselect() : pick(next));
  const peekAt = (next: NonNullable<Picked>) => {
    const range = rangeOf(next);
    if (!range) return;
    const at = positions.get(desk.vod) ?? -1;
    // The one picked, with the timeline on it: its playhead runs along.
    const picked = isSame(next, desk.picked()) && at >= range.start - 0.5 && at <= range.end + 0.5;
    if (isSame(next, peek()?.of ?? (picked ? desk.picked() : null)) && player.playing()) return;
    if (!peek()) back = desk.picked() || player.playing() ? player.hold() : undefined;
    batch(() => {
      setPeek(picked ? undefined : { of: next, start: range.start, end: range.end });
      // The open one goes on from the playhead: hours long, its start is rarely what's being looked at.
      player.play(picked && at < range.end - 1 ? at : range.start, range.end);
    });
  };
  const endPeek = () => {
    const now = peek();
    if (!now || !back) return;
    const paused = !player.playing() && player.position() < now.end - 0.5;
    batch(() => {
      setPeek(undefined);
      back!();
      if (paused) player.pause();
    });
  };

  const [found, setFound] = createSignal<number[]>([]);
  const [marked, setMarked] = createSignal<Marked>({});
  const [zoomer, setZoomer] = createSignal<TimelineZoom>();
  const anyMarked = () => marked().start !== undefined || marked().end !== undefined;
  const mark = (end: keyof Marked) => {
    const at = player.position();
    setPeek(undefined);
    setMarked((now) => {
      const next = { ...now, [end]: at };
      // Out before In is a new stretch being marked, not one turned around.
      return next.start !== undefined && next.end !== undefined && next.end <= next.start ? { [end]: at } : next;
    });
  };
  const stretch = () => {
    const { at, seconds } = markedStretch(marked(), player.position(), NEW_LENGTH, desk.seconds(), { least: LEAST_PART, most: LONGEST_PART });
    const start = Math.floor(at);
    return { start, end: Math.min(Math.floor(desk.seconds()), start + Math.round(seconds)) };
  };
  const add = async () => {
    if (desk.busy()) return;
    const range = anyMarked() ? stretch() : desk.nextRange(position());
    // The same stretch can't be two videos: the server would give back the one there is.
    const same = desk.saved().find((part) => desk.edits.of(part).start === range.start && desk.edits.of(part).end === range.end);
    if (same) {
      toast(t("There's already a video of exactly this part."));
      return pick({ kind: "video", id: same.id }, false);
    }
    const part = await desk.add({ ...range, label: "" });
    if (!part) return;
    setMarked({});
    pick({ kind: "video", id: part.id }, false);
  };

  /** The video under the playhead, if it can still be changed. */
  const splittable = () => {
    if (desk.splitting()) return undefined;
    const videos = desk.saved().filter(isReady).map((part) => ({ id: part.id, part, ...desk.edits.of(part) }));
    return videoAt(videos, desk.video()?.id, position());
  };
  const split = async () => {
    const video = splittable();
    if (!video || desk.busy()) return;
    const at = Math.round(position());
    if (!splitsAt(video, at)) return void toast(t("Go to where you want to split first, at least a minute from the video's start and end."));
    setPeek(undefined);
    await desk.split(video.part, at);
  };

  const editable = () => {
    const part = desk.video();
    return part && isReady(part) ? part : undefined;
  };
  const place = (edge: "start" | "end", at: number) => {
    const part = editable();
    if (!part) return;
    const to = placedEdge(desk.edits.of(part), edge, at, desk.seconds());
    desk.edits.move(part.id, to);
    seek(to[edge]);
  };

  // Opened from a link: a video or moment to pick, a new one to mark, or the moments. Gone from the address once it's done.
  // The timeline has to be there first, or it would take the new place for the one it opens at.
  const [mounted, setMounted] = createSignal(false);
  onMount(() => queueMicrotask(() => setMounted(true)));
  createEffect(() => {
    const { cut, at } = params;
    if (!mounted() || (!cut && at !== "found")) return;
    const moment = cut ? momentOfCut(cut) : null;
    // A moment can arrive after the page does.
    const arrived = moment ? desk.found().find((one) => one.id === moment) : undefined;
    if (moment && !arrived && desk.listening()) return;
    untrack(() =>
      batch(() => {
        if (at === "found" || moment) desk.setTab("moments");
        const made = arrived && partOfMoment(arrived, desk.saved());
        if (arrived && !made) pick({ kind: "moment", id: arrived.id }, false);
        else if (cut === "new") {
          const range = desk.nextRange(player.position());
          setMarked(range);
          setLarge(range);
          player.seek(range.start);
        } else if (made || (cut && !moment)) {
          desk.setTab("videos");
          pick({ kind: "video", id: made ? made.id : cut! }, false);
        }
        setParams({ cut: undefined, at: undefined }, { replace: true });
      }),
    );
  });

  const timelineVideos = createMemo<TimelineVideo[]>(() => {
    const kept = desk.saved().filter((part) => !desk.splitting() || !isReady(part));
    const blocks = [
      ...kept.map((part) => {
        const { start, end, label } = desk.edits.of(part);
        return { id: part.id, part: { ...part, label }, start, end, draft: false, trims: isReady(part) };
      }),
      ...(desk.splitting() ? desk.drafts().map((range, index) => ({ id: `draft-${index}`, part: { post: null, label: range.label, stream: { seconds: desk.seconds() } }, start: range.start, end: range.end, draft: true, trims: false })) : []),
    ].sort((a, b) => a.start - b.start);
    return blocks.map(({ part, ...block }, index) => ({ ...block, number: index + 1, name: nameOf(part, index + 1, blocks.length), active: desk.picked()?.kind === "video" && desk.picked()!.id === block.id }));
  });
  const timelineMoments = createMemo(() => desk.moments().map((moment) => ({ id: moment.id, title: moment.title, start: moment.start_s, end: moment.end_s, active: desk.picked()?.kind === "moment" && desk.picked()!.id === moment.id })));

  /** What the arrows go through: the list that's open beside the stream. */
  const stops = () => (desk.tab() === "moments" ? timelineMoments().map((one) => ({ ...one, draft: false })) : timelineVideos());
  const step = (by: -1 | 1) => {
    const all = stops();
    const current = (peek()?.of ?? desk.picked())?.id;
    const at = all.findIndex((one) => one.id === current);
    const now = player.position();
    const next = at >= 0 ? all[at + by] : by > 0 ? all.find((one) => one.start > now + 0.5) : all.findLast((one) => one.start < now - 0.5);
    if (!next) return;
    if (next.draft) seek(next.start);
    else pick({ kind: desk.tab() === "moments" ? "moment" : "video", id: next.id });
  };

  // Many times a second is more than chat needs, and each change draws it again.
  const chatNow = createMemo(() => Math.floor(player.position() * 4) / 4);
  const chatOn = () => {
    const of = peek()?.of ?? desk.picked();
    const part = of?.kind === "video" ? desk.saved().find((one) => one.id === of.id) : undefined;
    return !!part && desk.edits.of(part).chat;
  };
  const chat = createChatReplay({ vod: desk.vod, seconds: desk.seconds, now: chatNow, wanted: () => chatOn() || desk.tab() === "chat" });
  const [placing, setPlacing] = createSignal<ChatLook | null>(null);
  const look = () => placing() ?? chatLookOf(vods.channel()?.settings.chat);

  const silent = () => player.muted() || player.volume() === 0;
  const flipSound = () => {
    const on = silent();
    if (on && player.volume() === 0) player.setVolume(1);
    player.setMuted(!on);
  };

  /** Where a dragged end is, shown from the storyboard: jumping the video for every pixel would never catch up. */
  const [dragged, setDragged] = createSignal<number | null>(null);

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || isInputTarget(event)) return;
      const target = event.target as HTMLElement;
      if (target.closest('[role="menu"], [role="dialog"], [role="listbox"]')) return;
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() !== "z" || event.shiftKey) return;
        const undone = desk.edits.undo();
        if (!undone) return;
        event.preventDefault();
        // A split joined again leaves the playhead and the zoom at the cut, to make it elsewhere.
        if (undone.joined) desk.setPicked({ kind: "video", id: undone.id });
        else pick({ kind: "video", id: undone.id }, false);
        return;
      }
      // Space and the arrows still work whatever the keyboard has reached.
      if (event.key === " " && target.closest("button, a") && target.matches(":focus-visible")) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === " " || key === "k") !event.repeat && player.toggle();
      else if (key === "ArrowLeft") seek(player.position() - 5);
      else if (key === "ArrowRight") seek(player.position() + 5);
      else if (key === "ArrowUp") step(-1);
      else if (key === "ArrowDown") step(1);
      else if (key === "j") seek(player.position() - 10);
      else if (key === "l") seek(player.position() + 10);
      else if (key === "m") flipSound();
      else if (key === "i") mark("start");
      else if (key === "o") mark("end");
      else if (key === "[") place("start", Math.floor(position()));
      else if (key === "]") place("end", Math.ceil(position()));
      else if (key === "c") !event.repeat && void add();
      else if (key === "s") !event.repeat && void split();
      else if (key === "Escape" && anyMarked()) setMarked({});
      else if (key === "Escape" && desk.picked()) deselect();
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
        "flex h-full items-center gap-1.5 rounded-sm px-2 text-[11px] font-medium outline-none focus-ring",
        marked()[end] === undefined ? "text-(--plane-text-secondary) hover:text-(--plane-text-primary)" : "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)",
      )}
      onClick={() => mark(end)}
    >
      {label}
      <Show when={marked()[end] !== undefined}>
        <span class="font-normal tabular-nums">{clockOf(marked()[end]!)}</span>
      </Show>
    </button>
  );
  const previous = () => (desk.tab() === "moments" ? t("Previous moment") : t("Previous video"));
  const following = () => (desk.tab() === "moments" ? t("Next moment") : t("Next video"));

  return (
    <>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 max-lg:contents">
        <PictureStage head={props.head}>
          <StreamScreen video={video()} player={player} class="size-full" />
          <Show when={dragged() !== null}>
            <StoryboardThumb board={stream().storyboard} seconds={dragged()!} class="pointer-events-none absolute inset-0 size-full rounded-none" />
          </Show>
          <Show when={chatOn() && dragged() === null}>
            {/* Chat is placed on the picture, which is narrower than its box when that gives up height. */}
            <div class="pointer-events-none absolute inset-0 grid place-items-center [container-type:size]">
              <div class="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))]">
                <ChatLayer
                  vod={desk.vod}
                  messages={chat.messages()}
                  now={chatNow()}
                  look={look()}
                  onPlace={setPlacing}
                  onPlaced={(next) => {
                    setPlacing(next);
                    void vods
                      .saveSettings({ chat: next })
                      .catch(said)
                      .finally(() => setPlacing(null));
                  }}
                />
              </div>
            </div>
          </Show>
        </PictureStage>
        <div class={cx(PANEL, "@container flex min-h-66 flex-1 basis-0 flex-col max-lg:flex-none")}>
          <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 p-1.5 max-lg:p-3 @min-[840px]:grid @min-[840px]:grid-cols-[1fr_auto_1fr]">
            {/* Search sits beside these with enough room, and has a row of its own without. */}
            <div class="contents @min-[840px]:flex @min-[840px]:min-w-0 @min-[840px]:items-center @min-[840px]:gap-2">
              <div class="ml-auto flex items-center @min-[640px]:ml-0">
                <span class="group/sound flex items-center">
                  <button type="button" class={icon} aria-pressed={silent()} aria-label={silent() ? t("Unmute") : t("Mute")} title={`${silent() ? t("Unmute") : t("Mute")} (M)`} onClick={flipSound}>
                    <Icon name={silent() ? "volume-off" : "volume"} class="size-4" />
                  </button>
                  <span class="block w-0 overflow-hidden transition-[width] duration-150 group-focus-within/sound:w-20 group-hover/sound:w-20 motion-reduce:transition-none pointer-coarse:hidden">
                    <span class="block w-20 pr-2 pl-1">
                      <SliderRow
                        label={t("Volume")}
                        hideLabel
                        value={player.muted() ? 0 : player.volume()}
                        min={0}
                        max={1}
                        step={0.01}
                        onChange={(value) => {
                          player.setVolume(value);
                          player.setMuted(false);
                        }}
                      />
                    </span>
                  </span>
                </span>
                <PlayMenu label={t("Speed")} options={SPEEDS} value={player.speed()} name={(speed) => `${speed}×`} onChange={player.setSpeed} />
                <PlayMenu label={t("Preview quality")} options={QUALITIES} value={quality()} name={(lines) => `${lines}p`} onChange={setQuality} />
              </div>
              <div class="order-last w-full min-w-0 @min-[840px]:order-none @min-[840px]:max-w-60">
                <VodSearch stream={desk.heard()?.state === "ready" ? desk.heard()!.id : null} places={!!editable()} onFound={setFound} onGo={seek} onPlace={place} />
              </div>
            </div>
            <div class="order-first flex items-center gap-1 text-[11px] tabular-nums @min-[840px]:order-none">
              {/* As wide as each other, so Play doesn't move as the time grows. */}
              <span class="font-semibold text-foreground @min-[640px]:min-w-13 @min-[640px]:text-right">{clockOf(player.position())}</span>
              <button type="button" class={icon} aria-label={previous()} title={`${previous()} (↑)`} disabled={!stops().length} onClick={() => step(-1)}>
                <SkipBack class="size-3.5" fill="currentColor" aria-hidden="true" />
              </button>
              <button type="button" class="mx-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-background outline-none hover:opacity-90 focus-ring" aria-label={player.playing() ? t("Pause") : t("Play")} title={player.playing() ? t("Pause") : t("Play")} onClick={() => player.toggle()}>
                <Icon name={player.playing() ? "pause" : "play"} class={cx("size-5 [&_*]:fill-current", !player.playing() && "translate-x-px")} />
              </button>
              <button type="button" class={icon} aria-label={following()} title={`${following()} (↓)`} disabled={!stops().length} onClick={() => step(1)}>
                <SkipForward class="size-3.5" fill="currentColor" aria-hidden="true" />
              </button>
              <span class="text-muted-foreground @min-[640px]:min-w-13">{clockOf(desk.seconds())}</span>
            </div>
            <div class="flex w-full items-center justify-between gap-1.5 @min-[640px]:ml-auto @min-[640px]:w-auto @min-[640px]:justify-end">
              <ZoomButtons zoom={zoomer()} />
              <Button variant="secondary" class="gap-1.5 px-2.5 text-[11px]!" title={`${t("Split at playhead")} (S)`} disabled={desk.busy() || !splittable()} onClick={() => void split()}>
                <Scissors class="size-3.5" aria-hidden="true" />
                {t({ message: "Split", context: "cut a clip in two" })}
              </Button>
              <div role="group" aria-label={t("Mark a new video")} class="flex h-7 shrink-0 items-center gap-0.5 rounded-md bg-(--plane-layer-1) p-[3px]">
                {markButton("start", t("Start"), `${t("Start a new video here")} (I)`)}
                {markButton("end", t("End"), `${t("End the new video here")} (O)`)}
                <Show when={anyMarked()}>
                  <button type="button" aria-label={t("Clear")} title={`${t("Clear")} (Esc)`} class="grid h-full w-6 place-items-center rounded-sm text-(--plane-text-secondary) outline-none hover:text-(--plane-text-primary) focus-ring" onClick={() => setMarked({})}>
                    <X class="size-3" aria-hidden="true" />
                  </button>
                </Show>
              </div>
              {/* Blue once a stretch is marked: until then Publish is the page's next step. */}
              <Button variant={anyMarked() ? "default" : "secondary"} class="gap-1.5 px-2.5 text-[11px]! tabular-nums" title={`${t("New video")} (C)`} disabled={desk.busy()} onClick={() => void add()}>
                <Plus class="size-3.5" aria-hidden="true" />
                {t("New video")}
                <Show when={anyMarked()}>
                  <span class="font-normal opacity-80">{lengthOf(stretch().end - stretch().start)}</span>
                </Show>
              </Button>
            </div>
          </div>
          <VodTimeline
            class="flex-1 basis-0 p-2 pt-1 max-lg:h-64 max-lg:flex-none max-lg:p-3 max-lg:pt-0"
            vod={desk.vod}
            seconds={desk.seconds()}
            storyboard={stream().storyboard}
            chapters={desk.chapters()}
            videos={timelineVideos()}
            moments={timelineMoments()}
            said={found()}
            marked={anyMarked() ? stretch() : {}}
            position={position()}
            large={large()}
            onSeek={seek}
            onPick={(id) => {
              desk.setTab("videos");
              pick({ kind: "video", id });
            }}
            onPickMoment={(id) => {
              desk.setTab("moments");
              pick({ kind: "moment", id });
            }}
            onPeek={(at) => {
              if (at !== null) player.pause();
              setDragged(at);
            }}
            onTrim={(id, start, end) => desk.edits.move(id, { start, end })}
            zoomer={setZoomer}
          />
        </div>
      </div>

      <aside class={SIDE} onPointerLeave={endPeek}>
        <Show when={stream().live}>
          <LiveLine seconds={desk.seconds()} busy={desk.busy()} onLatest={() => void desk.act(() => props.onLatest())} />
        </Show>
        {/* Until there's something in them, how to split the stream is all there is to choose. */}
        <Show when={desk.saved().length || desk.heard()} fallback={<SplitForm desk={desk} />}>
          <div role="tablist" class="flex h-9.5 shrink-0 items-center gap-0.5 pr-3 pl-2">
            <TabButton id="videos" label={t("Videos")} count={desk.saved().length} tab={desk.tab()} onTab={desk.setTab} />
            <TabButton id="moments" label={t("Moments")} count={desk.moments().length} tab={desk.tab()} onTab={desk.setTab} />
            <TabButton id="chat" label={t("Chat")} tab={desk.tab()} onTab={desk.setTab} />
          </div>
          <Switch>
            <Match when={desk.tab() === "chat"}>
              <ChatPane chat={chat} now={chatNow()} onSeek={seek} />
            </Match>
            <Match when={desk.tab() === "moments"}>
              <MomentList desk={desk} onPress={(id) => press({ kind: "moment", id })} onPeek={(id) => peekAt({ kind: "moment", id })} onAdded={(id) => pick({ kind: "video", id }, false)} />
            </Match>
            <Match when={desk.splitting()}>
              <SplitForm desk={desk} />
            </Match>
            <Match when={true}>
              <VideoList desk={desk} position={position} onPress={(id) => press({ kind: "video", id })} onPeek={(id) => peekAt({ kind: "video", id })} onSeek={seek} />
            </Match>
          </Switch>
        </Show>
      </aside>
    </>
  );
}

function TabButton(props: { id: DeskTab; label: string; count?: number; tab: DeskTab; onTab(tab: DeskTab): void }) {
  const active = () => props.tab === props.id;
  return (
    <button type="button" role="tab" aria-selected={active()} class={cx("flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium outline-none focus-ring pointer-coarse:h-8", active() ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")} onClick={() => props.onTab(props.id)}>
      {props.label}
      <Show when={props.count}>
        <span class="font-normal text-muted-foreground tabular-nums">{props.count}</span>
      </Show>
    </button>
  );
}

/** A stream still going: how much of it is here, and the way to get the rest. */
function LiveLine(props: { seconds: number; busy: boolean; onLatest(): void }) {
  return (
    <div class="flex h-10 shrink-0 items-center gap-2 border-b border-(--plane-border-subtle) pr-2 pl-3 text-[11px]">
      <span class="rounded-xs bg-destructive px-1 text-[10px] leading-4 font-semibold text-white">{t("Live")}</span>
      <span class="min-w-0 flex-1 truncate text-muted-foreground tabular-nums">{t("{length} so far", { length: lengthOf(props.seconds) })}</span>
      <Button variant="ghost" class="h-7 px-2 text-[11px]!" disabled={props.busy} onClick={() => props.onLatest()}>
        {t("Get the latest")}
      </Button>
    </div>
  );
}
