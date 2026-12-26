/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { basename, dirname } from "@plan.video/assets";
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack } from "solid-js";
import { Button, buttonVariants } from "../ui/button";
import { Icon } from "../ui/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { toast } from "somoto";
import ImagesIcon from "lucide-solid/icons/images";
import PlusIcon from "lucide-solid/icons/plus";
import SearchXIcon from "lucide-solid/icons/search-x";
import {
  Breadcrumbs,
  BreadcrumbList,
  BreadcrumbsEllipsis,
  BreadcrumbsItem,
  BreadcrumbsLink,
  BreadcrumbsSeparator,
} from "../ui/breadcrumbs";
import { LazyAssetItem } from "./asset-item";
import { FIELD, FIELD_INPUT, MEDIA_GRID, MEDIA_GRID_CLASS, MEDIA_GRID_FEW, MediaNotice } from "./media-tile";
import { PartialAssetItem } from "./partial-asset-item";
import { DeleteFolderDialog, FolderItem, deleteFolder, handleFolderDrop, itemsInFolder, isAssetOrFolderDrag, ASSET_DRAG_TYPE, FOLDER_DRAG_TYPE } from "./folder-item";
import { askFiles, filesAsked } from "@/components/editor/editor-view";
import { useLibrary } from "@/engine/library";
import { useAssetSelection, useUsedAssets } from "@/engine/hooks";
import { droppedFiles, importFiles, pickAndImport } from "@/engine/asset-actions";
import { GoogleDriveLogo } from "@/components/publish/google-drive-logo";
import { MediaPicker } from "@/components/publish/media-picker";
import { cx } from "@/lib/cva";
import { driveAvailable, pickFromDrive } from "@/lib/google-drive";
import { msg, t } from "@/lib/i18n";
import { isInputTarget } from "@/utils";

import type { AssetLibrary } from "@plan.video/assets";

function ancestorsOf(path: string): string[] {
  const chain: string[] = [];
  for (let folder = path; folder; folder = dirname(folder)) chain.unshift(folder);
  return chain;
}

/** Clip Studio and the Stream clips and Twitch clips tabs keep their files in these. They're listed with the person's own instead. */
const APP_FOLDERS = ["clips", "pictures", "sounds"];
/** Captions and the hook's sounds (named in projects/post.ts) are changed in panels of their own, and a script isn't footage. */
const isFootage = (entry: { type: string; path: string }) =>
  entry.type !== "SCRIPT" && entry.type !== "TRANSCRIPT" && !/^sounds\/hook-(in|out)\b/.test(entry.path);
const LIBRARY_LIMIT = 20;

