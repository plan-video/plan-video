/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ArrowLeftToLine from "lucide-solid/icons/arrow-left-to-line";
import ArrowRightToLine from "lucide-solid/icons/arrow-right-to-line";
import Scissors from "lucide-solid/icons/scissors";
import UndoIcon from "lucide-solid/icons/undo-2";
import { For, Index, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";

import { Button } from "@/components/ui/button";
import { LEAST_CLIP_SECONDS, clock, readClock } from "@/lib/clip-studio";
import { t } from "@/lib/i18n";

import type { Cut } from "@/lib/clip-cuts";
import type { ClipStrip } from "./clip-media";

type Edge = "start" | "end";

/** How loud the range is: `values[i]` is the loudest sample of the `1 / perSecond` s from broadcast second `from + i / perSecond`. */
export type ClipPeaks = { values: Float32Array; from: number; perSecond: number };

/** What rows drawn under the frames need, to line up with them and work like them. */
export type TrimView = {
  /** A broadcast second's place, as a percentage of the bar's width. */
  at(seconds: number): number;
  /** Broadcast seconds a pixel spans at the present zoom. */
  perPixel(): number;
  /** Snaps to the playhead, an edit or a word within reach, showing a guide; `except` are the dragged thing's own. Alt places freely. */
  snap(seconds: number, event: PointerEvent, except?: number[]): number;
  /** Follows the pointer from a press until it's let go. */
  follow(event: PointerEvent, move: (next: PointerEvent) => void, up?: (last: PointerEvent) => void): void;
  /** A press on empty space: moves the playhead, as on the ruler. */
  seek(event: PointerEvent): void;
  /** The broadcast second inside the clip a pointer carrying something from outside is over, snapped; null off the bar. */
  over(event: PointerEvent): number | null;
  /** Lets go of the guide `over` showed. */
  out(): void;
};

/** What the toolbar can do to the bar. */
export type TrimBarApi = {
  zoomBy(factor: number): void;
  fit(): void;
  zoom(): number;
  maxZoom(): number;
};

type TrimBarProps = {
  /** Broadcast seconds that can be shown. */
  range: { start: number; end: number };
  start: number;
  end: number;
  /** The broadcast second under the playhead. */
  at: number;
  /** Frames spread evenly across `range`. */
  frames: ClipStrip | undefined;
  /** Frames at broadcast seconds, for when the bar is zoomed in past `frames`. */
  framesAt?(times: number[]): Promise<ClipStrip>;
  peaks: ClipPeaks | null | undefined;
  /** Words said inside the clip, in broadcast seconds. */
  words: { start: number; end: number; text: string }[];
  /** Broadcast stretches cut out, inside the clip. */
  cuts: Cut[];
  /** Broadcast seconds split at, to pick the parts between. */
  splits: number[];
  /** A stretch picked on the frames, to cut or restore. */
  selection: Cut | null;
  onTrim(start: number, end: number): void;
  /** Broadcast seconds. */
  onSeek(at: number): void;
  /** A click on the frames, without a drag. */
  onClickAt(at: number): void;
  onSelect(selection: Cut | null): void;
  onCut(): void;
  /** Brings back the cuts touching the selection. */
  onRestore(cuts: Cut[]): void;
  /** Moves a cut's edges; false when that's refused. */
  onMoveCut(cut: Cut, next: Cut): boolean;
  api?(api: TrimBarApi): void;
  /** A row over the frames, on the bar's clock. */
  above?(view: TrimView): JSX.Element;
  /** Rows under the frames, on the bar's clock. */
  lanes?(view: TrimView): JSX.Element;
  /** Drawn along the frames' bottom edge; never takes a press. */
  marks?(view: TrimView): JSX.Element;
  /** Drawn on the ruler; never takes a press. */
  ruler?(view: TrimView): JSX.Element;
};

/** The step for arrow keys and nudges: a frame at 30 fps. */
export const FRAME = 1 / 30;
const HANDLE = 14;
/** Ruler steps in seconds; the first that leaves this many pixels between labels wins. */
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const LABEL_GAP = 76;
/** Pixels a press moves before it picks a stretch instead of moving the playhead. */
const PICK_MOVE = 4;
const LEAST_PICK = 0.1;
/** A cut narrower than this in pixels has no restore button of its own: drag across it instead. */
const RESTORE_WIDTH = 28;
/** Pixels within which an edge snaps to the playhead, a cut, a split or a word. Alt places freely. */
const SNAP = 7;
/** Pixels under the bar that still count as over it for a drop. */
const DROP_BELOW = 24;
/** The narrowest stretch the bar zooms in to show, in seconds. */
const LEAST_VIEW = 2;
const FRAMES_HEIGHT = 60;
const WORDS_HEIGHT = 22;
const WAVE_HEIGHT = 30;
/** A pause this long, in seconds, starts a new line of words. */
const LINE_PAUSE = 0.6;
const LINE_WORDS = 12;
const STRIPES = "repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 6px)";

export function TrimBar(props: TrimBarProps) {
  let track!: HTMLDivElement;
  let canvas!: HTMLCanvasElement;
  let wave!: HTMLCanvasElement;
  let said!: HTMLCanvasElement;
  const [width, setWidth] = createSignal(0);
  const [dragging, setDragging] = createSignal<Edge | null>(null);
  const [hover, setHover] = createSignal<number | null>(null);
  /** A snapped edge's broadcast second, shown as a line while it holds. */
  const [guide, setGuide] = createSignal<number | null>(null);
  const [zoom, setZoom] = createSignal(1);
  const [viewStart, setViewStart] = createSignal(props.range.start);

  const full = () => Math.max(1, props.range.end - props.range.start);
  const maxZoom = () => Math.max(1, full() / LEAST_VIEW);
  const span = () => full() / zoom();
  const clampFrom = (from: number) => Math.min(props.range.end - span(), Math.max(props.range.start, from));
  const from = () => clampFrom(viewStart());
  const at = (seconds: number) => ((seconds - from()) / span()) * 100;
  const wide = (seconds: number) => (seconds / span()) * width();
  const inClip = (seconds: number) => Math.min(props.end, Math.max(props.start, seconds));
  const inView = (seconds: number) => seconds >= from() && seconds <= from() + span();

  const secondsAt = (clientX: number) => {
    const box = track.getBoundingClientRect();
    return from() + Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span();
  };
  // Over the trim handles at the clip's ends, so it moves with every moment of the clip.
  const playhead = () => `${at(props.at)}%`;

  const zoomTo = (next: number, anchor: number) => {
    const ratio = (anchor - from()) / span();
    setZoom(Math.min(maxZoom(), Math.max(1, next)));
    setViewStart(clampFrom(anchor - ratio * span()));
  };
  const zoomBy = (factor: number) => zoomTo(zoom() * factor, inView(props.at) ? props.at : from() + span() / 2);
  onMount(() => props.api?.({ zoomBy, fit: () => setZoom(1), zoom, maxZoom }));

  createEffect(
    on(
      () => `${props.range.start}:${props.range.end}`,
      () => {
        setZoom(1);
        setViewStart(props.range.start);
      },
    ),
  );
  // The view pages along with the playhead, as it plays or jumps.
  createEffect(
    on(
      () => props.at,
      (now) => {
        if (zoom() > 1 && !dragging() && !inView(now)) setViewStart(clampFrom(now - span() * 0.1));
      },
      { defer: true },
    ),
  );

  const ruler = createMemo(() => {
    const perSecond = width() / span();
    if (!perSecond) return { major: [], minor: [], tenths: false };
    const step = STEPS.find((seconds) => seconds * perSecond >= LABEL_GAP) ?? STEPS[STEPS.length - 1];
    const minorStep = step % 5 === 0 ? step / 5 : step / 2;
    const major: number[] = [];
    const minor: number[] = [];
    for (let s = Math.ceil(from() / minorStep) * minorStep; s <= from() + span(); s += minorStep) {
      const rounded = Math.round(s * 1000) / 1000;
      if (Math.abs(rounded / step - Math.round(rounded / step)) < 1e-6) major.push(rounded);
      else minor.push(rounded);
    }
    return { major, minor, tenths: step < 1 };
  });

  /** Fills a canvas to its box at the screen's sharpness; null before it has a size. */
  const fresh = (target: HTMLCanvasElement, h: number) => {
    const ctx = target.getContext("2d");
    // The bar's measured width, not the canvas's: reading that would lay the page out again every frame.
    const w = width();
    if (!ctx || !w) return null;
    const ratio = window.devicePixelRatio || 1;
    // Setting a size, even the same one, throws the canvas's memory away.
    if (target.width !== Math.round(w * ratio)) target.width = Math.round(w * ratio);
    if (target.height !== Math.round(h * ratio)) target.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h, ratio };
  };

  /** Frames decoded for the zoomed view: `level` doubles the strip's count that many times. */
  const [zoomed, setZoomed] = createSignal<{ level: number; first: number; frames: ClipStrip } | null>(null);
  const tileWidth = () => {
    const first = props.frames?.find((frame) => frame);
    return first ? (FRAMES_HEIGHT * first.width) / first.height : 0;
  };
  /** How many times the strip's frames must double for one per tile. */
  const level = () => {
    const count = props.frames?.length;
    if (!count || !tileWidth() || !width()) return 0;
    return Math.min(6, Math.max(0, Math.ceil(Math.log2(((width() / tileWidth()) * zoom()) / count))));
  };
  const gridTime = (count: number, index: number) => Math.round((props.range.start + (full() * (index + 0.5)) / count) * 1000) / 1000;

  createEffect(
    on([level, from, span], ([n]) => {
      const count = (props.frames?.length ?? 0) * 2 ** n;
      if (!n || !props.framesAt || !count) return;
      const first = Math.max(0, Math.floor(((from() - props.range.start) / full()) * count));
      const last = Math.min(count - 1, Math.ceil(((from() + span() - props.range.start) / full()) * count));
      const timer = setTimeout(() => {
        const times = Array.from({ length: last - first + 1 }, (_, i) => gridTime(count, first + i));
        void props.framesAt!(times).then(
          (frames) => level() === n && setZoomed({ level: n, first, frames }),
          () => {},
        );
      }, 120);
      onCleanup(() => clearTimeout(timer));
    }),
  );

  const drawFrames = () => {
    const box = fresh(canvas, FRAMES_HEIGHT);
    const frames = props.frames;
    const across = tileWidth();
    if (!box || !frames || !across) return;
    const near = zoomed();
    const n = level();
    const [start, length, first, shown] = [props.range.start, full(), from(), span()];
    for (let x = 0; x < box.w; x += across) {
      // Each tile shows the moment under its middle, from the finest frames there are.
      const ratio = (first + ((x + across / 2) / box.w) * shown - start) / length;
      let frame = frames[Math.min(frames.length - 1, Math.max(0, Math.floor(ratio * frames.length)))];
      if (near && near.level === n) frame = near.frames[Math.floor(ratio * frames.length * 2 ** n) - near.first] ?? frame;
      if (!frame) continue;
      try {
        box.ctx.drawImage(frame, Math.round(x), 0, Math.ceil(across), box.h);
      } catch {
        // A frame closed when its clip left the cache.
      }
    }
  };

  /** The loudest of the range kept as full height, so a quiet stream still shows its shape. */
  const loudest = createMemo(() => {
    const values = props.peaks?.values;
    if (!values?.length) return 0;
    const sorted = Float32Array.from(values).sort();
    return sorted[Math.floor(sorted.length * 0.995)] || sorted[sorted.length - 1] || 0;
  });

  const drawWave = () => {
    const box = fresh(wave, WAVE_HEIGHT);
    const peaks = props.peaks;
    if (!box) return;
    const { ctx, w, h, ratio } = box;
    const style = getComputedStyle(wave);
    const [first, shown, top] = [from(), span(), loudest()];
    if (peaks && top > 0) {
      const { values, perSecond } = peaks;
      ctx.fillStyle = style.color;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      const step = 1 / ratio;
      for (let x = 0; x < w; x += step) {
        const a = Math.floor((first + (x / w) * shown - peaks.from) * perSecond);
        const b = Math.max(a + 1, Math.floor((first + ((x + step) / w) * shown - peaks.from) * perSecond));
        let value = 0;
        for (let i = Math.max(0, a); i < Math.min(values.length, b); i++) value = Math.max(value, values[i]!);
        const height = Math.max(step, Math.min(1, value / top) ** 0.7 * (h - 4));
        ctx.rect(x, (h - height) / 2, step, height);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  };

  /** What was said, a line to each stretch of talk; zoomed in far enough, each word at its moment so cuts can land between them. */
  const drawWords = () => {
    const box = fresh(said, WORDS_HEIGHT);
    if (!box) return;
    const { ctx, w, h } = box;
    const style = getComputedStyle(said);
    const [first, shown] = [from(), span()];
    const x = (seconds: number) => ((seconds - first) / shown) * w;
    ctx.font = `500 11px ${style.fontFamily}`;
    ctx.textBaseline = "middle";
    for (const line of lines()) {
      const left = x(line.start);
      const right = x(line.end);
      if (right < 0 || left > w || right - left < 6) continue;
      ctx.fillStyle = style.color;
      ctx.save();
      ctx.beginPath();
      // A gap at each line's end keeps two lines from reading as one.
      ctx.rect(left + 1, 0, right - left - 8, h);
      ctx.clip();
      const words = line.words;
      if (words.every((word) => ctx.measureText(word.text).width + 4 <= x(word.start + word.room) - x(word.start))) {
        for (const word of words) ctx.fillText(word.text, x(word.start) + 3, h / 2 + 0.5);
      } else {
        const room = right - left - 14;
        let text = words.map((word) => word.text).join(" ");
        if (ctx.measureText(text).width > room) {
          while (text.length > 1 && ctx.measureText(`${text}…`).width > room) text = text.slice(0, -1);
          text = text.length > 1 ? `${text.trimEnd()}…` : "";
        }
        ctx.fillText(text, left + 5, h / 2 + 0.5);
      }
      ctx.restore();
    }
  };
  /** Each word and the seconds its label may take: itself and the quiet after it, up to the next word. */
  const labels = createMemo(() => {
    const words = [...props.words].filter((word) => word.text.trim()).sort((a, b) => a.start - b.start);
    return words.map((word, i) => {
      let j = i + 1;
      while (j < words.length && words[j]!.start < word.end) j++;
      const next = words[j]?.start ?? Infinity;
      return { start: word.start, end: word.end, room: Math.max(word.end, Math.min(next, word.end + 0.6)) - word.start, text: word.text.trim() };
    });
  });
  /** The words in stretches of talk: a pause, the end of a sentence or a long run starts the next. */
  const lines = createMemo(() => {
    const out: { start: number; end: number; words: ReturnType<typeof labels> }[] = [];
    for (const word of labels()) {
      const last = out[out.length - 1];
      const previous = last?.words[last.words.length - 1];
      if (last && previous && word.start - previous.end < LINE_PAUSE && !/[.?!]$/.test(previous.text) && last.words.length < LINE_WORDS) {
        last.words.push(word);
        last.end = Math.max(last.end, word.end);
      } else out.push({ start: word.start, end: word.end, words: [word] });
    }
    return out;
  });

  // Drawn once a frame at most, however many wheel or pointer events arrive in it.
  const once = (paint: () => void) => {
    let frame = 0;
    onCleanup(() => cancelAnimationFrame(frame));
    return () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    };
  };
  const paintFrames = once(drawFrames);
  const paintWave = once(drawWave);
  const paintWords = once(drawWords);
  createEffect(() => {
    void props.frames;
    void zoomed();
    void level();
    void from();
    void span();
    void width();
    paintFrames();
  });
  createEffect(() => {
    void props.peaks;
    void loudest();
    void from();
    void span();
    void width();
    paintWave();
  });
  createEffect(() => {
    void lines();
    void from();
    void span();
    void width();
    if (lines().length) paintWords();
  });

  onMount(() => {
    const observer = new ResizeObserver(() => setWidth(track.clientWidth));
    observer.observe(track);
    onCleanup(() => observer.disconnect());
    // ⌘ or Ctrl with the wheel (a trackpad pinch) zooms; the wheel alone scrolls a zoomed bar.
    const onWheel = (event: WheelEvent) => {
      const scale = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomTo(zoom() * Math.exp(-event.deltaY * scale * 0.01), secondsAt(event.clientX));
        return;
      }
      if (zoom() <= 1) return;
      const delta = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * scale;
      if (!delta) return;
      event.preventDefault();
      setViewStart(clampFrom(from() + (delta / Math.max(1, width())) * span()));
    };
    track.addEventListener("wheel", onWheel, { passive: false });
    onCleanup(() => track.removeEventListener("wheel", onWheel));
  });

  /** The nearest edit, word edge or the playhead within reach of `seconds`, else `seconds`; `except` are the edge's own. */
  const snap = (seconds: number, event: PointerEvent, except: number[] = [], playheadToo = true) => {
    if (event.altKey || !width()) {
      setGuide(null);
      return seconds;
    }
    let reach = (SNAP / width()) * span();
    let best: number | null = null;
    const consider = (target: number) => {
      const gap = Math.abs(target - seconds);
      if (gap <= reach && !except.some((own) => Math.abs(own - target) < 1e-6)) {
        reach = gap;
        best = target;
      }
    };
    [props.start, props.end, ...props.splits, ...props.cuts.flat()].forEach(consider);
    if (playheadToo) consider(props.at);
    for (const word of props.words) {
      consider(word.start);
      consider(word.end);
    }
    setGuide(best);
    return best ?? seconds;
  };

  /** Moving an edge shows its frame, so a cut can be placed by eye. */
  const trimTo = (edge: Edge, seconds: number) => {
    if (edge === "start") props.onTrim(Math.min(seconds, props.end - LEAST_CLIP_SECONDS), props.end);
    else props.onTrim(props.start, Math.max(seconds, props.start + LEAST_CLIP_SECONDS));
    props.onSeek(edge === "start" ? props.start : props.end);
  };

  /** Follows the pointer from a press until it's let go. */
  const follow = (event: PointerEvent, move: (next: PointerEvent) => void, up?: (last: PointerEvent) => void) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    setHover(null);
    const done = (last: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", done);
      target.removeEventListener("pointercancel", done);
      setGuide(null);
      up?.(last);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", done);
    target.addEventListener("pointercancel", done);
  };

  const drag = (what: Edge | "seek") => (event: PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.currentTarget as HTMLElement;
    if (what !== "seek") {
      target.focus({ preventScroll: true });
      setDragging(what);
    }
    const own = what === "start" ? props.start : props.end;
    const move = (next: PointerEvent) => {
      if (what === "seek") props.onSeek(inClip(snap(secondsAt(next.clientX), next, [], false)));
      else trimTo(what, snap(secondsAt(next.clientX), next, [own], false));
    };
    follow(event, move, () => setDragging(null));
    move(event);
  };

  /** A click moves the playhead; a drag picks a stretch to cut. */
  const pick = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const x = event.clientX;
    const anchor = inClip(snap(secondsAt(x), event));
    let moved = false;
    follow(
      event,
      (next) => {
        if (!moved && Math.abs(next.clientX - x) < PICK_MOVE) return;
        moved = true;
        const to = inClip(snap(secondsAt(next.clientX), next));
        props.onSelect([Math.min(anchor, to), Math.max(anchor, to)]);
      },
      (last) => {
        // Cancelled: the finger went on to scroll the page.
        if (last.type === "pointercancel") return;
        if (!moved) props.onClickAt(inClip(secondsAt(last.clientX)));
        else if (props.selection && props.selection[1] - props.selection[0] < LEAST_PICK) props.onSelect(null);
      },
    );
  };

  const pickEdge = (edge: 0 | 1) => (event: PointerEvent) => {
    if (event.button !== 0 || !props.selection) return;
    const own = props.selection[edge];
    const other = props.selection[edge === 0 ? 1 : 0];
    follow(event, (next) => {
      const moved = inClip(snap(secondsAt(next.clientX), next, [own]));
      props.onSelect([Math.min(moved, other), Math.max(moved, other)]);
    });
  };

  /** Drags one edge of a cut; dragged onto its other edge, the cut is gone. */
  const moveCut = (cut: Cut, edge: 0 | 1) => (event: PointerEvent) => {
    if (event.button !== 0) return;
    let shown = cut;
    follow(event, (next) => {
      const moved = inClip(snap(secondsAt(next.clientX), next, [shown[edge]]));
      const wanted: Cut = edge === 0 ? [moved, shown[1]] : [shown[0], moved];
      const sorted: Cut = [Math.min(...wanted), Math.max(...wanted)];
      if (props.onMoveCut(shown, sorted)) shown = sorted;
    });
  };

  const scrollTo = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const bar = event.currentTarget as HTMLElement;
    const move = (next: PointerEvent) => {
      const box = bar.getBoundingClientRect();
      setViewStart(clampFrom(props.range.start + ((next.clientX - box.left) / box.width) * full() - span() / 2));
    };
    follow(event, move);
    move(event);
  };

  const nudge = (edge: Edge) => (event: KeyboardEvent) => {
    const step = (event.shiftKey ? 1 : FRAME) * (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0);
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    trimTo(edge, (edge === "start" ? props.start : props.end) + step);
  };

  /** Pixel centre for a time bubble, kept inside the bar. */
  const bubble = (x: number, room = 36) => Math.min(width() - room, Math.max(room, x));
  const bubbleAt = (edge: Edge) => bubble((at(edge === "start" ? props.start : props.end) / 100) * width() + (edge === "start" ? HANDLE / 2 : -HANDLE / 2), 64);
  const kept = () => props.cuts.reduce((left, [from, to]) => left - Math.max(0, Math.min(to, props.end) - Math.max(from, props.start)), props.end - props.start);

  const touched = () => {
    const picked = props.selection;
    return picked ? props.cuts.filter(([from, to]) => from < picked[1] && to > picked[0]) : [];
  };
  /** The middle of the picked part that's on screen, for its buttons. */
  const pillAt = (picked: Cut) => (Math.max(picked[0], from()) + Math.min(picked[1], from() + span())) / 2;

  const handle = (edge: Edge) => (
    <span
      role="slider"
      tabIndex={0}
      aria-label={edge === "start" ? t("Clip start") : t("Clip end")}
      aria-valuemin={Math.round(props.range.start * 10) / 10}
      aria-valuemax={Math.round(props.range.end * 10) / 10}
      aria-valuenow={Math.round((edge === "start" ? props.start : props.end) * 10) / 10}
      aria-valuetext={clock(edge === "start" ? props.start : props.end, true)}
      class="group absolute inset-y-0 z-10 grid cursor-ew-resize touch-none place-items-center bg-primary outline-none focus-ring"
      classList={{ "rounded-l-lg": edge === "start", "rounded-r-lg": edge === "end" }}
      style={{ left: edge === "start" ? `${at(props.start)}%` : `calc(${at(props.end)}% - ${HANDLE}px)`, width: `${HANDLE}px` }}
      onPointerDown={drag(edge)}
      onKeyDown={nudge(edge)}
    >
      <span class="h-5 w-0.5 rounded-full bg-primary-foreground/70 group-hover:bg-primary-foreground" />
    </span>
  );

  const cutEdge = (cut: () => Cut, edge: 0 | 1) => (
    <span
      class="group/edge absolute inset-y-0 z-[5] flex w-3 -translate-x-1/2 cursor-ew-resize justify-center"
      style={{ left: `${at(cut()[edge])}%` }}
      title={t("Drag to change the cut")}
      onPointerDown={(event) => moveCut(cut(), edge)(event)}
    >
      <span class="w-0.5 bg-foreground/0 group-hover/edge:bg-foreground/70" />
    </span>
  );

  const over = (event: PointerEvent) => {
    const box = track.getBoundingClientRect();
    // A little below the lanes too, so a drop just under them still lands.
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom + DROP_BELOW) {
      setGuide(null);
      return null;
    }
    return inClip(snap(secondsAt(event.clientX), event));
  };

  const view: TrimView = { at, perPixel: () => span() / Math.max(1, width()), snap: (seconds, event, except) => snap(seconds, event, except), follow, seek: drag("seek"), over, out: () => setGuide(null) };

  return (
    <div class="flex flex-col gap-1.5">
      <div
        ref={track}
        class="relative touch-pan-y overflow-x-clip text-foreground select-none"
        onPointerMove={(event) => event.buttons === 0 && setHover(secondsAt(event.clientX))}
        onPointerLeave={() => setHover(null)}
      >
        <div class="relative h-5 cursor-pointer text-[11px] tabular-nums text-muted-foreground" aria-hidden="true" onPointerDown={drag("seek")}>
          <For each={ruler().minor}>{(s) => <span class="absolute bottom-0 h-1 w-px bg-(--plane-border-strong)" style={{ left: `${at(s)}%` }} />}</For>
          <For each={ruler().major}>
            {(s) => (
              <>
                <span class="absolute bottom-0 h-2 w-px bg-muted-foreground/60" style={{ left: `${at(s)}%` }} />
                <Show when={(at(s) / 100) * width() < width() - 44}>
                  <span class="absolute top-0 pl-1 leading-none" style={{ left: `${at(s)}%` }}>
                    {clock(s, ruler().tenths)}
                  </span>
                </Show>
              </>
            )}
          </For>
          {props.ruler?.(view)}
        </div>
        {props.above?.(view)}
        <div class="relative mt-1 cursor-pointer" style={{ height: `${FRAMES_HEIGHT + (lines().length ? WORDS_HEIGHT : 0) + WAVE_HEIGHT}px` }} onPointerDown={pick}>
          <div class="pointer-events-none absolute inset-0 overflow-hidden rounded-lg bg-(--plane-layer-1)">
            <canvas ref={canvas} class="absolute inset-x-0 top-0 w-full" style={{ height: `${FRAMES_HEIGHT}px` }} aria-hidden="true" />
            <canvas
              ref={said}
              class="absolute inset-x-0 w-full bg-(--plane-surface-1) text-muted-foreground"
              classList={{ hidden: !lines().length }}
              style={{ top: `${FRAMES_HEIGHT}px`, height: `${WORDS_HEIGHT}px` }}
              aria-hidden="true"
            />
            <canvas
              ref={wave}
              class="absolute inset-x-0 bottom-0 w-full bg-(--plane-surface-2) text-muted-foreground"
              style={{ height: `${WAVE_HEIGHT}px` }}
              aria-hidden="true"
            />
            <Index each={props.cuts}>
              {(cut) => (
                <div
                  class="absolute inset-y-0 border-x border-foreground/25 bg-(--plane-surface-1)/80 text-foreground/20"
                  style={{ left: `${at(cut()[0])}%`, width: `${at(cut()[1]) - at(cut()[0])}%`, "background-image": STRIPES }}
                />
              )}
            </Index>
            {/* Each dim runs a radius under its handle so no frame shows past the window's round corners. */}
            <div class="absolute inset-y-0 left-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${at(props.start)}% + ${HANDLE}px))` }} />
            <div class="absolute inset-y-0 right-0 bg-(--plane-surface-1)/80" style={{ width: `max(0px, calc(${100 - at(props.end)}% + ${HANDLE}px))` }} />
            {props.marks?.(view)}
            <Show when={!props.frames}>
              <span class="absolute inset-x-0 top-0 grid place-items-center text-xs text-muted-foreground" style={{ height: `${FRAMES_HEIGHT}px` }}>{t("Loading…")}</span>
            </Show>
          </div>
          <div class="pointer-events-none absolute inset-0 rounded-lg border border-(--plane-border-subtle)" />
          <div
            class="pointer-events-none absolute inset-y-0 rounded-lg border-2 border-primary"
            style={{ left: `${at(props.start)}%`, width: `${at(props.end) - at(props.start)}%` }}
          />
          <For each={props.splits}>
            {(split) => (
              <span
                class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
                style={{ left: `${at(split)}%` }}
              />
            )}
          </For>
          <Show when={!props.selection}>
            {/* By place, not by cut: a dragged edge must stay the same element or it loses the pointer. */}
            <Index each={props.cuts}>
              {(cut) => (
                <>
                  <Show when={cut()[0] > props.start + 0.01}>{cutEdge(cut, 0)}</Show>
                  <Show when={cut()[1] < props.end - 0.01}>{cutEdge(cut, 1)}</Show>
                  <Show when={wide(cut()[1] - cut()[0]) >= RESTORE_WIDTH}>
                    <button
                      type="button"
                      title={t("Restore this part")}
                      aria-label={t("Restore this part")}
                      class="absolute top-1/2 z-[6] grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-(--plane-surface-1) text-muted-foreground shadow-sm ring-1 ring-(--plane-border-subtle) outline-none hover:text-foreground focus-ring"
                      style={{ left: `${at((cut()[0] + cut()[1]) / 2)}%` }}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => props.onRestore([cut()])}
                    >
                      <UndoIcon class="size-3.5" aria-hidden="true" />
                    </button>
                  </Show>
                </>
              )}
            </Index>
          </Show>
          <Show when={props.selection}>
            {(picked) => (
              <>
                <div
                  class="absolute inset-y-0 rounded-md border-2 border-foreground bg-foreground/15"
                  style={{ left: `${at(picked()[0])}%`, width: `${at(picked()[1]) - at(picked()[0])}%` }}
                >
                  <span class="absolute inset-y-0 -left-2 w-4 cursor-ew-resize" onPointerDown={pickEdge(0)} />
                  <span class="absolute inset-y-0 -right-2 w-4 cursor-ew-resize" onPointerDown={pickEdge(1)} />
                </div>
                <span
                  class="absolute top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1"
                  style={{ left: `${at(pillAt(picked()))}%` }}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <Button class="gap-1 pl-1.5 shadow-md" title={t("Cut (X)")} onClick={() => props.onCut()}>
                    <Scissors class="size-3.5" aria-hidden="true" />
                    {t("Cut {seconds} s", { seconds: (picked()[1] - picked()[0]).toFixed(1) })}
                  </Button>
                  <Show when={touched().length}>
                    <Button variant="secondary" class="gap-1 pl-1.5 shadow-md" onClick={() => props.onRestore(touched())}>
                      <UndoIcon class="size-3.5" aria-hidden="true" />
                      {t("Restore")}
                    </Button>
                  </Show>
                </span>
              </>
            )}
          </Show>
          {handle("start")}
          {handle("end")}
        </div>
        {props.lanes?.(view)}
        <Show when={guide()}>
          {(snapped) => <span class="pointer-events-none absolute top-5 bottom-0 z-30 w-px -translate-x-1/2 bg-primary" style={{ left: `${at(snapped())}%` }} />}
        </Show>
        <Show when={hover() !== null && !dragging()}>
          <span class="pointer-events-none absolute top-6 bottom-0 w-px -translate-x-1/2 bg-foreground/30" style={{ left: `${at(hover()!)}%` }} />
        </Show>
        {/* Under the trim handles (z-10), which the playhead crosses at the clip's ends: there the ruler grabs it. */}
        <span class="absolute top-1 bottom-0 z-[8] w-3 -translate-x-1/2 cursor-ew-resize" style={{ left: playhead() }} aria-hidden="true" onPointerDown={drag("seek")} />
        <div class="pointer-events-none absolute top-1 bottom-0 z-20 flex -translate-x-1/2 flex-col items-center" style={{ left: playhead() }}>
          <span class="h-3 w-2.5 shrink-0 rounded-t-[2px] bg-foreground [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
          <span class="-mt-0.5 w-0.5 flex-1 bg-foreground" />
        </div>
        <Show when={dragging() ?? (hover() !== null ? "hover" : null)}>
          {(what) => (
            <span
              class="pointer-events-none absolute top-0 z-30 -translate-x-1/2 rounded px-1.5 py-0.5 text-[11px] leading-none font-medium whitespace-nowrap tabular-nums"
              classList={{ "bg-primary text-primary-foreground": what() !== "hover", "bg-foreground text-background": what() === "hover" }}
              style={{ left: `${what() === "hover" ? bubble((at(hover()!) / 100) * width()) : bubbleAt(what() as Edge)}px` }}
            >
              {clock(what() === "start" ? props.start : what() === "end" ? props.end : hover()!, true)}
              <Show when={what() !== "hover"}>
                <span class="opacity-70"> · {t("{seconds} s", { seconds: kept().toFixed(1) })}</span>
              </Show>
            </span>
          )}
        </Show>
      </div>
      <Show when={zoom() > 1}>
        <div class="relative h-1.5 cursor-pointer rounded-full bg-(--plane-layer-1)" aria-hidden="true" onPointerDown={scrollTo}>
          <span
            class="absolute inset-y-0 rounded-full bg-muted-foreground/40 hover:bg-muted-foreground/60"
            style={{ left: `${((from() - props.range.start) / full()) * 100}%`, width: `${100 / zoom()}%` }}
          />
        </div>
      </Show>
    </div>
  );
}

