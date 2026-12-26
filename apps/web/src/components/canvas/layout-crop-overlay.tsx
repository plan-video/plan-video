/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { useWorld } from "@plan.video/koota-solid";
import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import Frame from "lucide-solid/icons/frame";
import LoaderCircle from "lucide-solid/icons/loader-circle";
import Plus from "lucide-solid/icons/plus";
import ScanFace from "lucide-solid/icons/scan-face";
import SquareRoundCorner from "lucide-solid/icons/square-round-corner";
import Trash from "lucide-solid/icons/trash";
import { LayoutResult } from "@/components/sidebar-right/inspector/layout-preview";
import { LayoutTile } from "@/components/sidebar-right/inspector/scene-template";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { SliderInput } from "@/components/ui/slider-input";
import {
  activeLayout,
  applyStreamLayout,
  closeStreamLayout,
  cropTakesShape,
  cropsBeside,
  deleteLayoutCrop,
  getLayoutFrame,
  layoutCropStyles,
  layoutCrops,
  layoutSlots,
  layoutTarget,
  lookForFacecam,
  lookingForFacecam,
  openStreamLayout,
  setLayoutCrop,
  setLayoutCropRounding,
  setLayoutCropShape,
  shownCrops,
} from "@/engine/stream-layout";
import { CROP_SHAPES, STREAM_LAYOUTS, cropLabel, cropStyle, slotRounding } from "@/lib/stream-layouts";
import { t } from "@/lib/i18n";

import type { Box, CropId, CropShape } from "@/lib/stream-layouts";
import type { JSX } from "solid-js";

/** Smallest crop, as a fraction of the source side. */
const MIN_CROP = 0.03;
const FRAME_PADDING = 32;
/** How close, in screen pixels, an edge has to come to a line to snap to it. */
const SNAP_DISTANCE = 6;
const GUIDE_COLOR = "#FF3DA5";
const BOX_COLOR = "rgb(255 255 255 / 0.85)";
const PICKED_COLOR = "#2f6ff0";

type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1; cursor: string };
type Guides = { x: number[]; y: number[] };

/** The sides first, so a corner is never under one. */
const HANDLES: Handle[] = [
  { x: 0, y: -1, cursor: "ns-resize" },
  { x: 1, y: 0, cursor: "ew-resize" },
  { x: 0, y: 1, cursor: "ns-resize" },
  { x: -1, y: 0, cursor: "ew-resize" },
  { x: -1, y: -1, cursor: "nwse-resize" },
  { x: 1, y: -1, cursor: "nesw-resize" },
  { x: 1, y: 1, cursor: "nwse-resize" },
  { x: -1, y: 1, cursor: "nesw-resize" },
];

export function LayoutCropOverlay(): JSX.Element {
  return (
    <Show when={layoutTarget()}>
      <Show when={cropsBeside()} fallback={<CropEditor />}>
        <div class="absolute inset-0 z-20 grid place-items-center bg-background p-3 [container-type:size]">
          <LayoutResult class="aspect-9/16 w-[min(100cqw,100cqh*9/16)] rounded-lg bg-black" />
        </div>
      </Show>
    </Show>
  );
}

