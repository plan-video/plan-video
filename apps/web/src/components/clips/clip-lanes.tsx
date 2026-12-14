/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import AtSign from "lucide-solid/icons/at-sign";
import AudioLines from "lucide-solid/icons/audio-lines";
import Crosshair from "lucide-solid/icons/crosshair";
import Music from "lucide-solid/icons/eighth-notes";
import FishingHook from "lucide-solid/icons/fishing-hook";
import MessageSquare from "lucide-solid/icons/message-square";
import Sparkles from "lucide-solid/icons/sparkles";
import Type from "lucide-solid/icons/letter-t";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";

import { clipCuts, clipLength, toBroadcast, toClipTime } from "@/lib/clip-cuts";
import { LANE_OF, clipLanes, laneItems, type LaneId, type LaneItem } from "@/lib/clip-lanes";
import { effectLabel, effectPlays, isVoiceover } from "@/lib/clip-sound-effects";
import { FREE_PICTURE_LENGTH, FREE_PICTURE_SECONDS, clock, musicSeconds, pictureLength, type ClipEdit } from "@/lib/clip-studio";
import { TEXT_LENGTH } from "@/lib/clip-texts";
import { clipTagOf, tagWords } from "@/lib/clip-tag";
import { VISUAL_SECONDS, visualEffectInfo } from "@/lib/clip-visual-effects";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";

import { CHAT_EXTENSION } from "./clip-chat-tab";
import { openExtension, openedExtension } from "./clip-extensions";
import { KILLFEED_EXTENSION } from "./clip-killfeed-tab";
import { inspectorTab, showInspectorTab } from "./clip-inspector";
import { TAG_EXTENSION } from "./clip-tag-tab";
import { setEditingText } from "./clip-text-tab";
import { carriedEffect, effectDropAt, openVisualEffect, setEffectDropAt } from "./clip-visual-effects-tab";
import { setEditingPicture } from "./picture-style";

import type { StreamVideo } from "@/lib/stream-clips";
import type { TrimView } from "./trim-bar";

type ClipLanesProps = {
  view: TrimView;
  video: StreamVideo;
  clip: ClipEdit;
  update(change: (clip: ClipEdit) => void): void;
  /** Broadcast seconds. */
  onSeek(at: number): void;
};

/** Each lane's tint; the words on it stay the foreground colour, so they read in both themes. */
const TINT: Record<LaneId, { block: string; icon: string }> = {
  text: { block: "bg-violet-500/20 inset-ring-violet-500/45", icon: "text-violet-500" },
  pictures: { block: "bg-sky-500/20 inset-ring-sky-500/45", icon: "text-sky-500" },
  effects: { block: "bg-amber-500/20 inset-ring-amber-500/50", icon: "text-amber-500" },
  audio: { block: "bg-emerald-500/20 inset-ring-emerald-500/45", icon: "text-emerald-500" },
  killfeed: { block: "bg-rose-500/20 inset-ring-rose-500/45", icon: "text-rose-500" },
};
/** Solid, for the marks along the frames. */
const MARK: Record<LaneId, string> = { text: "bg-violet-500", pictures: "bg-sky-500", effects: "bg-amber-500", audio: "bg-emerald-500", killfeed: "bg-rose-500" };
/** Bottom up: the sound nearest the waveform, the words on top. */
const MARK_ORDER: LaneId[] = ["audio", "effects", "killfeed", "pictures", "text"];
const ROW = 22;
const GAP = 2;
/** Narrower than these in pixels, a block leaves out its name, then its icon too; hovering still names it. */
const NAME_WIDTH = 44;
const ICON_WIDTH = 18;
/** Pixels a press moves before it drags the block instead of opening it. */
const DRAG_MOVE = 3;
const HOOK_SECONDS = { least: 1, most: 8 };

const round = (value: number, step: number) => Math.round(value / step) / Math.round(1 / step);

