/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import Download from "lucide-solid/icons/download";
import Eye from "lucide-solid/icons/eye";
import EyeOff from "lucide-solid/icons/eye-off";
import ImageUp from "lucide-solid/icons/image-up";
import Info from "lucide-solid/icons/info";
import Redo2 from "lucide-solid/icons/redo-2";
import RotateCcw from "lucide-solid/icons/rotate-ccw";
import Undo2 from "lucide-solid/icons/undo-2";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { ownFonts, pickOwnFont } from "@/lib/own-fonts";
import { extentOf, fontLabel, fontsWanted, isReplaceable, isShown, keepsMask, shifted, shiftsOf, slotsOf, unshifted, type Box, type PsdDesign, type PsdLayer, type PsdMove, type PsdPiece, type PsdSet } from "@/lib/psd-template";
import { uploadPicture } from "@/lib/vod-studio";
import { cutOutPhoto, thumbnailJpeg, type ThumbInput } from "@/lib/vod-thumbnail";

import { CELL, FIELD, FileInput, LABEL, OnYouTube, PICKED, SECTION, SNAP_X, SNAP_Y, Segmented, TILE_LABEL, TOOL, ThumbnailPreview, barOf, mod, percent, snapOf } from "./thumbnail-editor";

const VIEWS: { value: "edit" | "youtube"; label: string }[] = [
  { value: "edit", label: msg("Edit") },
  { value: "youtube", label: msg("On YouTube") },
];
const BUTTON = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-(--plane-layer-3) px-3 text-[13px] text-foreground outline-none transition-colors hover:bg-(--plane-layer-3-hover) focus-ring";
/** Pictures a replacement is kept to, so a phone photo doesn't go up at full size. */
const MOST_SIDE = 1600;
/** The smallest a layer is made, in thumbnail pixels across. */
const LEAST_SIDE = 16;
const CORNERS = ["nw", "ne", "sw", "se"] as const;

/**
 * A template from the person's own Photoshop file, filled in for one video: its words, its placed pictures by the
 * file's own groups, and every layer to show or hide. Drop a picture on the thumbnail to replace the one under it.
 */
