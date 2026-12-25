/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Show, createEffect } from "solid-js";

import { createFileDrop, deleteFiles, deleteFolder, moveFiles, renamingFolder, setRenamingFolder, startNewFolder, uploadFiles } from "@/components/dashboard/library-actions";
import { FolderNameInput } from "@/components/dashboard/library-folder-name";
import { PlaneIcon, type PlaneIconName } from "@/components/dashboard/plane-icons";
import { DashboardSidebarSection, dashboardNavItemClass, navIconClass } from "@/components/dashboard/sidebar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { droppedFiles } from "@/engine/asset-actions";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { libraryFiles } from "@/lib/library-files";
import { libraryFolder, libraryFolders, starLibraryFolder, type LibraryFolder } from "@/lib/library-folders";
import { mediaLoaded } from "@/lib/media-library";

export function LibrarySidebar() {
  const [params, setParams] = useSearchParams();
  const open = () => (typeof params.folder === "string" ? params.folder : undefined);
  const show = (folder: string | undefined, options?: { replace: boolean }) => setParams({ dashboard: "media", folder, type: undefined }, options);

  // The open folder was deleted, here or in another browser.
  createEffect(() => {
    const id = open();
    if (id && id !== "starred" && id !== "trash" && mediaLoaded() && !libraryFolder(id)) show(undefined, { replace: true });
  });

  const atTop = createFileDrop({ onFiles: (ids) => moveFiles(ids, null), onUpload: (files) => void uploadFiles(files, null), read: droppedFiles });
  const inTrash = createFileDrop({ onFiles: (ids) => deleteFiles(libraryFiles().filter((file) => ids.includes(file.id))), read: droppedFiles });

  return (
    <>
      <DashboardSidebarSection>
        <Row icon="library" label={t("My files")} active={!open()} over={atTop.over()} handlers={atTop.handlers} onClick={() => show(undefined)} />
        <Row icon="star" label={t("Starred")} active={open() === "starred"} onClick={() => show("starred")} />
        <Row icon="trash" label={t("Trash")} active={open() === "trash"} over={inTrash.over()} handlers={inTrash.handlers} onClick={() => show("trash")} />
      </DashboardSidebarSection>
      <DashboardSidebarSection
        title={t("Folders")}
        action={
          <Tooltip>
            <TooltipTrigger
              as="button"
              type="button"
              aria-label={t("New folder")}
              class="grid size-6 place-items-center rounded-md text-(--plane-text-placeholder) outline-none press hover:bg-accent hover:text-(--plane-text-primary) focus-ring"
              onClick={() => startNewFolder("sidebar")}
            >
              <PlaneIcon name="plus" class="size-3.5" />
            </TooltipTrigger>
            <TooltipContent>{t("New folder")}</TooltipContent>
          </Tooltip>
        }
      >
        <For each={libraryFolders()}>{(folder) => <FolderRow folder={folder} active={open() === folder.id} onOpen={() => show(folder.id)} />}</For>
      </DashboardSidebarSection>
    </>
  );
}

type Drop = ReturnType<typeof createFileDrop>;

const DROPPING = "inset-ring inset-ring-(--plane-accent-primary)";

function Row(props: { icon: PlaneIconName; label: string; active: boolean; over?: boolean; handlers?: Drop["handlers"]; onClick(): void }) {
  const lit = () => props.active || !!props.over;
  return (
    <button type="button" aria-current={props.active ? "page" : undefined} class={cx(dashboardNavItemClass(lit()), props.over && DROPPING)} onClick={() => props.onClick()} {...props.handlers}>
      <span class="flex min-w-0 items-center gap-2 py-px">
        <PlaneIcon name={props.icon} class={cx("size-4 transition-colors", navIconClass(lit()))} />
        <span class="min-w-0 truncate text-sm leading-5 font-medium">{props.label}</span>
      </span>
    </button>
  );
}

function FolderRow(props: { folder: LibraryFolder; active: boolean; onOpen(): void }) {
  const drop = createFileDrop({ onFiles: (ids) => moveFiles(ids, props.folder.id), onUpload: (files) => void uploadFiles(files, props.folder.id), read: droppedFiles });
  const renaming = () => renamingFolder()?.id === props.folder.id && renamingFolder()?.on === "sidebar";
  const rename = () => setRenamingFolder({ id: props.folder.id, on: "sidebar" });
  return (
    <div class="group/folder relative" {...drop.handlers}>
      <Show
        when={!renaming()}
        fallback={
          <div class={cx(dashboardNavItemClass(true), DROPPING)}>
            <span class="flex min-w-0 flex-1 items-center gap-2 py-px">
              <PlaneIcon name="folder" class={cx("size-4", navIconClass(true))} />
              <FolderNameInput folder={props.folder} class="text-sm leading-5" />
            </span>
          </div>
        }
      >
        <button
          type="button"
          aria-current={props.active ? "page" : undefined}
          class={cx(dashboardNavItemClass(props.active || drop.over()), "pr-7", drop.over() && DROPPING)}
          onClick={() => props.onOpen()}
          onDblClick={rename}
        >
          <span class="flex min-w-0 items-center gap-2 py-px">
            <PlaneIcon name="folder" class={cx("size-4 transition-colors", navIconClass(props.active || drop.over()))} />
            <span class="min-w-0 truncate text-sm leading-5 font-medium">{props.folder.name}</span>
          </span>
        </button>
        <DropdownMenu placement="bottom-end">
          <DropdownMenuTrigger
            as="button"
            type="button"
            aria-label={t("{name} options", { name: props.folder.name })}
            class="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded-md text-(--plane-text-tertiary) opacity-0 outline-none hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-visible:opacity-100 focus-ring group-hover/folder:opacity-100 data-expanded:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <PlaneIcon name="more" class="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="w-40 gap-0.5">
              <DropdownMenuItem tone="neutral" class="gap-2" onSelect={rename}>
                <PlaneIcon name="edit" class="size-3.5" />
                <span class="flex-1">{t("Rename")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => starLibraryFolder(props.folder.id, !props.folder.starred)}>
                <PlaneIcon name="star" class="size-3.5" />
                <span class="flex-1">{props.folder.starred ? t("Remove star") : t("Add star")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem tone="neutral" class="gap-2" onSelect={() => deleteFolder(props.folder)}>
                <PlaneIcon name="trash" class="size-3.5" />
                <span class="flex-1">{t("Delete folder")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      </Show>
    </div>
  );
}
