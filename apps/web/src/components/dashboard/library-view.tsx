/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Show, batch, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { toast } from "somoto";

import {
  FILES_DRAG_TYPE,
  acceptedFiles,
  createFileDrop,
  deleteFiles,
  deleteFolder,
  editInProject,
  moveFiles,
  pickDriveUpload,
  pickUpload,
  renamingFolder,
  setRenamingFolder,
  startNewFolder,
  uploadFiles,
  uploadProgress,
} from "@/components/dashboard/library-actions";
import { FileDetails, LibraryPictureEditor, MediaViewer } from "@/components/dashboard/library-details";
import { TemplateEditor, TextEditor, copyDraft, type EditingTemplate, type EditingText } from "@/components/dashboard/library-editors";
import { FolderNameInput } from "@/components/dashboard/library-folder-name";
import {
  CheckMark,
  FilePicture,
  FileTile,
  IconOrCheck,
  MENU_ROW,
  MarqueeBox,
  MoreButton,
  SELECTION_ACTION,
  SelectionBar,
  TOUCH_SHOWN,
  addedOn,
  createFileSelection,
  sizeOf,
} from "@/components/dashboard/library-parts";
import { DashboardHeaderSearch, DashboardPageHeader } from "@/components/dashboard/page-header";
import { useAskToUpgrade } from "@/components/dashboard/paid-lock";
import { PlaneButton } from "@/components/dashboard/plane-button";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { setCardPileDragImage } from "@/components/dashboard/shared";
import { GoogleDriveLogo } from "@/components/publish/google-drive-logo";
import { handOffFiles } from "@/components/publish/handoff";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/context/auth";
import { droppedFiles } from "@/engine/asset-actions";
import { projectRoute, useReturnHere } from "@/hooks/use-project-route";
import { cx } from "@/lib/cva";
import { driveAvailable } from "@/lib/google-drive";
import { msg, t } from "@/lib/i18n";
import { libraryFiles, starFile, type LibraryFile, type MediaLibraryFile } from "@/lib/library-files";
import { libraryFolder, libraryFolders, moveToFolder, starLibraryFolder, type LibraryFolder } from "@/lib/library-folders";
import { addToLibrary, loadMediaLibrary, markMediaUsed, mediaFile, mediaLoadError, mediaLoaded, type MediaItem } from "@/lib/media-library";
import { paidToolsLocked } from "@/lib/paid-tools";
import { duplicateTemplate, emptyTemplate, loadTemplates, queueTemplate } from "@/lib/post-templates";
import { loadSocialConnections } from "@/lib/social-connections";
import { MEDIA_LIMITS } from "@/lib/social-media";
import { duplicateVaultItem, loadVault, markVaultUsed, queueVaultInsert, setVaultSignature, vaultSignature, type VaultKind } from "@/lib/vault";

const TYPES = [
  { id: "all", label: msg("Any type") },
  { id: "video", label: msg("Videos") },
  { id: "image", label: msg("Pictures") },
  { id: "audio", label: msg("Music") },
  { id: "text", label: msg({ message: "Captions", context: "posts' text, not video subtitles" }) },
  { id: "template", label: msg("Templates") },
] as const;
type TypeId = (typeof TYPES)[number]["id"];

const isOfType = (file: LibraryFile, type: TypeId) => type === "all" || (type === "text" ? file.store === "vault" : file.kind === type);

const SORTS = [
  { id: "newest", label: msg("Newest first") },
  { id: "oldest", label: msg("Oldest first") },
  { id: "name", label: msg("Name") },
  { id: "largest", label: msg("Largest") },
  { id: "most-used", label: msg("Most used") },
] as const;
type Sort = (typeof SORTS)[number]["id"];

const bytes = (file: LibraryFile) => (file.store === "media" ? file.media.size : 0);
const newest = (a: LibraryFile, b: LibraryFile) => b.createdAt.localeCompare(a.createdAt);
const ORDER: Record<Sort, (a: LibraryFile, b: LibraryFile) => number> = {
  newest,
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  largest: (a, b) => bytes(b) - bytes(a) || newest(a, b),
  "most-used": (a, b) => b.uses - a.uses || newest(a, b),
};

const LAYOUT_KEY = "plan.video.media.layout";
type Layout = "grid" | "list";

function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

const isMedia = (file: LibraryFile): file is MediaLibraryFile => file.store === "media";

/** Why these can't go into one post together, if they can't. */
function postProblem(chosen: readonly LibraryFile[]): string | null {
  const media = chosen.filter(isMedia);
  if (media.some((file) => file.kind === "audio")) return t("A post can't be a song alone. Use it in a video first.");
  const videos = media.filter((file) => file.kind === "video").length;
  if ((videos && media.length > 1) || media.length > MEDIA_LIMITS.maxImages) return t("A post carries one video, or up to {count} pictures.", { count: MEDIA_LIMITS.maxImages });
  if (chosen.filter((file) => file.store === "template").length > 1) return t("A post starts from one template.");
  return null;
}