const freePicture = (item: LaneItem): item is Extract<LaneItem, { kind: "picture" }> => item.kind === "picture" && item.image.on === "free";
/** Placed at a moment by the person, so it can be dragged to another. */
const movable = (item: LaneItem) => item.kind === "chat" || item.kind === "text" || item.kind === "visual" || item.kind === "sound" || item.kind === "music" || item.kind === "kill" || freePicture(item);
/** A sound cut shorter from either end, never longer than the sound itself. A voiceover's length is its words'. */
const trimmable = (item: LaneItem) => item.kind === "music" || (item.kind === "sound" && !isVoiceover(item.effect));
const stretchable = (item: LaneItem) => item.kind === "visual" || item.kind === "hook" || item.kind === "text" || freePicture(item) || trimmable(item);
/** Its start can be dragged too, keeping its end where it is. */
const startStretchable = (item: LaneItem) => item.kind === "visual" || item.kind === "text" || freePicture(item) || trimmable(item);
/** The shortest a sound can be cut to, in seconds. */
const SHORTEST_SOUND = 0.1;

/** How short and long a stretchable thing can be, in seconds. */
const lengthsOf = (item: LaneItem) =>
  item.kind === "hook" ? HOOK_SECONDS : item.kind === "visual" ? VISUAL_SECONDS : item.kind === "text" ? TEXT_LENGTH : item.kind === "picture" ? pictureLength(item.image) : FREE_PICTURE_LENGTH;

/** What the open inspector tab works on, so its lane shows under the frames and nothing else does. */
function inFocus(item: LaneItem): boolean {
  switch (inspectorTab()) {
    case "hook":
      return item.kind === "hook";
    case "captions":
      return item.kind === "picture" && item.image.on === "captions";
    case "text":
      return item.kind === "text";
    case "media":
      return freePicture(item);
    case "effects":
      return item.kind === "visual";
    case "sound":
      return item.kind === "music" || (item.kind === "sound" && !isVoiceover(item.effect));
    case "voice":
      return item.kind === "sound" && isVoiceover(item.effect);
    case "extras": {
      const open = openedExtension();
      const extension = item.kind === "chat" ? CHAT_EXTENSION : item.kind === "tag" ? TAG_EXTENSION : item.kind === "kill" ? KILLFEED_EXTENSION : undefined;
      return !!extension && (open === null || open === extension);
    }
    default:
      return false;
  }
}

/** The kills the scan found, each with whether the post leaves it out (outside the trim or in a cut). */
const killsOf = (clip: ClipEdit) =>
  (clip.killTimes ?? []).map((at) => ({ at, off: at < clip.start || at >= clip.end || clipCuts(clip).some(([from, to]) => at >= from && at < to) }));

/** A crosshair on the ruler at each kill the scan found. */
export function KillPins(props: { view: TrimView; clip: ClipEdit }) {
  return (
    <For each={killsOf(props.clip)}>
      {(kill) => (
        <span
          class={cx("pointer-events-none absolute -bottom-1 grid size-3.5 -translate-x-1/2 place-items-center rounded-full bg-rose-500 text-white", kill.off && "opacity-40")}
          style={{ left: `${props.view.at(kill.at)}%` }}
          aria-hidden="true"
        >
          <Crosshair class="size-2.5" stroke-width={3} />
        </span>
      )}
    </For>
  );
}

/** A hairline along the bottom of the frames for each thing on the clip, one line per lane in use, so none hides another; a tick under each kill's crosshair. */
export function ClipMarks(props: { view: TrimView; video: StreamVideo; clip: ClipEdit }) {
  const items = createMemo(() => laneItems(props.clip, props.video));
  const used = createMemo(() => MARK_ORDER.filter((lane) => items().some((item) => LANE_OF[item.kind] === lane)));
  return (
    <>
      <For each={items()}>
        {(item) => (
          <span
            class={cx("pointer-events-none absolute h-0.5 min-w-[3px] rounded-full", MARK[LANE_OF[item.kind]], item.off && "opacity-40")}
            style={{
              bottom: `${2 + used().indexOf(LANE_OF[item.kind]) * 3}px`,
              left: `${props.view.at(item.start)}%`,
              width: `${props.view.at(item.end) - props.view.at(item.start)}%`,
            }}
          />
        )}
      </For>
      <For each={killsOf(props.clip)}>
        {(kill) => <span class={cx("pointer-events-none absolute top-0 h-[5px] w-0.5 -translate-x-1/2 bg-rose-500", kill.off && "opacity-40")} style={{ left: `${props.view.at(kill.at)}%` }} />}
      </For>
    </>
  );
}