export function PsdEditor(props: { design: PsdDesign; input: ThumbInput; top?: JSX.Element; footer: JSX.Element; onChange(design: PsdDesign): void }) {
  const slots = createMemo(() => slotsOf(props.design.template));
  /** The layer whose new picture is on its way, and how far along it is. */
  const [replacing, setReplacing] = createSignal<{ path: string; message: string; progress: number | null } | null>(null);
  const busy = () => !!replacing();
  const [view, setView] = createSignal<"edit" | "youtube">("edit");
  const [everything, setEverything] = createSignal(false);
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
  const setWords = (layer: PsdLayer, value: string) => change({ words: { ...props.design.words, [layer.path]: value } }, `words-${layer.path}`);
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
    const found = new Map<string, { layer: PsdLayer; parent: PsdLayer | null }>();
    const visit = (list: readonly PsdLayer[], parent: PsdLayer | null) => list.forEach((layer) => (found.set(layer.path, { layer, parent }), layer.children && visit(layer.children, layer)));
    visit(props.design.template.layers, null);
    return found;
  });
  /** Whether `layer` draws at the thumbnail's `x`, `y`: inside its box, and, for its own pixels, not where they're clear. */
  const covers = (layer: PsdLayer, x: number, y: number) => {
    const at = unshifted(shifts().get(layer.path) ?? { s: 1, x: 0, y: 0 }, x, y);
    const replaced = !!props.design.pictures[layer.path];
    const box = replaced ? layer.place : layer.piece;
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
    const piece = replaced || (layer.text && props.design.words[layer.path] !== undefined) ? null : layer.piece;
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
        if (grabbable && !layer.clip && layer.blend === "source-over" && covers(layer, x, y)) found = layer;
        if (layer.children) visit(layer.children);
      }
    };
    visit(props.design.template.layers);
    return found;
  };
  /** Where `path` is drawn on the thumbnail. */
  const boxOf = (path: string): Box | null => {
    const layer = layers().get(path)?.layer;
    const box = layer && extentOf(props.design, layer);
    return box ? shifted(shifts().get(path) ?? { s: 1, x: 0, y: 0 }, box) : null;
  };

  const [picked, setPicked] = createSignal<string | null>(null);
  const [hovered, setHovered] = createSignal<string | null>(null);
  const [guides, setGuides] = createSignal<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [dragging, setDragging] = createSignal(false);
  createEffect(() => {
    const path = picked();
    if (path && (!layers().has(path) || !boxOf(path))) setPicked(null);
  });
  createEffect(() => {
    if (!picked()) return;
    // Capturing, so a press that stops its own event still lets go; a layer's name in the list picks it again on click.
    const away = (event: PointerEvent) => !stage?.contains(event.target as Node) && setPicked(null);
    document.addEventListener("pointerdown", away, true);
    onCleanup(() => document.removeEventListener("pointerdown", away, true));
  });
  const moveOf = (path: string): PsdMove => props.design.moves[path] ?? [0, 0, 1];
  const setMove = (path: string, move: PsdMove | null, key?: string) => {
    const moves = { ...props.design.moves };
    if (move && (move[0] || move[1] || move[2] !== 1)) moves[path] = move;
    else delete moves[path];
    change({ moves }, key);
  };
  /** How much bigger the groups around `path` make it, so a move on the thumbnail is the same move inside them. */
  const outerScale = (path: string) => {
    const parent = layers().get(path)?.parent;
    return parent ? (shifts().get(parent.path)?.s ?? 1) : 1;
  };
  /** `path` made `by` times bigger, staying put at `anchor` (0 to 1 across and down its box): the middle unless a corner's held. */
  const resized = (path: string, from: PsdMove, box: Box, by: number, anchor: [number, number]): PsdMove => {
    const factor = Math.max(LEAST_SIDE / Math.max(1, box.w), by);
    const outer = outerScale(path);
    const dx = (box.w * (factor - 1) * (0.5 - anchor[0])) / outer;
    const dy = (box.h * (factor - 1) * (0.5 - anchor[1])) / outer;
    return [from[0] + dx, from[1] + dy, from[2] * factor];
  };
  let drags = 0;
  /** Drags `path` on the thumbnail, snapping to the middle and the edges unless Alt is held; a corner resizes from the opposite one. */
  const drag = (event: PointerEvent, path: string, corner: (typeof CORNERS)[number] | null) => {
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
    const key = `move${++drags}`;
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    // The built-in thumbnail's lines, at this file's size.
    const { width, height } = props.design.template;
    const linesX = SNAP_X.map((at) => (at / SNAP_X.at(-1)!) * width);
    const linesY = SNAP_Y.map((at) => (at / SNAP_Y.at(-1)!) * height);
    const onMove = (next: PointerEvent) => {
      // A click that wobbles a pixel or two picks the layer without moving it.
      if (!dragging() && Math.hypot(next.clientX - from.x, next.clientY - from.y) < 4) return;
      setDragging(true);
      let dx = (next.clientX - from.x) * scale;
      let dy = (next.clientY - from.y) * scale;
      if (corner) {
        const right = corner.endsWith("e");
        const bottom = corner.startsWith("s");
        return setMove(path, resized(path, start, box, (box.w + (right ? dx : -dx)) / box.w, [right ? 0 : 1, bottom ? 0 : 1]), key);
      }
      const across = next.altKey ? null : snapOf(box.x + dx, box.w, linesX, 8 * scale);
      const down = next.altKey ? null : snapOf(box.y + dy, box.h, linesY, 8 * scale);
      dx += across?.by ?? 0;
      dy += down?.by ?? 0;
      setGuides({ x: across?.at ?? null, y: down?.at ?? null });
      setMove(path, [start[0] + dx / outer, start[1] + dy / outer, start[2]], key);
    };
    const onUp = () => {
      setDragging(false);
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
  const zoom = (path: string, by: number) => {
    const box = boxOf(path);
    if (box) setMove(path, resized(path, moveOf(path), box, by, [0.5, 0.5]));
  };
  const onKey = (event: KeyboardEvent) => {
    const path = picked();
    if (!path) return;
    if (event.key === "Escape") return setPicked(null);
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

  const wanted = createMemo(() => fontsWanted(props.design, ownFonts()));
  const addFont = () => void pickOwnFont((message) => toast.error(t("That font couldn't be added"), { description: message }));
  const missing = () => props.design.template.missing;

  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col justify-center px-8 py-6 max-lg:px-4 max-lg:py-5">
        <div class="mx-auto flex w-full flex-col gap-4" style={{ "max-width": "calc((100dvh - 268px) * 16 / 9)" }}>
          <div class="flex min-h-8 items-center gap-3">
            <Segmented class="ml-auto shrink-0" label={t("View")} options={VIEWS} value={view()} onChange={setView} />
          </div>
          <Show when={view() === "edit"} fallback={<OnYouTube design={props.design} input={props.input} />}>
            <div
              ref={stage}
              tabindex="0"
              class={cx("relative w-full touch-none select-none overflow-hidden outline-none focus-ring", hovered() && "cursor-move")}
              onPointerDown={grab}
              onPointerMove={(event) => !dragging() && setHovered(layerAt(event)?.path ?? null)}
              onPointerLeave={() => setHovered(null)}
              onKeyDown={onKey}
              onDragOver={(event) => {
                const layer = layerAt(event, true);
                setTarget(layer);
                if (layer) event.preventDefault();
              }}
              onDragLeave={() => setTarget(null)}
              onDrop={(event) => {
                const layer = layerAt(event, true);
                const file = event.dataTransfer?.files[0];
                setTarget(null);
                if (!layer || !file) return;
                event.preventDefault();
                void replace(layer, file);
              }}
            >
              <ThumbnailPreview design={props.design} input={props.input} class="block rounded-none" />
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
              <Show when={picked() && !target() ? { path: picked()!, box: boxOf(picked()!) } : null}>
                {(selected) => (
                  <Show when={selected().box}>
                    {(box) => (
                      <>
                        <div class="absolute cursor-move outline-[1.5px] outline-white" style={along(box())} onPointerDown={(event) => drag(event, layerAt(event)?.path ?? selected().path, null)}>
                          <span class="absolute -top-5 -left-px max-w-48 truncate rounded bg-white px-1.5 text-[10px] leading-4 font-medium text-neutral-900">{layers().get(selected().path)?.layer.name}</span>
                          <For each={CORNERS}>
                            {(corner) => (
                              <span
                                class={cx(
                                  "absolute size-2.5 rounded-[2px] bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.3)]",
                                  corner === "nw" && "-top-[5px] -left-[5px] cursor-nwse-resize",
                                  corner === "ne" && "-top-[5px] -right-[5px] cursor-nesw-resize",
                                  corner === "sw" && "-bottom-[5px] -left-[5px] cursor-nesw-resize",
                                  corner === "se" && "-right-[5px] -bottom-[5px] cursor-nwse-resize",
                                )}
                                onPointerDown={(event) => drag(event, selected().path, corner)}
                              />
                            )}
                          </For>
                        </div>
                        <Show when={!dragging()}>
                          <div class="absolute flex items-center gap-0.5 rounded-lg bg-neutral-950/85 p-[3px] text-[12px] text-neutral-200 backdrop-blur" style={barOf(box())} onPointerDown={(event) => event.stopPropagation()}>
                            <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Smaller")} title={t("Smaller")} onClick={() => zoom(selected().path, 1 / 1.1)}>
                              −
                            </button>
                            <button type="button" class="grid size-6 place-items-center rounded-md outline-none hover:bg-white/10 focus-ring" aria-label={t("Bigger")} title={t("Bigger")} onClick={() => zoom(selected().path, 1.1)}>
                              +
                            </button>
                            <Show when={props.design.moves[selected().path]}>
                              <button type="button" class="h-6 rounded-md px-2 outline-none hover:bg-white/10 focus-ring" onClick={() => setMove(selected().path, null)}>
                                {t("Reset")}
                              </button>
                            </Show>
                            <Show when={layers().get(selected().path)?.layer}>
                              {(layer) => (
                                <Show when={isReplaceable(layer())}>
                                  <span class="mx-0.5 h-4 w-px bg-white/15" />
                                  <label class={cx("flex h-6 cursor-pointer items-center gap-1.5 rounded-md px-2 whitespace-nowrap outline-none hover:bg-white/10 focus-within:ring-2 focus-within:ring-(--plane-accent-primary)", busy() && "pointer-events-none opacity-50")}>
                                    <ImageUp class="size-3.5" />
                                    {t("Replace picture")}
                                    <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void replace(layer(), file)} />
                                  </label>
                                  <Show when={props.design.pictures[layer().path]}>
                                    <button type="button" class="h-6 rounded-md px-2 whitespace-nowrap outline-none hover:bg-white/10 focus-ring" onClick={() => putBack(layer())}>
                                      {t("Put back")}
                                    </button>
                                  </Show>
                                </Show>
                              )}
                            </Show>
                          </div>
                        </Show>
                      </>
                    )}
                  </Show>
                )}
              </Show>
            </div>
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
          <Show when={missing().length}>
            <p class="-mt-3 flex gap-1.5 px-6 pb-4 text-[12px] leading-[1.45] text-muted-foreground max-lg:px-4">
              <Info class="mt-px size-3.5 shrink-0" />
              <span>
                {t("Not drawn yet: {list}.", {
                  list: [...missing().slice(0, 3).map((one) => `${t(one.what)} (${one.layer})`), ...(missing().length > 3 ? [t("{count} more", { count: missing().length - 3 })] : [])].join(", "),
                })}
              </span>
            </p>
          </Show>

          <Show when={slots().words.length}>
            <div class={SECTION}>
              <span class={LABEL}>{t("Words")}</span>
              <For each={slots().words}>
                {(layer) => (
                  <label class="relative block">
                    <input
                      class={cx(FIELD, layer.name !== layer.text!.value && "pr-28")}
                      value={props.design.words[layer.path] ?? layer.text!.value}
                      maxlength={200}
                      aria-label={layer.name}
                      onInput={(event) => setWords(layer, event.currentTarget.value)}
                    />
                    <Show when={layer.name !== layer.text!.value}>
                      <span class="pointer-events-none absolute top-1/2 right-3 max-w-24 -translate-y-1/2 truncate text-[12px] text-(--plane-text-placeholder)">{layer.name}</span>
                    </Show>
                  </label>
                )}
              </For>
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
            </div>
          </Show>

          <For each={slots().sets}>
            {(set) => (
              <div class={SECTION}>
                <div class="flex items-center justify-between gap-3">
                  <span class={cx(LABEL, "truncate")}>{set.name}</span>
                  <Show when={set.items.length > 1}>
                    <span class="shrink-0 text-[12px] text-muted-foreground">
                      {set.one ? t("Pick one") : t("{shown} of {count} shown", { shown: set.items.filter((one) => isShown(props.design, one)).length, count: set.items.length })}
                    </span>
                  </Show>
                </div>
                <Show
                  when={set.items.length > 1}
                  fallback={
                    <div class="flex items-center gap-3">
                      <div class={cx(CELL, "size-16 shrink-0")}>
                        <LayerPicture design={props.design} layer={set.items[0]} input={props.input} />
                        <TileSpinner when={replacing()?.path === set.items[0].path} />
                      </div>
                      <div class="flex min-w-0 flex-wrap gap-1.5">
                        <label class={cx(BUTTON, busy() && "pointer-events-none opacity-50")}>
                          <ImageUp class="size-4" />
                          {t("Replace picture")}
                          <FileInput accept={CUTOUT_ACCEPT} disabled={busy()} onFile={(file) => void replace(set.items[0], file)} />
                        </label>
                        <Show when={props.design.pictures[set.items[0].path]}>
                          <button type="button" class={BUTTON} onClick={() => putBack(set.items[0])}>
                            <RotateCcw class="size-4" />
                            {t("Put back")}
                          </button>
                        </Show>
                      </div>
                    </div>
                  }
                >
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
                </Show>
              </div>
            )}
          </For>

          <div class={SECTION}>
            <button type="button" class="flex items-center justify-between gap-3 rounded-md text-left outline-none focus-ring" aria-expanded={everything()} onClick={() => setEverything(!everything())}>
              <span class={LABEL}>{t("All layers")}</span>
              <ChevronDown class={cx("size-4 text-muted-foreground transition-transform", everything() && "rotate-180")} />
            </button>
            <Show when={everything()}>
              <LayerList design={props.design} picked={picked()} onShow={(layer, shown) => show(layer, shown)} onPick={(layer) => (setPicked(layer.path), stage?.focus({ preventScroll: true }))} />
            </Show>
          </div>

        </div>
        <div class="flex items-center justify-end gap-2 border-t border-(--plane-border-subtle) px-6 py-4 max-lg:px-4">{props.footer}</div>
      </aside>
    </div>
  );
}