async function download(chosen: readonly LibraryFile[]) {
  for (const { media } of chosen.filter(isMedia)) {
    const file = await mediaFile(media);
    if (!file) {
      toast.error(t("Could not open {name}", { name: media.name }));
      continue;
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = media.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

async function copyWords(chosen: readonly LibraryFile[]) {
  const texts = chosen.flatMap((file) => (file.store === "vault" ? file.text : []));
  try {
    await navigator.clipboard.writeText(texts.map((item) => item.body).join("\n\n"));
    for (const item of texts) markVaultUsed(item.id);
    toast.success(t("Copied"), { description: texts.length === 1 ? texts[0]!.title : undefined });
  } catch {
    toast.error(t("Could not copy"), { description: t("The browser blocked the clipboard.") });
  }
}

type MenuTarget = { files: LibraryFile[] } | { folder: LibraryFolder };

export function DashboardLibraryView() {
  const [params, setParams] = useSearchParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const returnHere = useReturnHere();
  const askToUpgrade = useAskToUpgrade();

  onMount(() => void loadMediaLibrary());
  createEffect(() => {
    const userId = auth.user()?.id;
    loadVault(userId);
    loadTemplates(userId);
    loadSocialConnections(userId);
  });

  const starredOnly = () => params.folder === "starred";
  const folder = createMemo(() => (typeof params.folder === "string" ? libraryFolder(params.folder) : undefined));
  const type = (): TypeId => TYPES.find((option) => option.id === params.type)?.id ?? "all";
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<Sort>("newest");
  const [layout, setLayoutSignal] = createSignal<Layout>(readLayout());
  const [open, setOpen] = createSignal<{ id: string; rename: boolean } | null>(null);
  const [viewing, setViewing] = createSignal<string | null>(null);
  const [editingPicture, setEditingPicture] = createSignal<MediaItem | null>(null);
  const [editingText, setEditingText] = createSignal<EditingText | null>(null);
  const [editingTemplate, setEditingTemplate] = createSignal<EditingTemplate | null>(null);
  const [dragging, setDragging] = createSignal(false);
  const [newMenu, setNewMenu] = createSignal(false);

  const showFolder = (id: string | undefined) => setParams({ folder: id, type: undefined });
  /** New files land in the folder that's open. */
  const here = () => folder()?.id ?? null;

  const files = createMemo(libraryFiles);
  const words = () => query().trim().toLowerCase();
  /** At the top, a search or a type looks inside every folder. */
  const everywhere = () => starredOnly() || (!folder() && (!!words() || type() !== "all"));
  const inView = createMemo(() => files().filter((file) => (starredOnly() ? file.starred : everywhere() || file.folder === here())));
  const matches = (file: LibraryFile) => {
    if (!isOfType(file, type())) return false;
    if (!words()) return true;
    const text = `${file.name}\n${file.store === "vault" ? file.text.body : file.store === "template" ? file.template.caption : ""}`.toLowerCase();
    return words().split(/\s+/).every((word) => text.includes(word));
  };
  const results = createMemo(() => inView().filter(matches).sort(ORDER[sort()]));
  const folders = createMemo(() => {
    if (folder() || type() !== "all") return [];
    return libraryFolders().filter((row) => (!starredOnly() || row.starred) && (!words() || row.name.toLowerCase().includes(words())));
  });

  const selection = createFileSelection(results);
  const selected = () => results().filter((file) => selection.ids().has(file.id));
  const opened = () => files().find((file) => file.id === open()?.id);

  createEffect(
    on(results, (list) => {
      const shown = new Set(list.map((file) => file.id));
      if ([...selection.ids()].some((id) => !shown.has(id))) selection.set([...selection.ids()].filter((id) => shown.has(id)));
    }),
  );
  createEffect(() => {
    if (open() && !opened()) setOpen(null);
    if (viewing() && !files().some((file) => file.id === viewing())) setViewing(null);
  });
  createEffect(
    on(
      () => params.folder,
      () =>
        batch(() => {
          selection.clear();
          setOpen(null);
          setQuery("");
        }),
      { defer: true },
    ),
  );

  let scroller: HTMLDivElement | undefined;
  createEffect(
    on(
      () => open()?.id,
      (id) => {
        const index = id ? results().findIndex((file) => file.id === id) : -1;
        if (index < 0) return;
        // Once the details have taken their room.
        queueMicrotask(() => scroller?.querySelector(`[data-marquee-index="${index}"]`)?.scrollIntoView({ block: "nearest" }));
      },
    ),
  );

  const setLayout = (next: Layout) => {
    setLayoutSignal(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      // Storage blocked: the choice holds until the page reloads.
    }
  };

  const added = (result: Awaited<ReturnType<typeof uploadFiles>>) => {
    const already = result?.existing;
    if (already?.length === 1 && !result?.added.length) setOpen({ id: already[0]!.id, rename: false });
  };
  const upload = async (list: File[], into = here()) => added(await uploadFiles(list, into));
  const pick = async () => added(await pickUpload(here()));
  const pickDrive = async () => added(await pickDriveUpload(here()));

  const newText = (kind: VaultKind) => {
    if (paidToolsLocked()) return askToUpgrade(t("Saving captions comes with a paid plan."));
    setEditingText({ id: null, draft: { kind, title: "", body: "" } });
  };
  const newTemplate = () => {
    if (paidToolsLocked()) return askToUpgrade(t("New templates come with a paid plan."));
    setEditingTemplate({ id: null, draft: emptyTemplate() });
  };
  const created = (id: string) => {
    if (!starredOnly()) moveToFolder([id], here());
    setOpen({ id, rename: false });
  };

  const useInPost = async (chosen: readonly LibraryFile[]) => {
    const problem = postProblem(chosen);
    if (problem) return void toast(problem);
    const media = chosen.filter(isMedia).map((file) => file.media);
    if (media.length) {
      const read = (await Promise.all(media.map(mediaFile))).filter((file): file is File => file !== null);
      if (!read.length) return void toast.error(t("Could not open those files"));
      markMediaUsed(media.map((item) => item.id));
      handOffFiles(read);
    }
    const texts = chosen.flatMap((file) => (file.store === "vault" ? file.text : []));
    if (texts.length) {
      for (const text of texts) markVaultUsed(text.id);
      queueVaultInsert(texts.length === 1 ? texts[0]! : { ...texts[0]!, kind: "snippet", body: texts.map((text) => text.body).join("\n\n") });
    }
    const template = chosen.find((file) => file.store === "template");
    if (template?.store === "template") queueTemplate(template.template);
    setParams({ dashboard: "new-post", date: undefined, view: undefined, folder: undefined, type: undefined });
  };

  const editVideo = async (file: MediaLibraryFile) => {
    const key = await editInProject(file.media);
    if (key) navigate(projectRoute(key), { state: returnHere() });
  };
  const edit = (file: LibraryFile) => {
    if (file.store === "vault") setEditingText({ id: file.id, draft: { kind: file.text.kind, title: file.text.title, body: file.text.body } });
    else if (file.store === "template") setEditingTemplate({ id: file.id, draft: copyDraft(file.template) });
    else if (file.kind === "image") setEditingPicture(file.media);
    else void editVideo(file);
  };
  let clicked: string | undefined;
  /** The details open on the first click and move the tiles, so a double-click's second one can land on another. */
  const click = (file: LibraryFile | undefined, event: MouseEvent) => {
    event.stopPropagation();
    if (event.detail === 2 && clicked) {
      const first = files().find((entry) => entry.id === clicked);
      clicked = undefined;
      if (first) return show(first);
    }
    clicked = undefined;
    if (!file) return selection.clear();
    if (selection.click(file.id, event)) return;
    clicked = file.id;
    setOpen({ id: file.id, rename: false });
  };
  const show = (file: LibraryFile) => {
    if (!isMedia(file)) return edit(file);
    setOpen({ id: file.id, rename: false });
    if (file.kind === "audio") return;
    setViewing(file.id);
  };
  const duplicate = (file: LibraryFile) => {
    const copy = file.store === "vault" ? duplicateVaultItem(file.id) : file.store === "template" ? duplicateTemplate(file.id) : undefined;
    if (!copy) return;
    if ("error" in copy) return void toast.error(t(copy.error));
    moveToFolder([copy.id], file.folder);
  };
  const star = (chosen: readonly LibraryFile[]) => {
    const on = chosen.some((file) => !file.starred);
    for (const file of chosen) starFile(file, on);
  };
  const remove = (id: string) => deleteFiles(files().filter((file) => file.id === id));

  const saveCopy = async (item: MediaItem, file: File) => {
    const base = item.name.replace(/\.[^.]+$/, "").replace(/-edited$/, "");
    const copy = new File([file], `${base}-edited${file.type === "image/png" ? ".png" : ".jpg"}`, { type: file.type, lastModified: Date.now() });
    const result = await addToLibrary([copy], undefined, files().find((entry) => entry.id === item.id)?.folder ?? null);
    const saved = result.added[0] ?? result.existing[0];
    if (!saved) throw new Error(result.problems[0] ?? t("The picture could not be read."));
    setOpen({ id: saved.id, rename: false });
    if (viewing()) setViewing(saved.id);
    toast.success(t("Saved as a copy"), { description: saved.name });
  };

  /** One menu for the page: hundreds of tiles don't each carry their own. */
  let menuTrigger: HTMLDivElement | undefined;
  const [menu, setMenu] = createSignal<MenuTarget | null>(null);
  const openMenu = (event: MouseEvent, target: MenuTarget) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu(target);
    const button = event.type === "click" ? (event.currentTarget as HTMLElement | null) ?? (event.target as HTMLElement) : undefined;
    const box = button?.getBoundingClientRect();
    menuTrigger?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box ? box.left : event.clientX, clientY: box ? box.bottom + 4 : event.clientY }));
  };
  const menuFor = (file: LibraryFile) => (event: MouseEvent) => {
    const chosen = selected();
    openMenu(event, { files: chosen.some((entry) => entry.id === file.id) ? chosen : [file] });
  };

  const startDrag = (file: LibraryFile, event: DragEvent) => {
    if (!event.dataTransfer) return;
    const chosen = selected();
    const moving = chosen.some((entry) => entry.id === file.id) ? chosen : [file];
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(FILES_DRAG_TYPE, JSON.stringify(moving.map((entry) => entry.id)));
    const card = event.currentTarget as HTMLElement;
    const grid = card.closest("[data-files]");
    const others = moving
      .filter((entry) => entry.id !== file.id)
      .flatMap((entry) => grid?.querySelector<HTMLElement>(`[data-marquee-index="${results().findIndex((row) => row.id === entry.id)}"]`) ?? []);
    setCardPileDragImage(event, [card, ...others], moving.length);
  };

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || viewing() || editingPicture() || editingText() || editingTemplate()) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest("input, textarea, select, video, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]"))) return;
      const key = event.key.toLowerCase();
      const command = event.metaKey || event.ctrlKey;
      if (key === "escape") {
        if (selection.ids().size) selection.clear();
        else if (open()) setOpen(null);
        else return;
      } else if (command && key === "a") selection.set(results().map((file) => file.id));
      else if (command || event.repeat) return;
      else if (key === "delete" || key === "backspace") {
        const focused = target?.dataset.marqueeIndex;
        const one = opened() ?? (focused === undefined ? undefined : results()[Number(focused)]);
        const chosen = selection.ids().size ? selected() : one ? [one] : [];
        if (!chosen.length) return;
        deleteFiles(chosen);
      } else if (key === "u") void pick();
      else if (key === "n") setNewMenu(true);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  const dropHandlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      setDragging(false);
      // A folder took it.
      if (event.defaultPrevented || !hasFiles(event)) return;
      event.preventDefault();
      void upload(droppedFiles(event));
    },
  };

  const moveItems = (ids: () => string[], current: () => string | null | undefined, Item: typeof DropdownMenuItem | typeof ContextMenuItem, Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator): JSX.Element => (
    <>
      <Show when={current() !== null}>
        <Item class={MENU_ROW} onSelect={() => moveFiles(ids(), null)}>
          <PlaneIcon name="library" class="size-3.5" />
          <span class="min-w-0 flex-1 truncate">{t("My files")}</span>
        </Item>
      </Show>
      <For each={libraryFolders().filter((row) => row.id !== current())}>
        {(row) => (
          <Item class={MENU_ROW} onSelect={() => moveFiles(ids(), row.id)}>
            <PlaneIcon name="folder" class="size-3.5" />
            <span class="min-w-0 flex-1 truncate">{row.name}</span>
          </Item>
        )}
      </For>
      <Separator />
      <Item
        class={MENU_ROW}
        onSelect={() => {
          const made = startNewFolder("page", ids());
          if (made) showFolder(undefined);
        }}
      >
        <PlaneIcon name="folder-new" class="size-3.5" />
        <span class="flex-1">{t("New folder")}</span>
      </Item>
    </>
  );
  /** Undefined when they're in different folders. */
  const sharedFolder = (chosen: readonly LibraryFile[]) => (chosen.every((file) => file.folder === chosen[0]?.folder) ? chosen[0]?.folder : undefined);

  const newItems = () => (
    <>
      <MenuRow icon="upload" label={t("Upload files")} shortcut="U" onSelect={() => void pick()} />
      <Show when={driveAvailable()}>
        <DropdownMenuItem class={MENU_ROW} onSelect={() => void pickDrive()}>
          <GoogleDriveLogo class="size-3.5" />
          <span class="flex-1">{t("From Google Drive")}</span>
        </DropdownMenuItem>
      </Show>
      <DropdownMenuSeparator />
      <MenuRow
        icon="folder-new"
        label={t("Folder")}
        onSelect={() => {
          if (startNewFolder("page")) showFolder(undefined);
        }}
      />
      <DropdownMenuSeparator />
      <MenuRow icon="text" label={t("Caption")} onSelect={() => newText("caption")} />
      <MenuRow icon="hashtag" label={t("Hashtag set")} onSelect={() => newText("hashtags")} />
      <MenuRow icon="template" label={t("Template")} onSelect={newTemplate} />
    </>
  );

  const nothing = () => {
    if (words()) return t("Nothing matches “{query}”.", { query: query().trim() });
    if (type() !== "all") return t("Nothing of that type here yet.");
    return t("No starred files yet. Star the ones you use most to find them here.");
  };

  return (
    <div class="relative flex min-h-0 flex-1 flex-col" {...dropHandlers}>
      <MarqueeBox rect={selection.marquee.rect()} />
      <DashboardPageHeader>
        <Show when={uploadProgress()}>
          {(state) => (
            <span class="flex items-center gap-2 text-xs text-(--plane-text-secondary) tabular-nums">
              {t("Adding {current} of {total}", { current: Math.min(state().done + 1, state().total), total: state().total })}
              <span class="h-1 w-20 overflow-hidden rounded-full bg-(--plane-layer-3) max-md:hidden">
                <span class="block h-full rounded-full bg-(--plane-accent-primary) transition-[width] duration-300" style={{ width: `${(state().done / state().total) * 100}%` }} />
              </span>
            </span>
          )}
        </Show>
        <DashboardHeaderSearch value={query()} placeholder={t("Search")} label={folder() ? t("Search in {name}", { name: folder()!.name }) : t("Search your files")} onInput={setQuery} class="w-48 max-md:w-32" />
        <Picker label={t("Type")} options={TYPES} value={type()} onPick={(id) => setParams({ type: id === "all" ? undefined : id })} />
        <Picker label={t("Sort")} class="max-md:hidden" options={SORTS} value={sort()} onPick={setSort} />
        <div class="flex h-7 items-center gap-0.5 rounded-md bg-(--plane-layer-3) p-[3px] max-md:hidden" role="group" aria-label={t("Layout")}>
          <LayoutButton label={t("Grid")} layout="grid" pressed={layout() === "grid"} onClick={() => setLayout("grid")} />
          <LayoutButton label={t("List")} layout="list" pressed={layout() === "list"} onClick={() => setLayout("list")} />
        </div>
        <DropdownMenu placement="bottom-end" open={newMenu()} onOpenChange={setNewMenu}>
          <DropdownMenuTrigger as={PlaneButton} variant="primary" size="lg" class="gap-1 pl-1.5">
            <PlaneIcon name="plus" class="size-3.5" />
            {t("New")}
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="w-48">{newItems()}</DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      </DashboardPageHeader>

      <div class="relative flex min-h-0 flex-1">
        <div class="min-h-0 min-w-0 flex-1 overflow-y-auto" ref={scroller} onPointerDown={selection.marquee.onPointerDown} onClick={(event) => click(undefined, event)}>
          <Show when={!mediaLoadError()} fallback={<p class="py-16 text-center text-xs text-destructive">{t(mediaLoadError() ?? "")}</p>}>
            <Show when={mediaLoaded()} fallback={<Skeleton />}>
              <div class="flex min-h-full flex-col gap-7 px-6 pt-3 pb-24 max-md:px-4">
                <Show when={folders().length}>
                  <section class="flex flex-col gap-2.5">
                    <SectionTitle>{t("Folders")}</SectionTitle>
                    <div class="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-3 max-md:grid-cols-2 max-md:gap-2">
                      <For each={folders()}>
                        {(row) => (
                          <FolderTile
                            folder={row}
                            onOpen={() => showFolder(row.id)}
                            onMenu={(event) => openMenu(event, { folder: row })}
                            onUpload={(list) => {
                              setDragging(false);
                              void upload(list, row.id);
                            }}
                          />
                        )}
                      </For>
                    </div>
                  </section>
                </Show>

                <Show
                  when={results().length}
                  fallback={
                    <Show
                      when={words() || type() !== "all" || starredOnly()}
                      fallback={<Empty folder={folder()?.name} onUpload={() => void pick()} />}
                    >
                      <Show when={!folders().length}>
                        <div class="flex flex-1 flex-col items-center justify-center gap-4 pb-10 text-center">
                          <p class="max-w-sm text-[13px] text-balance text-(--plane-text-tertiary)">{nothing()}</p>
                          <Show when={folder() && words()}>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                const asked = query();
                                showFolder(undefined);
                                queueMicrotask(() => setQuery(asked));
                              }}
                            >
                              {t("Search all files")}
                            </Button>
                          </Show>
                          <Show when={!words() && type() === "text"}>
                            <Button variant="secondary" onClick={() => newText("caption")}>
                              {t("New caption")}
                            </Button>
                          </Show>
                          <Show when={!words() && type() === "template"}>
                            <Button variant="secondary" onClick={newTemplate}>
                              {t("New template")}
                            </Button>
                          </Show>
                        </div>
                      </Show>
                    </Show>
                  }
                >
                  <section class="flex flex-col gap-2.5" data-files>
                    <Show when={folders().length}>
                      <SectionTitle>{t("Files")}</SectionTitle>
                    </Show>
                    <Show
                      when={layout() === "grid"}
                      fallback={
                        <FileTable
                          files={results()}
                          withFolder={everywhere()}
                          selected={selection.ids()}
                          activeId={open()?.id}
                          onAll={(on) => selection.set(on ? results().map((file) => file.id) : [])}
                          onCheck={(file, event) => selection.check(file.id, event)}
                          onActivate={click}
                          onOpen={show}
                          onMenu={(file, event) => menuFor(file)(event)}
                          onDragStart={startDrag}
                        />
                      }
                    >
                      <div class="grid grid-cols-[repeat(auto-fill,minmax(11.25rem,1fr))] gap-x-3 gap-y-3 max-md:grid-cols-2">
                        <For each={results()}>
                          {(file, index) => (
                            <FileTile
                              file={file}
                              index={index()}
                              selected={selection.ids().has(file.id)}
                              selecting={selection.ids().size > 0}
                              active={open()?.id === file.id}
                              onActivate={(event) => click(file, event)}
                              onOpen={() => show(file)}
                              onCheck={(event) => selection.check(file.id, event)}
                              onMenu={menuFor(file)}
                              onDragStart={(event) => startDrag(file, event)}
                            />
                          )}
                        </For>
                      </div>
                    </Show>
                  </section>
                </Show>
              </div>
            </Show>
          </Show>
        </div>

        <Show when={open()?.id} keyed>
          {(id) => (
            <Show when={files().find((file) => file.id === id)}>
              {(file) => (
                <FileDetails
                  file={file()}
                  rename={open()?.rename ?? false}
                  move={
                    <DropdownMenu placement="bottom-start">
                      <DropdownMenuTrigger as="button" type="button" class="-ml-1.5 inline-flex h-6 max-w-full items-center gap-1.5 rounded-md px-1.5 text-xs outline-none hover:bg-(--plane-layer-transparent-hover) focus-ring">
                        <PlaneIcon name={file().folder ? "folder" : "library"} class="size-3.5 text-(--plane-text-tertiary)" />
                        <span class="min-w-0 truncate">{libraryFolder(file().folder ?? undefined)?.name ?? t("My files")}</span>
                        <PlaneIcon name="chevron-down" class="size-3 text-(--plane-text-placeholder)" />
                      </DropdownMenuTrigger>
                      <DropdownMenuPortal>
                        <DropdownMenuContent class="max-h-80 w-52 overflow-y-auto">
                          {moveItems(() => [file().id], () => file().folder, DropdownMenuItem, DropdownMenuSeparator)}
                        </DropdownMenuContent>
                      </DropdownMenuPortal>
                    </DropdownMenu>
                  }
                  onClose={() => setOpen(null)}
                  onOpen={() => show(file())}
                  onUse={() => void useInPost([file()])}
                  onEdit={() => edit(file())}
                  onStar={() => star([file()])}
                  onDelete={() => deleteFiles([file()])}
                  onDownload={isMedia(file()) ? () => void download([file()]) : undefined}
                  onCopy={file().store === "vault" ? () => void copyWords([file()]) : undefined}
                />
              )}
            </Show>
          )}
        </Show>
      </div>

      <Show when={selected().length}>
        <SelectionBar count={selected().length} total={results().length} onAll={() => selection.set(results().map((file) => file.id))} onClear={selection.clear}>
          <Button variant="ghost" class={SELECTION_ACTION} title={postProblem(selected()) ?? undefined} disabled={!!postProblem(selected())} onClick={() => void useInPost(selected())}>
            <PlaneIcon name="calendar" />
            <span>{t("Use in post")}</span>
          </Button>
          <DropdownMenu placement="top">
            <DropdownMenuTrigger as={Button} variant="ghost" class={SELECTION_ACTION}>
              <PlaneIcon name="folder-move" />
              <span>{t("Move to")}</span>
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="max-h-80 w-52 overflow-y-auto">
                {moveItems(() => selected().map((file) => file.id), () => sharedFolder(selected()), DropdownMenuItem, DropdownMenuSeparator)}
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
          <Show when={selected().some(isMedia)}>
            <Button variant="ghost" class={SELECTION_ACTION} onClick={() => void download(selected())}>
              <PlaneIcon name="download" />
              <span>{t("Download")}</span>
            </Button>
          </Show>
          <Button variant="ghost" class={cx(SELECTION_ACTION, "text-destructive hover:text-destructive")} onClick={() => deleteFiles(selected())}>
            <PlaneIcon name="trash" />
            <span>{t("Delete")}</span>
          </Button>
        </SelectionBar>
      </Show>

      <Show when={dragging()}>
        <div class="pointer-events-none absolute inset-x-2 top-11 bottom-2 z-20 flex items-end justify-center rounded-lg bg-primary/5 pb-6 inset-ring-2 inset-ring-primary animate-in fade-in-0">
          <div class="flex flex-col items-center gap-0.5 rounded-lg bg-primary px-4 py-2.5 text-center text-primary-foreground">
            <p class="text-[13px] font-medium">{folder() ? t("Drop to add to {name}", { name: folder()!.name }) : t("Drop to add to your library")}</p>
            <p class="text-xs opacity-80">{acceptedFiles()}</p>
          </div>
        </div>
      </Show>

      <ContextMenu modal={false}>
        <ContextMenuTrigger ref={menuTrigger} class="hidden" />
        <ContextMenuPortal>
          <ContextMenuContent class="w-48" onCloseAutoFocus={(event: Event) => event.preventDefault()}>
            <Show when={menu()} keyed>
              {(target) =>
                "folder" in target ? (
                  <>
                    <ContextRow icon="open" label={t("Open")} onSelect={() => showFolder(target.folder.id)} />
                    <ContextRow icon="edit" label={t("Rename")} onSelect={() => setRenamingFolder({ id: target.folder.id, on: "page" })} />
                    <ContextRow icon="star" label={target.folder.starred ? t("Remove star") : t("Add star")} onSelect={() => starLibraryFolder(target.folder.id, !target.folder.starred)} />
                    <ContextMenuSeparator />
                    <ContextRow icon="trash" destructive label={t("Delete")} onSelect={() => deleteFolder(target.folder)} />
                  </>
                ) : (
                  <FileMenu
                    files={target.files}
                    move={moveItems(() => target.files.map((file) => file.id), () => sharedFolder(target.files), ContextMenuItem, ContextMenuSeparator)}
                    onUse={() => void useInPost(target.files)}
                    onOpen={() => show(target.files[0]!)}
                    onEdit={() => edit(target.files[0]!)}
                    onRename={() => setOpen({ id: target.files[0]!.id, rename: true })}
                    onDuplicate={() => duplicate(target.files[0]!)}
                    onCopy={() => void copyWords(target.files)}
                    onDownload={() => void download(target.files)}
                    onStar={() => star(target.files)}
                    onDelete={() => deleteFiles(target.files)}
                  />
                )
              }
            </Show>
          </ContextMenuContent>
        </ContextMenuPortal>
      </ContextMenu>

      <Show when={viewing()}>
        {(id) => {
          const shown = () => (results().some((file) => file.id === id()) ? results() : files().filter((file) => file.id === id())).filter(isMedia).filter((file) => file.kind !== "audio");
          return (
            <MediaViewer
              items={shown().map((file) => file.media)}
              id={id()}
              onShow={(next) => {
                setOpen({ id: next, rename: false });
                setViewing(next);
              }}
              onClose={() => setViewing(null)}
              onUse={(item) => void useInPost(shown().filter((file) => file.id === item.id))}
              onDownload={(item) => void download(shown().filter((file) => file.id === item.id))}
              onEdit={setEditingPicture}
            />
          );
        }}
      </Show>
      <Show when={editingPicture()}>
        {(item) => <LibraryPictureEditor item={item()} onSave={(file) => saveCopy(item(), file)} onClose={() => setEditingPicture(null)} />}
      </Show>
      <Show when={editingText()} keyed>
        {(current) => <TextEditor editing={current} onClose={() => setEditingText(null)} onCreated={created} onDelete={remove} />}
      </Show>
      <Show when={editingTemplate()} keyed>
        {(current) => <TemplateEditor editing={current} onClose={() => setEditingTemplate(null)} onCreated={created} onDelete={remove} />}
      </Show>
    </div>
  );
}

