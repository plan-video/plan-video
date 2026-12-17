/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { CUTOUT_ACCEPT, cutoutError, isCancelled, removeImageBackground } from "@/lib/background-removal";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { fillTemplate, uploadPicture, type ThumbLayer, type ThumbTemplate, type TitleFacts } from "@/lib/vod-studio";

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** YouTube's own limit for a thumbnail. */
const MOST_BYTES = 2 * 1024 ** 2;
const FONT = `"Inter", "Inter Display", system-ui, sans-serif`;

export type ThumbSources = {
  /** The part's frame at `at` (0 to 1 through it), or null when there's no broadcast to take it from. */
  frame(at: number): Promise<string | null>;
  picture(id: string): Promise<string | null>;
};

export type TemplatePicture = { id: string; name: string };

const newId = () => Math.random().toString(36).slice(2, 10);

export function defaultTemplate(): ThumbTemplate {
  return {
    layers: [
      { id: newId(), kind: "frame", x: 0, y: 0, w: THUMB_W, h: THUMB_H, at: 0.5 },
      { id: newId(), kind: "text", x: 56, y: 470, w: 1000, h: 200, text: "{title}", color: "#ffffff", fill: "#000000", size: 96 },
    ],
  };
}

const LAYER_NAMES: Record<ThumbLayer["kind"], string> = { frame: msg("Frame"), picture: msg("Picture"), text: msg("Text"), badge: msg("Badge") };
const LAYER_ICONS: Record<ThumbLayer["kind"], string> = { frame: "image", picture: "user", text: "text", badge: "hashtag" };

