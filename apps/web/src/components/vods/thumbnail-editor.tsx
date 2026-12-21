/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Ban from "lucide-solid/icons/ban";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import ChevronRight from "lucide-solid/icons/chevron-right";
import Download from "lucide-solid/icons/download";
import Info from "lucide-solid/icons/info";
import Plus from "lucide-solid/icons/plus";
import Redo2 from "lucide-solid/icons/redo-2";
import Search from "lucide-solid/icons/search";
import Shuffle from "lucide-solid/icons/shuffle";
import Undo2 from "lucide-solid/icons/undo-2";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SliderRow } from "@/components/ui/slider-row";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import type { Storyboard } from "@/lib/stream-clips";
import { ownFonts } from "@/lib/own-fonts";
import { clockOf, fillTemplate, uploadPicture } from "@/lib/vod-studio";
import {
  BORDER_WIDTHS,
  DEFAULT_BORDER,
  GAMES,
  MOST_ZOOM,
  NO_PHOTO,
  PIECES,
  PLACES,
  SPLIT_SHARE,
  SPLIT_LEAN,
  SWATCHES,
  THUMB_H,
  THUMB_W,
  charactersIn,
  cutOutPhoto,
  drawVodThumb,
  gameOf,
  keptOn,
  leftsOf,
  loadCharacters,
  movedAreaOf,
  peekOf,
  photosOf,
  thumbnailJpeg,
  type Box,
  type Character,
  type Drawn,
  type Game,
  type ThumbBackdrop,
  type ThumbBadgeColor,
  type ThumbBorder,
  type ThumbDesign,
  type ThumbInput,
  type ThumbOutline,
  type ThumbPicture,
  type ThumbPiece,
  type ThumbSource,
  type ThumbText,
  type VodThumb,
} from "@/lib/vod-thumbnail";

import { ThumbFontSelect } from "./thumb-font-select";

export const LABEL = "text-[13px] font-medium text-(--plane-text-primary)";
export const FIELD = "h-9 w-full rounded-lg border border-(--border-input) bg-transparent px-3 text-[13px] text-foreground outline-none placeholder:text-(--plane-text-placeholder) focus-ring";
export const CELL = "relative flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg bg-(--plane-layer-3) text-[10px] leading-none text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring";
export const PICKED = "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)";
export const ADD = "cursor-pointer border border-(--plane-border-subtle) bg-transparent";
export const SECTION = "flex flex-col gap-2.5 border-t border-(--plane-border-subtle) px-6 py-5 first:border-t-0 max-lg:px-4";
const CHARACTER_NAMES: Record<Game, string> = { lol: msg("Champion"), valorant: msg({ message: "Agent", context: "A Valorant character" }), deadlock: msg({ message: "Hero", context: "A Deadlock character" }) };
const GAME_NAMES: Record<Game, string> = { lol: "League", valorant: "Valorant", deadlock: "Deadlock" };
const PIECE_NAMES: Record<Exclude<ThumbPiece, "character">, string> = { left: msg("Left side"), photo: msg("Your photo"), words: msg("Words"), badge: msg("Badge") };
const BADGES: { value: string; label: string }[] = [
  { value: "react", label: msg({ message: "React", context: "A label on a thumbnail: a video reacting to something" }) },
  { value: "news", label: msg({ message: "News", context: "A label on a thumbnail" }) },
  { value: "debate", label: msg({ message: "Debate", context: "A label on a thumbnail" }) },
  { value: "live", label: msg({ message: "Live", context: "A label on a thumbnail" }) },
  { value: "none", label: msg("None") },
];
const BADGE_COLORS: { value: ThumbBadgeColor; label: string }[] = [
  { value: "red", label: msg("Red") },
  { value: "color", label: msg("Colour") },
  { value: "black", label: msg("Black") },
];
const BORDER_SWATCHES = ["#ffffff", "#111214", ...SWATCHES];
const LAYOUTS: { value: "whole" | "split"; label: string }[] = [
  { value: "whole", label: msg({ message: "Whole", context: "One picture across the thumbnail's background" }) },
  { value: "split", label: msg({ message: "Split", context: "Two pictures side by side as the thumbnail's background" }) },
];
/** Which picture of the background the strip and the frames pick: the whole one or the right, or the left of a split. */
type Side = "main" | "split";
const TEXT_TOGGLES: { key: "capitals" | "slant" | "gradient"; label: string; hint: string }[] = [
  { key: "capitals", label: msg("Capitals"), hint: msg("Every letter a capital") },
  { key: "slant", label: msg("Slanted"), hint: msg("The big word leans forward") },
  { key: "gradient", label: msg("Gradient"), hint: msg("The big word fades from its colour to a light one") },
];
const OUTLINES: { value: ThumbOutline; label: string }[] = [
  { value: "none", label: msg("None") },
  { value: "white", label: msg("White") },
  { value: "color", label: msg("Colour") },
];
const SHADES: { value: ThumbBackdrop["shade"]; label: string }[] = [
  { value: "bright", label: msg({ message: "Bright", context: "How dark the thumbnail's background is" }) },
  { value: "dim", label: msg({ message: "Dim", context: "How dark the thumbnail's background is" }) },
  { value: "dark", label: msg({ message: "Dark", context: "How dark the thumbnail's background is" }) },
];
const VIEWS: { value: "edit" | "youtube"; label: string }[] = [
  { value: "edit", label: msg("Edit") },
  { value: "youtube", label: msg("On YouTube") },
];
/** Where YouTube puts a video's length on a home-page card, in thumbnail pixels: words there get covered. */
const LENGTH_BADGE: Box = { x: 1050, y: 620, w: 230, h: 100 };
/** Below this the big word's capitals turn into a smudge at YouTube's smaller sizes. */
const SMALL_CAPITALS = 64;
/** Lines a dragged piece snaps to, in thumbnail pixels: the edges, a margin inside them and the middle. */
export const SNAP_X = [0, 48, THUMB_W / 2, THUMB_W - 48, THUMB_W];
export const SNAP_Y = [0, 48, THUMB_H / 2, THUMB_H - 48, THUMB_H];

/** How far to shift a piece at `start`, `size` long, so its nearest edge or middle lands on a line within `reach`. */
export function snapOf(start: number, size: number, lines: number[], reach: number) {
  let best: { by: number; at: number } | null = null;
  for (const at of lines)
    for (const edge of [start, start + size / 2, start + size]) if (Math.abs(at - edge) <= reach && (!best || Math.abs(at - edge) < Math.abs(best.by))) best = { by: at - edge, at };
  return best;
}

export const percent = (value: number, of: number) => `${(value / of) * 100}%`;

/** Where a selected piece's buttons sit: above it, or under it when it's at the top. */
export const barOf = (box: Box) => {
  // Above the box, else under it, else inside its top when it fills the thumbnail, as a background does.
  const inside = box.y <= 80 && box.y + box.h > THUMB_H - 80;
  return {
    left: inside ? `calc(${percent(Math.min(THUMB_W, box.x + box.w), THUMB_W)} - 8px)` : percent(Math.min(THUMB_W, box.x + box.w), THUMB_W),
    top: inside ? `calc(${percent(Math.max(0, box.y), THUMB_H)} + 8px)` : box.y > 80 ? `calc(${percent(box.y, THUMB_H)} - 40px)` : `calc(${percent(Math.min(THUMB_H, box.y + box.h), THUMB_H)} + 8px)`,
    transform: "translateX(-100%)",
  };
};
/** How many of the stream's frames the background strip shows; fewer when each has to be fetched. */
const STRIP_FRAMES = 14;
const FETCHED_FRAMES = 6;