export function CropEditor(): JSX.Element {
  const world = useWorld();
  const [area, setArea] = createSignal({ width: 0, height: 0 });
  const [hasFrame, setHasFrame] = createSignal(true);
  const [dragging, setDragging] = createSignal<CropId | null>(null);
  const [selected, setSelected] = createSignal<CropId | null>(firstPart());
  const [picking, setPicking] = createSignal(false);
  const [guides, setGuides] = createSignal<Guides>({ x: [], y: [] });
  let areaRef!: HTMLDivElement;
  let canvasRef!: HTMLCanvasElement;

  // One made for a game isn't among the rest, but it's the way back to how the video was.
  const layouts = STREAM_LAYOUTS.includes(activeLayout()) ? STREAM_LAYOUTS : [activeLayout(), ...STREAM_LAYOUTS];

  const pickLayout = (id: string) => {
    openStreamLayout(world, id);
    setPicking(false);
  };

  createEffect(on(() => activeLayout().id, () => setSelected(firstPart()), { defer: true }));

  const deleted = new Map<CropId, Box>();

  const pickPart = (id: CropId) => {
    if (!boxes()[id]) {
      openStreamLayout(world, activeLayout().id);
      const box = deleted.get(id);
      if (box) setLayoutCrop(id, box);
    }
    setSelected(id);
  };

  const deletePart = (id: CropId) => {
    const box = layoutCrops()[id];
    if (box) deleted.set(id, box);
    deleteLayoutCrop(id);
    setSelected(null);
  };

  const source = () => layoutTarget()?.source ?? { width: 16, height: 9 };

  const frameBox = createMemo(() => {
    const { width, height } = area();
    const available = { width: width - FRAME_PADDING * 2, height: height - FRAME_PADDING * 2 };
    if (available.width <= 0 || available.height <= 0) return { left: 0, top: 0, width: 0, height: 0 };
    const scale = Math.min(available.width / source().width, available.height / source().height);
    const w = source().width * scale;
    const h = source().height * scale;
    return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
  });

  /** The boxes as drawn: only what ends up in the video. */
  const boxes = createMemo(() => shownCrops());

  // z-index rather than DOM order: reordering would move the dragged element and drop its pointer capture.
  const stack = createMemo(() => {
    const crops = boxes();
    const ids = activeLayout().crops.map((spec) => spec.id).filter((id) => crops[id]);
    const area = (id: CropId) => crops[id]!.width * crops[id]!.height;
    const order = [...ids].sort((a, b) => area(b) - area(a));
    return new Map(order.map((id, index) => [id, index + 1]));
  });

  const rounding = createMemo(() => {
    const out: Partial<Record<CropId, number>> = {};
    for (const slot of layoutSlots()) {
      if (!slot.blur && out[slot.crop] === undefined) out[slot.crop] = slotRounding(slot);
    }
    return out;
  });

  const lockedRatio = (id: CropId): number | null => {
    const aspect = CROP_SHAPES.find((shape) => shape.id === cropStyle(layoutCropStyles(), id).shape)?.aspect;
    return aspect ? aspect / (source().width / source().height) : null;
  };

  const radiusPx = (id: CropId, box: Box) => {
    const { width, height } = frameBox();
    return ((rounding()[id] ?? 0) / 100) * (Math.min(box.width * width, box.height * height) / 2);
  };

  const snapLines = (except: CropId): Guides => {
    const lines: Guides = { x: [0, 0.5, 1], y: [0, 0.5, 1] };
    const crops = boxes();
    for (const spec of activeLayout().crops) {
      const box = crops[spec.id];
      if (spec.id === except || !box) continue;
      lines.x.push(box.x, box.x + box.width / 2, box.x + box.width);
      lines.y.push(box.y, box.y + box.height / 2, box.y + box.height);
    }
    return lines;
  };

  /** Kept to the shape the layout gives it, so what's outside the box is never in the video, nor the other way round. */
  const resized = (id: CropId, start: Box, box: Box, handle: Handle): Box => {
    const ratio = lockedRatio(id);
    const next = ratio ? keepRatio(start, box, handle, ratio) : box;
    const part = shownCrops({ ...layoutCrops(), [id]: next })[id];
    const whole = !part || (Math.abs(part.width - next.width) < 0.002 && Math.abs(part.height - next.height) < 0.002);
    return whole ? next : keepRatio(start, box, handle, part.width / part.height);
  };

  const startDrag = (event: PointerEvent, id: CropId, handle: Handle | null) => {
    if (event.button !== 0) return;
    const start = boxes()[id];
    const whole = layoutCrops()[id];
    const { width: fw, height: fh } = frameBox();
    if (!start || !whole || fw <= 0 || fh <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    setSelected(id);
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);

    const originX = event.clientX;
    const originY = event.clientY;
    const lines = snapLines(id);
    const reach = { x: SNAP_DISTANCE / fw, y: SNAP_DISTANCE / fh };
    setDragging(id);

    const move = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - originX) / fw;
      const dy = (moveEvent.clientY - originY) / fh;
      const snap = !moveEvent.altKey;
      const shown: Guides = { x: [], y: [] };

      if (!handle) {
        let x = clamp(start.x + dx, 0, 1 - start.width);
        let y = clamp(start.y + dy, 0, 1 - start.height);
        if (snap) {
          const sx = nearest([x, x + start.width / 2, x + start.width], lines.x, reach.x);
          const sy = nearest([y, y + start.height / 2, y + start.height], lines.y, reach.y);
          if (sx) {
            x = clamp(x + sx.offset, 0, 1 - start.width);
            shown.x.push(sx.line);
          }
          if (sy) {
            y = clamp(y + sy.offset, 0, 1 - start.height);
            shown.y.push(sy.line);
          }
        }
        setGuides(shown);
        // The rest of the box comes along while it fits: another layout may show more of it.
        const moved = { ...whole, x: whole.x + x - start.x, y: whole.y + y - start.y };
        setLayoutCrop(id, isInFrame(moved) ? moved : { ...start, x, y });
        return;
      }

      let left = start.x;
      let top = start.y;
      let right = start.x + start.width;
      let bottom = start.y + start.height;
      const edge = (value: number, axis: "x" | "y") => {
        if (!snap) return value;
        const hit = nearest([value], lines[axis], reach[axis]);
        if (!hit) return value;
        shown[axis].push(hit.line);
        return hit.line;
      };
      if (handle.x === -1) left = clamp(edge(left + dx, "x"), 0, right - MIN_CROP);
      if (handle.x === 1) right = clamp(edge(right + dx, "x"), left + MIN_CROP, 1);
      if (handle.y === -1) top = clamp(edge(top + dy, "y"), 0, bottom - MIN_CROP);
      if (handle.y === 1) bottom = clamp(edge(bottom + dy, "y"), top + MIN_CROP, 1);
      setGuides(shown);
      setLayoutCrop(id, resized(id, start, { x: left, y: top, width: right - left, height: bottom - top }, handle));
    };

    const end = () => {
      setDragging(null);
      setGuides({ x: [], y: [] });
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
    };

    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  };

  onMount(() => {
    const observer = new ResizeObserver(() => setArea({ width: areaRef.clientWidth, height: areaRef.clientHeight }));
    observer.observe(areaRef);
    setArea({ width: areaRef.clientWidth, height: areaRef.clientHeight });

    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const current = layoutTarget();
      if (!current) return;
      if (!current.video.isAlive() || !current.scene.isAlive()) {
        closeStreamLayout();
        return;
      }

      const box = frameBox();
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(box.width * dpr);
      const height = Math.round(box.height * dpr);
      if (canvasRef.width !== width || canvasRef.height !== height) {
        canvasRef.width = width;
        canvasRef.height = height;
      }
      const ctx = canvasRef.getContext("2d");
      const frame = getLayoutFrame(world);
      setHasFrame(frame !== null);
      if (!ctx || !frame) return;
      ctx.drawImage(frame, 0, 0, width, height);
    };
    raf = requestAnimationFrame(draw);

    // Noted before the menu gets the key: by the time it arrives here, Escape has closed it.
    let menuOpen = false;
    const noteMenu = () => (menuOpen = !!document.querySelector("[role=menu][data-expanded], [data-slot=popover-content][data-expanded]"));
    window.addEventListener("keydown", noteMenu, true);
    const onKeyDown = (event: KeyboardEvent) => {
      if (menuOpen || isEditable(event.target)) return;
      const picked = selected();
      if ((event.key === "Delete" || event.key === "Backspace") && picked) {
        event.preventDefault();
        deletePart(picked);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeStreamLayout();
      } else if (event.key === "Enter") {
        event.preventDefault();
        applyStreamLayout(world);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    onCleanup(() => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("keydown", noteMenu, true);
      window.removeEventListener("keydown", onKeyDown);
    });
  });

  const handleLayer = () => activeLayout().crops.length + 2;

  const pickedBox = () => {
    const id = selected();
    const box = id ? boxes()[id] : undefined;
    return id && box && activeLayout().crops.some((spec) => spec.id === id) ? { id, box } : null;
  };

  return (
    <div class="absolute inset-0 z-20 flex flex-col bg-background">
      <div class="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <Popover placement="bottom-start" open={picking()} onOpenChange={setPicking}>
          <PopoverTrigger
            class="-ml-2 flex h-8 items-center gap-2 rounded-md px-2 text-[12px] font-450 text-foreground hover:bg-accent data-[expanded]:bg-accent"
            style={{ cursor: "pointer" }}
          >
            {t(activeLayout().label)}
            <ChevronDown class="size-3.5 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              aria-label={t("Layouts")}
              class="grid max-h-(--kb-popper-content-available-height) w-148 max-w-[calc(100vw-2rem)] grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-3 overflow-y-auto rounded-lg p-3"
            >
              <For each={layouts}>
                {(layout) => <LayoutTile label="under" layout={layout} selected={activeLayout().id === layout.id} onClick={() => pickLayout(layout.id)} />}
              </For>
            </PopoverContent>
          </PopoverPortal>
        </Popover>
        <Button variant="ghost" class="ml-auto" onClick={() => closeStreamLayout()}>
          {t("Cancel")}
        </Button>
        <Button onClick={() => applyStreamLayout(world)}>{t("Apply layout")}</Button>
      </div>

      <div ref={areaRef} class="relative min-h-0 flex-1 overflow-hidden">
        <div
          class="absolute"
          style={{
            left: `${frameBox().left}px`,
            top: `${frameBox().top}px`,
            width: `${frameBox().width}px`,
            height: `${frameBox().height}px`,
          }}
        >
          <canvas ref={canvasRef} class="absolute inset-0 size-full rounded-sm bg-black" />
          <Show when={!hasFrame()}>
            <div class="absolute inset-0 grid place-items-center text-[12px] text-muted-foreground">
              {t("Move the playhead onto the video to see it.")}
            </div>
          </Show>

          <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1 1" preserveAspectRatio="none">
            <defs>
              <mask id="layout-crop-holes">
                <rect x="0" y="0" width="1" height="1" fill="white" />
                <For each={activeLayout().crops}>
                  {(spec) => {
                    const box = () => boxes()[spec.id];
                    return (
                      <Show when={box()}>
                        {(b) => (
                          <rect
                            x={b().x}
                            y={b().y}
                            width={b().width}
                            height={b().height}
                            rx={radiusPx(spec.id, b()) / Math.max(frameBox().width, 1)}
                            ry={radiusPx(spec.id, b()) / Math.max(frameBox().height, 1)}
                            fill="black"
                          />
                        )}
                      </Show>
                    );
                  }}
                </For>
              </mask>
            </defs>
            <rect x="0" y="0" width="1" height="1" fill="rgba(0,0,0,0.6)" mask="url(#layout-crop-holes)" />
          </svg>

          <For each={activeLayout().crops}>
            {(spec) => (
              <Show when={boxes()[spec.id]}>
                {(box) => (
                  <CropBody
                    id={spec.id}
                    box={box()}
                    layer={stack().get(spec.id) ?? 1}
                    radius={radiusPx(spec.id, box())}
                    active={dragging() === spec.id || selected() === spec.id}
                    onPointerDown={(event) => startDrag(event, spec.id, null)}
                  />
                )}
              </Show>
            )}
          </For>

          <svg
            class="pointer-events-none absolute inset-0 size-full overflow-visible"
            style={{ "z-index": handleLayer() - 1 }}
          >
            <For each={guides().x}>
              {(x) => <line x1={`${x * 100}%`} x2={`${x * 100}%`} y1="0" y2="100%" stroke={GUIDE_COLOR} stroke-width="1" />}
            </For>
            <For each={guides().y}>
              {(y) => <line x1="0" x2="100%" y1={`${y * 100}%`} y2={`${y * 100}%`} stroke={GUIDE_COLOR} stroke-width="1" />}
            </For>
          </svg>

          {/* Handles over every box, so a covered edge can still be grabbed. */}
          <div class="pointer-events-none absolute inset-0" style={{ "z-index": handleLayer() }}>
            <For each={activeLayout().crops}>
              {(spec) => (
                <Show when={boxes()[spec.id]}>
                  {(box) => (
                    <CropHandles
                      box={box()}
                      active={dragging() === spec.id || selected() === spec.id}
                      onPointerDown={(event, handle) => startDrag(event, spec.id, handle)}
                    />
                  )}
                </Show>
              )}
            </For>
          </div>
        </div>
      </div>

      <div class="@container shrink-0 border-t border-border">
        <div class="flex min-h-12 flex-wrap items-center justify-center gap-x-2 gap-y-1 px-2 py-2">
          <div class="flex items-center gap-1" role="group">
            <For each={activeLayout().crops}>
              {(spec) => (
                <button
                  type="button"
                  aria-pressed={selected() === spec.id}
                  class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[12px] font-450"
                  classList={{
                    "bg-accent text-foreground": selected() === spec.id,
                    "text-muted-foreground hover:text-foreground": selected() !== spec.id,
                  }}
                  style={{ cursor: "pointer" }}
                  onClick={() => pickPart(spec.id)}
                >
                  <Show when={!boxes()[spec.id]}>
                    <Plus class="size-3.5" />
                  </Show>
                  {t(cropLabel(activeLayout().id, spec.id))}
                </button>
              )}
            </For>
          </div>
          {/* Room for the facecam's controls, so the parts stay put under the pointer. */}
          <div class="flex items-center gap-1" classList={{ "@md:min-w-71": activeLayout().crops.length > 1 && activeLayout().crops.some((spec) => spec.id === "facecam") }}>
            <Show when={pickedBox()}>
              {(picked) => (
                <>
                  <span class="mx-1.5 hidden h-5 w-px bg-border @md:block" />
                  <CropControls id={picked().id} box={picked().box} rounding={rounding()[picked().id] ?? 0} onDelete={() => deletePart(picked().id)} />
                </>
              )}
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}