/** The open tab's things in a lane under the frames: click one to go to it, drag one to move it. */
export function ClipLanes(props: ClipLanesProps) {
  /** Each item by its key with its lane, so a block stays the same element as it's dragged and never loses the pointer. */
  const placed = createMemo(() => {
    const byKey = new Map<string, { item: LaneItem; lane: LaneId; row: number }>();
    // A second row only where two overlap, so one never hides the other.
    const lanes = clipLanes(laneItems(props.clip, props.video).filter(inFocus), 2).map((lane) => {
      lane.rows.forEach((row, index) => row.forEach((item) => byKey.set(item.key, { item, lane: lane.id, row: index })));
      return { id: lane.id, rows: lane.rows.length };
    });
    // An effect carried from its tab gets a lane to land in, even on a clip with none yet.
    if (carriedEffect() && !lanes.some((lane) => lane.id === "effects")) {
      const after = lanes.findIndex((lane) => ["audio", "killfeed"].includes(lane.id));
      lanes.splice(after < 0 ? lanes.length : after, 0, { id: "effects", rows: 1 });
    }
    return { byKey, lanes };
  });
  const laneIds = () => placed().lanes.map((lane) => lane.id);
  const rowsOf = (id: LaneId) => placed().lanes.find((lane) => lane.id === id)?.rows ?? 1;
  // In a fixed order: a block moved in the page loses the pointer it's being dragged by.
  const keysOf = (id: LaneId) => [...placed().byKey].flatMap(([key, entry]) => (entry.lane === id ? [key] : [])).sort();
  const [chosen, setChosen] = createSignal<string | null>(null);
  const [held, setHeld] = createSignal<string | null>(null);

  createEffect(
    on(carriedEffect, (carried) => {
      if (carried) setEffectDropAt(props.view.over(carried.event));
      else {
        setEffectDropAt(null);
        props.view.out();
      }
    }, { defer: true }),
  );
  /** Where a carried effect would land, as long as it lasts when added. */
  const ghost = createMemo(() => {
    const carried = carriedEffect();
    const at = effectDropAt();
    if (!carried || at === null) return null;
    const start = Math.min(props.clip.end - 0.05, at);
    return { kind: carried.kind, start, end: Math.min(props.clip.end, start + visualEffectInfo(carried.kind).seconds) };
  });

  // One address per picture, kept while the picture is.
  const thumbs = createMemo((previous: Map<string, { blob: Blob; url: string }> | undefined) => {
    const next = new Map<string, { blob: Blob; url: string }>();
    for (const image of props.clip.images ?? []) {
      const kept = previous?.get(image.id);
      next.set(image.id, kept?.blob === image.blob ? kept : { blob: image.blob, url: URL.createObjectURL(image.blob) });
    }
    for (const [id, entry] of previous ?? []) if (next.get(id) !== entry) URL.revokeObjectURL(entry.url);
    return next;
  });
  onCleanup(() => thumbs().forEach((entry) => URL.revokeObjectURL(entry.url)));

  const label = (item: LaneItem): string => {
    switch (item.kind) {
      case "hook":
        return item.text;
      case "tag":
        return tagWords(clipTagOf(props.clip.tag), props.clip.video ?? props.video).name || t("Channel tag");
      case "chat":
        return item.chat.text;
      case "text":
        return item.text.text.trim() || t("Text");
      case "picture":
        return item.image.on === "hook" ? t("Hook picture") : t("Picture");
      case "visual":
        return t(visualEffectInfo(item.effect.kind).label);
      case "sound":
        return "sound" in item.effect ? t(effectLabel(item.effect)) : item.effect.name;
      case "music":
        return item.music.name;
      case "kill":
        return `${item.kill.killer.name} → ${item.kill.victim.name}`;
    }
  };

  const icon = (item: LaneItem, tint: string): JSX.Element => {
    const glyph = cx("size-3 shrink-0", tint);
    switch (item.kind) {
      case "hook":
        return <FishingHook class={glyph} aria-hidden="true" />;
      case "tag":
        return <AtSign class={glyph} aria-hidden="true" />;
      case "chat":
        return <MessageSquare class={glyph} aria-hidden="true" />;
      case "text":
        return <Type class={glyph} aria-hidden="true" />;
      case "visual":
        return <Sparkles class={glyph} aria-hidden="true" />;
      case "sound":
        return <AudioLines class={glyph} aria-hidden="true" />;
      case "music":
        return <Music class={glyph} aria-hidden="true" />;
      case "kill":
        return <Crosshair class={glyph} aria-hidden="true" />;
      case "picture":
        return null;
    }
  };

  /** Takes the inspector to the thing's settings, as a click on it in the preview does. */
  const open = (item: LaneItem) => {
    setChosen(item.key);
    props.onSeek(Math.min(props.clip.end, Math.max(props.clip.start, item.start)));
    switch (item.kind) {
      case "hook":
        return showInspectorTab("hook");
      case "text":
        showInspectorTab("text");
        return setEditingText(item.text.id);
      case "picture":
        if (item.image.on === "hook") return showInspectorTab("hook");
        showInspectorTab(item.image.on === "free" ? "media" : "captions");
        return setEditingPicture(item.image.id);
      case "visual":
        showInspectorTab("effects");
        return openVisualEffect(item.effect.id);
      case "sound":
        return showInspectorTab(isVoiceover(item.effect) ? "voice" : "sound");
      case "music":
        return showInspectorTab("sound");
      case "tag":
      case "chat":
      case "kill":
        showInspectorTab("extras");
        return openExtension(item.kind === "tag" ? TAG_EXTENSION : item.kind === "chat" ? CHAT_EXTENSION : KILLFEED_EXTENSION);
    }
  };

  /** Moves a placed thing to broadcast second `at`, kept inside the trim so a drag never loses it. */
  const place = (item: LaneItem, at: number) => {
    if (!movable(item)) return;
    const next = round(Math.min(props.clip.end - 0.05, Math.max(props.clip.start, at)), 0.01);
    props.update((clip) => {
      if (item.kind === "chat") clip.chats = clip.chats?.map((chat) => (chat.id === item.chat.id ? { ...chat, at: next } : chat));
      else if (item.kind === "text") clip.texts = clip.texts?.map((text) => (text.id === item.text.id ? { ...text, at: next } : text));
      else if (item.kind === "visual") clip.visuals = clip.visuals?.map((effect) => (effect.id === item.effect.id ? { ...effect, at: next } : effect));
      else if (item.kind === "sound") clip.effects = clip.effects?.map((effect) => (effect.id === item.effect.id ? { ...effect, at: next } : effect));
      else if (item.kind === "music" && clip.music) {
        // Music runs on the post's clock, through cuts, so it's placed in post seconds.
        const at = toClipTime(clip, next);
        if (at) clip.music.at = at;
        else delete clip.music.at;
      } else if (item.kind === "kill") {
        const kill = clip.killfeed?.kills[item.index];
        if (kill) kill.at = next;
      } else if (item.kind === "picture") {
        const image = clip.images?.find((entry) => entry.id === item.image.id);
        if (image) image.at = next;
      }
    });
  };

  /** Sets how long it lasts and, for one placed at a moment, where it starts. */
  const resize = (item: LaneItem, seconds: number, at?: number) => {
    const lengths = lengthsOf(item);
    const next = round(Math.min(lengths.most, Math.max(lengths.least, seconds)), 0.01);
    props.update((clip) => {
      if (item.kind === "hook") clip.hook.seconds = round(next, 0.1);
      else if (item.kind === "visual") clip.visuals = clip.visuals?.map((effect) => (effect.id === item.effect.id ? { ...effect, seconds: next, ...(at !== undefined ? { at } : {}) } : effect));
      else if (item.kind === "text") clip.texts = clip.texts?.map((text) => (text.id === item.text.id ? { ...text, seconds: next, ...(at !== undefined ? { at } : {}) } : text));
      else if (freePicture(item)) {
        const image = clip.images?.find((entry) => entry.id === item.image.id);
        if (image) {
          image.seconds = next;
          if (at !== undefined) image.at = at;
        }
      }
    });
  };

  /** Moves its start to broadcast second `at`, its end staying put. */
  const resizeStart = (item: LaneItem, at: number) => {
    const end = atOf(item) + secondsOf(item);
    const lengths = lengthsOf(item);
    const next = round(Math.min(end - lengths.least, Math.max(props.clip.start, end - lengths.most, at)), 0.01);
    resize(item, end - next, next);
  };

  /**
   * Cuts a sound from one end to broadcast second `to`, the other end staying put, measured from how it was as the drag
   * began. Its start moves into the sound with it, so what's heard stays where it was.
   */
  const trim = (item: LaneItem, side: "start" | "end", to: number) => {
    props.update((clip) => {
      const length = clipLength(clip);
      const time = toClipTime(clip, to);
      if (item.kind === "music" && clip.music) {
        const { music } = item;
        const at = music.at ?? 0;
        const plays = musicSeconds(music, length);
        if (side === "end") {
          const next = round(Math.min(music.seconds - music.from, Math.max(SHORTEST_SOUND, time - at)), 0.01);
          if (next >= Math.min(music.seconds - music.from, length - at) - 0.01) delete clip.music.length;
          else clip.music.length = next;
          return;
        }
        const moved = round(Math.min(plays - SHORTEST_SOUND, Math.max(-music.from, -at, time - at)), 0.01);
        clip.music.from = round(music.from + moved, 0.01);
        if (at + moved > 0) clip.music.at = round(at + moved, 0.01);
        else delete clip.music.at;
        if (music.length !== undefined) clip.music.length = round(plays - moved, 0.01);
      } else if (item.kind === "sound") {
        const { effect } = item;
        const into = effect.from ?? 0;
        const start = toClipTime(clip, effect.at);
        const plays = effectPlays(effect);
        let next: { at: number; from?: number; length?: number };
        if (side === "end") next = { at: effect.at, from: effect.from, length: round(Math.min(effect.seconds - into, Math.max(SHORTEST_SOUND, time - start)), 0.01) };
        else {
          const moved = round(Math.min(plays - SHORTEST_SOUND, Math.max(-into, -start, time - start)), 0.01);
          next = { at: toBroadcast(clip, start + moved), from: round(into + moved, 0.01), length: round(plays - moved, 0.01) };
        }
        const { from: _from, length: _length, ...rest } = effect;
        const whole = (next.length ?? Infinity) >= effect.seconds - (next.from ?? 0) - 0.01;
        const trimmed = { ...rest, at: next.at, ...(next.from ? { from: next.from } : {}), ...(whole ? {} : { length: next.length }) };
        clip.effects = clip.effects?.map((entry) => (entry.id === effect.id ? trimmed : entry));
      }
    });
  };

  const remove = (item: LaneItem) => {
    if (!movable(item)) return;
    setChosen(null);
    props.update((clip) => {
      if (item.kind === "chat") {
        clip.chats = clip.chats?.filter((chat) => chat.id !== item.chat.id);
        if (!clip.chats?.length) delete clip.chats;
      } else if (item.kind === "text") {
        clip.texts = clip.texts?.filter((text) => text.id !== item.text.id);
        if (!clip.texts?.length) delete clip.texts;
      } else if (item.kind === "visual") {
        clip.visuals = clip.visuals?.filter((effect) => effect.id !== item.effect.id);
        if (!clip.visuals?.length) delete clip.visuals;
      } else if (item.kind === "sound") {
        clip.effects = clip.effects?.filter((effect) => effect.id !== item.effect.id);
        if (!clip.effects?.length) delete clip.effects;
      } else if (item.kind === "kill") {
        if (!clip.killfeed) return;
        clip.killfeed.kills = clip.killfeed.kills.filter((_, index) => index !== item.index);
        if (!clip.killfeed.kills.length) clip.killfeed.on = false;
      } else if (item.kind === "music") delete clip.music;
      else if (item.kind === "picture") clip.images = clip.images?.filter((entry) => entry.id !== item.image.id);
    });
  };

  const atOf = (item: LaneItem) => (item.kind === "chat" ? item.chat.at : item.kind === "text" ? item.text.at : item.kind === "visual" || item.kind === "sound" ? item.effect.at : freePicture(item) ? item.image.at : item.kind === "kill" ? item.kill.at : item.start);
  const secondsOf = (item: LaneItem) =>
    item.kind === "hook" ? props.clip.hook.seconds : item.kind === "text" ? item.text.seconds : item.kind === "visual" ? item.effect.seconds : freePicture(item) ? (item.image.seconds ?? FREE_PICTURE_SECONDS) : trimmable(item) ? item.end - item.start : 0;

  /** A drag moves the block, or stretches it from either end; a press without one opens it. */
  let dragged = false;
  const press = (item: LaneItem, how: "move" | "start" | "end") => (event: PointerEvent) => {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).closest("button")?.focus({ preventScroll: true });
    const x = event.clientX;
    const from = how === "end" ? atOf(item) + secondsOf(item) : atOf(item);
    dragged = false;
    if (how === "move" && !movable(item)) {
      event.stopPropagation();
      return;
    }
    props.view.follow(
      event,
      (next) => {
        if (!dragged && Math.abs(next.clientX - x) < DRAG_MOVE) return;
        dragged = true;
        setHeld(item.key);
        const moved = props.view.snap(from + (next.clientX - x) * props.view.perPixel(), next, [from]);
        if (how === "move") place(item, moved);
        else if (trimmable(item)) trim(item, how, moved);
        else if (how === "start") resizeStart(item, moved);
        else resize(item, moved - atOf(item));
      },
      () => setHeld(null),
    );
  };

  const keys = (item: LaneItem) => (event: KeyboardEvent) => {
    if ((event.key === "Delete" || event.key === "Backspace") && movable(item)) {
      event.preventDefault();
      event.stopPropagation();
      remove(item);
      return;
    }
    const step = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0);
    if (!step || !movable(item)) return;
    event.preventDefault();
    event.stopPropagation();
    place(item, atOf(item) + step);
  };

  const title = (item: LaneItem) =>
    [
      `${label(item)} · ${clock(Math.max(0, item.start - props.clip.start), true)}`,
      item.off ? t("Not in the clip: it's in a cut or outside the trim.") : movable(item) ? t("Drag to move it. Delete removes it.") : null,
      stretchable(item) && !item.off ? t("Drag an end to change how long it lasts.") : null,
    ]
      .filter(Boolean)
      .join("\n");

  const block = (key: string) => {
    const entry = () => placed().byKey.get(key);
    return <Show when={entry()}>{(shown) => blockOf(() => shown().item, shown().lane, () => shown().row)}</Show>;
  };

  /** A grip on one end of a block, shown on hover or while it's picked, that stretches it from there. */
  const edge = (item: () => LaneItem, side: "start" | "end") => (
    <span
      class={cx("absolute inset-y-0 z-[1] flex w-[min(10px,30%)] cursor-ew-resize items-center justify-center", side === "start" ? "left-0" : "right-0")}
      onPointerDown={(event) => {
        event.stopPropagation();
        press(item(), side)(event);
      }}
    >
      <span class={cx("h-2.5 w-0.5 rounded-full bg-foreground/70 transition-opacity", chosen() === item().key || held() === item().key ? "opacity-100" : "opacity-0 group-hover/block:opacity-100")} />
    </span>
  );

  /** One thing's block; its kind and lane never change, its times and words follow the clip. */
  const blockOf = (item: () => LaneItem, lane: LaneId, row: () => number) => {
    const pixels = () => (item().end - item().start) / props.view.perPixel();
    const thumb = () => {
      const now = item();
      return now.kind === "picture" ? thumbs().get(now.image.id)?.url : undefined;
    };
    // Music fades in and out over its block, as it does in the post.
    const fade = () => {
      const now = item();
      const length = now.end - now.start;
      if (now.kind !== "music" || length <= 0) return undefined;
      const rise = Math.min(50, ((now.music.fadeIn ?? 0) / length) * 100);
      const fall = Math.min(50, ((now.music.fadeOut ?? 0) / length) * 100);
      return `linear-gradient(to right, rgb(0 0 0 / 0.35), black ${rise}%, black ${100 - fall}%, rgb(0 0 0 / 0.35))`;
    };
    return (
      <button
        type="button"
        class={cx(
          "group/block absolute flex min-w-1.5 items-center gap-1 overflow-hidden rounded-[4px] px-1.5 text-left text-[11px] leading-none whitespace-nowrap text-foreground inset-ring-1 outline-none focus-ring",
          TINT[lane].block,
          movable(item()) ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          item().off && "opacity-45",
          (chosen() === item().key || held() === item().key) && "z-[2] inset-ring-2 inset-ring-foreground",
        )}
        style={{
          top: `${row() * (ROW + GAP)}px`,
          height: `${ROW}px`,
          left: `${props.view.at(item().start)}%`,
          width: `${props.view.at(item().end) - props.view.at(item().start)}%`,
          ...(thumb() ? { "background-image": `url("${thumb()}")`, "background-size": "auto 100%", "background-repeat": "repeat-x" } : {}),
          ...(fade() ? { "mask-image": fade() } : {}),
        }}
        title={title(item())}
        aria-label={label(item())}
        onPointerDown={(event) => press(item(), "move")(event)}
        onClick={() => {
          if (dragged) dragged = false;
          else open(item());
        }}
        onKeyDown={(event) => keys(item())(event)}
      >
        <Show when={!thumb() && pixels() >= ICON_WIDTH}>
          {icon(item(), TINT[lane].icon)}
          <Show when={pixels() >= NAME_WIDTH}>
            <span class="pointer-events-none min-w-0 truncate">{label(item())}</span>
          </Show>
        </Show>
        <Show when={startStretchable(item()) && !item().off}>{edge(item, "start")}</Show>
        <Show when={stretchable(item()) && !item().off}>{edge(item, "end")}</Show>
      </button>
    );
  };

  return (
    <Show when={laneIds().length}>
      <div class="mt-1 flex cursor-pointer flex-col gap-0.5" onPointerDown={(event) => props.view.seek(event)}>
        <For each={laneIds()}>
          {(id) => (
            <div class="relative" style={{ height: `${rowsOf(id) * (ROW + GAP) - GAP}px` }}>
              <For each={Array.from({ length: rowsOf(id) }, (_, row) => row)}>
                {(row) => <div class="absolute inset-x-0 rounded-[4px] bg-(--plane-layer-1)/60" style={{ top: `${row * (ROW + GAP)}px`, height: `${ROW}px` }} />}
              </For>
              <For each={keysOf(id)}>{block}</For>
              <Show when={id === "effects" && ghost()}>
                {(shown) => (
                  <span
                    class={cx("pointer-events-none absolute z-[3] flex items-center gap-1 overflow-hidden rounded-[4px] border border-dashed border-amber-500 px-1.5 text-[11px] leading-none whitespace-nowrap text-foreground", TINT.effects.block)}
                    style={{ top: "0px", height: `${ROW}px`, left: `${props.view.at(shown().start)}%`, width: `${props.view.at(shown().end) - props.view.at(shown().start)}%` }}
                  >
                    <Sparkles class={cx("size-3 shrink-0", TINT.effects.icon)} aria-hidden="true" />
                    <span class="min-w-0 truncate">{t(visualEffectInfo(shown().kind).label)}</span>
                  </span>
                )}
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}