type EdgeFieldProps = {
  edge: Edge;
  /** Broadcast seconds. */
  value: number;
  /** Shows tenths of a second; on unless the times are whole seconds. */
  tenths?: boolean;
  onChange(seconds: number): void;
  onPlayhead(): void;
};

/** Fits the time: digits are tabular, `:` and `.` are narrow. */
const fieldWidth = (time: string) => {
  const digits = time.replace(/\D/g, "").length;
  return `calc(${digits}ch + ${(time.length - digits) * 0.3}em + 0.5rem)`;
};

/** A clip edge's time to read or type, with a button that moves it to the playhead. */
export function EdgeField(props: EdgeFieldProps) {
  let input!: HTMLInputElement;
  const shown = () => clock(props.value, props.tenths ?? true);
  const label = () => (props.edge === "start" ? t("Start") : t("End"));
  const toPlayhead = () => (props.edge === "start" ? t("Start at the playhead ([)") : t("End at the playhead (])"));
  const commit = () => {
    const seconds = readClock(input.value);
    if (seconds !== null && seconds !== props.value) props.onChange(seconds);
    input.value = shown();
  };

  return (
    <div class="flex h-7 items-center rounded-md pr-0.5 text-[13px] ring-1 ring-transparent hover:bg-accent focus-within:bg-(--plane-layer-1) focus-within:ring-primary">
      <span class="pl-2 text-muted-foreground">{label()}</span>
      <input
        ref={input}
        aria-label={label()}
        value={shown()}
        inputmode="decimal"
        spellcheck={false}
        autocomplete="off"
        class="bg-transparent pl-1.5 tabular-nums text-foreground outline-none"
        style={{ width: fieldWidth(shown()) }}
        onFocus={() => input.select()}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") input.blur();
          else if (event.key === "Escape") {
            input.value = shown();
            input.blur();
          }
        }}
      />
      <button
        type="button"
        title={toPlayhead()}
        aria-label={toPlayhead()}
        class="grid size-6 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-ring"
        onClick={() => props.onPlayhead()}
      >
        <Show when={props.edge === "start"} fallback={<ArrowLeftToLine class="size-[15px]" aria-hidden="true" />}>
          <ArrowRightToLine class="size-[15px]" aria-hidden="true" />
        </Show>
      </button>
    </div>
  );
}