const firstPart = (): CropId | null => {
  const { crops } = activeLayout();
  return (crops.find((spec) => spec.id === "facecam") ?? crops[0])?.id ?? null;
};

type CropControlsProps = {
  id: CropId;
  box: Box;
  rounding: number;
  onDelete: () => void;
};

function CropControls(props: CropControlsProps): JSX.Element {
  const world = useWorld();
  /** A layout can bring its own circle, which no one has picked as a shape yet. */
  const shape = (): CropShape => {
    const own = cropStyle(layoutCropStyles(), props.id).shape;
    const source = layoutTarget()?.source;
    if (own !== "freeform" || props.rounding < 99.5 || !source) return own;
    return Math.abs((props.box.width * source.width) / (props.box.height * source.height) - 1) < 0.02 ? "circle" : own;
  };
  const current = () => CROP_SHAPES.find((item) => item.id === shape()) ?? CROP_SHAPES[0]!;

  return (
    <>
      <Show when={props.id === "facecam"}>
        <button
          type="button"
          class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12px] font-450 text-foreground hover:bg-accent disabled:pointer-events-none"
          style={{ cursor: "pointer" }}
          disabled={lookingForFacecam()}
          onClick={() => void lookForFacecam(world)}
        >
          <Show when={lookingForFacecam()} fallback={<ScanFace class="size-4 text-muted-foreground" />}>
            <LoaderCircle class="size-4 animate-spin text-muted-foreground" />
          </Show>
          {lookingForFacecam() ? t("Looking…") : t("Find facecam")}
        </button>
      </Show>

      <Show when={cropTakesShape(props.id)}>
        <DropdownMenu placement="bottom-start">
          <DropdownMenuTrigger
            as="button"
            type="button"
            class="flex h-8 whitespace-nowrap items-center gap-1.5 rounded-md px-2 text-[12px] font-450 text-foreground hover:bg-accent data-[expanded]:bg-accent"
            style={{ cursor: "pointer" }}
          >
            <ShapeGlyph shape={current().id} />
            {t(current().label)}
            <ChevronDown class="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="min-w-48 gap-0 p-1">
              <For each={CROP_SHAPES}>
                {(item) => (
                  <DropdownMenuItem tone="neutral" class="h-8 gap-2.5" onSelect={() => setLayoutCropShape(props.id, item.id)}>
                    <ShapeGlyph shape={item.id} />
                    <span class="flex-1">{t(item.label)}</span>
                    <Show when={item.id === shape()}>
                      <Check class="size-4 text-primary" />
                    </Show>
                  </DropdownMenuItem>
                )}
              </For>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      </Show>

      <Show when={shape() !== "circle"}>
        <Popover placement="bottom">
          <PopoverTrigger
            class="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground data-[expanded]:bg-accent data-[expanded]:text-foreground"
            style={{ cursor: "pointer" }}
            aria-label={t("Corner rounding")}
            title={t("Corner rounding")}
          >
            <SquareRoundCorner class="size-4" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent class="flex w-64 flex-col gap-3 rounded-lg p-3">
              <span class="text-[12px] font-450 text-foreground">{t("Corner rounding")}</span>
              <SliderInput
                value={Math.round(props.rounding)}
                min={0}
                max={100}
                onChange={(next) => setLayoutCropRounding(props.id, next)}
                format={(next) => `${next}%`}
              />
            </PopoverContent>
          </PopoverPortal>
        </Popover>
      </Show>

      <button
        type="button"
        class="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        style={{ cursor: "pointer" }}
        aria-label={t("Delete")}
        title={t("Delete")}
        onClick={() => props.onDelete()}
      >
        <Trash class="size-4" />
      </button>
    </>
  );
}

