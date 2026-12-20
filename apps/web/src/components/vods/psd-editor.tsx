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
import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { ownFonts, pickOwnFont } from "@/lib/own-fonts";
import { fontLabel, fontsWanted, isShown, slotsOf, type PsdDesign, type PsdLayer, type PsdPiece, type PsdSet } from "@/lib/psd-template";
import { uploadPicture } from "@/lib/vod-studio";
import { cutOutPhoto, thumbnailJpeg, type ThumbInput } from "@/lib/vod-thumbnail";

import { CELL, FIELD, FileInput, LABEL, OnYouTube, PICKED, SECTION, Segmented, TILE_LABEL, TOOL, ThumbnailPreview, mod } from "./thumbnail-editor";

const VIEWS: { value: "edit" | "youtube"; label: string }[] = [
  { value: "edit", label: msg("Edit") },
  { value: "youtube", label: msg("On YouTube") },
];
const BUTTON = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-(--plane-layer-3) px-3 text-[13px] text-foreground outline-none transition-colors hover:bg-(--plane-layer-3-hover) focus-ring";
/** Pictures a replacement is kept to, so a phone photo doesn't go up at full size. */
const MOST_SIDE = 1600;

/**
 * A template from the person's own Photoshop file, filled in for one video: its words, its placed pictures by the
 * file's own groups, and every layer to show or hide. Drop a picture on the thumbnail to replace the one under it.
 */