/** Every layer top first, as Photoshop lists them: its eye shows or hides it, its name picks it on the thumbnail. */
function LayerList(props: { design: PsdDesign; picked: string | null; onShow(layer: PsdLayer, shown: boolean): void; onPick(layer: PsdLayer): void }): JSX.Element {
  const rows = createMemo(() => {
    const list: { layer: PsdLayer; depth: number }[] = [];
    const visit = (layers: readonly PsdLayer[], depth: number) => {
      for (const layer of [...layers].reverse()) {
        list.push({ layer, depth });
        if (layer.children) visit(layer.children, depth + 1);
      }
    };
    visit(props.design.template.layers, 0);
    return list;
  });
  return (
    <ul class="-mx-2 flex flex-col">
      <For each={rows()}>
        {(row) => {
          const shown = () => isShown(props.design, row.layer);
          // Clipped and adjustment layers go where others go, so there's nothing of theirs to move.
          const movable = () => shown() && !row.layer.clip && row.layer.kind !== "lookup" && !!extentOf(props.design, row.layer);
          return (
            <li class={cx("flex h-8 items-center rounded-md", props.picked === row.layer.path ? "bg-(--plane-layer-transparent-active)" : "hover:bg-(--plane-layer-transparent-hover)")} style={{ "padding-left": `${row.depth * 16}px` }}>
              <button
                type="button"
                class="grid size-8 shrink-0 place-items-center rounded-md outline-none focus-ring"
                aria-pressed={shown()}
                aria-label={shown() ? t("Hide {name}", { name: row.layer.name }) : t("Show {name}", { name: row.layer.name })}
                onClick={() => props.onShow(row.layer, !shown())}
              >
                {shown() ? <Eye class="size-4 text-muted-foreground" /> : <EyeOff class="size-4 text-(--plane-text-placeholder)" />}
              </button>
              <button
                type="button"
                disabled={!movable()}
                class="flex h-full min-w-0 flex-1 items-center rounded-md pr-2 text-left text-[13px] outline-none focus-ring disabled:cursor-default"
                onClick={() => props.onPick(row.layer)}
              >
                <span class={cx("truncate", shown() ? "text-foreground" : "text-(--plane-text-placeholder)", row.layer.children && "font-medium")}>{row.layer.name}</span>
              </button>
            </li>
          );
        }}
      </For>
    </ul>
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
