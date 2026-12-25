/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal, onMount, onCleanup, Show, createMemo } from "solid-js";
import { toast } from "somoto";
import { useWorld } from "@plan.video/koota-solid";
import { assetName } from "@plan.video/assets";
import { insertAssetAtPlayhead, replaceAssetSource, saveAssetAs } from "@/engine/asset-actions";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { AssetThumbnail } from "../ui/asset-thumbnail";
import { formatAssetDuration } from "@/utils";
import { useLibrary } from "@/engine/library";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ASSET_DRAG_TYPE } from "./folder-item";
import { openAutoZoom } from "./auto-zoom-panel";
import { openCutout } from "./cutout-panel";
import { TILE_NAME, TILE_PICTURE, TileAdd, TileCorner, TileUsed } from "./media-tile";
import { VideoSkim } from "./video-skim";
import { setDraggedAsset } from "@/engine/scene-drop";

import type { Asset, VideoAsset } from "@plan.video/assets";

/** What a tile shows at most, so its picture is sharp. */
const PICTURE_SIZE = { width: 300, height: 169 };

export type LazyAssetItemProps = {
  asset: Asset;
  selected: boolean;
  /** Somewhere in the video already. */
  used?: boolean;
  onSelect(): void;
};

export function LazyAssetItem(props: LazyAssetItemProps) {
  const world = useWorld();
  const library = useLibrary();

  const [isVisible, setIsVisible] = createSignal(false);
  const [isRenaming, setIsRenaming] = createSignal(false);
  /** How far across its picture the pointer is. */
  const [skim, setSkim] = createSignal<number>();
  const assetDuration = createMemo(() => formatAssetDuration(props.asset));
  const name = () => assetName(props.asset);

  let ref: HTMLDivElement | undefined;

  onMount(() => {
    if (!ref) return;

    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { rootMargin: "100px" }
    );

    observer.observe(ref);
    onCleanup(() => observer.disconnect());
  });

  const handleDeleteAsset = async () => {
    try {
      await library()?.remove([props.asset]);
    } catch (e) {
      toast.error(t("Failed to delete"), { description: (e as Error).message });
    }
  };

  const handleDragStart = (event: DragEvent) => {
    event.dataTransfer?.setData(ASSET_DRAG_TYPE, props.asset.id);
    setDraggedAsset(props.asset);
    setSkim(undefined);
  };

  const handleSkim = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (event.pointerType === "touch" || event.buttons) return;
    const box = event.currentTarget.getBoundingClientRect();
    setSkim(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  };

  const commitRename = (nextName: string) => {
    if (!isRenaming()) return;
    setIsRenaming(false);
    const trimmed = nextName.trim();
    if (!trimmed || trimmed === name()) return;
    library()?.rename(props.asset, trimmed);
  };

  const handleRenameKeyDown = (event: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsRenaming(false);
    }
  };

  const handleFocusElement = (el: HTMLInputElement) => {
    queueMicrotask(() => {
      el.focus();
      el.select();
    });
  };

  const handleReplaceMedia = async () => {
    const lib = library();
    if (lib) await replaceAssetSource(lib, props.asset);
  };

  const handleSaveAs = () => saveAssetAs(props.asset);
  const handleInsertToTimeline = () => insertAssetAtPlayhead(world, props.asset);

  return (
    <ContextMenu>
      <ContextMenuTrigger
        as="div"
        class="group/asset flex min-w-0 flex-col gap-2 text-left"
        data-asset-id={props.asset.id}
        draggable={true}
        onDragStart={handleDragStart}
        onDragEnd={() => setDraggedAsset(null)}
        onClick={props.onSelect}
        onContextMenu={props.onSelect}>
        <div
          ref={ref}
          data-selected={props.selected}
          class={TILE_PICTURE}
          onPointerMove={handleSkim}
          onPointerLeave={() => setSkim(undefined)}
        >
          <Show when={isVisible()}>
            <AssetThumbnail whole size={PICTURE_SIZE} asset={props.asset} class="absolute inset-0" cache={library()?.cache} />
          </Show>
          <Show when={skim() !== undefined && props.asset.type === "VIDEO"}>
            <VideoSkim asset={props.asset as VideoAsset} share={skim() ?? 0} />
          </Show>
          <Show when={props.used}>
            <TileUsed />
          </Show>
          <Show when={assetDuration()}>{(duration) => <TileCorner>{duration()}</TileCorner>}</Show>
          <TileAdd
            name={name()}
            class="group-hover/asset:opacity-100"
            // The tile's own click selects the asset; adding it should leave the new clip selected instead.
            onAdd={(event) => {
              event.stopPropagation();
              handleInsertToTimeline();
            }}
          />
        </div>
        <Show
          when={isRenaming()}
          fallback={
            <div class={cx(TILE_NAME, "line-clamp-2 wrap-anywhere select-none")} title={props.asset.source}>
              {name().replace(/\.[a-z0-9]{2,5}$/i, "")}
            </div>
          }
        >
          <input
            ref={handleFocusElement}
            type="text"
            name="asset-name"
            autocomplete="off"
            value={name()}
            onKeyDown={handleRenameKeyDown}
            onBlur={(e) => commitRename(e.currentTarget.value)}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            class="text-xs leading-4 text-foreground truncate bg-transparent rounded-sm outline-none ring-1 ring-primary px-0.5"
          />
        </Show>
      </ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent class="w-[180px]">
          <ContextMenuItem onSelect={handleInsertToTimeline}>
            {t("Insert at playhead")}
          </ContextMenuItem>
          <Show when={props.asset.type === "IMAGE"}>
            <ContextMenuItem onSelect={() => openCutout(props.asset)}>
              {t("Remove background")}
            </ContextMenuItem>
          </Show>
          <Show when={props.asset.type === "VIDEO"}>
            <ContextMenuItem onSelect={openAutoZoom}>
              {t("Auto zoom")}
            </ContextMenuItem>
          </Show>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => setIsRenaming(true)}>
            {t("Rename")}
          </ContextMenuItem>
          <ContextMenuItem onSelect={handleReplaceMedia}>
            {t("Replace")}
          </ContextMenuItem>
          <ContextMenuItem onSelect={handleSaveAs}>
            {t("Save as")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={handleDeleteAsset}>
            {t("Delete")}
            <ContextMenuShortcut>⌫</ContextMenuShortcut>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </ContextMenu>
  );
}