function SectionTitle(props: { children: JSX.Element }) {
  return <h2 class="text-[13px] leading-5 font-medium text-(--plane-text-tertiary)">{props.children}</h2>;
}

function MenuRow(props: { icon: PlaneIconName; label: string; shortcut?: string; onSelect(): void }) {
  return (
    <DropdownMenuItem class={MENU_ROW} onSelect={() => props.onSelect()}>
      <PlaneIcon name={props.icon} class="size-3.5" />
      <span class="flex-1">{props.label}</span>
      <Show when={props.shortcut}>
        <span class="text-xxs text-(--plane-text-placeholder) max-md:hidden">{props.shortcut}</span>
      </Show>
    </DropdownMenuItem>
  );
}

function ContextRow(props: { icon: PlaneIconName; label: string; destructive?: boolean; disabled?: boolean; onSelect(): void }) {
  return (
    <ContextMenuItem class={props.destructive ? "gap-2" : MENU_ROW} variant={props.destructive ? "destructive" : "default"} disabled={props.disabled} onSelect={() => props.onSelect()}>
      <PlaneIcon name={props.icon} class="size-3.5" />
      <span class="flex-1">{props.label}</span>
    </ContextMenuItem>
  );
}

function FileMenu(props: {
  files: LibraryFile[];
  move: JSX.Element;
  onUse(): void;
  onOpen(): void;
  onEdit(): void;
  onRename(): void;
  onDuplicate(): void;
  onCopy(): void;
  onDownload(): void;
  onStar(): void;
  onDelete(): void;
}) {
  const one = () => (props.files.length === 1 ? props.files[0]! : undefined);
  const signed = () => vaultSignature()?.id === one()?.id;
  return (
    <>
      <ContextRow icon="calendar" label={t("Use in post")} disabled={!!postProblem(props.files)} onSelect={props.onUse} />
      <Show when={one()?.store === "media"}>
        <ContextRow icon="open" label={t("Open")} onSelect={props.onOpen} />
      </Show>
      <Show when={one()}>
        <ContextRow icon={one()!.kind === "video" || one()!.kind === "audio" ? "project" : "open"} label={one()!.kind === "video" ? t("Edit in a project") : one()!.kind === "audio" ? t("Use in a new video") : t("Edit")} onSelect={props.onEdit} />
      </Show>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger class={cx(MENU_ROW, "[&>span:first-child]:flex [&>span:first-child]:items-center [&>span:first-child]:gap-2")}>
          <PlaneIcon name="folder-move" class="size-3.5" />
          {t("Move to")}
        </ContextMenuSubTrigger>
        <ContextMenuPortal>
          <ContextMenuSubContent class="max-h-80 w-52 overflow-y-auto">{props.move}</ContextMenuSubContent>
        </ContextMenuPortal>
      </ContextMenuSub>
      <ContextRow icon="star" label={props.files.some((file) => !file.starred) ? t("Add star") : t("Remove star")} onSelect={props.onStar} />
      <Show when={one()}>
        <ContextRow icon="edit" label={t("Rename")} onSelect={props.onRename} />
      </Show>
      <Show when={one() && one()!.store !== "media"}>
        <ContextRow icon="copy" label={t("Duplicate")} onSelect={props.onDuplicate} />
      </Show>
      <Show when={props.files.every((file) => file.store === "vault")}>
        <ContextRow icon="copy" label={t("Copy text")} onSelect={props.onCopy} />
      </Show>
      <Show when={one()?.store === "vault"}>
        <ContextRow icon="signature" label={signed() ? t("Stop using as signature") : t("Use as signature")} onSelect={() => setVaultSignature(signed() ? null : one()!.id)} />
      </Show>
      <Show when={props.files.some(isMedia)}>
        <ContextRow icon="download" label={t("Download")} onSelect={props.onDownload} />
      </Show>
      <ContextMenuSeparator />
      <ContextRow icon="trash" destructive label={t("Delete")} onSelect={props.onDelete} />
    </>
  );
}