function ShapeGlyph(props: { shape: CropShape }): JSX.Element {
  const size = () => {
    switch (props.shape) {
      case "fullscreen":
        return { width: 9, height: 15, radius: "2px" };
      case "wide":
        return { width: 15, height: 9, radius: "2px" };
      case "classic":
        return { width: 14, height: 11, radius: "2px" };
      case "circle":
        return { width: 14, height: 14, radius: "50%" };
      default:
        return { width: 14, height: 14, radius: "2px" };
    }
  };

  return (
    <span class="grid size-4 shrink-0 place-items-center text-muted-foreground">
      <Show when={props.shape !== "freeform"} fallback={<Frame class="size-4" />}>
        <span
          class="border border-current bg-current/40"
          style={{ width: `${size().width}px`, height: `${size().height}px`, "border-radius": size().radius }}
        />
      </Show>
    </span>
  );
}

type CropBodyProps = {
  id: CropId;
  box: Box;
  layer: number;
  radius: number;
  active: boolean;
  onPointerDown: (event: PointerEvent) => void;
};

function CropBody(props: CropBodyProps): JSX.Element {
  return (
    <div
      class="absolute touch-none"
      style={{
        ...boxStyle(props.box),
        "z-index": props.layer,
        "border-radius": `${props.radius}px`,
        "box-shadow": props.active ? `0 0 0 2px ${PICKED_COLOR}` : `0 0 0 1.5px ${BOX_COLOR}`,
        cursor: "move",
      }}
      onPointerDown={(event) => props.onPointerDown(event)}
    />
  );
}

