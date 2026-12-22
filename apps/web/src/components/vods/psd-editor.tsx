/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import ArrowLeft from "lucide-solid/icons/arrow-left";
import Check from "lucide-solid/icons/check";
import CornerLeftDown from "lucide-solid/icons/corner-left-down";
import Crop from "lucide-solid/icons/crop";
import Download from "lucide-solid/icons/download";
import Eraser from "lucide-solid/icons/eraser";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import GripVertical from "lucide-solid/icons/grip-vertical";
import ImagePlus from "lucide-solid/icons/image-plus";
import ImageUp from "lucide-solid/icons/image-up";
import Info from "lucide-solid/icons/info";
import Redo2 from "lucide-solid/icons/redo-2";
import RotateCcw from "lucide-solid/icons/rotate-ccw";
import Trash from "lucide-solid/icons/trash";
import Type from "lucide-solid/icons/type";
import Undo2 from "lucide-solid/icons/undo-2";
import { For, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { SliderRow } from "@/components/ui/slider-row";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { ownFonts, pickOwnFont } from "@/lib/own-fonts";
import { STILL, boxUnder, extentOf, fontLabel, fontsWanted, isAdded, isReplaceable, isShown, isSlanted, keepsMask, keptInside, layersOf, restacked, shifted, shiftsOf, slotsOf, unshifted, unstacked, withCutout, withoutAdded, type Box, type PsdAddedText, type PsdDesign, type PsdLayer, type PsdMove, type PsdPiece, type PsdSet, type Shift, type Spot } from "@/lib/psd-template";
import { CORNERS, SNAP, anchorOf, pulled, snapOf, type Corner } from "@/lib/thumb-drag";
import { uploadPicture } from "@/lib/vod-studio";
import { SWATCHES, cutOutPhoto, setAddedText, thumbFontFor, thumbnailJpeg, type ThumbInput } from "@/lib/vod-thumbnail";

import { ThumbFontSelect } from "./thumb-font-select";
import { ACTION, LABEL, OptionGrid, SECTION, TOOL, Workspace, mod, optionClass, type ThumbView } from "./thumb-workspace";
import { CELL, CornerHandle, FIELD, FileInput, MARGIN, OnYouTube, PICKED, TILE_LABEL, ThumbnailPreview, percent } from "./thumbnail-editor";

const COLORS = ["#ffffff", "#111214", ...SWATCHES];
type Outline = "none" | "white" | "black";
const OUTLINES: { value: Outline; label: string }[] = [
  { value: "none", label: msg("None") },
  { value: "white", label: msg("White") },
  { value: "black", label: msg("Black") },
];
const OUTLINE_COLORS: Record<Outline, string | null> = { none: null, white: "#ffffff", black: "#111214" };
/** How added words start out. */
const NEW_TEXT: Omit<PsdAddedText, "value"> = { font: "Montserrat", size: 90, matrix: [1, 0, 0, 1, 0, 0], align: "center", color: "#ffffff", capitals: false, lineHeight: 96, width: 0, outline: null, shadow: true };
/** Pictures a replacement is kept to, so a phone photo doesn't go up at full size. */
const MOST_SIDE = 1600;
/** The smallest a layer is made, in thumbnail pixels across. */
const LEAST_SIDE = 16;

/**
 * A template from the person's own Photoshop file, filled in for one video: its words and pictures on the left, or the
 * picked layer's own controls, the thumbnail in the middle, and every layer on the right. Drop a picture on the
 * thumbnail to replace the one under it.
 */
export function PsdEditor(props: { design: PsdDesign; input: ThumbInput; top?: JSX.Element; footer: JSX.Element; onChange(design: PsdDesign): void }) {
  const template = createMemo(() => props.design.template);
  const slots = createMemo(() => slotsOf(template()));
  /** The layer whose new picture is on its way, and how far along it is. */
  const [replacing, setReplacing] = createSignal<{ path: string; message: string; progress: number | null } | null>(null);
  const busy = () => !!replacing();
  const [view, setView] = createSignal<ThumbView>("edit");
  const [target, setTarget] = createSignal<PsdLayer | null>(null);

  // Undo keeps whole designs; a run of typing in one field undoes together.
  const [past, setPast] = createSignal<string[]>([]);
  const [future, setFuture] = createSignal<string[]>([]);
  let lastKey: string | null = null;
  let changedAt = 0;
  const change = (patch: Partial<PsdDesign>, key?: string) => {
    const now = performance.now();
    if (!(key !== undefined && key === lastKey && now - changedAt < 1500)) setPast((list) => [...list.slice(-99), JSON.stringify(props.design)]);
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
    props.onChange(JSON.parse(list.at(-1)!) as PsdDesign);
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

  const show = (layer: PsdLayer, shown: boolean, set?: PsdSet) => {
    const next = { ...props.design.shown, [layer.path]: shown };
    if (set?.one && shown) for (const other of set.items) if (other !== layer) next[other.path] = false;
    change({ shown: next });
  };
  const addedText = (path: string) => props.design.added.find((one) => one.path === path)?.text ?? null;
  const setText = async (path: string, patch: Partial<PsdAddedText>, slanted?: boolean, key?: string) => {
    const before = props.design.added.find((one) => one.path === path);
    if (!before?.text) return;
    const { x, y, w, h } = before.place;
    const laid = await setAddedText({ ...before.text, ...patch }, slanted ?? isSlanted(before.text), { x: x + w / 2, y: y + h / 2 });
    // Without a letter left there's nothing to measure: the words keep their place for the next one.
    change({ added: props.design.added.map((one) => (one.path === path && one.text ? { ...one, ...(laid ?? { text: { ...one.text, ...patch } }) } : one)) }, key);
  };
  const setWords = (layer: PsdLayer, value: string) => (addedText(layer.path) ? void setText(layer.path, { value }, undefined, `words-${layer.path}`) : change({ words: { ...props.design.words, [layer.path]: value } }, `words-${layer.path}`));
  const putBack = (layer: PsdLayer) => {
    const pictures = { ...props.design.pictures };
    delete pictures[layer.path];
    change({ pictures });
  };
  const replace = async (layer: PsdLayer, file: File) => {
    if (replacing()) return;
    const status = (message: string, progress: number | null = null) => setReplacing({ path: layer.path, message, progress });
    status(t("Getting your picture ready…"));
    try {
      const blob = layer.cutout
        ? await cutOutPhoto(file, async (image) => {
            status(t("Removing the background…"));
            return (await removeImageBackground(image, { onProgress: (step) => status(t(step.message), step.progress) })).blob;
          })
        : await smaller(file);
      status(t("Getting your picture ready…"));
      const id = await uploadPicture(blob);
      // Loaded before it's swapped in, so the old picture doesn't vanish while the new one downloads.
      const url = await props.input.sources.picture(id).catch(() => null);
      if (url) await imageFrom(url);
      change({ pictures: { ...props.design.pictures, [layer.path]: id }, shown: { ...props.design.shown, [layer.path]: true } });
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("That picture couldn't be added"), { description: cutoutError(error) });
    } finally {
      setReplacing(null);
    }
  };

  /** Puts `file` over the whole file, middled on `at` or the thumbnail's middle, and picks it to move. */
  const add = async (file: File, at?: { x: number; y: number }) => {
    if (replacing()) return;
    const path = `+${crypto.randomUUID().slice(0, 8)}`;
    setReplacing({ path, message: t("Getting your picture ready…"), progress: null });
    try {
      const id = await uploadPicture(await smaller(file));
      const url = await props.input.sources.picture(id).catch(() => null);
      const image = url ? await imageFrom(url) : null;
      if (!image) throw new Error(t("That picture couldn't be read."));
      const { width, height } = props.design.template;
      const scale = Math.min(1, (width * 0.5) / image.naturalWidth, (height * 0.6) / image.naturalHeight);
      const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
      const middle = at ?? { x: width / 2, y: height / 2 };
      const place = { x: Math.min(width - w, Math.max(0, middle.x - w / 2)), y: Math.min(height - h, Math.max(0, middle.y - h / 2)), w, h };
      const name = file.name.replace(/\.[^.]+$/, "") || t("Picture");
      change({ pictures: { ...props.design.pictures, [path]: id }, added: [...props.design.added, { path, name, place }] });
      setPicked(path);
    } catch (error) {
      toast.error(t("That picture couldn't be added"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setReplacing(null);
    }
  };
  /** Puts words over the whole file, ready to be typed over. */
  const addText = async () => {
    const { width, height } = props.design.template;
    const laid = await setAddedText({ ...NEW_TEXT, value: t("Your text") }, false, { x: width / 2, y: height / 2 });
    if (!laid) return;
    const path = `+${crypto.randomUUID().slice(0, 8)}`;
    change({ added: [...props.design.added, { path, name: t("Text"), ...laid }] });
    setPicked(path);
    editWords();
  };
  /** Takes the background off the person's own picture at `path`. */
  const cutOut = async (path: string) => {
    const from = props.design.pictures[path];
    if (replacing() || !from) return;
    const status = (message: string, progress: number | null = null) => setReplacing({ path, message, progress });
    status(t("Removing the background…"));
    try {
      const url = await props.input.sources.picture(from);
      if (!url) throw new Error("no picture");
      const { blob } = await removeImageBackground(await (await fetch(url)).blob(), { onProgress: (step) => status(t(step.message), step.progress) });
      const id = await uploadPicture(blob);
      const cut = await props.input.sources.picture(id).catch(() => null);
      if (cut) await imageFrom(cut);
      // Removed, replaced or undone while it was being cut out.
      if (props.design.pictures[path] !== from) return;
      change(withCutout(props.design, path, id));
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("Couldn't remove the background"), { description: cutoutError(error) });
    } finally {
      setReplacing(null);
    }
  };
  /** The picture `path`'s cut-out was made from, when it's one. */
  const originalOf = (path: string): string | undefined => props.design.originals[props.design.pictures[path] ?? ""];
  const toggleBackground = (path: string) => {
    const original = originalOf(path);
    if (original) change({ pictures: { ...props.design.pictures, [path]: original } });
    else void cutOut(path);
  };
  const remove = (path: string) => {
    change(withoutAdded(props.design, path));
    setPicked(null);
  };

  const [saving, setSaving] = createSignal(false);
  const download = async () => {
    setSaving(true);
    try {
      const blob = await thumbnailJpeg(props.design, props.input);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${props.design.template.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "thumbnail"}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (error) {
      toast.error(t("That thumbnail couldn't be made"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  let stage!: HTMLDivElement;
  // The template's sheets, kept to tell whether a picture covers the pointer or only its box does.
  const sheets = new Map<string, HTMLImageElement | null>();
  createEffect(() => {
    for (const sheet of props.design.template.sheets)
      if (!sheets.has(sheet.id)) {
        sheets.set(sheet.id, null);
        void props.input.sources
          .picture(sheet.id)
          .catch(() => null)
          .then((url) => (url ? imageFrom(url) : null))
          .then((image) => sheets.set(sheet.id, image));
      }
  });
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const shifts = createMemo(() => shiftsOf(props.design));
  const layers = createMemo(() => {
    const found = new Map<string, { layer: PsdLayer; parent: PsdLayer | null; /** What it goes along with: the layer it's clipped to, or its group. */ outer: PsdLayer | null }>();
    const visit = (list: readonly PsdLayer[], parent: PsdLayer | null) => {
      let base = parent;
      for (const layer of list) {
        found.set(layer.path, { layer, parent, outer: layer.clip ? base : parent });
        if (!layer.clip) base = layer;
        if (layer.children) visit(layer.children, layer);
      }
    };
    visit(layersOf(props.design), null);
    return found;
  });
  /** Whether `layer` draws at the thumbnail's `x`, `y`: inside its box, and, for its own pixels, not where they're clear. */
  const covers = (layer: PsdLayer, x: number, y: number) => {
    const at = unshifted(shifts().get(layer.path) ?? { s: 1, x: 0, y: 0 }, x, y);
    const replaced = !!props.design.pictures[layer.path];
    const box = replaced || (layer.text && !layer.piece) ? layer.place : layer.piece;
    if (!box || at.x < box.x || at.y < box.y || at.x >= box.x + box.w || at.y >= box.y + box.h) return false;
    /** `channel` of the sheet pixel `from` has at the pointer: 3 for a layer's alpha, 0 for a mask's grey. */
    const level = (from: PsdPiece, channel: number) => {
      const sheet = sheets.get(props.design.template.sheets[from.sheet]?.id ?? "");
      if (!sheet || !probe) return 255;
      probe.clearRect(0, 0, 1, 1);
      probe.drawImage(sheet, from.sx + Math.floor(at.x - from.x), from.sy + Math.floor(at.y - from.y), 1, 1, 0, 0, 1, 1);
      try {
        return probe.getImageData(0, 0, 1, 1).data[channel];
      } catch {
        return 255;
      }
    };
    const mask = keepsMask(props.design, layer) ? layer.mask : undefined;
    if (mask) {
      const inside = at.x >= mask.x && at.y >= mask.y && at.x < mask.x + mask.w && at.y < mask.y + mask.h;
      if ((inside ? level(mask, 0) : mask.outside) <= 24) return false;
    }
    // Words are caught between their letters too.
    const piece = replaced || layer.text ? null : layer.piece;
    return !piece || level(piece, 3) > 24;
  };
  const pointOf = (event: MouseEvent) => {
    const rect = stage.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * props.design.template.width, y: ((event.clientY - rect.top) / rect.height) * props.design.template.height };
  };
  /** The topmost shown layer drawn under the pointer; `pictures` keeps to pictures, which a dropped picture replaces. */
  const layerAt = (event: MouseEvent, pictures = false): PsdLayer | null => {
    const { x, y } = pointOf(event);
    let found: PsdLayer | null = null;
    const visit = (list: readonly PsdLayer[]) => {
      for (const layer of list) {
        if (!isShown(props.design, layer)) continue;
        const grabbable = pictures ? isReplaceable(layer) : layer.kind === "picture" || layer.kind === "pixels" || layer.kind === "text";
        // Layers blended into what's under them, like a texture, and clipped ones are part of another; the click goes through.
        const box = layer.inside ? layers().get(layer.path)?.outer : null;
        if (grabbable && (!layer.clip || (box && isShown(props.design, box) && covers(box, x, y))) && layer.blend === "source-over" && covers(layer, x, y)) found = layer;
        if (layer.children) visit(layer.children);
      }
    };
    visit(layersOf(props.design));
    return found;
  };
  /** The file's own picture a dropped one replaces; over anything else, it's added. */
  const fileLayerAt = (event: MouseEvent) => {
    const layer = layerAt(event, true);
    return layer && !isAdded(props.design, layer.path) ? layer : null;
  };
  /** Where `path` is drawn on the thumbnail. */
  const boxOf = (path: string): Box | null => {
    const layer = layers().get(path)?.layer;
    const box = layer && extentOf(props.design, layer);
    const there = box ? shifted(shifts().get(path) ?? STILL, box) : null;
    const on = moving();
    return there && on?.path === path ? shifted(on.by, there) : there;
  };

  const [picked, setPicked] = createSignal<string | null>(null);
  const pick = (path: string) => (setPicked(path), stage?.focus({ preventScroll: true }));
  const pickedLayer = createMemo(() => layers().get(picked() ?? "")?.layer ?? null);
  const pickedShown = () => !!pickedLayer() && isShown(props.design, pickedLayer()!);
  let wordsField: HTMLInputElement | HTMLTextAreaElement | undefined;
  /** Into the picked words' field, all of them selected. */
  const editWords = () => pickedLayer()?.text && wordsField?.select();
  const [hovered, setHovered] = createSignal<string | null>(null);
  const [guides, setGuides] = createSignal<{ x: number | null; y: number | null }>({ x: null, y: null });
  /** The layer a drag has hold of, and how far it's come: the design hears of it once, when the drag ends. */
  const [moving, setMoving] = createSignal<{ path: string; by: Shift } | null>(null);
  const dragging = () => !!moving() && moving()!.by !== STILL;
  createEffect(() => {
    const path = picked();
    if (path && (!layers().has(path) || !boxOf(path))) setPicked(null);
  });
  const moveOf = (path: string): PsdMove => props.design.moves[path] ?? [0, 0, 1];
  const setMove = (path: string, move: PsdMove | null, key?: string) => {
    const moves = { ...props.design.moves };
    if (move && (move[0] || move[1] || move[2] !== 1)) moves[path] = move;
    else delete moves[path];
    change({ moves }, key);
  };
  /** How much bigger what's around `path` makes it, so a move on the thumbnail is the same move inside it. */
  const outerScale = (path: string) => {
    const outer = layers().get(path)?.outer;
    return outer ? (shifts().get(outer.path)?.s ?? 1) : 1;
  };
  const under = createMemo(() => (picked() ? boxUnder(props.design, picked()!) : null));
  /** Keeps the picture at `path` inside the box under it, or lets it out, still right over the box. */
  const toggleInside = (path: string) => {
    const layer = layers().get(path);
    if (!layer?.layer.inside) change(keptInside(props.design, path));
    else if (layer.outer) change(restacked(props.design, path, { group: layer.parent?.path ?? "", under: layer.outer.path }));
  };
  /** `path` made `by` times bigger, staying put at `anchor` (0 to 1 across and down its box): the middle unless a corner's held. */
  const resized = (path: string, from: PsdMove, box: Box, by: number, anchor: [number, number]): PsdMove => {
    const factor = Math.max(LEAST_SIDE / Math.max(1, box.w), by);
    const outer = outerScale(path);
    const dx = (box.w * (factor - 1) * (0.5 - anchor[0])) / outer;
    const dy = (box.h * (factor - 1) * (0.5 - anchor[1])) / outer;
    return [from[0] + dx, from[1] + dy, from[2] * factor];
  };
  /**
   * Drags `path` on the thumbnail, snapping to the middle and the edges unless Alt is held; a corner resizes from
   * the opposite one. A press that goes nowhere picks `clicked`.
   */
  const drag = (event: PointerEvent, path: string, corner: Corner | null, clicked = path) => {
    const box = boxOf(path);
    if (!box || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setPicked(path);
    stage.focus({ preventScroll: true });
    const from = { x: event.clientX, y: event.clientY };
    const start = moveOf(path);
    const scale = props.design.template.width / stage.getBoundingClientRect().width;
    const outer = outerScale(path);
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const { width, height } = props.design.template;
    let end: PsdMove | null = null;
    // Drawn from now, so the picture is ready to go by the time the pointer has.
    setMoving({ path, by: STILL });
    const onMove = (next: PointerEvent) => {
      // A click that wobbles a pixel or two picks the layer without moving it.
      if (!dragging() && Math.hypot(next.clientX - from.x, next.clientY - from.y) < 4) return;
      let dx = (next.clientX - from.x) * scale;
      let dy = (next.clientY - from.y) * scale;
      if (corner) {
        const anchor = anchorOf(corner);
        end = resized(path, start, box, pulled(box, corner, dx, dy), anchor);
        const s = end[2] / start[2];
        return setMoving({ path, by: { s, x: (box.x + box.w * anchor[0]) * (1 - s), y: (box.y + box.h * anchor[1]) * (1 - s) } });
      }
      const across = next.altKey ? null : snapOf(box.x + dx, box.w, width, MARGIN * width, SNAP * scale);
      const down = next.altKey ? null : snapOf(box.y + dy, box.h, height, MARGIN * width, SNAP * scale);
      // Whole pixels, so what's moved stays as sharp as it was.
      dx = Math.round(dx + (across?.by ?? 0));
      dy = Math.round(dy + (down?.by ?? 0));
      end = [start[0] + dx / outer, start[1] + dy / outer, start[2]];
      batch(() => {
        setGuides({ x: across?.at ?? null, y: down?.at ?? null });
        setMoving({ path, by: { s: 1, x: dx, y: dy } });
      });
    };
    const onUp = () => {
      batch(() => {
        setMoving(null);
        if (end) setMove(path, end);
        else setPicked(clicked);
      });
      setGuides({ x: null, y: null });
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };
  const grab = (event: PointerEvent) => {
    const layer = layerAt(event);
    if (!layer) return setPicked(null);
    drag(event, layer.path, null);
  };
  /** A press on the picked layer's box: a picked group goes as one, but anything else on top is grabbed itself. */
  const grabAgain = (event: PointerEvent, path: string) => {
    const under = layerAt(event)?.path ?? path;
    let at: string | undefined = under;
    while (at && at !== path) at = layers().get(at)?.parent?.path;
    drag(event, at ?? under, null, under);
  };
  const setSize = (path: string, size: number) => {
    const box = boxOf(path);
    const move = moveOf(path);
    if (box) setMove(path, resized(path, move, box, size / move[2], [0.5, 0.5]), `size-${path}`);
  };
  const onKey = (event: KeyboardEvent) => {
    const path = picked();
    if (!path) return;
    if (event.key === "Escape") return setPicked(null);
    if ((event.key === "Delete" || event.key === "Backspace") && isAdded(props.design, path)) return remove(path);
    if (!pickedShown()) return;
    const step = event.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!by) return;
    event.preventDefault();
    const move = moveOf(path);
    const outer = outerScale(path);
    setMove(path, [move[0] + by[0] / outer, move[1] + by[1] / outer, move[2]], `nudge-${path}`);
  };
  /** The middle of a layer on the thumbnail, kept clear of its edges. */
  const middleOf = (path: string) => {
    const { width, height } = props.design.template;
    const box = boxOf(path) ?? { x: 0, y: 0, w: width, h: height };
    const clamp = (value: number, size: number, edge: number) => Math.min(size * (1 - edge), Math.max(size * edge, value));
    return { left: percent(clamp(box.x + box.w / 2, width, 0.22), width), top: percent(clamp(box.y + box.h / 2, height, 0.12), height) };
  };
  const along = (box: Box) => ({
    left: percent(box.x, props.design.template.width),
    top: percent(box.y, props.design.template.height),
    width: percent(box.w, props.design.template.width),
    height: percent(box.h, props.design.template.height),
  });

  const wanted = createMemo(() => fontsWanted(props.design, ownFonts()).filter((font) => !thumbFontFor(font)));
  const addFont = () => void pickOwnFont((message) => toast.error(t("That font couldn't be added"), { description: message }));
  const missing = () => props.design.template.missing;

  const words = (layer: () => PsdLayer, ref?: (field: HTMLInputElement | HTMLTextAreaElement) => void) => (
    <Show
      when={isAdded(props.design, layer().path)}
      fallback={
        <label class="relative block">
          <input
            ref={ref}
            class={cx(FIELD, !sameWords(layer().name, layer().text?.value ?? "") && "pr-28")}
            value={props.design.words[layer().path] ?? layer().text?.value ?? ""}
            maxlength={200}
            aria-label={layer().name}
            onInput={(event) => setWords(layer(), event.currentTarget.value)}
          />
          <Show when={!sameWords(layer().name, layer().text?.value ?? "")}>
            <span class="pointer-events-none absolute top-1/2 right-3 max-w-24 -translate-y-1/2 truncate text-[12px] text-(--plane-text-placeholder)">{layer().name}</span>
          </Show>
        </label>
      }
    >
      <textarea
        ref={ref}
        class={cx(FIELD, "h-auto resize-none py-[7px] leading-5")}
        rows={(layer().text?.value ?? "").split("\n").length}
        value={layer().text?.value ?? ""}
        maxlength={200}
        aria-label={t("Text")}
        onInput={(event) => setWords(layer(), event.currentTarget.value)}
      />
    </Show>
  );
  const fontNotes = () => (
              <For each={wanted()}>
                {(font) => (
                  <p class="flex gap-1.5 text-[12px] leading-[1.45] text-muted-foreground">
                    <Info class="mt-px size-3.5 shrink-0" />
                    <span>
                      {t("{font} isn't added yet, so the new words use a stand-in.", { font: fontLabel(font) })}{" "}
                      <button type="button" class="font-medium text-foreground underline underline-offset-2 outline-none focus-ring" onClick={addFont}>
                        {t("Add font")}
                      </button>
                    </span>
                  </p>
                )}
              </For>
  );
  /** The pictures that have a row of their own and its name, topmost first: the added ones, then each the file has just one of. */
  const singles = createMemo(
    () =>
      new Map([
        ...[...props.design.added].reverse().flatMap((one) => (one.text ? [] : [[one.path, one.name] as const])),
        ...slots().sets.filter((set) => set.items.length === 1).map((set) => [set.items[0].path, set.name] as const),
      ]),
  );
  /** Every layer of words, the added ones first. */
  const texts = createMemo(() => [...[...props.design.added].reverse().filter((one) => one.text), ...slots().words].map((one) => one.path));
  const groups = createMemo(() => slots().sets.filter((set) => set.items.length > 1));

  const everything = () => (
    <>
      <Show when={texts().length}>
        <div class={SECTION}>
          <span class={LABEL}>{t("Words")}</span>
          <For each={texts()}>{(path) => <Show when={layers().get(path)?.layer}>{(layer) => words(layer)}</Show>}</For>
          {fontNotes()}
        </div>
      </Show>
      <Show when={singles().size}>
        <div class={SECTION}>
          <span class={LABEL}>{t("Pictures")}</span>
          <div class="flex flex-col gap-1.5">
            <For each={[...singles().keys()]}>
              {(path) => (
                <Show when={layers().get(path)?.layer}>
                  {(layer) => (
                    <div class="flex items-center rounded-lg pr-1 inset-ring inset-ring-(--plane-border-subtle) transition-colors hover:bg-(--plane-layer-transparent-hover)">
                      <button type="button" class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1.5 text-left outline-none focus-ring" onClick={() => pick(path)}>
                        <span class={cx("relative size-11 shrink-0 overflow-hidden rounded-md bg-(--plane-layer-3)", !isShown(props.design, layer()) && "[&_canvas]:opacity-40")}>
                          <LayerPicture design={props.design} layer={layer()} input={props.input} />
                          <TileSpinner when={replacing()?.path === path} />
                        </span>
                        <span class="truncate text-[13px] text-foreground">{singles().get(path)}</span>
                      </button>
                      <Show
                        when={isAdded(props.design, path)}
                        fallback={
                          <label class={cx(TOOL, "focus-within:ring-2 focus-within:ring-(--plane-accent-primary)", busy() && "pointer-events-none opacity-40")} title={t("Replace picture")}>
                            <ImageUp class="size-4" />
                            <span class="sr-only">{t("Replace picture")}</span>
                            <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void replace(layer(), file)} />
                          </label>
                        }
                      >
                        <button type="button" class={TOOL} aria-label={t("Remove {name}", { name: singles().get(path) ?? "" })} title={t("Remove")} onClick={() => remove(path)}>
                          <Trash class="size-4" />
                        </button>
                      </Show>
                    </div>
                  )}
                </Show>
              )}
            </For>
          </div>
        </div>
      </Show>
      <For each={groups()}>
        {(set) => (
          <div class={SECTION}>
            <div class="flex items-center justify-between gap-3">
              <span class={cx(LABEL, "truncate")}>{set.name}</span>
              <span class="shrink-0 text-[12px] text-muted-foreground">
                {set.one ? t("Pick one") : t("{shown} of {count} shown", { shown: set.items.filter((one) => isShown(props.design, one)).length, count: set.items.length })}
              </span>
            </div>
            <div class={cx("grid gap-1.5", set.items.length > 4 && set.items.length % 4 !== 0 ? "grid-cols-5" : "grid-cols-4")}>
              <For each={set.items}>
                {(layer) => (
                  <div class="group relative">
                    <button
                      type="button"
                      title={layer.name}
                      aria-label={layer.name}
                      aria-pressed={isShown(props.design, layer)}
                      class={cx(CELL, "aspect-square w-full", isShown(props.design, layer) ? PICKED : "[&_canvas]:opacity-40")}
                      onClick={() => (set.one ? !isShown(props.design, layer) && show(layer, true, set) : show(layer, !isShown(props.design, layer), set))}
                    >
                      <LayerPicture design={props.design} layer={layer} input={props.input} />
                      <span class={TILE_LABEL}>{layer.name}</span>
                      <TileSpinner when={replacing()?.path === layer.path} />
                      <Show when={isShown(props.design, layer)}>
                        <span class="absolute top-1 right-1 grid size-4 place-items-center rounded-full bg-(--plane-accent-primary) text-white">
                          <Check class="size-3" stroke-width={3} />
                        </span>
                      </Show>
                    </button>
                    <div class="absolute top-1 left-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                      <label class="grid size-6 cursor-pointer place-items-center rounded-md bg-black/70 text-white outline-none focus-within:ring-2 focus-within:ring-(--plane-accent-primary)" title={t("Replace picture")}>
                        <ImageUp class="size-3.5" />
                        <span class="sr-only">{t("Replace picture")}</span>
                        <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void replace(layer, file)} />
                      </label>
                      <Show when={props.design.pictures[layer.path]}>
                        <button type="button" class="grid size-6 place-items-center rounded-md bg-black/70 text-white outline-none focus-ring" title={t("Put back")} aria-label={t("Put back")} onClick={() => putBack(layer)}>
                          <RotateCcw class="size-3.5" />
                        </button>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        )}
      </For>
    </>
  );

  /** How the added words at `path` look. */
  const textLook = (path: () => string, text: () => PsdAddedText) => {
    const custom = () => !COLORS.includes(text().color);
    const outline = (): Outline => OUTLINES.find((one) => OUTLINE_COLORS[one.value] === text().outline)?.value ?? "none";
    return (
      <>
        <div class={SECTION}>
          <span class={LABEL}>{t("Font")}</span>
          <ThumbFontSelect label={t("Font")} value={text().font} onChange={(font) => void setText(path(), { font })} />
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" aria-pressed={isSlanted(text())} class={optionClass(isSlanted(text()))} onClick={() => void setText(path(), {}, !isSlanted(text()))}>
              {t("Slanted")}
            </button>
            <button type="button" aria-pressed={text().shadow} class={optionClass(text().shadow)} onClick={() => void setText(path(), { shadow: !text().shadow })}>
              {t("Shadow")}
            </button>
          </div>
        </div>
        <div class={SECTION}>
          <span class={LABEL}>{t("Colour")}</span>
          <div class="grid grid-cols-6 gap-1.5">
            <For each={COLORS}>
              {(color) => (
                <button type="button" aria-label={color} aria-pressed={text().color === color} class={cx(CELL, "h-8 inset-ring inset-ring-(--border-input)", text().color === color && PICKED)} style={{ background: color }} onClick={() => void setText(path(), { color })} />
              )}
            </For>
            <label class={cx(CELL, "h-8 cursor-pointer", custom() && PICKED)} title={t("Pick a colour")} style={{ background: custom() ? text().color : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}>
              <input type="color" class="absolute inset-0 cursor-pointer opacity-0" value={text().color} aria-label={t("Pick a colour")} onInput={(event) => void setText(path(), { color: event.currentTarget.value }, undefined, `color-${path()}`)} />
            </label>
          </div>
        </div>
        <div class={SECTION}>
          <span class={LABEL}>{t("Outline")}</span>
          <OptionGrid label={t("Outline")} options={OUTLINES} value={outline()} onChange={(value) => void setText(path(), { outline: OUTLINE_COLORS[value] })} />
        </div>
      </>
    );
  };

  /** The picked layer's own controls, in place of everything else's. */
  const inspected = (layer: () => PsdLayer) => {
    const path = () => layer().path;
    const added = () => isAdded(props.design, path());
    const picture = () => layer().kind === "picture" || layer().kind === "pixels";
    const own = () => !!props.design.pictures[path()];
    return (
      <>
        <div class="-mx-2 -my-1.5 flex items-center gap-1">
          <button type="button" class={TOOL} aria-label={t("Back")} title={t("Back")} onClick={() => setPicked(null)}>
            <ArrowLeft class="size-4" />
          </button>
          <span class="min-w-0 flex-1 truncate text-[14px] font-medium text-foreground" title={layer().name}>
            {layer().name}
          </span>
          <button type="button" class={TOOL} aria-label={pickedShown() ? t("Hide") : t("Show")} title={pickedShown() ? t("Hide") : t("Show")} onClick={() => show(layer(), !pickedShown())}>
            {pickedShown() ? <Eye class="size-4" /> : <EyeOff class="size-4" />}
          </button>
          <Show when={added()}>
            <button type="button" class={TOOL} aria-label={t("Remove")} title={t("Remove")} onClick={() => remove(path())}>
              <Trash class="size-4" />
            </button>
          </Show>
        </div>

        <Show when={layer().text}>
          <div class={SECTION}>
            <span class={LABEL}>{t("Words")}</span>
            {words(layer, (field) => (wordsField = field))}
            <Show when={!added()}>{fontNotes()}</Show>
          </div>
        </Show>
        <Show when={addedText(path())}>{(text) => textLook(path, text)}</Show>

        <Show when={picture()}>
          <div class={SECTION}>
            <div class="relative grid h-40 place-items-center overflow-hidden rounded-lg bg-(--plane-layer-3)">
              <div class="size-40">
                <LayerPicture design={props.design} layer={layer()} input={props.input} />
              </div>
              <TileSpinner when={replacing()?.path === path()} />
            </div>
            <Show when={isReplaceable(layer()) && !added()}>
              <label class={cx(ACTION, "focus-within:ring-2 focus-within:ring-(--plane-accent-primary)", busy() && "pointer-events-none opacity-50")}>
                <ImageUp class="size-4 shrink-0" />
                <span class="truncate">{t("Replace picture")}</span>
                <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void replace(layer(), file)} />
              </label>
            </Show>
            <Show when={own() && !layer().cutout}>
              <button type="button" class={ACTION} disabled={busy()} onClick={() => toggleBackground(path())}>
                {originalOf(path()) ? <RotateCcw class="size-4 shrink-0" /> : <Eraser class="size-4 shrink-0" />}
                <span class="truncate">{originalOf(path()) ? t("Restore background") : t("Remove background")}</span>
              </button>
            </Show>
            <Show when={layer().inside ? layers().get(path())?.outer : under()}>
              {(box) => (
                <button type="button" class={ACTION} onClick={() => toggleInside(path())}>
                  <Crop class="size-4 shrink-0" />
                  <span class="truncate">{layer().inside ? t("Take out of {name}", { name: box().name }) : t("Keep inside {name}", { name: box().name })}</span>
                </button>
              )}
            </Show>
            <Show when={own() && !added()}>
              <button type="button" class={ACTION} onClick={() => putBack(layer())}>
                <RotateCcw class="size-4 shrink-0" />
                <span class="truncate">{t("Put back")}</span>
              </button>
            </Show>
          </div>
        </Show>

        <div class={SECTION}>
          <SliderRow
            label={t("Size")}
            value={Math.round(moveOf(path())[2] * 100)}
            min={10}
            max={300}
            values={<span class="text-xs text-foreground tabular-nums">{Math.round(moveOf(path())[2] * 100)}%</span>}
            onChange={(size) => setSize(path(), size / 100)}
          />
          <Show when={props.design.moves[path()]}>
            <button type="button" class={ACTION} onClick={() => setMove(path(), null)}>
              {t("Reset")}
            </button>
          </Show>
        </div>
      </>
    );
  };

  return (
    <Workspace
      view={view()}
      onView={(next) => (setPicked(null), setView(next))}
      onAway={() => setPicked(null)}
      tools={
        <>
          <button type="button" class={TOOL} disabled={!past().length} aria-label={t("Undo")} title={`${t("Undo")} (${mod}Z)`} onClick={undo}>
            <Undo2 class="size-4" />
          </button>
          <button type="button" class={TOOL} disabled={!future().length} aria-label={t("Redo")} title={`${t("Redo")} (${mod}⇧Z)`} onClick={redo}>
            <Redo2 class="size-4" />
          </button>
          <span class="h-4 w-px bg-(--plane-border-subtle)" />
          <label class={cx("flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] whitespace-nowrap text-foreground transition-colors hover:bg-(--plane-layer-transparent-hover) focus-within:ring-2 focus-within:ring-(--plane-accent-primary)", busy() && "pointer-events-none opacity-50")} title={t("Add picture")}>
            <ImagePlus class="size-4" />
            <span class="@max-[620px]/work:sr-only">{t("Add picture")}</span>
            <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void add(file)} />
          </label>
          <button type="button" class="flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] whitespace-nowrap text-foreground outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) focus-ring" title={t("Add text")} onClick={() => void addText()}>
            <Type class="size-4" />
            <span class="@max-[620px]/work:sr-only">{t("Add text")}</span>
          </button>
        </>
      }
      youtube={<OnYouTube design={props.design} input={props.input} />}
      left={
        <Show
          when={pickedLayer()}
          fallback={
            <>
              {props.top}
              {everything()}
            </>
          }
        >
          {inspected}
        </Show>
      }
      right={
        <>
          <div class={SECTION}>
            <div class="flex items-center justify-between gap-3">
              <span class={LABEL}>{t("Layers")}</span>
              <Show when={Object.keys(props.design.order).length}>
                <button type="button" class={cx(TOOL, "-my-1.5 -mr-2")} aria-label={t("Original order")} title={t("Original order")} onClick={() => change(unstacked(props.design))}>
                  <RotateCcw class="size-4" />
                </button>
              </Show>
            </div>
            <LayerList design={props.design} picked={picked()} onShow={(layer, shown) => show(layer, shown)} onPick={(layer) => pick(layer.path)} onMove={(path, to) => change(restacked(props.design, path, to))} />
          </div>
          <Show when={missing().length}>
            <p class="flex gap-1.5 text-[12px] leading-[1.45] text-muted-foreground">
              <Info class="mt-px size-3.5 shrink-0" />
              <span>
                {t("Not drawn yet: {list}.", {
                  list: [...missing().slice(0, 3).map((one) => `${t(one.what)} (${one.layer})`), ...(missing().length > 3 ? [t("{count} more", { count: missing().length - 3 })] : [])].join(", "),
                })}
              </span>
            </p>
          </Show>
        </>
      }
      actions={
        <>
          <button type="button" class={ACTION} disabled={saving()} onClick={() => void download()}>
            <Download class="size-4" />
            {t("Download")}
          </button>
          {props.footer}
        </>
      }
    >
      <div
        ref={stage}
        tabindex="0"
        class={cx("relative w-full touch-none select-none outline-none focus-ring", hovered() && "cursor-move")}
        onPointerDown={grab}
        onPointerMove={(event) => !dragging() && setHovered(layerAt(event)?.path ?? null)}
        onPointerLeave={() => setHovered(null)}
        onKeyDown={onKey}
        onDblClick={editWords}
        onDragOver={(event) => {
          if (!event.dataTransfer?.types.includes("Files")) return;
          event.preventDefault();
          setTarget(fileLayerAt(event));
        }}
        onDragLeave={() => setTarget(null)}
        onDrop={(event) => {
          const layer = fileLayerAt(event);
          const file = event.dataTransfer?.files[0];
          setTarget(null);
          if (!file) return;
          event.preventDefault();
          void (layer ? replace(layer, file) : add(file, pointOf(event)));
        }}
      >
        <ThumbnailPreview design={props.design} input={props.input} moving={moving()} class="block rounded-none" />
        <Show when={replacing()}>
          {(now) => (
            <>
              <Show when={boxOf(now().path)}>{(box) => <div class="pointer-events-none absolute animate-pulse bg-black/40 outline-2 outline-(--plane-accent-primary) motion-reduce:animate-none" style={along(box())} />}</Show>
              <Replacing message={now().message} progress={now().progress} style={middleOf(now().path)} />
            </>
          )}
        </Show>
        <Show when={guides().x !== null}>
          <span class="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-(--plane-accent-primary)" style={{ left: percent(guides().x ?? 0, props.design.template.width) }} />
        </Show>
        <Show when={guides().y !== null}>
          <span class="pointer-events-none absolute inset-x-0 h-px -translate-y-1/2 bg-(--plane-accent-primary)" style={{ top: percent(guides().y ?? 0, props.design.template.height) }} />
        </Show>
        <Show when={!picked() && hovered() && hovered() !== target()?.path ? boxOf(hovered()!) : null}>
          {(box) => <div class="pointer-events-none absolute outline outline-white/50" style={along(box())} />}
        </Show>
        <Show when={target() ? boxOf(target()!.path) : null}>
          {(box) => <div class="pointer-events-none absolute rounded-sm outline-2 outline-(--plane-accent-primary)" style={along(box())} />}
        </Show>
        <Show when={pickedShown() && !target() ? { path: picked()!, box: boxOf(picked()!) } : null}>
          {(selected) => (
            <Show when={selected().box}>
              {(box) => (
                <div class="absolute cursor-move outline-[1.5px] outline-white" style={along(box())} onPointerDown={(event) => grabAgain(event, selected().path)}>
                  <span class="absolute -top-5 -left-px max-w-48 truncate rounded bg-white px-1.5 text-[10px] leading-4 font-medium text-neutral-900">{layers().get(selected().path)?.layer.name}</span>
                  <For each={CORNERS}>{(corner) => <CornerHandle corner={corner} onPointerDown={(event) => drag(event, selected().path, corner)} />}</For>
                </div>
              )}
            </Show>
          )}
        </Show>
      </div>
    </Workspace>
  );
}

/** Whether a layer's name is only its words again, as Photoshop names it: cut short, or spaced its own way. */
function sameWords(name: string, value: string): boolean {
  const [short, whole] = [name.replace(/[.…]+$/, ""), value].map((one) => one.replace(/\s+/g, "").toLowerCase());
  return whole.startsWith(short);
}

type Row = { layer: PsdLayer; depth: number; group: string; /** The layer right under it in its group. */ below: string | null };

/**
 * Every layer top first, as Photoshop lists them: its eye shows or hides it, its name picks it on the thumbnail, and
 * dragging it up or down puts it in front of the others or behind them.
 */
function LayerList(props: { design: PsdDesign; picked: string | null; onShow(layer: PsdLayer, shown: boolean): void; onPick(layer: PsdLayer): void; onMove(path: string, to: Spot): void }): JSX.Element {
  const rows = createMemo(() => {
    const list: Row[] = [];
    const visit = (layers: readonly PsdLayer[], depth: number, group: string) => {
      for (let at = layers.length - 1; at >= 0; at--) {
        const layer = layers[at];
        list.push({ layer, depth, group, below: layers[at - 1]?.path ?? null });
        if (layer.children) visit(layer.children, depth + 1, layer.path);
      }
    };
    visit(layersOf(props.design), 0, "");
    return list;
  });
  let rowsBox!: HTMLUListElement;
  createEffect(on(() => props.picked, (path) => path && rowsBox.querySelector("[data-picked]")?.scrollIntoView({ block: "nearest" }), { defer: true }));

  // Clipped and adjustment layers go where others go, so there's nothing of theirs to change.
  const pickable = (layer: PsdLayer) => (!layer.clip || !!layer.inside) && layer.kind !== "lookup" && !!extentOf(props.design, layer);
  const movable = (layer: PsdLayer) => !layer.clip || !!layer.inside;
  const [drag, setDrag] = createSignal<{ path: string; to: Spot | null } | null>(null);
  const over = (row: Row): Spot => ({ group: row.group, under: row.layer.path });
  const beneath = (row: Row): Spot => (row.layer.children ? { group: row.layer.path, under: row.layer.children.at(-1)?.path ?? null } : { group: row.group, under: row.below });
  const BOTTOM: Spot = { group: "", under: null };
  const goes = (path: string, to: Spot) => restacked(props.design, path, to) !== props.design;
  /** The rows that go along with the one at `path`, first and last: what's clipped to it, and what's in it. */
  const blockOf = (path: string): [number, number] => {
    const at = rows().findIndex((row) => row.layer.path === path);
    let [first, last] = [at, at];
    if (!rows()[at]?.layer.clip) while (rows()[first - 1]?.layer.clip && rows()[first - 1].group === rows()[at].group) first--;
    while (rows()[last + 1]?.depth > rows()[at]?.depth) last++;
    return [first, last];
  };
  const spotAt = (y: number): Spot => {
    for (const [at, row] of rows().entries()) {
      const { top, bottom } = rowsBox.children[at].getBoundingClientRect();
      if (y < (top + bottom) / 2) return over(row);
      if (y < bottom) return beneath(row);
    }
    return BOTTOM;
  };
  /** Where the line for a drop at `to` goes: over the row that ends up right under it, or after its group's last. */
  const line = createMemo(() => {
    const to = drag()?.to;
    if (!to) return null;
    const at = to.under === null ? (to.group ? blockOf(to.group)[1] : rows().length - 1) : blockOf(to.under)[0];
    const row = rowsBox.children[at] as HTMLElement;
    const group = rows().find((one) => one.layer.path === to.group);
    return { top: row.offsetTop + (to.under === null ? row.offsetHeight : 0), left: (group ? group.depth + 1 : 0) * 16 + 8 };
  });
  const press = (event: PointerEvent, layer: PsdLayer) => {
    const pressed = event.target as Element;
    // A finger scrolls the list, so it drags by the handle.
    if (event.button !== 0 || !movable(layer) || pressed.closest("[data-eye]") || (event.pointerType === "touch" && !pressed.closest("[data-grip]"))) return;
    const from = event.clientY;
    let y = from;
    let frame = 0;
    const aim = () => {
      const to = spotAt(y);
      setDrag({ path: layer.path, to: goes(layer.path, to) ? to : null });
    };
    let scroller: HTMLElement | null = rowsBox;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    /** Scrolls the list on while the pointer is held at its top or bottom edge. */
    const scroll = () => {
      frame = 0;
      if (!scroller || !drag()) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const by = y < top + 28 ? -6 : y > bottom - 28 ? 6 : 0;
      const was = scroller.scrollTop;
      if (by) scroller.scrollTop += by;
      if (scroller.scrollTop === was) return;
      aim();
      frame = requestAnimationFrame(scroll);
    };
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      y = next.clientY;
      if (!drag() && Math.abs(y - from) < 4) return;
      aim();
      frame ||= requestAnimationFrame(scroll);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", onEscape, true);
      setDrag(null);
    };
    const onUp = (last: PointerEvent) => {
      if (last.pointerId !== event.pointerId) return;
      const held = drag();
      stop();
      if (!held) return;
      // The press ends in a click, on whichever row it began.
      const swallow = (click: MouseEvent) => (click.stopPropagation(), click.preventDefault());
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
      if (!held.to) return;
      props.onMove(held.path, held.to);
      if (pickable(layer)) props.onPick(layer);
    };
    const onEscape = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !drag()) return;
      key.stopPropagation();
      stop();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onEscape, true);
    stopDrag = stop;
  };
  let stopDrag: (() => void) | undefined;
  onCleanup(() => stopDrag?.());
  /** One place up or down the list, into and out of groups on the way. */
  const step = (event: KeyboardEvent, path: string) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const [first, last] = blockOf(path);
    const spots = event.key === "ArrowUp" ? rows().slice(0, first).reverse().flatMap((row) => [beneath(row), over(row)]) : [...rows().slice(last + 1).flatMap((row) => [over(row), beneath(row)]), BOTTOM];
    const to = spots.find((spot) => goes(path, spot));
    if (!to) return;
    props.onMove(path, to);
    queueMicrotask(() => rowsBox.querySelector<HTMLElement>(`[data-grip="${CSS.escape(path)}"]`)?.focus());
  };
  const isHeld = (at: number) => {
    const held = drag();
    if (!held) return false;
    const [first, last] = blockOf(held.path);
    return at >= first && at <= last;
  };
  return (
    <div class="relative -mx-2">
      <ul ref={rowsBox} class={cx("relative flex flex-col select-none @max-[800px]/work:max-h-72 @max-[800px]/work:overflow-y-auto", drag() && "cursor-grabbing [&_*]:cursor-grabbing")}>
        <For each={rows()}>
          {(row, at) => {
            const shown = () => isShown(props.design, row.layer);
            return (
              <li
                data-picked={props.picked === row.layer.path ? "" : undefined}
                class={cx("group/row flex h-8 shrink-0 items-center rounded-lg", props.picked === row.layer.path ? "bg-(--plane-layer-transparent-selected)" : !drag() && "hover:bg-(--plane-layer-transparent-hover)", isHeld(at()) && "opacity-40")}
                style={{ "padding-left": `${row.depth * 16}px` }}
                onPointerDown={(event) => press(event, row.layer)}
              >
                <button
                  type="button"
                  data-eye
                  class="grid size-8 shrink-0 place-items-center rounded-md outline-none focus-ring"
                  aria-pressed={shown()}
                  aria-label={shown() ? t("Hide {name}", { name: row.layer.name }) : t("Show {name}", { name: row.layer.name })}
                  onClick={() => props.onShow(row.layer, !shown())}
                >
                  {shown() ? <Eye class="size-4 text-muted-foreground" /> : <EyeOff class="size-4 text-(--plane-text-placeholder)" />}
                </button>
                <button
                  type="button"
                  aria-disabled={!pickable(row.layer)}
                  class={cx("flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-[13px] outline-none focus-ring", pickable(row.layer) ? "cursor-pointer" : "cursor-default")}
                  onClick={() => pickable(row.layer) && props.onPick(row.layer)}
                >
                  <Show when={row.layer.clip}>
                    <CornerLeftDown class="size-3.5 shrink-0 text-(--plane-text-placeholder)" />
                  </Show>
                  <span class={cx("truncate", shown() ? "text-foreground" : "text-(--plane-text-placeholder)", row.layer.children && "font-medium")}>{row.layer.name}</span>
                </button>
                <Show when={movable(row.layer)} fallback={<span class="w-2 shrink-0" />}>
                  <button
                    type="button"
                    data-grip={row.layer.path}
                    class="grid h-8 w-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-(--plane-text-placeholder) opacity-0 outline-none group-hover/row:opacity-100 focus-visible:opacity-100 focus-ring pointer-coarse:opacity-100"
                    aria-label={t("Move {name}", { name: row.layer.name })}
                    title={t("Drag to move")}
                    onKeyDown={(event) => step(event, row.layer.path)}
                  >
                    <GripVertical class="size-4" />
                  </button>
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={line()}>{(at) => <span class="pointer-events-none absolute right-2 z-10 h-0.5 -translate-y-1/2 rounded-full bg-(--plane-accent-primary)" style={{ top: `${at().top - rowsBox.scrollTop}px`, left: `${at().left}px` }} />}</Show>
    </div>
  );
}

/** Where a new picture has got to, on the thumbnail it's going into. */
function Replacing(props: { message: string; progress: number | null; style: JSX.CSSProperties }): JSX.Element {
  return (
    <div class="pointer-events-none absolute z-10 flex h-9 max-w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-neutral-950/85 pr-4 pl-3 text-sm text-white backdrop-blur" style={props.style} role="status">
      <Icon name="spinner-loader" class="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
      <span class="min-w-0 truncate">{props.message}</span>
      <Show when={props.progress !== null}>
        <span class="text-white/55 tabular-nums">{Math.round((props.progress ?? 0) * 100)}%</span>
      </Show>
    </div>
  );
}

function TileSpinner(props: { when: boolean }): JSX.Element {
  return (
    <Show when={props.when}>
      <span class="absolute inset-0 grid place-items-center bg-black/55 text-white">
        <Icon name="spinner-loader" class="size-5 animate-spin motion-reduce:animate-none" />
      </span>
    </Show>
  );
}

/** A layer's picture in its tile: the replacement when there is one, else its piece of the template. */
function LayerPicture(props: { design: PsdDesign; layer: PsdLayer; input: ThumbInput }): JSX.Element {
  let canvas!: HTMLCanvasElement;
  // Only this layer's own picture redraws the tile, not every change to the design, such as each step of a drag.
  const drawn = createMemo(() => {
    const replaced = props.design.pictures[props.layer.path];
    const piece = replaced ? null : (props.layer.piece ?? null);
    const sheetOf = (one: PsdPiece) => props.design.template.sheets[one.sheet]?.id ?? null;
    const id = replaced ?? (piece ? sheetOf(piece) : null);
    const mask = piece && props.layer.mask ? { ...props.layer.mask, id: sheetOf(props.layer.mask) } : null;
    return JSON.stringify({ id, piece, mask, fill: props.layer.fill ?? null });
  });
  createEffect(
    on([drawn, () => props.input.sources] as const, ([drawn, sources]) => {
      type Mask = NonNullable<PsdLayer["mask"]> & { id: string | null };
      const { id, piece, mask, fill } = JSON.parse(drawn) as { id: string | null; piece: PsdPiece | null; mask: Mask | null; fill: PsdLayer["fill"] | null };
      const context = canvas.getContext("2d");
      if (!context) return;
      if (!id) return context.clearRect(0, 0, canvas.width, canvas.height);
      let live = true;
      onCleanup(() => (live = false));
      const load = (one: string | null) =>
        one
          ? sources
              .picture(one)
              .catch(() => null)
              .then((url) => (url ? imageFrom(url) : null))
          : Promise.resolve(null);
      void Promise.all([load(id), load(mask?.id ?? null)]).then(([image, grey]) => {
        if (!live) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        if (!image) return;
        let cut: HTMLCanvasElement | null = null;
        try {
          cut = piece && mask && grey ? masked(image, piece, grey, mask) : null;
        } catch {
          // A sheet served without CORS can't be read back; the tile goes without its mask.
        }
        drawTile(context, cut ?? image, cut ? null : piece, fill ?? undefined);
      });
    }),
  );
  return <canvas ref={canvas} width={160} height={160} class="pointer-events-none size-full" />;
}

// Every tile cut from one sheet shares one decoded copy of it.
const images = new Map<string, Promise<HTMLImageElement | null>>();
function imageFrom(url: string): Promise<HTMLImageElement | null> {
  let found = images.get(url);
  if (!found) {
    found = new Promise((resolve) => {
      const image = new Image();
      if (/^https?:/.test(url)) image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => (images.delete(url), resolve(null));
      image.src = url;
    });
    images.set(url, found);
  }
  return found;
}

/** `piece` of `sheet` with its mask's grey levels, from `greys`, as its see-through. */
function masked(sheet: HTMLImageElement, piece: PsdPiece, greys: HTMLImageElement, mask: NonNullable<PsdLayer["mask"]>): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [piece.w, piece.h];
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = `rgb(${mask.outside} ${mask.outside} ${mask.outside})`;
  context.fillRect(0, 0, piece.w, piece.h);
  context.clearRect(mask.x - piece.x, mask.y - piece.y, mask.w, mask.h);
  context.drawImage(greys, mask.sx, mask.sy, mask.w, mask.h, mask.x - piece.x, mask.y - piece.y, mask.w, mask.h);
  const grey = context.getImageData(0, 0, piece.w, piece.h);
  context.clearRect(0, 0, piece.w, piece.h);
  context.drawImage(sheet, piece.sx, piece.sy, piece.w, piece.h, 0, 0, piece.w, piece.h);
  const pixels = context.getImageData(0, 0, piece.w, piece.h);
  for (let at = 0; at < pixels.data.length; at += 4) pixels.data[at + 3] = (pixels.data[at + 3] * grey.data[at]) / 255;
  context.putImageData(pixels, 0, 0);
  return canvas;
}

/** Tall pictures, such as people, fill the tile from the top so their face shows; others fit whole. */
function drawTile(context: CanvasRenderingContext2D, image: HTMLImageElement | HTMLCanvasElement, piece: PsdPiece | null, fill?: PsdLayer["fill"]) {
  const source = piece ?? { sx: 0, sy: 0, w: image.width, h: image.height };
  const side = context.canvas.width;
  const tall = source.h > source.w * 1.2;
  const scale = tall ? side / source.w : Math.min(side / source.w, side / source.h) * 0.84;
  const [w, h] = [source.w * scale, source.h * scale];
  context.imageSmoothingQuality = "high";
  context.drawImage(image, source.sx, source.sy, source.w, source.h, (side - w) / 2, tall ? 0 : (side - h) / 2, w, h);
  if (fill) {
    context.globalCompositeOperation = "source-atop";
    context.globalAlpha = fill.opacity;
    context.fillStyle = fill.color;
    context.fillRect(0, 0, side, side);
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
  }
}

/** A picture no bigger than it needs to be, kept as it is otherwise. */
async function smaller(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MOST_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && /^image\/(png|jpeg|webp)$/.test(file.type)) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t("That picture couldn't be read.")))), "image/png"));
}