const images = new Map<string, Promise<HTMLImageElement | null>>();
function imageOf(url: string): Promise<HTMLImageElement | null> {
  let found = images.get(url);
  if (!found) {
    found = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
    if (images.size > 100) images.clear();
    images.set(url, found);
  }
  return found;
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  context.beginPath();
  context.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

/** Words wrapped to `width`, shrinking the size until they fit `height`. */
function fitText(context: CanvasRenderingContext2D, text: string, width: number, height: number, size: number): { lines: string[]; size: number } {
  for (let current = size; ; current = Math.floor(current * 0.92)) {
    context.font = `800 ${current}px ${FONT}`;
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (line && context.measureText(next).width > width) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    if (lines.length * current * 1.08 <= height || current <= 20) return { lines, size: current };
  }
}

/** Draws `template` for one video onto `canvas`, at 1280 × 720. */
export async function drawThumbnail(canvas: HTMLCanvasElement, template: ThumbTemplate, facts: TitleFacts, sources: ThumbSources): Promise<void> {
  const loaded = await Promise.all(
    template.layers.map(async (layer) => {
      const url = layer.kind === "frame" ? await sources.frame(layer.at ?? 0.5).catch(() => null) : layer.kind === "picture" && layer.picture ? await sources.picture(layer.picture).catch(() => null) : null;
      return url ? imageOf(url) : null;
    }),
  );
  await document.fonts?.ready;
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "#111214";
  context.fillRect(0, 0, THUMB_W, THUMB_H);
  template.layers.forEach((layer, index) => {
    const image = loaded[index];
    context.save();
    if (layer.kind === "frame" || layer.kind === "picture") {
      if (!image) {
        if (layer.kind === "frame") {
          context.fillStyle = "#26282c";
          context.fillRect(layer.x, layer.y, layer.w, layer.h);
        }
      } else {
        // A frame fills its box; a picture (a face, a logo) keeps its shape and stands on the box's bottom.
        const scale = layer.kind === "frame" ? Math.max(layer.w / image.width, layer.h / image.height) : Math.min(layer.w / image.width, layer.h / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        context.beginPath();
        context.rect(layer.x, layer.y, layer.w, layer.h);
        context.clip();
        context.drawImage(image, layer.x + (layer.w - w) / 2, layer.kind === "frame" ? layer.y + (layer.h - h) / 2 : layer.y + layer.h - h, w, h);
      }
    } else if (layer.kind === "badge") {
      const words = fillTemplate(layer.text ?? "", facts).toUpperCase();
      if (words) {
        context.fillStyle = layer.fill ?? "#e11d48";
        roundRect(context, layer.x, layer.y, layer.w, layer.h, layer.h * 0.18);
        context.fill();
        const { lines, size } = fitText(context, words, layer.w * 0.86, layer.h * 0.8, layer.size ?? Math.round(layer.h * 0.6));
        context.fillStyle = layer.color ?? "#ffffff";
        context.textAlign = "center";
        context.textBaseline = "middle";
        lines.forEach((line, row) => context.fillText(line, layer.x + layer.w / 2, layer.y + layer.h / 2 + (row - (lines.length - 1) / 2) * size * 1.05));
      }
    } else {
      const words = fillTemplate(layer.text ?? "", facts);
      if (words) {
        const { lines, size } = fitText(context, words, layer.w, layer.h, layer.size ?? 96);
        context.textBaseline = "top";
        context.lineJoin = "round";
        const top = layer.y + layer.h - lines.length * size * 1.08;
        lines.forEach((line, row) => {
          const y = top + row * size * 1.08;
          if (layer.fill) {
            context.strokeStyle = layer.fill;
            context.lineWidth = Math.max(2, size * 0.16);
            context.strokeText(line, layer.x, y);
          }
          context.fillStyle = layer.color ?? "#ffffff";
          context.fillText(line, layer.x, y);
        });
      }
    }
    context.restore();
  });
}

/** The thumbnail as a JPEG under YouTube's 2 MB. */
export async function thumbnailJpeg(template: ThumbTemplate, facts: TitleFacts, sources: ThumbSources): Promise<Blob> {
  const canvas = document.createElement("canvas");
  await drawThumbnail(canvas, template, facts, sources);
  for (const quality of [0.92, 0.85, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= MOST_BYTES) return blob;
  }
  throw new Error(t("That thumbnail came out too big for YouTube."));
}

/** The template drawn for one video, redrawn when anything in it changes. */
export function ThumbnailPreview(props: { template: ThumbTemplate; facts: TitleFacts; sources: ThumbSources; class?: string }) {
  let canvas!: HTMLCanvasElement;
  let drawn = 0;
  createEffect(
    on(
      () => [JSON.stringify(props.template), JSON.stringify(props.facts), props.sources] as const,
      () => {
        const turn = ++drawn;
        const scratch = document.createElement("canvas");
        void drawThumbnail(scratch, props.template, props.facts, props.sources).then(() => {
          if (turn !== drawn) return;
          canvas.width = THUMB_W;
          canvas.height = THUMB_H;
          canvas.getContext("2d")?.drawImage(scratch, 0, 0);
        });
      },
    ),
  );
  return <canvas ref={canvas} width={THUMB_W} height={THUMB_H} class={cx("aspect-video w-full rounded-lg bg-(--plane-layer-3)", props.class)} />;
}

const SWATCHES = ["#ffffff", "#000000", "#facc15", "#ef4444", "#3b82f6", "#22c55e", "#a855f7", "#f97316"];

function ColorRow(props: { label: string; value?: string; none?: boolean; onChange(value: string | undefined): void }) {
  return (
    <div class="flex flex-col gap-2">
      <span class={LABEL}>{props.label}</span>
      <div class="flex flex-wrap items-center gap-1.5">
        <Show when={props.none}>
          <button
            type="button"
            title={t("None")}
            aria-label={t("None")}
            aria-pressed={!props.value}
            class={cx("grid size-7 place-items-center rounded-full border border-(--plane-border-subtle) text-muted-foreground outline-none focus-ring", !props.value && "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)")}
            onClick={() => props.onChange(undefined)}
          >
            <Icon name="close-remove-small" class="size-3.5" />
          </button>
        </Show>
        <For each={SWATCHES}>
          {(swatch) => (
            <button
              type="button"
              title={swatch}
              aria-label={swatch}
              aria-pressed={props.value === swatch}
              class={cx("size-7 rounded-full border border-(--plane-border-subtle) outline-none focus-ring", props.value === swatch && "ring-2 ring-(--plane-accent-primary) ring-offset-2 ring-offset-(--plane-surface-1)")}
              style={{ background: swatch }}
              onClick={() => props.onChange(swatch)}
            />
          )}
        </For>
        <label class="relative size-7 cursor-pointer overflow-hidden rounded-full border border-(--plane-border-subtle)" title={t("Pick a colour")} style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}>
          <input type="color" class="absolute inset-0 cursor-pointer opacity-0" value={props.value ?? "#ffffff"} aria-label={t("Pick a colour")} onInput={(event) => props.onChange(event.currentTarget.value)} />
        </label>
      </div>
    </div>
  );
}

const field = "h-9 w-full rounded-lg border border-(--border-input) bg-transparent px-3 text-[13px] text-foreground outline-none focus-ring";
const LABEL = "text-[13px] font-medium text-(--plane-text-primary)";
const PILL = "flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-[13px] font-medium text-foreground inset-ring inset-ring-(--plane-border-subtle) outline-none transition-colors hover:bg-(--plane-border-subtle) focus-ring";
const ADD = "flex h-16 flex-col items-center justify-center gap-1.5 rounded-lg bg-muted text-[12px] font-medium text-foreground inset-ring inset-ring-(--plane-border-subtle) outline-none transition-colors hover:bg-(--plane-border-subtle) focus-ring";

/**
 * Places a template's layers: drag to move, the corner to resize. Text and badges can hold {title}, {game},
 * {date}, {part} and {channel}, filled in for each video.
 */
export function ThumbnailEditor(props: {
  template: ThumbTemplate;
  facts: TitleFacts;
  sources: ThumbSources;
  pictures: TemplatePicture[];
  onChange(template: ThumbTemplate): void;
  onPictures(pictures: TemplatePicture[]): void;
}) {
  const [picked, setPicked] = createSignal<string | null>(props.template.layers.at(-1)?.id ?? null);
  const [busy, setBusy] = createSignal<string | null>(null);
  let stage!: HTMLDivElement;
  let fileInput!: HTMLInputElement;
  let cutOut = false;

  const selected = () => props.template.layers.find((layer) => layer.id === picked()) ?? null;
  const change = (id: string, patch: Partial<ThumbLayer>) => props.onChange({ layers: props.template.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)) });
  const add = (layer: Omit<ThumbLayer, "id">) => {
    const made = { ...layer, id: newId() } as ThumbLayer;
    props.onChange({ layers: [...props.template.layers, made] });
    setPicked(made.id);
  };
  const remove = (id: string) => {
    props.onChange({ layers: props.template.layers.filter((layer) => layer.id !== id) });
    setPicked(props.template.layers.filter((layer) => layer.id !== id).at(-1)?.id ?? null);
  };
  const move = (id: string, by: number) => {
    const layers = [...props.template.layers];
    const from = layers.findIndex((layer) => layer.id === id);
    const to = Math.max(0, Math.min(layers.length - 1, from + by));
    layers.splice(to, 0, ...layers.splice(from, 1));
    props.onChange({ layers });
  };

  /** Pointer moves on the stage, in template pixels. */
  const drag = (event: PointerEvent, layer: ThumbLayer, mode: "move" | "size") => {
    event.preventDefault();
    event.stopPropagation();
    setPicked(layer.id);
    const box = stage.getBoundingClientRect();
    const scale = THUMB_W / box.width;
    const start = { x: event.clientX, y: event.clientY, layer: { ...layer } };
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const onMove = (next: PointerEvent) => {
      const dx = (next.clientX - start.x) * scale;
      const dy = (next.clientY - start.y) * scale;
      if (mode === "move") change(layer.id, { x: Math.round(start.layer.x + dx), y: Math.round(start.layer.y + dy) });
      else {
        const w = Math.max(40, start.layer.w + dx);
        // Pictures and frames keep their shape; text and badges stretch.
        const h = layer.kind === "picture" || layer.kind === "frame" ? (w / start.layer.w) * start.layer.h : Math.max(30, start.layer.h + dy);
        change(layer.id, { w: Math.round(w), h: Math.round(h) });
      }
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const onKey = (event: KeyboardEvent) => {
    const layer = selected();
    if (!layer || (event.target as HTMLElement)?.closest("input, textarea, select")) return;
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      change(layer.id, { x: layer.x + moves[event.key][0], y: layer.y + moves[event.key][1] });
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(layer.id);
    }
  };

  const addPicture = async (file: File) => {
    setBusy(cutOut ? t("Removing the background…") : t("Adding the picture…"));
    try {
      const blob = cutOut ? (await removeImageBackground(file)).blob : file;
      const id = await uploadPicture(blob);
      props.onPictures([...props.pictures, { id, name: file.name.replace(/\.[^.]+$/, "").slice(0, 40) || t("Picture") }]);
      add({ kind: "picture", picture: id, x: 760, y: 120, w: 480, h: 600 });
    } catch (error) {
      if (!isCancelled(error)) toast.error(t("That picture couldn't be added"), { description: cutOut ? cutoutError(error) : error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  const kindLabel = (layer: ThumbLayer) => (layer.kind === "text" || layer.kind === "badge" ? layer.text || t(LAYER_NAMES[layer.kind]) : layer.kind === "picture" ? (props.pictures.find((one) => one.id === layer.picture)?.name ?? t("Picture")) : t("Frame"));

  return (
    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_288px]" onKeyDown={onKey}>
      <div class="flex min-w-0 flex-col gap-3">
        <div ref={stage} tabindex="0" class="relative w-full touch-none select-none overflow-hidden rounded-xl outline-none focus-ring" onPointerDown={() => setPicked(null)}>
          <ThumbnailPreview template={props.template} facts={props.facts} sources={props.sources} class="block rounded-none" />
          <For each={props.template.layers}>
            {(layer) => (
              <div
                class={cx("absolute cursor-move", picked() === layer.id ? "outline-2 outline-(--plane-accent-primary)" : "hover:outline hover:outline-white/50")}
                style={{ left: percent(layer.x, THUMB_W), top: percent(layer.y, THUMB_H), width: percent(layer.w, THUMB_W), height: percent(layer.h, THUMB_H) }}
                onPointerDown={(event) => drag(event, layer, "move")}
              >
                <Show when={picked() === layer.id}>
                  <span class="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm bg-(--plane-accent-primary) ring-2 ring-white" onPointerDown={(event) => drag(event, layer, "size")} />
                </Show>
              </div>
            )}
          </For>
        </div>
        <p class="text-[13px] text-muted-foreground">{t("Drag to move, pull the corner to resize. Text can hold {title}, {game}, {date}, {part} and {channel}.")}</p>
      </div>

      <div class="flex min-w-0 flex-col gap-5 rounded-xl bg-(--plane-surface-1) p-4 inset-ring inset-ring-(--plane-border-subtle)">
        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Add")}</span>
          <div class="grid grid-cols-4 gap-2">
            <button type="button" class={ADD} onClick={() => add({ kind: "text", text: "{title}", x: 56, y: 470, w: 900, h: 200, color: "#ffffff", fill: "#000000", size: 96 })}>
              <Icon name={LAYER_ICONS.text} class="size-4" />
              {t("Text")}
            </button>
            <button type="button" class={ADD} onClick={() => add({ kind: "badge", text: "LIVE", x: 56, y: 48, w: 260, h: 84, color: "#ffffff", fill: "#e11d48" })}>
              <Icon name={LAYER_ICONS.badge} class="size-4" />
              {t("Badge")}
            </button>
            <button
              type="button"
              class={ADD}
              onClick={() => {
                cutOut = false;
                fileInput.click();
              }}
            >
              <Icon name={LAYER_ICONS.picture} class="size-4" />
              {t("Picture")}
            </button>
            <button type="button" class={ADD} onClick={() => add({ kind: "frame", x: 0, y: 0, w: THUMB_W, h: THUMB_H, at: 0.5 })}>
              <Icon name={LAYER_ICONS.frame} class="size-4" />
              {t("Frame")}
            </button>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept={CUTOUT_ACCEPT}
          class="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void addPicture(file);
          }}
        />
        <Show when={busy()}>
          <p class="text-[13px] text-muted-foreground">{busy()}</p>
        </Show>

        <div class="flex flex-col gap-2">
          <span class={LABEL}>{t("Layers")}</span>
          <div class="-mx-1.5 flex flex-col gap-0.5">
            <For each={[...props.template.layers].reverse()}>
              {(layer) => (
                <div class={cx("flex h-9 items-center gap-1 rounded-lg pr-1 pl-2.5 text-[13px]", picked() === layer.id ? "bg-(--plane-layer-2) text-foreground" : "text-muted-foreground hover:bg-(--plane-layer-1) hover:text-foreground")}>
                  <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left outline-none focus-ring" onClick={() => setPicked(layer.id)}>
                    <Icon name={LAYER_ICONS[layer.kind]} class="size-4 shrink-0" />
                    <span class="truncate">{kindLabel(layer)}</span>
                  </button>
                  <button type="button" class="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring" aria-label={t("Bring forward")} title={t("Bring forward")} onClick={() => move(layer.id, 1)}>
                    <Icon name="chevron-down" class="size-3.5 rotate-180" />
                  </button>
                  <button type="button" class="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring" aria-label={t("Send backward")} title={t("Send backward")} onClick={() => move(layer.id, -1)}>
                    <Icon name="chevron-down" class="size-3.5" />
                  </button>
                  <button type="button" class="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring" aria-label={t("Remove")} title={t("Remove")} onClick={() => remove(layer.id)}>
                    <Icon name="close-remove-small" class="size-3.5" />
                  </button>
                </div>
              )}
            </For>
          </div>
        </div>

        <Show when={selected()} keyed>
          {(layer) => (
            <div class="flex flex-col gap-4 border-t border-(--plane-border-subtle) pt-4">
              <Show when={layer.kind === "text" || layer.kind === "badge"}>
                <label class="flex flex-col gap-2">
                  <span class={LABEL}>{t("Words")}</span>
                  <textarea class={cx(field, "h-20 resize-none py-2")} value={layer.text ?? ""} onInput={(event) => change(layer.id, { text: event.currentTarget.value })} />
                </label>
                <label class="flex flex-col gap-2">
                  <span class={LABEL}>{t("Size")}</span>
                  <input type="range" class="accent-(--plane-accent-primary)" min="24" max="220" value={layer.size ?? 96} onInput={(event) => change(layer.id, { size: Number(event.currentTarget.value) })} />
                </label>
                <ColorRow label={t("Colour")} value={layer.color} onChange={(color) => change(layer.id, { color: color ?? "#ffffff" })} />
                <ColorRow label={layer.kind === "badge" ? t("Fill") : t("Outline")} value={layer.fill} none={layer.kind === "text"} onChange={(fill) => change(layer.id, { fill })} />
              </Show>
              <Show when={layer.kind === "frame"}>
                <label class="flex flex-col gap-2">
                  <span class={LABEL}>{t("Taken from")}</span>
                  <input type="range" class="accent-(--plane-accent-primary)" min="0" max="100" value={Math.round((layer.at ?? 0.5) * 100)} onChange={(event) => change(layer.id, { at: Number(event.currentTarget.value) / 100 })} />
                  <span class="text-[13px] text-muted-foreground">{t("{share}% through the video", { share: Math.round((layer.at ?? 0.5) * 100) })}</span>
                </label>
              </Show>
              <Show when={layer.kind === "picture"}>
                <div class="flex flex-col gap-2">
                  <span class={LABEL}>{t("Picture")}</span>
                  <div class="grid grid-cols-4 gap-1.5">
                    <For each={props.pictures}>
                      {(picture) => <PictureTile id={picture.id} name={picture.name} sources={props.sources} active={layer.picture === picture.id} onClick={() => change(layer.id, { picture: picture.id })} />}
                    </For>
                  </div>
                  <div class="flex gap-1.5">
                    <button
                      type="button"
                      class={PILL}
                      onClick={() => {
                        cutOut = false;
                        fileInput.click();
                      }}
                    >
                      {t("Upload")}
                    </button>
                    <button
                      type="button"
                      class={PILL}
                      onClick={() => {
                        cutOut = true;
                        fileInput.click();
                      }}
                    >
                      {t("Upload a cut-out")}
                    </button>
                  </div>
                </div>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}

function PictureTile(props: { id: string; name: string; sources: ThumbSources; active: boolean; onClick(): void }): JSX.Element {
  const [url, setUrl] = createSignal<string | null>(null);
  let alive = true;
  onCleanup(() => (alive = false));
  void props.sources.picture(props.id).then((found) => alive && setUrl(found));
  return (
    <button
      type="button"
      title={props.name}
      aria-label={props.name}
      aria-pressed={props.active}
      class={cx("aspect-square overflow-hidden rounded-md bg-(--plane-layer-3) outline-none focus-ring", props.active && "ring-2 ring-(--plane-accent-primary)")}
      onClick={() => props.onClick()}
    >
      <Show when={url()}>{(src) => <img src={src()} alt="" class="size-full object-contain" />}</Show>
    </button>
  );
}