/** The design drawn for one video, redrawn when anything in it changes; `onPlaced` hears where each piece landed. */
export function ThumbnailPreview(props: {
  design: VodThumb;
  input: ThumbInput;
  class?: string;
  onPlaced?(drawn: Drawn, drew: string): void;
}) {
  let canvas!: HTMLCanvasElement;
  // While one drawing is under way, only the latest change waits for it, so a drag never queues up drawings.
  let drawing = false;
  let next: { drew: string; rest: readonly unknown[]; input: ThumbInput } | null = null;
  // What the canvas shows, so a change that only moves things redraws just where they were and went.
  let shown: { design: VodThumb; rest: readonly unknown[] } | null = null;
  const pump = async () => {
    drawing = true;
    while (next) {
      const { drew, rest, input } = next;
      next = null;
      const design = JSON.parse(drew) as VodThumb;
      const area = shown && rest.every((one, index) => one === shown!.rest[index]) ? movedAreaOf(shown.design, design) : null;
      if (area) {
        const drawn = await drawVodThumb(canvas, design, input, 1, area).then(
          () => true,
          () => false,
        );
        shown = drawn ? { design, rest } : null;
        continue;
      }
      const scratch = document.createElement("canvas");
      let failed = false;
      const result = await drawVodThumb(scratch, design, input).catch(() => ((failed = true), null));
      if (next || failed) continue;
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      canvas.getContext("2d")?.drawImage(scratch, 0, 0);
      shown = { design, rest };
      if (result) props.onPlaced?.(result, drew);
    }
    drawing = false;
  };
  createEffect(
    on(
      () => [JSON.stringify(props.design), JSON.stringify(props.input.facts), props.input.photos.join(), props.input.turn, props.input.sources, props.input.peek, ownFonts().join()] as const,
      ([drew, ...rest]) => {
        next = { drew, rest, input: props.input };
        if (!drawing) void pump();
      },
    ),
  );
  return <canvas ref={canvas} width={THUMB_W} height={THUMB_H} class={cx("aspect-video w-full rounded-lg bg-(--plane-layer-3)", props.class)} />;
}

/**
 * The thumbnail across the page as Find clips lays out a scan: the picture with the stream's frames under it on
 * the left, everything to choose in the pane on the right, and `footer` at the pane's foot. Drag your photo, the
 * left side, the character or the words on the picture, and pull a corner to resize.
 */
