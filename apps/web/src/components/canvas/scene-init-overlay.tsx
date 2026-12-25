/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createMemo, createRenderEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { useQuery, useTrait, useWorld } from "@plan.video/koota-solid";
import { ChildOf, Library, MIN_CAMERA_ZOOM, Root, setCamera, Source } from "@plan.video/runtime";
import ChevronDownIcon from "lucide-solid/icons/chevron-down";
import FilmIcon from "lucide-solid/icons/film";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuGroupLabel,
  DropdownMenuItem,
  DropdownMenuItemDetail,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PRESET_CATEGORIES,
} from "@/lib/layout-presets";
import { fitPadding, setEmptyFrame, useCamera } from "@/engine";
import { droppedFiles, importFiles, pickAndImport } from "@/engine/asset-actions";
import { FIRST_FORMAT, emptyFormat, insertAssetsInNewScene, sceneFrame, setEmptyFormat } from "@/engine/new-scene";
import { ASSET_DRAG_TYPE } from "@/components/sidebar-left/folder-item";
import { dropMade } from "./made-drop";
import { t } from "@/lib/i18n";

import type { Rect } from "@plan.video/runtime";



// Not via `focusRect`: the canvas reports no viewport until the engine has mounted, and the placeholder shows before that.
function frameInView(world: ReturnType<typeof useWorld>, rect: Rect, view: { width: number; height: number }): boolean {
  const padding = fitPadding(world);
  const width = view.width - padding * 2;
  const height = view.height - padding * 2;
  if (width <= 0 || height <= 0 || rect.width <= 0 || rect.height <= 0) return false;

  const scale = Math.min(1, Math.max(MIN_CAMERA_ZOOM, Math.min(width / rect.width, height / rect.height)));
  setCamera(world, {
    a: scale,
    b: 0,
    c: 0,
    d: scale,
    e: view.width / 2 - (rect.x + rect.width / 2) * scale,
    f: view.height / 2 - (rect.y + rect.height / 2) * scale,
  });
  return true;
}