type CropHandlesProps = {
  box: Box;
  active: boolean;
  onPointerDown: (event: PointerEvent, handle: Handle) => void;
};

function CropHandles(props: CropHandlesProps): JSX.Element {
  return (
    <div class="absolute" style={boxStyle(props.box)}>
      <Show when={props.active}>
        <For each={HANDLES}>
          {(handle) => (
            <div
              class="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 touch-none"
              classList={{ "size-2.5 rounded-[2px] border bg-white": !!handle.x && !!handle.y }}
              style={{
                left: `${((handle.x + 1) / 2) * 100}%`,
                top: `${((handle.y + 1) / 2) * 100}%`,
                width: handle.x ? (handle.y ? undefined : "8px") : "100%",
                height: handle.y ? (handle.x ? undefined : "8px") : "100%",
                "border-color": PICKED_COLOR,
                cursor: handle.cursor,
              }}
              onPointerDown={(event) => props.onPointerDown(event, handle)}
            />
          )}
        </For>
      </Show>
    </div>
  );
}

function boxStyle(box: Box): JSX.CSSProperties {
  return {
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.width * 100}%`,
    height: `${box.height * 100}%`,
  };
}

function keepRatio(start: Box, box: Box, handle: Handle, ratio: number): Box {
  let width = box.width;
  let height = box.height;
  if (handle.x && handle.y) {
    if (width / height > ratio) height = width / ratio;
    else width = height * ratio;
  } else if (handle.x) {
    height = width / ratio;
  } else {
    width = height * ratio;
  }

  const anchor = (from: number, size: number, side: number) => (side === 1 ? from : side === -1 ? from + size : from + size / 2);
  const ax = anchor(start.x, start.width, handle.x);
  const ay = anchor(start.y, start.height, handle.y);
  const room = (at: number, side: number) => (side === 1 ? 1 - at : side === -1 ? at : 2 * Math.min(at, 1 - at));
  const grow = Math.max(1, MIN_CROP / width, MIN_CROP / height);
  width *= grow;
  height *= grow;
  const fit = Math.min(1, room(ax, handle.x) / width, room(ay, handle.y) / height);
  width *= fit;
  height *= fit;

  const place = (at: number, size: number, side: number) => (side === 1 ? at : side === -1 ? at - size : at - size / 2);
  return { x: place(ax, width, handle.x), y: place(ay, height, handle.y), width, height };
}

function isInFrame(box: Box): boolean {
  const slack = 1e-6;
  return box.x >= -slack && box.y >= -slack && box.x + box.width <= 1 + slack && box.y + box.height <= 1 + slack;
}

function nearest(edges: number[], lines: number[], reach: number): { line: number; offset: number } | null {
  let best: { line: number; offset: number } | null = null;
  for (const edge of edges) {
    for (const line of lines) {
      const offset = line - edge;
      if (Math.abs(offset) > reach) continue;
      if (!best || Math.abs(offset) < Math.abs(best.offset)) best = { line, offset };
    }
  }
  return best;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isEditable(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return target.type !== "checkbox";
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLElement && target.isContentEditable;
}