export function ThumbnailEditor(props: {
  design: ThumbDesign;
  input: ThumbInput;
  pictures: ThumbPicture[];
  /** Text to look for characters' names in, such as the stream's title. */
  suggest?: string;
  onChange(design: ThumbDesign): void;
  onPictures(pictures: ThumbPicture[]): void;
  /** The pane's first section, such as the templates to pick from. */
  top?: JSX.Element;
  footer: JSX.Element;
}) {
  const [placed, setPlaced] = createSignal<Partial<Record<ThumbPiece, Box>>>({});
  const [picked, setPicked] = createSignal<ThumbPiece | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  let stage!: HTMLDivElement;

  // Undo keeps whole designs. Changes with the same key in a row, one drag or a run of typing, undo together.
  const [past, setPast] = createSignal<string[]>([]);
  const [future, setFuture] = createSignal<string[]>([]);
  let lastKey: string | null = null;
  let changedAt = 0;
  let drags = 0;
  const change = (patch: Partial<ThumbDesign>, key?: string) => {
    const now = performance.now();
    const joins = key !== undefined && key === lastKey && (key.startsWith("drag") || now - changedAt < 1500);
    if (!joins) setPast((list) => [...list.slice(-99), JSON.stringify(props.design)]);
    setFuture([]);
    lastKey = key ?? null;
    changedAt = now;
    props.onChange({ ...props.design, ...patch });
  };
  const travel = (from: () => string[], setFrom: (list: string[]) => void, setTo: (add: (list: string[]) => string[]) => void) => {
    const list = from();
    if (!list.length) return;
    setTo((to) => [...to, JSON.stringify(props.design)]);
    setFrom(list.slice(0, -1));
    lastKey = null;
    props.onChange(JSON.parse(list.at(-1)!) as ThumbDesign);
  };
  const undo = () => travel(past, setPast, setFuture);
  const redo = () => travel(future, setFuture, setPast);
  const onShortcut = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return;
    if ((event.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) redo();
    else undo();
  };
  window.addEventListener("keydown", onShortcut);
  onCleanup(() => window.removeEventListener("keydown", onShortcut));

  const setText = (patch: Partial<ThumbText>) => change({ text: { ...props.design.text, ...patch } });
  const setBorder = (patch: Partial<ThumbBorder>, key?: string) => change({ border: { ...(props.design.border ?? DEFAULT_BORDER), ...patch } }, key);
  const customBorder = () => {
    const color = props.design.border?.color;
    return color && !BORDER_SWATCHES.includes(color) ? color : null;
  };
  const setBackdrop = (patch: Partial<ThumbBackdrop>, key?: string) => change({ backdrop: { ...props.design.backdrop, ...patch } }, key);
  const place = (piece: ThumbPiece, box: Box | null, key?: string | null) => {
    const boxes = { ...props.design.boxes };
    if (box) boxes[piece] = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
    else delete boxes[piece];
    // null: a fix nobody asked for, kept out of undo.
    if (key === null) props.onChange({ ...props.design, boxes });
    else change({ boxes }, key);
  };
  const flip = (piece: ThumbPiece) => change({ flipped: props.design.flipped.includes(piece) ? props.design.flipped.filter((one) => one !== piece) : [...props.design.flipped, piece] });

  // A copy: in New post the design is a store, whose boxes change under a drag that started from them.
  const boxOf = (piece: ThumbPiece): Box => ({ ...(props.design.boxes[piece] ?? PLACES[piece]) });
  /**
   * The design's box for `piece` scaled by `by` so that what's drawn grows from `anchor` (a point of the drawn
   * rectangle, 0 to 1 across and down). Pieces are drawn inside their box, so the box scales with them.
   */
  const scaled = (drawn: Box, box: Box, by: number, anchor: [number, number]): Box => {
    const x = drawn.x + drawn.w * anchor[0] * (1 - by);
    const y = drawn.y + drawn.h * anchor[1] * (1 - by);
    return { x: x - (drawn.x - box.x) * by, y: y - (drawn.y - box.y) * by, w: box.w * by, h: box.h * by };
  };

  /** `drawn` grown by `by` from `anchor`, as `scaled` grows it. */
  const grown = (drawn: Box, by: number, anchor: [number, number]): Box => ({ x: drawn.x + drawn.w * anchor[0] * (1 - by), y: drawn.y + drawn.h * anchor[1] * (1 - by), w: drawn.w * by, h: drawn.h * by });
  const resize = (piece: ThumbPiece, drawn: Box, box: Box, by: number, anchor: [number, number], key?: string) => {
    const fits = Math.min(Math.max(by, 60 / drawn.w), (THUMB_W * 2) / drawn.w);
    place(piece, keptOn(scaled(drawn, box, fits, anchor), grown(drawn, fits, anchor)), key);
  };
  const move = (piece: ThumbPiece, drawn: Box, box: Box, dx: number, dy: number, key?: string) =>
    place(piece, keptOn({ ...box, x: box.x + dx, y: box.y + dy }, { ...drawn, x: drawn.x + dx, y: drawn.y + dy }), key);

  /** Guides shown while a piece sits on a line it snapped to. */
  const [guides, setGuides] = createSignal<{ x: number | null; y: number | null }>({ x: null, y: null });

  const [dragging, setDragging] = createSignal(false);
  // A piece left off the thumbnail by an older version is brought back, so it can be grabbed.
  const [auto, setAuto] = createSignal<string | null>(null);
  const [bigCap, setBigCap] = createSignal(0);
  const onPlaced = ({ placed: next, color, bigCap: cap }: Drawn, drew: string) => {
    setPlaced(next);
    setBigCap(cap);
    if (!peek()) setAuto(color);
    if (dragging() || drew !== JSON.stringify(props.design)) return;
    for (const piece of PIECES) {
      const drawn = next[piece];
      if (!drawn) continue;
      const box = boxOf(piece);
      const kept = keptOn(box, drawn);
      if (Math.abs(kept.x - box.x) > 1 || Math.abs(kept.y - box.y) > 1) return place(piece, kept, null);
    }
  };
  const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const hint = () => {
    const covered = [placed().words, placed().badge].some((box) => box && overlaps(box, LENGTH_BADGE));
    if (covered) return t("The video's length covers the bottom-right corner on YouTube.");
    if (bigCap() && bigCap() < SMALL_CAPITALS) return t("The big word comes out small. A shorter one reads better on YouTube.");
    return null;
  };

  /** Pointer moves on the stage, in template pixels; corners resize from the opposite one, keeping the shape. */
  const drag = (event: PointerEvent, piece: ThumbPiece, corner: "nw" | "ne" | "sw" | "se" | null) => {
    const drawn = placed()[piece];
    if (!drawn || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setPicked(piece);
    stage.focus({ preventScroll: true });
    const box = boxOf(piece);
    const scale = THUMB_W / stage.getBoundingClientRect().width;
    const from = { x: event.clientX, y: event.clientY };
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    setDragging(true);
    const key = `drag${++drags}`;
    const onMove = (next: PointerEvent) => {
      let dx = (next.clientX - from.x) * scale;
      let dy = (next.clientY - from.y) * scale;
      if (!corner) {
        // Alt lets a piece go anywhere.
        const across = next.altKey ? null : snapOf(drawn.x + dx, drawn.w, SNAP_X, 8 * scale);
        const down = next.altKey ? null : snapOf(drawn.y + dy, drawn.h, SNAP_Y, 8 * scale);
        dx += across?.by ?? 0;
        dy += down?.by ?? 0;
        setGuides({ x: across?.at ?? null, y: down?.at ?? null });
        return move(piece, drawn, box, dx, dy, key);
      }
      const right = corner.endsWith("e");
      const bottom = corner.startsWith("s");
      resize(piece, drawn, box, (drawn.w + (right ? dx : -dx)) / drawn.w, [right ? 0 : 1, bottom ? 0 : 1], key);
    };
    const onUp = () => {
      setDragging(false);
      setGuides({ x: null, y: null });
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const zoom = (piece: ThumbPiece, by: number) => {
    const drawn = placed()[piece];
    if (drawn) resize(piece, drawn, boxOf(piece), by, [0.5, 0.5], `size-${piece}`);
  };

  /**
   * How much of its picture each side of the background shows, across and down, for a picture shaped like the
   * thumbnail: all of it at zoom 1, unless it's half of a split.
   */
  const shareOf = () => ({ w: (props.design.split ? SPLIT_SHARE : 1) / props.design.backdrop.zoom, h: 1 / props.design.backdrop.zoom });
  const aimOf = (one: Side) => (one === "split" && props.design.split ? props.design.split : props.design.backdrop);
  const aim = (one: Side, x: number, y: number, key: string) =>
    one === "split" && props.design.split ? change({ split: { ...props.design.split, x, y } }, key) : setBackdrop({ x, y }, key);
  const movable = () => !!props.design.split || props.design.backdrop.zoom > 1;

  /** Dragging the picture itself aims a zoomed-in background, or the side of a split it's on. */
  const pan = (event: PointerEvent) => {
    setPicked(null);
    if (event.button !== 0 || !movable()) return;
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    const scale = THUMB_W / bounds.width;
    const point = { x: (event.clientX - bounds.left) * scale, y: (event.clientY - bounds.top) * scale };
    const one: Side = props.design.split && point.x < THUMB_W / 2 + SPLIT_LEAN - (2 * SPLIT_LEAN * point.y) / THUMB_H ? "split" : "main";
    const from = { x: event.clientX, y: event.clientY, aim: { ...aimOf(one) }, share: shareOf() };
    const key = `drag${++drags}`;
    const within = (value: number, size: number) => Math.min(1 - size / 2, Math.max(size / 2, value));
    stage.setPointerCapture(event.pointerId);
    const onMove = (next: PointerEvent) =>
      aim(
        one,
        within(from.aim.x - (((next.clientX - from.x) * scale) / THUMB_W) * from.share.h, from.share.w),
        within(from.aim.y - (((next.clientY - from.y) * scale) / THUMB_H) * from.share.h, from.share.h),
        key,
      );
    const onUp = () => {
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerup", onUp);
      stage.removeEventListener("pointercancel", onUp);
    };
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
  };

  const [saving, setSaving] = createSignal(false);
  const download = async () => {
    setSaving(true);
    try {
      const blob = await thumbnailJpeg(props.design, props.input);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${fillTemplate(props.design.big, props.input.facts).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "thumbnail"}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (error) {
      toast.error(t("That thumbnail couldn't be made"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };
  const [view, setView] = createSignal<"edit" | "youtube">("edit");

  const onKey = (event: KeyboardEvent) => {
    const piece = picked();
    const drawn = piece && placed()[piece];
    if (!piece || !drawn) return;
    const step = event.shiftKey ? 20 : 2;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const by = moves[event.key];
    if (by) {
      event.preventDefault();
      move(piece, drawn, boxOf(piece), by[0], by[1], `nudge-${piece}`);
    } else if (event.key === "Escape") setPicked(null);
  };

  const keep = async (file: File, role: "photo" | "left") => {
    setBusy(t("Getting your picture ready…"));
    try {
      const blob = await cutOutPhoto(file, async (image) => {
        setBusy(t("Removing the background…"));
        return (await removeImageBackground(image)).blob;
      });
      const id = await uploadPicture(blob);
      props.onPictures([...props.pictures, { id, name: file.name.replace(/\.[^.]+$/, "").slice(0, 40) || t("Picture"), role }]);
      change(role === "photo" ? { photo: id } : { left: id });
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("That picture couldn't be added"), { description: cutoutError(error) });
    } finally {
      setBusy(null);
    }
  };

  const keepBackground = async (file: File, one: Side) => {
    setBusy(t("Adding the picture…"));
    try {
      setSource(one, { picture: await uploadPicture(file) });
    } catch (error) {
      toast.error(t("That picture couldn't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const forget = (id: string) => {
    props.onPictures(props.pictures.filter((one) => one.id !== id));
    if (props.design.photo === id) change({ photo: null });
    if (props.design.left === id) change({ left: null });
  };

  const [game, setGame] = createSignal<Game>(props.design.character?.game ?? gameOf(props.input.facts.game) ?? "lol");
  const characters = settled(game, (one) => loadCharacters(one).catch(() => null), true);
  const [query, setQuery] = createSignal("");
  const isPicked = (one: Character) => props.design.character?.game === one.game && props.design.character.id === one.id;
  const pick = (one: Character | null) => change({ character: one && { game: one.game, id: one.id, art: one.art } });
  // The one picked, then those named in the title, then everyone else.
  const listed = createMemo(() => {
    const list = characters() ?? [];
    const first = [...list.filter(isPicked), ...charactersIn(props.suggest ?? "", list)];
    const ordered = [...new Set([...first, ...list])];
    const words = query().trim().toLowerCase();
    return words ? ordered.filter((one) => one.name.toLowerCase().includes(words)) : ordered;
  });

  // The background: a moment of the stream, peeked at from its storyboard while the strip is dragged.
  const board = settled(
    () => props.input.sources,
    (sources) => sources.storyboard().catch(() => null),
  );
  const [peek, setPeek] = createSignal<number | null>(null);
  const span = () => props.input.sources.span;
  const length = () => Math.max(1, (span()?.end ?? 1) - (span()?.start ?? 0));
  const [side, setSide] = createSignal<Side>("main");
  const editing = (): Side => (props.design.split ? side() : "main");
  const sourceOf = (one: Side): ThumbSource | null => (one === "split" ? (props.design.split?.source ?? null) : props.design.background);
  const momentOf = (one: Side) => {
    const source = sourceOf(one);
    return source && "at" in source ? source.at : null;
  };
  const setSource = (one: Side, source: ThumbSource) =>
    one === "split" && props.design.split ? change({ split: { ...props.design.split, source } }) : change({ background: source });
  const at = () => peek() ?? momentOf(editing());
  // Remembered so going back from your own picture to the stream lands where it was.
  const lastAt: Record<Side, number> = { main: momentOf("main") ?? 0.5, split: momentOf("split") ?? 0.15 };
  const setAt = (one: Side, next: number) => {
    lastAt[one] = Math.min(1, Math.max(0, next));
    setSource(one, { at: lastAt[one] });
  };
  const setLayout = (layout: "whole" | "split") => {
    if (layout === "whole") return (change({ split: null }), setSide("main"));
    if (props.design.split) return;
    const main = momentOf("main") ?? 0.5;
    change({ split: { source: { at: momentOf("split") ?? (main > 0.5 ? main - 0.3 : main + 0.3) }, x: 0.5, y: 0.5 } });
    setSide("split");
  };
  const shown = createMemo((): ThumbInput => {
    const moment = peek();
    const sheets = board();
    const peeked = moment !== null && sheets ? peekOf(sheets, (span()?.start ?? 0) + moment * length()) : null;
    if (!peeked) return props.input;
    return editing() === "split" ? { ...props.input, peekSplit: peeked, auto: auto() } : { ...props.input, peek: peeked, auto: auto() };
  });

  /** A side's two choices, a moment of the stream and your own picture, with a frame to aim the one in use. */
  const sources = (one: Side) => {
    const momentShown = () => momentOf(one) ?? lastAt[one];
    const usesPicture = () => {
      const source = sourceOf(one);
      return !!source && "picture" in source;
    };
    const framer = () => (
      <Show when={movable()}>
        <Framer share={shareOf()} aim={aimOf(one)} onFrame={(x, y, key) => aim(one, x, y, key)} drag={() => `drag${++drags}`} />
      </Show>
    );
    return (
      <div class="grid grid-cols-2 gap-1.5">
        <Show when={span()}>
          <div class="relative">
            <StreamTile
              url={() => props.input.sources.frame(momentShown())}
              label={t("Stream · {time}", { time: clockOf((span()?.start ?? 0) + momentShown() * length()) })}
              active={!usesPicture()}
              onClick={() => (setSide(one), setAt(one, momentShown()))}
            />
            <Show when={!usesPicture()}>{framer()}</Show>
          </div>
        </Show>
        <div class="relative">
          <BackgroundTile
            url={usesPicture() ? () => props.input.sources.picture((sourceOf(one) as { picture: string }).picture) : null}
            active={usesPicture()}
            disabled={!!busy()}
            onFile={(file) => void keepBackground(file, one)}
          />
          <Show when={usesPicture()}>{framer()}</Show>
        </div>
      </div>
    );
  };

  // The bar sits over the piece's right end, clear of its name tag, or under it near the top.


  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col justify-center px-8 py-6 max-lg:px-4 max-lg:py-5">
        <div class="mx-auto flex w-full flex-col gap-4" style={{ "max-width": "calc((100dvh - 378px) * 16 / 9)" }}>
        <div class="flex min-h-8 items-center gap-3">
          <Show when={view() === "edit" && hint()}>
            {(text) => (
              <p class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground" role="status">
                <Info class="size-4 shrink-0" />
                <span class="truncate" title={text()}>
                  {text()}
                </span>
              </p>
            )}
          </Show>
          <Segmented class="ml-auto shrink-0" label={t("View")} options={VIEWS} value={view()} onChange={(next) => (setPicked(null), setView(next))} />
        </div>
        <Show when={view() === "edit"} fallback={<OnYouTube design={props.design} input={props.input} />}>
        <div
          ref={stage}
          tabindex="0"
          class={cx("relative w-full touch-none select-none overflow-hidden outline-none focus-ring", movable() && "cursor-grab active:cursor-grabbing")}
          onPointerDown={pan}
          onKeyDown={onKey}
        >
          <ThumbnailPreview design={props.design} input={shown()} onPlaced={onPlaced} class="block rounded-none" />
          <Show when={guides().x !== null}>
            <span class="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-(--plane-accent-primary)" style={{ left: percent(guides().x ?? 0, THUMB_W) }} />
          </Show>
          <Show when={guides().y !== null}>
            <span class="pointer-events-none absolute inset-x-0 h-px -translate-y-1/2 bg-(--plane-accent-primary)" style={{ top: percent(guides().y ?? 0, THUMB_H) }} />
          </Show>
          <For each={PIECES}>
            {(piece) => (
              <Show when={placed()[piece]}>
                {(box) => (
                  <div
                    class={cx("absolute cursor-move", picked() === piece ? "outline-[1.5px] outline-white" : "hover:outline hover:outline-white/50")}
                    style={{ left: percent(box().x, THUMB_W), top: percent(box().y, THUMB_H), width: percent(box().w, THUMB_W), height: percent(box().h, THUMB_H) }}
                    onPointerDown={(event) => drag(event, piece, null)}
                  >
                    <Show when={picked() === piece}>
                      <span class="absolute -top-5 -left-px rounded bg-white px-1.5 text-[10px] leading-4 font-medium text-neutral-900">
                        {t(piece === "character" ? CHARACTER_NAMES[props.design.character?.game ?? game()] : PIECE_NAMES[piece])}
                      </span>
                      <For each={["nw", "ne", "sw", "se"] as const}>
                        {(corner) => (
                          <span
                            class={cx(
                              "absolute size-2.5 rounded-[2px] bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.3)]",
                              corner === "nw" && "-top-[5px] -left-[5px] cursor-nwse-resize",
                              corner === "ne" && "-top-[5px] -right-[5px] cursor-nesw-resize",
                              corner === "sw" && "-bottom-[5px] -left-[5px] cursor-nesw-resize",
                              corner === "se" && "-right-[5px] -bottom-[5px] cursor-nwse-resize",
                            )}
                            onPointerDown={(event) => drag(event, piece, corner)}
                          />
                        )}
                      </For>
                    </Show>
                  </div>
                )}
              </Show>
            )}
          </For>
          <Show when={picked() && placed()[picked()!] ? { piece: picked()!, box: placed()[picked()!]! } : null}>
            {(selected) => (
              <div class="absolute flex items-center gap-0.5 rounded-lg bg-neutral-950/85 p-[3px] text-[12px] text-neutral-200 backdrop-blur" style={barOf(selected().box)} onPointerDown={(event) => event.stopPropagation()}>
                <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Smaller")} title={t("Smaller")} onClick={() => zoom(selected().piece, 1 / 1.1)}>
                  −
                </button>
                <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Bigger")} title={t("Bigger")} onClick={() => zoom(selected().piece, 1.1)}>
                  +
                </button>
                <Show when={selected().piece !== "words" && selected().piece !== "badge"}>
                  <button type="button" class="h-6 rounded-md px-2 outline-none hover:bg-white/10 focus-ring" aria-pressed={props.design.flipped.includes(selected().piece)} onClick={() => flip(selected().piece)}>
                    {t("Flip")}
                  </button>
                </Show>
                <button type="button" class="h-6 rounded-md px-2 outline-none hover:bg-white/10 focus-ring" onClick={() => place(selected().piece, null)}>
                  {t("Reset")}
                </button>
              </div>
            )}
          </Show>
        </div>
        </Show>
          <Show when={view() === "edit" && span()}>
            {(stretch) => (
              <FrameStrip
                label={props.design.split ? (editing() === "split" ? t("Left, from the stream") : t("Right, from the stream")) : t("Background from the stream")}
                board={board() ?? null}
                start={stretch().start}
                length={length()}
                at={at()}
                frame={(share) => props.input.sources.frame(share)}
                onPeek={setPeek}
                onPick={(share) => (setAt(editing(), share), setPeek(null))}
              />
            )}
          </Show>
        </div>
      </section>

      <aside class="flex w-[clamp(380px,calc(14vw+116px),456px)] shrink-0 flex-col border-l border-(--plane-border-subtle) bg-(--plane-surface-1) max-lg:w-full max-lg:border-t max-lg:border-l-0">
        <div class="flex items-center justify-between gap-3 px-6 pt-7 pb-2 max-lg:px-4 max-lg:pt-5">
          <h2 class="text-[28px] leading-[1.15] font-normal tracking-[-0.02em] text-foreground max-lg:text-[24px]">{t("Thumbnail")}</h2>
          <div class="flex items-center gap-0.5">
            <button type="button" class={TOOL} disabled={!past().length} aria-label={t("Undo")} title={`${t("Undo")} (${mod}Z)`} onClick={undo}>
              <Undo2 class="size-4" />
            </button>
            <button type="button" class={TOOL} disabled={!future().length} aria-label={t("Redo")} title={`${t("Redo")} (${mod}⇧Z)`} onClick={redo}>
              <Redo2 class="size-4" />
            </button>
            <button type="button" class={TOOL} disabled={saving()} aria-label={t("Download")} title={t("Download")} onClick={() => void download()}>
              <Download class="size-4" />
            </button>
          </div>
        </div>
        <div class="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
          {props.top}
          <div class={SECTION}>
            <span class={LABEL}>{t("Words")}</span>
            <WordsField label={t("Big word")} value={props.design.big} most={60} onInput={(big) => change({ big }, "big")} />
            <WordsField label={t("Line above")} value={props.design.line} most={80} onInput={(line) => change({ line }, "line")} />
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Badge")}</span>
            <Segmented
              label={t("Badge")}
              options={BADGES}
              value={props.design.badge.trim() ? (BADGES.find((one) => one.value !== "none" && t(one.label).toLowerCase() === props.design.badge.trim().toLowerCase())?.value ?? "") : "none"}
              onChange={(value) => change({ badge: value === "none" ? "" : t(BADGES.find((one) => one.value === value)!.label) })}
            />
            <WordsField label={t("Your own")} value={props.design.badge} most={24} onInput={(badge) => change({ badge }, "badge")} />
            <Show when={props.design.badge.trim()}>
              <Segmented label={t("Badge colour")} options={BADGE_COLORS} value={props.design.badgeColor} onChange={(badgeColor) => change({ badgeColor })} />
            </Show>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Font")}</span>
            <div class="grid grid-cols-2 gap-x-1.5 gap-y-1">
              <span class="text-[12px] text-muted-foreground">{t("Big word")}</span>
              <span class="text-[12px] text-muted-foreground">{t("Line above")}</span>
              <ThumbFontSelect label={t("Big word's font")} value={props.design.text.bigFont} onChange={(bigFont) => setText({ bigFont })} />
              <ThumbFontSelect label={t("Line's font")} value={props.design.text.lineFont} onChange={(lineFont) => setText({ lineFont })} />
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <For each={TEXT_TOGGLES}>
                {(one) => (
                  <button
                    type="button"
                    aria-pressed={props.design.text[one.key]}
                    class={cx(
                      CELL,
                      "h-8 text-[12px]",
                      props.design.text[one.key] ? "bg-(--plane-layer-transparent-active) text-foreground" : "border border-(--plane-border-subtle) bg-transparent",
                    )}
                    title={t(one.hint)}
                    onClick={() => setText({ [one.key]: !props.design.text[one.key] })}
                  >
                    {t(one.label)}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Colour")}</span>
            <div class="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                aria-pressed={!props.design.color}
                class={cx(CELL, "h-8 text-[12px]", !props.design.color && cx(PICKED, "text-foreground"))}
                title={t("A colour that stands out from the background")}
                onClick={() => change({ color: null })}
              >
                {t("Auto")}
              </button>
              <For each={SWATCHES}>
                {(swatch) => (
                  <button
                    type="button"
                    aria-label={swatch}
                    aria-pressed={props.design.color === swatch}
                    class={cx(CELL, "h-8", props.design.color === swatch && PICKED)}
                    style={{ background: swatch }}
                    onClick={() => change({ color: swatch })}
                  />
                )}
              </For>
              <label
                class={cx(CELL, "h-8 cursor-pointer", props.design.color && !SWATCHES.includes(props.design.color) && PICKED)}
                title={t("Pick a colour")}
                style={{ background: props.design.color && !SWATCHES.includes(props.design.color) ? props.design.color : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
              >
                <input type="color" class="absolute inset-0 cursor-pointer opacity-0" value={props.design.color ?? "#facc15"} aria-label={t("Pick a colour")} onInput={(event) => change({ color: event.currentTarget.value }, "color")} />
              </label>
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Outline")}</span>
            <Segmented label={t("Outline")} options={OUTLINES} value={props.design.outline} onChange={(outline) => change({ outline })} />
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Border")}</span>
            <div class="grid grid-cols-6 gap-1.5">
              <button
                type="button"
                aria-pressed={!props.design.border}
                class={cx(CELL, "h-8 text-[12px]", !props.design.border && cx(PICKED, "text-foreground"))}
                onClick={() => change({ border: null })}
              >
                {t("None")}
              </button>
              <For each={BORDER_SWATCHES}>
                {(swatch) => (
                  <button
                    type="button"
                    aria-label={swatch}
                    aria-pressed={props.design.border?.color === swatch}
                    class={cx(CELL, "h-8", props.design.border?.color === swatch && PICKED)}
                    style={{ background: swatch }}
                    onClick={() => setBorder({ color: swatch })}
                  />
                )}
              </For>
              <label
                class={cx(CELL, "h-8 cursor-pointer", customBorder() && PICKED)}
                title={t("Pick a colour")}
                style={{ background: customBorder() ?? "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
              >
                <input
                  type="color"
                  class="absolute inset-0 cursor-pointer opacity-0"
                  value={customBorder() ?? "#06b6d4"}
                  aria-label={t("Pick a colour")}
                  onInput={(event) => setBorder({ color: event.currentTarget.value }, "border-color")}
                />
              </label>
            </div>
            <Show when={props.design.border}>
              {(border) => (
                <div class="grid grid-cols-2 gap-x-6">
                  <SliderRow
                    label={t("Thickness")}
                    value={border().width}
                    min={BORDER_WIDTHS.least}
                    max={BORDER_WIDTHS.most}
                    values={<span class="text-xs text-foreground tabular-nums">{border().width}</span>}
                    onChange={(width) => setBorder({ width: Math.round(width) }, "border-width")}
                  />
                  <SliderRow
                    label={t("Glow")}
                    value={Math.round(border().glow * 100)}
                    min={0}
                    max={100}
                    step={5}
                    values={<span class="text-xs text-foreground tabular-nums">{Math.round(border().glow * 100)}%</span>}
                    onChange={(glow) => setBorder({ glow: glow / 100 }, "border-glow")}
                  />
                </div>
              )}
            </Show>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Your photo")}</span>
            <div class="grid grid-cols-6 gap-1.5">
              <button type="button" class={cx(CELL, "aspect-square", props.design.photo === NO_PHOTO && cx(PICKED, "text-foreground"))} aria-pressed={props.design.photo === NO_PHOTO} onClick={() => change({ photo: NO_PHOTO })}>
                <Ban class="size-4" />
                {t("None")}
              </button>
              <button type="button" class={cx(CELL, "aspect-square", !props.design.photo && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.photo} title={t("Auto takes them in turn")} onClick={() => change({ photo: null })}>
                <Shuffle class="size-4" />
                {t("Auto")}
              </button>
              <For each={photosOf(props.pictures)}>
                {(one) => <PictureTile picture={one} input={props.input} active={props.design.photo === one.id} onClick={() => change({ photo: one.id })} onForget={() => forget(one.id)} />}
              </For>
              <UploadTile accept={CUTOUT_ACCEPT} label={t("Add a few photos of yourself, one for each mood. Their background is removed for you.")} disabled={!!busy()} onFile={(file) => void keep(file, "photo")} />
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t("Left side")}</span>
            <div class="grid grid-cols-6 gap-1.5">
              <button type="button" class={cx(CELL, "aspect-square", !props.design.left && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.left} onClick={() => change({ left: null })}>
                <Ban class="size-4" />
                {t("None")}
              </button>
              <For each={leftsOf(props.pictures)}>
                {(one) => <PictureTile picture={one} input={props.input} active={props.design.left === one.id} onClick={() => change({ left: one.id })} onForget={() => forget(one.id)} />}
              </For>
              <UploadTile accept={CUTOUT_ACCEPT} label={t("Add someone")} disabled={!!busy()} onFile={(file) => void keep(file, "left")} />
            </div>
          </div>

          <div class={SECTION}>
            <span class={LABEL}>{t(CHARACTER_NAMES[game()])}</span>
            <div role="group" aria-label={t("Game")} class="grid h-8 grid-cols-3 gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px]">
              <For each={GAMES}>
                {(one) => (
                  <button
                    type="button"
                    aria-pressed={game() === one}
                    class={cx(
                      "rounded-sm text-[13px] font-medium outline-none focus-ring",
                      game() === one ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)",
                    )}
                    onClick={() => (setGame(one), setQuery(""))}
                  >
                    {GAME_NAMES[one]}
                  </button>
                )}
              </For>
            </div>
            <label class="relative block">
              <Search class="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input class={cx(FIELD, "pl-8")} value={query()} placeholder={t("Search")} aria-label={t("Search")} onInput={(event) => setQuery(event.currentTarget.value)} />
            </label>
            <div class="-m-1 max-h-[14.5rem] overflow-y-auto p-1">
              <div class="grid grid-cols-6 gap-1.5">
                <Show when={!query()}>
                  <button type="button" class={cx(CELL, "aspect-square", !props.design.character && cx(PICKED, "text-foreground"))} aria-pressed={!props.design.character} title={t("None")} aria-label={t("None")} onClick={() => pick(null)}>
                    <Ban class="size-4" />
                  </button>
                </Show>
                <Show when={characters() !== undefined} fallback={<For each={Array.from({ length: 17 })}>{() => <span class={cx(CELL, "aspect-square animate-pulse")} />}</For>}>
                  <For each={listed()} fallback={<p class="col-span-6 py-3 text-center text-[12px] text-muted-foreground">{t("Nobody by that name.")}</p>}>
                    {(one) => (
                      <button type="button" title={one.name} aria-label={one.name} aria-pressed={isPicked(one)} class={cx(CELL, "aspect-square", isPicked(one) && PICKED)} onClick={() => pick(one)}>
                        <img src={one.icon} alt="" loading="lazy" class="size-full object-cover" draggable={false} />
                      </button>
                    )}
                  </For>
                </Show>
              </div>
            </div>
          </div>

          <div class={SECTION}>
            <div class="flex items-center justify-between gap-3">
              <span class={LABEL}>{t("Background")}</span>
              <Segmented label={t("Background")} options={LAYOUTS} value={props.design.split ? "split" : "whole"} onChange={setLayout} />
            </div>
            <Show when={props.design.split} fallback={sources("main")}>
              <span class="text-[12px] text-muted-foreground">{t("Left")}</span>
              {sources("split")}
              <span class="text-[12px] text-muted-foreground">{t("Right")}</span>
              {sources("main")}
            </Show>
            <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
              <Segmented label={t("Background")} options={SHADES} value={props.design.backdrop.shade} onChange={(shade) => setBackdrop({ shade })} />
              <button
                type="button"
                aria-pressed={props.design.backdrop.blur}
                class={cx(CELL, "h-8 px-4 text-[13px]", props.design.backdrop.blur ? "bg-(--plane-layer-transparent-active) text-foreground" : "border border-(--plane-border-subtle) bg-transparent")}
                onClick={() => setBackdrop({ blur: !props.design.backdrop.blur })}
              >
                {t("Blur")}
              </button>
            </div>
            <SliderRow
              label={t("Zoom")}
              value={Math.round(props.design.backdrop.zoom * 100)}
              min={100}
              max={MOST_ZOOM * 100}
              step={5}
              values={<span class="text-xs text-foreground tabular-nums">{Math.round(props.design.backdrop.zoom * 100)}%</span>}
              onChange={(value) => setBackdrop({ zoom: value / 100 }, "zoom")}
            />
          </div>

          <Show when={busy()}>
            <p class="px-6 pb-5 text-[13px] text-muted-foreground max-lg:px-4" role="status">
              {busy()}
            </p>
          </Show>
        </div>
        <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">{props.footer}</div>
      </aside>
    </div>
  );
}

function WordsField(props: { label: string; value: string; most: number; onInput(value: string): void }): JSX.Element {
  return (
    <label class="relative block">
      <input class={cx(FIELD, "pr-24")} value={props.value} maxlength={props.most} aria-label={props.label} onInput={(event) => props.onInput(event.currentTarget.value)} />
      <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-(--plane-text-placeholder)">{props.label}</span>
    </label>
  );
}

/**
 * What `fetch` gives for `source`, fetched again when it changes. A resource would suspend the page around the
 * editor on every fetch, blanking it. Until the first answer, and with `clear` while a new one loads, it's undefined.
 */
function settled<S, T>(source: () => S, fetch: (source: S) => Promise<T>, clear = false) {
  const [value, setValue] = createSignal<T>();
  let turn = 0;
  createEffect(
    on(source, (one) => {
      const mine = ++turn;
      if (clear) setValue(undefined);
      void fetch(one).then((next) => mine === turn && setValue(() => next));
    }),
  );
  return value;
}

/** A picture's address, loaded again whenever `load` asks for a different one. */
function useUrl(load: () => Promise<string | null>) {
  const url = settled(load, (loading) => loading.catch(() => null));
  return () => url() ?? null;
}

function PictureTile(props: { picture: ThumbPicture; input: ThumbInput; active: boolean; onClick(): void; onForget(): void }): JSX.Element {
  const url = useUrl(() => props.input.sources.picture(props.picture.id));
  return (
    <div class="group relative">
      <button type="button" title={props.picture.name} aria-label={props.picture.name} aria-pressed={props.active} class={cx(CELL, "aspect-square w-full", props.active && PICKED)} onClick={() => props.onClick()}>
        <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-cover object-top" draggable={false} />}</Show>
      </button>
      <button
        type="button"
        class="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-(--plane-layer-1) text-muted-foreground shadow ring-1 ring-(--plane-border-subtle) outline-none group-hover:grid hover:text-foreground focus-visible:grid focus-ring"
        aria-label={t("Remove {name}", { name: props.picture.name })}
        title={t("Remove {name}", { name: props.picture.name })}
        onClick={() => props.onForget()}
      >
        <Icon name="close-remove-small" class="size-3" />
      </button>
    </div>
  );
}

function UploadTile(props: { accept: string; label: string; disabled?: boolean; onFile(file: File): void }): JSX.Element {
  return (
    <label class={cx(CELL, ADD, "aspect-square", props.disabled && "pointer-events-none opacity-50")} title={props.label}>
      <Plus class="size-4" />
      <span class="sr-only">{props.label}</span>
      <FileInput accept={props.accept} disabled={props.disabled} onFile={props.onFile} />
    </label>
  );
}

export function FileInput(props: { accept: string; disabled?: boolean; onFile(file: File): void }): JSX.Element {
  return (
    <input
      type="file"
      accept={props.accept}
      class="sr-only"
      disabled={props.disabled}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) props.onFile(file);
      }}
    />
  );
}

export const TOOL = "grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-40";
export const mod = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform) ? "⌘" : "Ctrl+";

export function Segmented<T extends string>(props: { label: string; options: { value: T; label: string }[]; value: T; class?: string; onChange(value: T): void }): JSX.Element {
  return (
    <div role="group" aria-label={props.label} class={cx("grid h-8 gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px]", props.class)} style={{ "grid-template-columns": `repeat(${props.options.length}, minmax(0, 1fr))` }}>
      <For each={props.options}>
        {(one) => (
          <button
            type="button"
            aria-pressed={props.value === one.value}
            class={cx("rounded-sm px-2.5 text-[13px] font-medium whitespace-nowrap outline-none focus-ring", props.value === one.value ? "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)" : "text-(--plane-text-secondary) hover:text-(--plane-text-primary)")}
            onClick={() => props.onChange(one.value)}
          >
            {t(one.label)}
          </button>
        )}
      </For>
    </div>
  );
}

/** What a zoomed-in background shows, as a frame over its tile: drag it to choose. */
function Framer(props: { share: { w: number; h: number }; aim: { x: number; y: number }; drag(): string; onFrame(x: number, y: number, key: string): void }): JSX.Element {
  let area!: HTMLDivElement;
  const across = (value: number) => Math.min(1 - props.share.w / 2, Math.max(props.share.w / 2, value));
  const down = (value: number) => Math.min(1 - props.share.h / 2, Math.max(props.share.h / 2, value));
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const bounds = area.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY, at: [across(props.aim.x), down(props.aim.y)] };
    const key = props.drag();
    const onMove = (next: PointerEvent) => props.onFrame(across(from.at[0] + (next.clientX - from.x) / bounds.width), down(from.at[1] + (next.clientY - from.y) / bounds.height), key);
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };
  return (
    <div ref={area} class="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
      <div
        class="pointer-events-auto absolute cursor-move touch-none rounded-[3px] shadow-[0_0_0_999px_rgb(0_0_0/0.5)] outline-[1.5px] outline-white"
        style={{
          left: `${(across(props.aim.x) - props.share.w / 2) * 100}%`,
          top: `${(down(props.aim.y) - props.share.h / 2) * 100}%`,
          width: `${props.share.w * 100}%`,
          height: `${props.share.h * 100}%`,
        }}
        title={t("Drag to choose what shows")}
        onPointerDown={onDown}
      />
    </div>
  );
}

/** The thumbnail where people will meet it: a home-page card and a row of Up next, at YouTube's sizes, with the video's length on it. */
/** The thumbnail where YouTube shows it: a home-page card and an Up next row, with the video's length on it. */
export function OnYouTube(props: { design: VodThumb; input: ThumbInput }): JSX.Element {
  const length = () => {
    const span = props.input.sources.span;
    return clockOf(span ? span.end - span.start : 3 * 3600 + 14 * 60 + 5);
  };
  const title = () => props.input.facts.title || t("Your stream's title");
  const badge = () => (
    <span class="absolute right-[calc(var(--u)*4)] bottom-[calc(var(--u)*4)] rounded-[calc(var(--u)*4)] bg-black/75 px-[calc(var(--u)*4)] text-[calc(var(--u)*11.3)] leading-[1.5] font-medium text-white tabular-nums">{length()}</span>
  );
  // Sized in --u, a thousandth of the panel's width, so the page grows with the screen; on a phone it stays as YouTube's.
  return (
    <div class="@container w-full overflow-hidden rounded-xl bg-(--plane-layer-1)">
      <div class="flex aspect-video w-full flex-wrap content-center items-start justify-center gap-x-[calc(var(--u)*38)] gap-y-8 p-6 [--u:calc(100cqw/1000)] max-lg:aspect-auto max-lg:[--u:1.06px]">
        <figure class="flex w-[calc(var(--u)*340)] max-w-full flex-col gap-[calc(var(--u)*11.3)]">
          <figcaption class="text-[calc(var(--u)*11.3)] text-muted-foreground">{t("Home")}</figcaption>
          <div class="relative">
            <ThumbnailPreview design={props.design} input={props.input} class="block rounded-[calc(var(--u)*11.3)]" />
            {badge()}
          </div>
          <div class="flex gap-[calc(var(--u)*11.3)]">
            <Show when={props.input.picture} fallback={<span class="size-[calc(var(--u)*34)] shrink-0 rounded-full bg-(--plane-layer-3)" />}>
              {(src) => <img src={src()} alt="" referrerpolicy="no-referrer" class="size-[calc(var(--u)*34)] shrink-0 rounded-full object-cover" />}
            </Show>
            <div class="flex min-w-0 flex-col gap-[calc(var(--u)*4)]">
              <p class="line-clamp-2 text-[calc(var(--u)*15)] leading-[1.375] font-medium text-foreground">{title()}</p>
              <p class="truncate text-[calc(var(--u)*13.2)] text-muted-foreground">{props.input.facts.channel}</p>
            </div>
          </div>
        </figure>
        <figure class="flex w-[calc(var(--u)*380)] max-w-full flex-col gap-[calc(var(--u)*11.3)]">
          <figcaption class="text-[calc(var(--u)*11.3)] text-muted-foreground">{t("Up next")}</figcaption>
          <div class="flex gap-[calc(var(--u)*7.5)]">
            <div class="relative w-[calc(var(--u)*158)] shrink-0">
              <ThumbnailPreview design={props.design} input={props.input} class="block rounded-[calc(var(--u)*7.5)]" />
              {badge()}
            </div>
            <div class="flex min-w-0 flex-col gap-[calc(var(--u)*4)]">
              <p class="line-clamp-2 text-[calc(var(--u)*13.2)] leading-[1.43] font-medium text-foreground">{title()}</p>
              <p class="truncate text-[calc(var(--u)*11.3)] text-muted-foreground">{props.input.facts.channel}</p>
            </div>
          </div>
        </figure>
      </div>
    </div>
  );
}

export const TILE_LABEL = "absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/75 to-transparent px-1.5 pt-3 pb-1 text-left text-[11px] leading-none text-white tabular-nums";

function StreamTile(props: { url: () => Promise<string | null>; label: string; active: boolean; onClick(): void }): JSX.Element {
  const url = useUrl(props.url);
  return (
    <button type="button" aria-pressed={props.active} class={cx(CELL, "aspect-video w-full", props.active && PICKED)} onClick={() => props.onClick()}>
      <Show when={url()}>{(src) => <img src={src()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />}</Show>
      <span class={TILE_LABEL}>{props.label}</span>
    </button>
  );
}

/** Your own picture as the background: the one chosen, or a place to add one. */
function BackgroundTile(props: { url: (() => Promise<string | null>) | null; active: boolean; disabled: boolean; onFile(file: File): void }): JSX.Element {
  const url = useUrl(() => props.url?.() ?? Promise.resolve(null));
  return (
    <label class={cx(CELL, "aspect-video w-full cursor-pointer", !props.url && ADD, props.active && PICKED, props.disabled && "pointer-events-none opacity-50")} title={t("Your picture")}>
      <Show
        when={props.url && url()}
        fallback={
          <>
            <Plus class="size-4" />
            <span class="text-[11px]">{t("Your picture")}</span>
          </>
        }
      >
        {(src) => (
          <>
            <img src={src()} alt="" class="absolute inset-0 size-full object-cover" draggable={false} />
            <span class={TILE_LABEL}>{t("Your picture")}</span>
          </>
        )}
      </Show>
      <FileInput accept="image/jpeg,image/png,image/webp" disabled={props.disabled} onFile={props.onFile} />
    </label>
  );
}

/** One of the stream's seek-bar frames, cut from its sheet. */
function SheetFrame(props: { board: Storyboard; seconds: number }): JSX.Element {
  const style = () => {
    const found = peekOf(props.board, props.seconds);
    if (!found) return undefined;
    return {
      "background-image": `url("${found.sheet}")`,
      "background-size": `${found.cols * 100}% ${found.rows * 100}%`,
      "background-position": `${found.cols > 1 ? (found.col / (found.cols - 1)) * 100 : 0}% ${found.rows > 1 ? (found.row / (found.rows - 1)) * 100 : 0}%`,
    };
  };
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-no-repeat" style={style()} />;
}

function FetchedFrame(props: { url: () => Promise<string | null> }): JSX.Element {
  const url = useUrl(props.url);
  return <span class="block h-full min-w-0 flex-1 bg-(--plane-layer-3) bg-cover bg-center" style={url() ? { "background-image": `url("${url()}")` } : undefined} />;
}

/**
 * The part's frames under the thumbnail: drag along them to pick the background's moment, which shows on the
 * thumbnail as you go when the stream has a storyboard; the arrows nudge it a second at a time.
 */
function FrameStrip(props: {
  label: string;
  board: Storyboard | null;
  start: number;
  length: number;
  /** Where the background is now, 0 to 1 through the part; null when it's your own picture. */
  at: number | null;
  frame(share: number): Promise<string | null>;
  onPeek(share: number | null): void;
  onPick(share: number): void;
}): JSX.Element {
  let strip!: HTMLDivElement;
  const shareAt = (x: number) => {
    const box = strip.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left) / box.width));
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    strip.focus({ preventScroll: true });
    strip.setPointerCapture(event.pointerId);
    props.onPeek(shareAt(event.clientX));
    const onMove = (next: PointerEvent) => props.onPeek(shareAt(next.clientX));
    const onUp = (last: PointerEvent) => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPick(shareAt(last.clientX));
    };
    const onCancel = () => {
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onCancel);
      props.onPeek(null);
    };
    strip.addEventListener("pointermove", onMove);
    strip.addEventListener("pointerup", onUp);
    strip.addEventListener("pointercancel", onCancel);
  };
  const nudge = (seconds: number) => props.onPick((props.at ?? 0.5) + seconds / props.length);
  const onKey = (event: KeyboardEvent) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!by) return;
    event.preventDefault();
    nudge(by * (event.shiftKey ? 10 : 1));
  };
  const count = () => (props.board ? STRIP_FRAMES : FETCHED_FRAMES);
  const middles = () => Array.from({ length: count() }, (_, index) => (index + 0.5) / count());
  const STEP = "grid size-7 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring";
  return (
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-3">
        <span class={LABEL}>{props.label}</span>
        <div class="flex items-center gap-1">
          <button type="button" class={STEP} aria-label={t("A second earlier")} title={t("A second earlier")} onClick={() => nudge(-1)}>
            <ChevronLeft class="size-4" />
          </button>
          <span class="min-w-14 text-center text-[13px] text-foreground tabular-nums">{props.at === null ? "–" : clockOf(props.start + props.at * props.length)}</span>
          <button type="button" class={STEP} aria-label={t("A second later")} title={t("A second later")} onClick={() => nudge(1)}>
            <ChevronRight class="size-4" />
          </button>
        </div>
      </div>
      <div
        ref={strip}
        tabindex="0"
        role="slider"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((props.at ?? 0) * 100)}
        aria-valuetext={props.at === null ? undefined : clockOf(props.start + props.at * props.length)}
        class="relative flex h-14 cursor-pointer touch-none overflow-hidden rounded-lg outline-none select-none focus-ring"
        onPointerDown={onDown}
        onKeyDown={onKey}
      >
        <For each={middles()}>{(share) => (props.board ? <SheetFrame board={props.board} seconds={props.start + share * props.length} /> : <FetchedFrame url={() => props.frame(share)} />)}</For>
        <Show when={props.at !== null}>
          <span class="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35),0_0_8px_rgb(0_0_0/0.5)]" style={{ left: `${(props.at ?? 0) * 100}%` }} />
        </Show>
      </div>
    </div>
  );
}