export function SceneInitOverlay() {
  const world = useWorld();
  const root = world.get(Root)!;
  const source = useTrait(root, Source);
  const children = useQuery(ChildOf(root));
  const camera = useCamera();

  setEmptyFormat(FIRST_FORMAT);
  const [dropping, setDropping] = createSignal(false);
  const [overlayEl, setOverlayEl] = createSignal<HTMLDivElement>();
  const [overlaySize, setOverlaySize] = createSignal({ width: 0, height: 0 });
  // Hidden until framed, so the default camera offset never flashes the frame off to one side.
  const [placed, setPlaced] = createSignal(false);

  let overlayRef: HTMLDivElement | undefined;
  let frameRef: HTMLDivElement | undefined;

  const showOverlay = createMemo(() => source()?.value && children().length === 0);

  const frame = createMemo(() => {
    const { a = 1, b = 0, c = 0, d = 1, e = 0, f = 0 } = camera() ?? {};
    const rect = sceneFrame(emptyFormat());
    const scale = Math.hypot(a, b) || 1;
    return {
      left: e + a * rect.x + c * rect.y,
      top: f + b * rect.x + d * rect.y,
      width: rect.width * scale,
      height: rect.height * scale,
    };
  });

  createEffect(() => {
    const el = overlayEl();
    if (!el) return;
    const measure = () => setOverlaySize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  });

  createRenderEffect(() => {
    const showing = showOverlay();
    const preset = emptyFormat();
    const { width, height } = overlaySize();
    if (!showing) {
      setEmptyFrame(null);
      setPlaced(false);
      return;
    }

    const rect = sceneFrame(preset);
    setEmptyFrame(rect);
    if (width <= 0 || height <= 0) return;
    if (!frameInView(world, rect, { width, height })) return;

    setPlaced(true);
  });

  // The placeholder covers the canvas, which otherwise keeps a pinch from zooming the whole page.
  createEffect(() => {
    const el = overlayEl();
    if (!el) return;
    const stop = (event: WheelEvent) => event.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    onCleanup(() => el.removeEventListener('wheel', stop));
  });

  // A dropped asset's scene may not share the placeholder's aspect ratio, so it is fitted inside the frame, not stretched.
  const focusPlaceholder = (rect: Rect) => {
    const frameRect = frameRef?.getBoundingClientRect();
    // The overlay covers the canvas, so its rect is the canvas rect.
    const canvasRect = overlayRef?.getBoundingClientRect();
    if (!frameRect || !canvasRect) return;

    const scale = Math.min(frameRect.width / rect.width, frameRect.height / rect.height);
    const screenX = frameRect.left - canvasRect.left + (frameRect.width - rect.width * scale) / 2;
    const screenY = frameRect.top - canvasRect.top + (frameRect.height - rect.height * scale) / 2;
    setCamera(world, { a: scale, b: 0, c: 0, d: scale, e: screenX - rect.x * scale, f: screenY - rect.y * scale });
  };

  const sceneOptions = () => ({
    format: emptyFormat(),
    focus: focusPlaceholder,
  });

  const handleImport = async () => {
    const library = world.get(Library);
    if (!library) return;

    const assets = await pickAndImport(library, '');
    if (assets.length) insertAssetsInNewScene(world, assets, sceneOptions());
  };

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDropping(false);

    const [assets, made] = await Promise.all([droppedAssets(event), dropMade(world, event.dataTransfer)]);
    if (made) return;
    if (!assets.length) return;

    insertAssetsInNewScene(world, assets, sceneOptions());
  };

  const droppedAssets = async (event: DragEvent) => {
    const library = world.get(Library);
    if (!library) return [];

    // Read the transfer before the first await: it is gone by the time an import resolves.
    const assetIds = event.dataTransfer?.getData(ASSET_DRAG_TYPE)?.split(',').filter(Boolean) ?? [];
    const files = droppedFiles(event);

    const assets = assetIds.map((id) => library.get(id)).filter((asset) => asset != null);
    if (files.length) assets.push(...await importFiles(library, files, ''));
    return assets;
  };

  const handleDragOver = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDropping(true);
  };

  const handleDragLeave = (event: DragEvent) => {
    // Moving onto the frame or the name is still a drag over the overlay.
    const to = event.relatedTarget;
    if (to instanceof Node && overlayRef?.contains(to)) return;
    setDropping(false);
  };

  return (
    <Show when={showOverlay()}>
      <div
        ref={(el) => {
          overlayRef = el;
          setOverlayEl(el);
          setOverlaySize({ width: el.clientWidth, height: el.clientHeight });
        }}
        class="absolute inset-0 z-2 overflow-hidden"
        on:drop={handleDrop}
        on:dragover={handleDragOver}
        on:dragleave={handleDragLeave}
      >
        <div
          class="absolute"
          style={{
            left: `${frame().left}px`,
            top: `${frame().top}px`,
            width: `${frame().width}px`,
            height: `${frame().height}px`,
            visibility: placed() ? "visible" : "hidden",
          }}
        >
          <div
            ref={frameRef}
            class="flex size-full flex-col items-center justify-center gap-3 overflow-hidden rounded-lg bg-accent px-4 text-center outline -outline-offset-1 outline-border transition-colors"
            classList={{ 'outline-2 outline-primary!': dropping() }}
          >
            <FilmIcon class="size-7 text-muted-foreground" stroke-width={1.5} />
            <span class="text-[13px] font-medium text-foreground">{t("Drop media here")}</span>
            {/* Quiet on purpose: the Files panel beside it holds the one blue Import button on this screen. */}
            <Button variant="secondary" class="px-3" onClick={handleImport}>{t("Import media")}</Button>
            <DropdownMenu placement="bottom">
              <DropdownMenuTrigger
                as="button"
                type="button"
                class="flex items-center gap-1 rounded-sm text-xs whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring"
              >
                <span>{t(emptyFormat().label)}</span>
                <ChevronDownIcon class="size-3" stroke-width={2} />
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent class="w-60">
                  <For each={PRESET_CATEGORIES}>
                    {(category, index) => (
                      <>
                        <Show when={index() > 0}>
                          <DropdownMenuSeparator />
                        </Show>
                        <DropdownMenuGroup>
                          <DropdownMenuGroupLabel>{t(category.label)}</DropdownMenuGroupLabel>
                          <For each={category.items}>
                            {(item) => (
                              <DropdownMenuItem onSelect={() => setEmptyFormat(item)}>
                                <span class="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                                  {t(item.label)}
                                </span>
                                <DropdownMenuItemDetail>
                                  {item.width} × {item.height}
                                </DropdownMenuItemDetail>
                              </DropdownMenuItem>
                            )}
                          </For>
                        </DropdownMenuGroup>
                      </>
                    )}
                  </For>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenu>
          </div>
        </div>

      </div>
    </Show>
  );
}