function Picker<Id extends string>(props: { label: string; options: readonly { id: Id; label: string }[]; value: Id; class?: string; onPick(id: Id): void }) {
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenuTrigger as={PlaneButton} variant="ghost" size="lg" class={cx("gap-1 pr-1.5", props.class)} aria-label={props.label}>
        {t(props.options.find((option) => option.id === props.value)!.label)}
        <PlaneIcon name="chevron-down" class="size-3.5 text-(--plane-text-placeholder)" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="w-40">
          <For each={props.options}>
            {(option) => (
              <DropdownMenuItem tone="neutral" onSelect={() => props.onPick(option.id)}>
                <span class="flex-1">{t(option.label)}</span>
                <Show when={props.value === option.id}>
                  <PlaneIcon name="check" class="size-3.5" />
                </Show>
              </DropdownMenuItem>
            )}
          </For>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

function LayoutButton(props: { label: string; layout: Layout; pressed: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      class="grid h-full w-7 place-items-center rounded-sm outline-none focus-ring"
      classList={{
        "bg-(--plane-layer-transparent-active) text-(--plane-text-primary)": props.pressed,
        "text-(--plane-text-secondary) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary)": !props.pressed,
      }}
      onClick={() => props.onClick()}
    >
      <PlaneIcon name={props.layout} class="size-3.5" />
    </button>
  );
}

function FolderTile(props: { folder: LibraryFolder; onOpen(): void; onMenu(event: MouseEvent): void; onUpload(files: File[]): void }) {
  const drop = createFileDrop({ onFiles: (ids) => moveFiles(ids, props.folder.id), onUpload: (files) => props.onUpload(files), read: droppedFiles });
  const renaming = () => renamingFolder()?.id === props.folder.id && renamingFolder()?.on === "page";
  const face = () =>
    cx(
      "flex h-14 w-full min-w-0 items-center gap-3 rounded-lg bg-(--plane-layer-3) pr-10 pl-3.5 text-left text-[13px] font-medium text-(--plane-text-primary) outline-none transition-colors",
      drop.over() ? "bg-primary/15 inset-ring-2 inset-ring-primary" : "hover:bg-(--plane-layer-3-hover)",
    );
  return (
    <div class="group relative min-w-0" onClick={(event) => event.stopPropagation()} onContextMenu={(event) => props.onMenu(event)} {...drop.handlers}>
      <Show
        when={!renaming()}
        fallback={
          <div class={cx(face(), "pr-3.5 inset-ring-2 inset-ring-primary")}>
            <PlaneIcon name="folder" class="size-5 text-(--plane-text-secondary)" />
            <FolderNameInput folder={props.folder} class="text-[13px]" />
          </div>
        }
      >
        <button type="button" class={cx(face(), "focus-ring")} onClick={() => props.onOpen()}>
          <PlaneIcon name="folder" class="size-5 text-(--plane-text-secondary)" />
          <span class="min-w-0 truncate" title={props.folder.name}>
            {props.folder.name}
          </span>
          <Show when={props.folder.starred}>
            <PlaneIcon name="star" class="-ml-1 size-3 fill-current text-(--plane-text-placeholder)" />
          </Show>
        </button>
        <MoreButton
          label={t("{name} options", { name: props.folder.name })}
          class={cx("absolute top-4 right-2.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100", TOUCH_SHOWN)}
          onOpen={(event) => props.onMenu(event)}
        />
      </Show>
    </div>
  );
}

function FileTable(props: {
  files: LibraryFile[];
  withFolder: boolean;
  selected: ReadonlySet<string>;
  activeId?: string;
  onAll(on: boolean): void;
  onCheck(file: LibraryFile, event: MouseEvent): void;
  onActivate(file: LibraryFile, event: MouseEvent): void;
  onOpen(file: LibraryFile): void;
  onMenu(file: LibraryFile, event: MouseEvent): void;
  onDragStart(file: LibraryFile, event: DragEvent): void;
}) {
  const columns = () => cx("grid items-center gap-3 px-2", props.withFolder ? "grid-cols-[16px_minmax(0,1fr)_9rem_8rem_5.5rem_24px]" : "grid-cols-[16px_minmax(0,1fr)_8rem_5.5rem_24px]");
  const all = () => props.files.every((file) => props.selected.has(file.id));
  return (
    <div class="-mx-2 flex flex-col">
      <div class={cx(columns(), "h-8 border-b border-(--plane-border-subtle) text-xs text-(--plane-text-tertiary)")}>
        <CheckMark label={t("Select all")} checked={all()} onClick={() => props.onAll(!all())} />
        <span>{t("Name")}</span>
        <Show when={props.withFolder}>
          <span>{t("Folder")}</span>
        </Show>
        <span>{t("Size")}</span>
        <span>{t("Added")}</span>
        <span />
      </div>
      <For each={props.files}>
        {(file, index) => {
          const selected = () => props.selected.has(file.id);
          return (
            <div
              role="button"
              tabindex={0}
              aria-label={file.name}
              aria-pressed={selected() || props.activeId === file.id}
              data-slot="card-button"
              data-marquee-index={index()}
              draggable
              class={cx(
                columns(),
                "group h-12 cursor-default rounded-md outline-none focus-ring",
                selected() ? "bg-primary/12" : props.activeId === file.id ? "bg-(--plane-layer-transparent-active)" : "hover:bg-(--plane-layer-transparent-hover)",
              )}
              onDragStart={(event) => props.onDragStart(file, event)}
              onContextMenu={(event) => props.onMenu(file, event)}
              onClick={(event) => props.onActivate(file, event)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.target !== event.currentTarget) return;
                event.preventDefault();
                props.onOpen(file);
              }}
            >
              <IconOrCheck name={file.name} checked={selected()} selecting={props.selected.size > 0} onCheck={(event) => props.onCheck(file, event)} />
              <span class="flex min-w-0 items-center gap-3">
                <span class="relative grid h-8 w-11 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-(--plane-layer-3)">
                  <FilePicture file={file} small />
                </span>
                <span class="min-w-0 truncate text-[13px] text-(--plane-text-primary)">{file.name}</span>
                <Show when={file.starred}>
                  <PlaneIcon name="star" class="size-3 fill-current text-(--plane-text-placeholder)" />
                </Show>
              </span>
              <Show when={props.withFolder}>
                <span class="truncate text-xs text-(--plane-text-tertiary)">{libraryFolder(file.folder ?? undefined)?.name ?? t("My files")}</span>
              </Show>
              <span class="truncate text-xs text-(--plane-text-tertiary) tabular-nums">{sizeOf(file)}</span>
              <span class="truncate text-xs text-(--plane-text-tertiary)">{addedOn(file.createdAt)}</span>
              <MoreButton label={t("{name} options", { name: file.name })} class={cx("opacity-0 group-hover:opacity-100 focus-visible:opacity-100", TOUCH_SHOWN)} onOpen={(event) => props.onMenu(file, event)} />
            </div>
          );
        }}
      </For>
    </div>
  );
}

function Empty(props: { folder?: string; onUpload(): void }) {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-4 pb-10 text-center">
      <div class="flex flex-col gap-1">
        <h2 class="text-sm font-medium text-(--plane-text-primary)">{props.folder ? t("{name} is empty", { name: props.folder }) : t("Drop your files here")}</h2>
        <p class="text-[13px] text-balance text-(--plane-text-tertiary)">
          {props.folder ? t("Drop files here, or drag some in from the rest of your library.") : t("Videos, pictures, music and captions you use again and again.")}
        </p>
      </div>
      <PlaneButton variant="primary" size="xl" class="px-3.5" onClick={() => props.onUpload()}>
        {t("Upload files")}
      </PlaneButton>
    </div>
  );
}

function Skeleton() {
  return (
    <div class="grid grid-cols-[repeat(auto-fill,minmax(11.25rem,1fr))] gap-3 px-6 pt-10">
      <For each={Array.from({ length: 10 })}>{() => <span class="aspect-[4/3] animate-pulse rounded-lg bg-(--plane-layer-3)" />}</For>
    </div>
  );
}