export function Assets() {
  let root: HTMLDivElement | undefined;
  let dragCounter = 0;

  const library = useLibrary();
  const { id: selectedAssetId, select: setSelectedAssetId } = useAssetSelection();
  const usedAssets = useUsedAssets();
  const [query, setQuery] = createSignal("");
  const [assetFilter, setAssetFilter] = createSignal<AssetFilter>("ALL");
  const [isDragging, setIsDragging] = createSignal(false);
  const [renamingFolder, setRenamingFolder] = createSignal<string | null>(null);
  const [selectedFolder, setSelectedFolder] = createSignal<string | null>(null);
  const [pendingFolderDelete, setPendingFolderDelete] = createSignal<{ path: string; count: number } | null>(null);
  const [currentFolder, setCurrentFolder] = createSignal("");
  const [libraryAsked, setLibraryAsked] = createSignal(0);
  const [emptyLibraryAsked, setEmptyLibraryAsked] = createSignal(0);
  let wantsLibrary = false;

  const allAssets = createMemo(() => library()?.list().filter(isFootage) ?? []);
  const allPartials = createMemo(() => library()?.partials().filter(isFootage) ?? []);
  const flatFolders = createMemo(() => {
    const folders = [...(library()?.folders() ?? [])];
    return APP_FOLDERS.filter((folder) => !folders.some((other) => other.startsWith(`${folder}/`)) && [...allAssets(), ...allPartials()].some((entry) => dirname(entry.path) === folder));
  });
  const allFolders = createMemo(() => {
    const entries = [...(library()?.list() ?? []), ...(library()?.partials() ?? [])];
    return [...(library()?.folders() ?? [])].filter((folder) => {
      const inside = entries.filter((entry) => entry.path.startsWith(`${folder}/`));
      return !flatFolders().includes(folder) && (inside.length === 0 || inside.some(isFootage));
    }).sort();
  });

  const activeFilterLabel = () => {
    const value = assetFilter();
    if (value === "ALL") return null;
    return ASSET_FILTER_OPTIONS.find((option) => option.value === value)?.label ?? null;
  };

  const isShown = (entry: { type: string; path: string }): boolean => {
    const q = query().trim().toLowerCase();
    const selectedFilter = assetFilter();
    if (selectedFilter !== "ALL" && entry.type !== selectedFilter) return false;
    if (q) return basename(entry.path).toLowerCase().includes(q);
    const folder = dirname(entry.path);
    return folder === currentFolder() || (!currentFolder() && flatFolders().includes(folder));
  };

  const filteredAssets = createMemo(() => allAssets().filter(isShown));
  const filteredPartials = createMemo(() => allPartials().filter(isShown));

  const visibleFolders = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (q) {
      return allFolders().filter((folder) => basename(folder).toLowerCase().includes(q));
    }
    return allFolders().filter((folder) => dirname(folder) === currentFolder());
  });

  /** How many of videos, pictures and sounds there are. */
  const kinds = createMemo(() => new Set(allAssets().map((asset) => asset.type)).size);

  const folderPath = createMemo(() => ancestorsOf(currentFolder()));
  const collapsedFolders = createMemo(() => {
    const path = folderPath();
    return path.length > 2 ? path.slice(0, -2) : [];
  });
  const tailFolders = createMemo(() => {
    const path = folderPath();
    return path.length > 2 ? path.slice(-2) : path;
  });

  createEffect(() => {
    if (selectedAssetId()) setSelectedFolder(null);
  });

  const openFolder = (path: string) => {
    setSelectedFolder(null);
    setQuery("");
    setCurrentFolder(path);
  };

  const handleGoToParent = () => {
    if (currentFolder()) openFolder(dirname(currentFolder()));
  };

  const getAssetIdFromTarget = (target: EventTarget | null) => {
    const element = target instanceof Element ? target : null;
    return element?.closest("[data-asset-id]")?.getAttribute("data-asset-id") ?? null;
  };

  const isFolderTarget = (target: EventTarget | null) =>
    target instanceof Element && target.closest("[data-folder-path]") !== null;

  createEffect(() => {
    const folders = library()?.folders();
    let folder = currentFolder();
    if (!folders || !folder || folders.has(folder)) return;
    while (folder && !folders.has(folder)) folder = dirname(folder);
    setCurrentFolder(folder);
  });

  const withLibrary = (run: (library: AssetLibrary) => void | Promise<void>) => {
    const lib = library();
    if (!lib) {
      toast(t("No project open"), { description: t("Open a project to manage its assets.") });
      return;
    }
    return run(lib);
  };

  const handleImportAssets = () => withLibrary((lib) => pickAndImport(lib, currentFolder()).then(() => {}));
  const importFromDrive = () =>
    withLibrary(async (lib) => {
      const folder = currentFolder();
      await importFiles(lib, await pickFromDrive({ accept: "video/*,image/*,audio/*" }), folder);
    });
  const importFromLibrary = (files: File[]) => withLibrary((lib) => importFiles(lib, files, currentFolder()).then(() => {}));

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounter = 0;
    setIsDragging(false);

    document.body.style.cursor = "default";

    const lib = library();
    if (!lib) return;
    if (handleFolderDrop(lib, event, currentFolder())) return;
    await importFiles(lib, droppedFiles(event), currentFolder());
  };

  const handleDragOver = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const isExternalFileDrag = (event: DragEvent) => {
    const types = event.dataTransfer?.types ?? [];
    return (
      types.includes("Files") &&
      !types.includes(ASSET_DRAG_TYPE) &&
      !types.includes(FOLDER_DRAG_TYPE)
    );
  };

  const handleDragEnter = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isExternalFileDrag(event)) return;
    dragCounter++;
    setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isExternalFileDrag(event)) return;
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      setIsDragging(false);
    }
  };


  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    root?.focus();
  };

  const handleSelectFolder = (path: string) => {
    setSelectedAssetId(null);
    setSelectedFolder(path);
    root?.focus();
  };

  const requestDeleteFolder = (path: string) => {
    const lib = library();
    if (!lib) return;
    const count = itemsInFolder(lib, path);
    if (count === 0) void deleteFolder(lib, path);
    else setPendingFolderDelete({ path, count });
  };

  const moveSelection = (delta: number) => {
    const items = Array.from(
      root?.querySelectorAll<HTMLElement>("[data-asset-id]") ?? []
    );
    if (items.length === 0) return;

    const currentId = selectedAssetId();
    const currentIndex = currentId
      ? items.findIndex(item => item.dataset.assetId === currentId)
      : -1;
    const baseIndex = currentIndex === -1 ? 0 : currentIndex;
    const nextIndex = Math.min(
      items.length - 1,
      Math.max(0, baseIndex + delta)
    );

    const nextItem = items[nextIndex];
    const nextId = nextItem?.dataset.assetId;
    if (!nextId) return;

    setSelectedAssetId(nextId);
    nextItem.scrollIntoView({ block: "nearest" });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    // Keys pressed in the delete dialog reach here through its portal.
    if (pendingFolderDelete()) return;
    const target = event.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) {
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      const folder = selectedFolder();
      if (folder) {
        event.preventDefault();
        event.stopPropagation();
        requestDeleteFolder(folder);
        return;
      }

      const selected = selectedAssetId();
      const entry = selected ? (library()?.get(selected) ?? library()?.getPartial(selected)) : undefined;
      if (entry) {
        event.preventDefault();
        event.stopPropagation();
        void library()?.remove([entry]);
        return;
      }

      if (currentFolder()) {
        event.preventDefault();
        handleGoToParent();
      }

      return;
    }

    const grid = root?.querySelector("[data-asset-grid]");
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 1;
    const deltaByKey: Record<string, number> = {
      ArrowUp: -columns,
      ArrowDown: columns,
      ArrowLeft: -1,
      ArrowRight: 1,
    };
    const delta = deltaByKey[event.key];
    if (delta === undefined) return;

    event.preventDefault();
    moveSelection(delta);
  };

  const handleBackgroundClick = (event: MouseEvent) => {
    if (!getAssetIdFromTarget(event.target)) {
      setSelectedAssetId(null);
    }
    if (!isFolderTarget(event.target)) {
      setSelectedFolder(null);
    }
  };

  const hasAssets = () => allAssets().length > 0;
  const hasContent = () => hasAssets() || allPartials().length > 0 || allFolders().length > 0;
  const isFiltering = () => query().trim().length > 0 || assetFilter() !== "ALL";
  const shownCount = () => visibleFolders().length + filteredPartials().length + filteredAssets().length;
  const isEmptyView = () => shownCount() === 0;

  const handleCreateFolder = () => withLibrary((lib) => {
    const parent = currentFolder();
    const name = lib.uniqueFolderName(parent, t("New folder"));
    const folder = lib.createFolder(parent ? `${parent}/${name}` : name);
    setRenamingFolder(folder);
  });

  let searchField: HTMLInputElement | undefined;
  const openLibraryPicker = () => setTimeout(() => (hasContent() ? setLibraryAsked : setEmptyLibraryAsked)((count) => count + 1));

  createEffect(() => {
    const task = filesAsked();
    if (!task) return;
    askFiles(null);
    untrack(() => {
      if (task === "folder") handleCreateFolder();
      else if (task === "drive") void importFromDrive();
      else if (task === "library") openLibraryPicker();
      else requestAnimationFrame(() => (searchField ? searchField.focus() : toast(t("Add a clip first."))));
    });
  });

  // Bound here, not in the engine's shortcut table: these are the library's commands, acting on the folder the panel shows.
  const handleShortcut = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || isInputTarget(event)) return;
    const key = event.key.toLowerCase();

    if (key === "i" && !event.shiftKey) {
      event.preventDefault();
      void handleImportAssets();
      return;
    }

    if (key === "n" && event.shiftKey) {
      event.preventDefault();
      handleCreateFolder();
    }
  };

  onMount(() => {
    window.addEventListener("keydown", handleShortcut);
    onCleanup(() => window.removeEventListener("keydown", handleShortcut));
  });

  return (
    <div
      on:drop={handleDrop}
      on:dragover={handleDragOver}
      on:dragenter={handleDragEnter}
      on:dragleave={handleDragLeave}
      class="relative flex flex-col flex-1 min-h-0 text-foreground text-sm focus:outline-none"
      tabIndex={0}
      ref={root}
      onKeyDown={handleKeyDown}
    >
      <Show when={hasContent() && !isDragging()}>
        <div class="flex shrink-0 flex-col gap-2 px-2 pb-3">
          <div class="flex items-center gap-1.5">
            <div class={cx(FIELD, "flex-1")}>
              <Icon name="search" class="shrink-0 text-muted-foreground" />
              <input
                ref={searchField}
                type="text"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                placeholder={t("Search your media")}
                aria-label={t("Search your media")}
                class={FIELD_INPUT}
              />
              <Show when={kinds() > 1 || assetFilter() !== "ALL"}>
                <DropdownMenu placement="bottom-end">
                  <DropdownMenuTrigger
                    as="button"
                    type="button"
                    aria-label={t("Filter assets")}
                    title={t("Filter assets")}
                    class="-mr-0.5 grid size-6 shrink-0 place-items-center rounded outline-none transition-colors hover:bg-accent hover:text-foreground focus-ring data-expanded:bg-accent data-expanded:text-foreground"
                    classList={{ "text-foreground": assetFilter() !== "ALL", "text-muted-foreground": assetFilter() === "ALL" }}
                  >
                    <Icon name="preferences-adjust" class="size-6" />
                  </DropdownMenuTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuContent class="w-32">
                      <For each={ASSET_FILTER_OPTIONS}>
                        {(option) => (
                          <DropdownMenuItem
                            tone="neutral"
                            class="gap-1 px-0 pr-2"
                            onSelect={() => setAssetFilter(option.value)}
                          >
                            <FilterIconStack
                              icon={option.icon}
                              selected={assetFilter() === option.value}
                            />
                            <span class="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                              {t(option.label)}
                            </span>
                          </DropdownMenuItem>
                        )}
                      </For>
                    </DropdownMenuContent>
                  </DropdownMenuPortal>
                </DropdownMenu>
              </Show>
            </div>
            <div class="relative shrink-0">
              {/* Opened from the menu; under its button only so the list has somewhere to hang. */}
              <div class="pointer-events-none absolute inset-0 opacity-0" inert>
                <MediaPicker kinds={["video", "image"]} max={LIBRARY_LIMIT} manage={false} asked={libraryAsked()} onPick={(files) => void importFromLibrary(files)} class="size-full">
                  {null}
                </MediaPicker>
              </div>
              <DropdownMenu placement="bottom-end">
                <DropdownMenuTrigger<typeof Button> as={Button} variant="secondary" class="gap-1.5 pr-2.5 pl-1.5">
                  <PlusIcon class="size-4" stroke-width={2} />
                  {t("Import")}
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent
                    class="w-52"
                    // After the menu gives its focus back to the button, which would close the list.
                    onCloseAutoFocus={() => {
                      if (!wantsLibrary) return;
                      wantsLibrary = false;
                      openLibraryPicker();
                    }}
                  >
                    <DropdownMenuItem tone="neutral" onSelect={handleImportAssets}>
                      {t("From your computer")}
                      <DropdownMenuShortcut>⌘I</DropdownMenuShortcut>
                    </DropdownMenuItem>
                    <DropdownMenuItem tone="neutral" onSelect={() => (wantsLibrary = true)}>
                      {t("From library")}
                    </DropdownMenuItem>
                    <Show when={driveAvailable()}>
                      <DropdownMenuItem tone="neutral" onSelect={() => void importFromDrive()}>
                        {t("Import from Google Drive")}
                      </DropdownMenuItem>
                    </Show>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem tone="neutral" onSelect={handleCreateFolder}>
                      {t("Create folder")}
                      <DropdownMenuShortcut>⇧⌘N</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenu>
            </div>
          </div>
          <Show when={currentFolder() !== ""}>
            <Breadcrumbs separator="/">
              <BreadcrumbList class="text-xs gap-1 sm:gap-1">
                <BreadcrumbCrumb label={t("All assets")} folder="" onOpen={openFolder} />
                <Show when={collapsedFolders().length > 0}>
                  <BreadcrumbsSeparator />
                  <BreadcrumbsItem>
                    <DropdownMenu placement="bottom-start">
                      <DropdownMenuTrigger class="flex items-center gap-1 rounded outline-none focus-ring hover:text-foreground">
                        <BreadcrumbsEllipsis class="size-4" />
                        <span class="sr-only">{t("Show parent folders")}</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuPortal>
                        <DropdownMenuContent class="w-40">
                          <For each={collapsedFolders()}>
                            {(folder) => (
                              <DropdownMenuItem
                                tone="neutral"
                                onSelect={() => openFolder(folder)}
                              >
                                <span class="truncate">{basename(folder)}</span>
                              </DropdownMenuItem>
                            )}
                          </For>
                        </DropdownMenuContent>
                      </DropdownMenuPortal>
                    </DropdownMenu>
                  </BreadcrumbsItem>
                </Show>
                <For each={tailFolders()}>
                  {(folder) => (
                    <>
                      <BreadcrumbsSeparator />
                      <BreadcrumbCrumb
                        label={basename(folder)}
                        folder={folder}
                        current={folder === currentFolder()}
                        onOpen={openFolder}
                      />
                    </>
                  )}
                </For>
              </BreadcrumbList>
            </Breadcrumbs>
          </Show>
          <Show when={activeFilterLabel()} keyed>
            {(label) => (
              <div class="flex flex-wrap gap-2">
                <FilterBadge
                  label={t(label)}
                  onRemove={() => setAssetFilter("ALL")}
                />
              </div>
            )}
          </Show>
        </div>
      </Show>

      <div class="relative flex-1 min-h-0 flex flex-col">
        <Show when={isDragging()}>
          <div class="absolute inset-2 top-0 z-50 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-ring bg-background text-xs font-450 text-foreground">
            <ImagesIcon class="size-6" stroke-width={1.6} />
            {t("Drop media here")}
          </div>
        </Show>
        <div
          class="flex-1 min-h-0 overflow-y-auto px-2 pb-4"
          onClick={handleBackgroundClick}
        >
          <Show when={isEmptyView() && !isFiltering()}>
            <MediaNotice icon={ImagesIcon} title={t("Bring in your videos, pictures and sounds")} text={t("Drop them here, or choose them from your computer.")}>
              <div class="flex w-full max-w-60 flex-col gap-2">
                <Button class="w-full" onClick={handleImportAssets}>
                  {t("Import media")}
                </Button>
                <MediaPicker
                  kinds={["video", "image"]}
                  max={LIBRARY_LIMIT}
                  manage={false}
                  asked={emptyLibraryAsked()}
                  onPick={(files) => void importFromLibrary(files)}
                  class={cx(buttonVariants({ variant: "secondary" }), "w-full")}
                >
                  {t("From library")}
                </MediaPicker>
                <Show when={driveAvailable()}>
                  <Button variant="secondary" class="w-full gap-1.5" onClick={() => void importFromDrive()}>
                    <GoogleDriveLogo class="size-4" />
                    Google Drive
                  </Button>
                </Show>
              </div>
            </MediaNotice>
          </Show>
          <Show when={isEmptyView() && isFiltering()}>
            <MediaNotice icon={SearchXIcon} title={t("Nothing matches.")} />
          </Show>
          <Show when={!isEmptyView()}>
            <div data-asset-grid class={MEDIA_GRID_CLASS} style={shownCount() > 4 || isFiltering() ? MEDIA_GRID : MEDIA_GRID_FEW}>
              <For each={visibleFolders()}>
                {(folder) => (
                  <FolderItem
                    path={folder}
                    selected={selectedFolder() === folder}
                    onSelect={() => handleSelectFolder(folder)}
                    onDelete={() => requestDeleteFolder(folder)}
                    renaming={renamingFolder() === folder}
                    onRenameStart={() => setRenamingFolder(folder)}
                    onRenameEnd={() => setRenamingFolder(null)}
                    onOpen={() => openFolder(folder)}
                  />
                )}
              </For>
              <For each={filteredPartials()}>
                {(partial) => (
                  <PartialAssetItem
                    partial={partial}
                    selected={selectedAssetId() === partial.id}
                    onSelect={() => handleSelectAsset(partial.id)}
                  />
                )}
              </For>
              <For each={filteredAssets()}>
                {(asset) => (
                  <LazyAssetItem
                    asset={asset}
                    selected={selectedAssetId() === asset.id}
                    used={usedAssets().has(asset.id)}
                    onSelect={() => handleSelectAsset(asset.id)}
                  />
                )}
              </For>
              <Show when={shownCount() < 4 && !isFiltering()}>
                <button
                  type="button"
                  class="flex aspect-video w-full flex-col items-center justify-center gap-1.5 self-start rounded-lg border border-dashed border-muted-foreground/30 px-3 text-xs text-muted-foreground outline-none transition-colors hover:border-muted-foreground/60 hover:text-foreground focus-ring"
                  onClick={handleImportAssets}
                >
                  <PlusIcon class="size-4.5" stroke-width={1.8} />
                  {t("Drop more here")}
                </button>
              </Show>
            </div>
          </Show>
        </div>
      </div>
      <DeleteFolderDialog
        pending={pendingFolderDelete()}
        onConfirm={(path) => {
          setSelectedFolder(null);
          void deleteFolder(library(), path);
        }}
        onClose={() => {
          setPendingFolderDelete(null);
          root?.focus();
        }}
      />
    </div>
  );
}