export function PsdEditor(props: { design: PsdDesign; input: ThumbInput; top?: JSX.Element; footer: JSX.Element; onChange(design: PsdDesign): void }) {
  const slots = createMemo(() => slotsOf(props.design.template));
  const [busy, setBusy] = createSignal<string | null>(null);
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
    setBusy(t("Getting your picture ready…"));
    try {
      const blob = layer.cutout
        ? await cutOutPhoto(file, async (image) => {
            setBusy(t("Removing the background…"));
            return (await removeImageBackground(image)).blob;
          })
        : await smaller(file);
      const id = await uploadPicture(blob);
      change({ pictures: { ...props.design.pictures, [layer.path]: id }, shown: { ...props.design.shown, [layer.path]: true } });
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("That picture couldn't be added"), { description: cutoutError(error) });
    } finally {
      setBusy(null);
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
  const covers = (layer: PsdLayer, x: number, y: number) => {
    const box = props.design.pictures[layer.path] ? layer.place : layer.piece;
    if (!box || x < box.x || y < box.y || x >= box.x + box.w || y >= box.y + box.h) return false;
    const piece = props.design.pictures[layer.path] ? null : layer.piece;
    const sheet = piece && sheets.get(props.design.template.sheets[piece.sheet]?.id ?? "");
    if (!piece || !sheet || !probe) return true;
    probe.clearRect(0, 0, 1, 1);
    probe.drawImage(sheet, piece.sx + Math.floor(x - piece.x), piece.sy + Math.floor(y - piece.y), 1, 1, 0, 0, 1, 1);
    try {
      return probe.getImageData(0, 0, 1, 1).data[3] > 24;
    } catch {
      return true;
    }
  };
  /** The topmost shown placed picture under the pointer, which a dropped picture replaces. */
  const pictureAt = (event: DragEvent): PsdLayer | null => {
    const rect = stage.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * props.design.template.width;
    const y = ((event.clientY - rect.top) / rect.height) * props.design.template.height;
    let found: PsdLayer | null = null;
    const visit = (layers: readonly PsdLayer[]) => {
      for (const layer of layers) {
        if (!isShown(props.design, layer)) continue;
        if (layer.kind === "picture" && layer.blend === "source-over" && covers(layer, x, y)) found = layer;
        if (layer.children) visit(layer.children);
      }
    };
    visit(props.design.template.layers);
    return found;
  };
  const percent = (value: number, of: number) => `${(Math.min(of, Math.max(0, value)) / of) * 100}%`;

  const wanted = createMemo(() => fontsWanted(props.design, ownFonts()));
  const addFont = () => void pickOwnFont((message) => toast.error(t("That font couldn't be added"), { description: message }));
  const missing = () => props.design.template.missing;

  return (
    <div class="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <section class="flex min-w-0 flex-1 flex-col justify-center px-8 py-6 max-lg:px-4 max-lg:py-5">
        <div class="mx-auto flex w-full flex-col gap-4" style={{ "max-width": "calc((100dvh - 268px) * 16 / 9)" }}>
          <div class="flex min-h-8 items-center gap-3">
            <Show when={view() === "edit" && slots().sets.length}>
              <p class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                <Info class="size-4 shrink-0" />
                <span class="truncate">{t("Drop a picture on the thumbnail to replace the one under it.")}</span>
              </p>
            </Show>
            <Segmented class="ml-auto shrink-0" label={t("View")} options={VIEWS} value={view()} onChange={setView} />
          </div>
          <Show when={view() === "edit"} fallback={<OnYouTube design={props.design} input={props.input} />}>
            <div
              ref={stage}
              class="relative w-full overflow-hidden rounded-xl"
              onDragOver={(event) => {
                const layer = pictureAt(event);
                setTarget(layer);
                if (layer) event.preventDefault();
              }}
              onDragLeave={() => setTarget(null)}
              onDrop={(event) => {
                const layer = pictureAt(event);
                const file = event.dataTransfer?.files[0];
                setTarget(null);
                if (!layer || !file) return;
                event.preventDefault();
                void replace(layer, file);
              }}
            >
              <ThumbnailPreview design={props.design} input={props.input} class="block rounded-none" />
              <Show when={target()?.place}>
                {(box) => (
                  <div
                    class="pointer-events-none absolute rounded-sm outline-2 outline-(--plane-accent-primary)"
                    style={{
                      left: percent(box().x, props.design.template.width),
                      top: percent(box().y, props.design.template.height),
                      right: `calc(100% - ${percent(box().x + box().w, props.design.template.width)})`,
                      bottom: `calc(100% - ${percent(box().y + box().h, props.design.template.height)})`,
                    }}
                  />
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
                      </div>
                      <div class="flex min-w-0 flex-col items-start gap-1.5">
                        <div class="flex gap-1.5">
                          <label class={cx(BUTTON, busy() && "pointer-events-none opacity-50")}>
                            <ImageUp class="size-4" />
                            {t("Replace picture")}
                            <FileInput accept={CUTOUT_ACCEPT} disabled={!!busy()} onFile={(file) => void replace(set.items[0], file)} />
                          </label>
                          <Show when={props.design.pictures[set.items[0].path]}>
                            <button type="button" class={BUTTON} onClick={() => putBack(set.items[0])}>
                              <RotateCcw class="size-4" />
                              {t("Put back")}
                            </button>
                          </Show>
                        </div>
                        <span class="text-[12px] text-muted-foreground">{t("or drop it on the thumbnail")}</span>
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
                              <FileInput accept={CUTOUT_ACCEPT} disabled={!!busy()} onFile={(file) => void replace(layer, file)} />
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
              <LayerList design={props.design} onShow={(layer, shown) => show(layer, shown)} />
            </Show>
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

/** Every layer top first, as Photoshop lists them, each with its eye. */
function LayerList(props: { design: PsdDesign; onShow(layer: PsdLayer, shown: boolean): void }): JSX.Element {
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
          return (
            <li>
              <button
                type="button"
                class="flex h-8 w-full items-center gap-2 rounded-md pr-2 text-left text-[13px] outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring"
                style={{ "padding-left": `${8 + row.depth * 16}px` }}
                aria-pressed={shown()}
                onClick={() => props.onShow(row.layer, !shown())}
              >
                {shown() ? <Eye class="size-4 shrink-0 text-muted-foreground" /> : <EyeOff class="size-4 shrink-0 text-(--plane-text-placeholder)" />}
                <span class={cx("truncate", shown() ? "text-foreground" : "text-(--plane-text-placeholder)", row.layer.children && "font-medium")}>{row.layer.name}</span>
              </button>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

/** A layer's picture in its tile: the replacement when there is one, else its piece of the template. */
function LayerPicture(props: { design: PsdDesign; layer: PsdLayer; input: ThumbInput }): JSX.Element {
  let canvas!: HTMLCanvasElement;
  createEffect(() => {
    const replaced = props.design.pictures[props.layer.path];
    const piece = replaced ? null : (props.layer.piece ?? null);
    const id = replaced ?? (piece ? props.design.template.sheets[piece.sheet]?.id : null);
    const context = canvas.getContext("2d");
    context?.clearRect(0, 0, canvas.width, canvas.height);
    if (!id || !context) return;
    let live = true;
    onCleanup(() => (live = false));
    void props.input.sources
      .picture(id)
      .catch(() => null)
      .then((url) => (url ? imageFrom(url) : null))
      .then((image) => live && image && drawTile(context, image, piece, props.layer.fill));
  });
  return <canvas ref={canvas} width={160} height={160} class="pointer-events-none size-full" />;
}

function imageFrom(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    if (/^https?:/.test(url)) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/** Tall pictures, such as people, fill the tile from the top so their face shows; others fit whole. */
function drawTile(context: CanvasRenderingContext2D, image: HTMLImageElement, piece: PsdPiece | null, fill?: PsdLayer["fill"]) {
  const source = piece ?? { sx: 0, sy: 0, w: image.naturalWidth, h: image.naturalHeight };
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