type AssetFilter = "ALL" | "VIDEO" | "IMAGE" | "AUDIO";

const ASSET_FILTER_OPTIONS: ReadonlyArray<{
  value: AssetFilter;
  label: string;
  icon: string;
}> = [
    { value: "ALL", label: msg("All"), icon: "all-media-types" },
    { value: "VIDEO", label: msg("Video"), icon: "video" },
    { value: "IMAGE", label: msg("Image"), icon: "media-image" },
    { value: "AUDIO", label: msg("Audio"), icon: "media-audio" },
  ];

type FilterIconStackProps = {
  icon: string;
  selected: boolean;
};

function FilterIconStack(props: FilterIconStackProps) {
  return (
    <div class="flex items-center">
      <span class="w-6 h-7 shrink-0 flex items-center justify-center">
        <Show when={props.selected}>
          <Icon name="confirm-check" class="size-6 text-popover-foreground" />
        </Show>
      </span>
      <span class="w-7 h-7 flex items-center justify-center">
        <Icon name={props.icon} class="size-6 text-popover-foreground" />
      </span>
    </div>
  );
}

type BreadcrumbCrumbProps = {
  label: string;
  folder: string;
  current?: boolean;
  onOpen(folder: string): void;
};

function BreadcrumbCrumb(props: BreadcrumbCrumbProps) {
  const [isDropTarget, setIsDropTarget] = createSignal(false);
  const library = useLibrary();

  const handleDragOver = (event: DragEvent) => {
    if (!isAssetOrFolderDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDropTarget(true);
  };

  const handleDrop = (event: DragEvent) => {
    if (!isAssetOrFolderDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDropTarget(false);
    handleFolderDrop(library(), event, props.folder);
  };

  return (
    <BreadcrumbsItem>
      <BreadcrumbsLink
        as="button"
        current={props.current}
        data-drop-target={isDropTarget()}
        class="max-w-32 truncate rounded px-1 outline-none focus-ring data-[current]:text-muted-foreground hover:text-foreground data-[drop-target=true]:ring-2 data-[drop-target=true]:ring-inset data-[drop-target=true]:ring-ring"
        onClick={() => props.onOpen(props.folder)}
        on:dragover={handleDragOver}
        on:dragleave={() => setIsDropTarget(false)}
        on:drop={handleDrop}
      >
        {props.label}
      </BreadcrumbsLink>
    </BreadcrumbsItem>
  );
}

type FilterBadgeProps = {
  label: string;
  onRemove: () => void;
};

function FilterBadge(props: FilterBadgeProps) {
  return (
    <button
      class="h-5 rounded bg-input pl-1 pr-0 inline-flex items-center gap-1 text-xxs text-foreground outline-none focus-ring"
      onClick={props.onRemove}
    >
      <span>{props.label}</span>
      <span class="relative w-4 h-5 flex items-center justify-center overflow-hidden">
        <Icon name="close-remove-small" class="absolute -left-1 -top-0.5 size-6" />
      </span>
    </button>
  );
}
