/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// What the Library page and its sidebar both do to files and folders.

import { createSignal } from "solid-js";
import { toast } from "somoto";

import { copyDraft } from "@/components/dashboard/library-editors";
import { pickFiles } from "@/engine/asset-actions";
import { pickFromDrive } from "@/lib/google-drive";
import { t } from "@/lib/i18n";
import { libraryFiles, restoreFiles, trashFiles, type LibraryFile } from "@/lib/library-files";
import { createLibraryFolder, libraryFolder, moveToFolder, type LibraryFolder } from "@/lib/library-folders";
import { LIBRARY_FILES, addToLibrary, libraryTooLarge, markMediaUsed, mediaFile, renameMedia, type AddResult, type MediaItem } from "@/lib/media-library";
import { updateTemplate } from "@/lib/post-templates";
import { updateVaultItem } from "@/lib/vault";

export const FILES_DRAG_TYPE = "application/x-planvideo-files";

export const acceptedFiles = () => t("MP4 or MOV up to 500 MB. JPG or PNG up to 8 MB. MP3, WAV or M4A up to 100 MB.");

/** The folder whose name is being typed, on the page or in the sidebar. */
export const [renamingFolder, setRenamingFolder] = createSignal<{ id: string; on: "page" | "sidebar" } | null>(null);

const [uploadProgress, setUploadProgress] = createSignal<{ done: number; total: number } | null>(null);
export { uploadProgress };

function report({ added, existing, problems }: AddResult, folder: string | null) {
  const name = libraryFolder(folder ?? undefined)?.name;
  if (added.length) {
    toast.success(
      name
        ? t("{count, plural, =1 {Added to {name}} other {Added # files to {name}}}", { count: added.length, name })
        : t("{count, plural, =1 {Added to your library} other {Added # files}}", { count: added.length }),
      { description: existing.length ? t("{count, plural, =1 {One was in it already.} other {# were in it already.}}", { count: existing.length }) : added.length === 1 ? added[0]!.name : undefined },
    );
  } else if (existing.length) {
    toast(t("{count, plural, =1 {Already in your library} other {All # are in your library already}}", { count: existing.length }), {
      description: existing.length === 1 ? existing[0]!.name : undefined,
    });
  }
  if (problems.length) {
    toast.error(t("{count, plural, =1 {Couldn't add a file} other {Couldn't add # files}}", { count: problems.length }), {
      description: problems.length === 1 ? t(problems[0]) : acceptedFiles(),
    });
  }
}

export async function uploadFiles(files: File[], folder: string | null): Promise<AddResult | undefined> {
  if (!files.length) return;
  setUploadProgress((current) => ({ done: current?.done ?? 0, total: (current?.total ?? 0) + files.length }));
  const result = await addToLibrary(files, () => setUploadProgress((current) => current && { ...current, done: current.done + 1 }), folder);
  setUploadProgress((current) => (current && current.done >= current.total ? null : current));
  report(result, folder);
  return result;
}

export const pickUpload = async (folder: string | null) => uploadFiles(await pickFiles({ accept: LIBRARY_FILES }), folder);
export const pickDriveUpload = async (folder: string | null) => uploadFiles(await pickFromDrive({ accept: LIBRARY_FILES, tooLarge: libraryTooLarge }), folder);

const notSaved = () => void toast.error(t("That couldn't be saved"), { description: t("This browser's storage is full or blocked.") });

export function moveFiles(ids: readonly string[], folder: string | null) {
  const moving = libraryFiles().filter((file) => ids.includes(file.id) && file.folder !== folder);
  if (!moving.length) return;
  if (!moveToFolder(moving.map((file) => file.id), folder)) return notSaved();
  const name = libraryFolder(folder ?? undefined)?.name ?? t("My files");
  toast(t("{count, plural, one {Moved to {name}} other {Moved # files to {name}}}", { count: moving.length, name }), {
    action: {
      label: t("Undo"),
      onClick: () => {
        const before = new Map<string | null, string[]>();
        for (const file of moving) before.set(file.folder, [...(before.get(file.folder) ?? []), file.id]);
        for (const [place, files] of before) moveToFolder(files, place);
      },
    },
  });
}

/** Opens its name for typing. */
export function startNewFolder(on: "page" | "sidebar", ids: readonly string[] = []): LibraryFolder | undefined {
  const folder = createLibraryFolder();
  if (!folder) return void notSaved();
  if (ids.length) moveToFolder(ids, folder.id);
  setRenamingFolder({ id: folder.id, on });
  return folder;
}

const undo = (ids: readonly string[]) => ({
  label: t("Undo"),
  onClick: () => {
    if (!restoreFiles(new Set(ids))) toast.error(t("Couldn't bring everything back"), { description: t("What's missing is still in the Trash.") });
  },
});

export function deleteFiles(files: readonly LibraryFile[]) {
  if (!files.length) return;
  if (!trashFiles(files)) return notSaved();
  toast(files.length === 1 ? t("Moved {name} to the Trash", { name: files[0]!.name }) : t("{count, plural, one {Moved # file to the Trash} other {Moved # files to the Trash}}", { count: files.length }), {
    description: files.some((file) => file.store === "media" && file.uses > 0) ? t("Posts that carry them keep their own copy.") : undefined,
    action: undo(files.map((file) => file.id)),
  });
}

export function deleteFolder(folder: LibraryFolder) {
  const inside = libraryFiles().filter((file) => file.folder === folder.id);
  if (!trashFiles(inside, folder.id)) return notSaved();
  toast(t("Moved {name} to the Trash", { name: folder.name }), {
    description: inside.length ? t("{count, plural, one {The file in it went along.} other {The # files in it went along.}}", { count: inside.length }) : undefined,
    action: undo([folder.id]),
  });
}

/** Returns what is wrong, or nothing. */
export function renameFile(file: LibraryFile, name: string): string | undefined {
  if (file.store === "media") return renameMedia(file.id, name);
  if (!name.trim()) return t("Give it a name.");
  if (file.store === "vault") return updateVaultItem(file.id, { kind: file.text.kind, title: name, body: file.text.body });
  return updateTemplate(file.id, { ...copyDraft(file.template), name });
}

/** Opens it in a new project. Returns the project's key, or nothing if it couldn't. */
export async function editInProject(item: MediaItem): Promise<string | undefined> {
  try {
    const file = await mediaFile(item);
    if (!file) return void toast.error(t("Could not open {name}", { name: item.name }));
    const [{ createPostProject, createSongProject }, { projectKey }] = await Promise.all([import("@/projects/post"), import("@/projects")]);
    const name = item.name.replace(/\.[^.]+$/, "");
    const project = item.kind === "audio" ? await createSongProject(file, name) : await createPostProject([file], { layoutId: "fullscreen", captions: null, name });
    if (!project) return;
    markMediaUsed([item.id]);
    return projectKey(project);
  } catch (error) {
    toast.error(t("Could not open it in the editor"), { description: (error as Error).message });
  }
}

export function readDraggedFiles(event: DragEvent): string[] {
  try {
    const ids: unknown = JSON.parse(event.dataTransfer?.getData(FILES_DRAG_TYPE) || "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** For what files can be dropped on: the Library's own, and with `onUpload` the computer's too. */
export function createFileDrop(options: { onFiles(ids: string[]): void; onUpload?(files: File[]): void; read(event: DragEvent): File[] }) {
  const [over, setOver] = createSignal(false);
  const takes = (event: DragEvent) => {
    const types = event.dataTransfer?.types;
    return !!types && (types.includes(FILES_DRAG_TYPE) || (!!options.onUpload && types.includes("Files")));
  };
  return {
    over,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!takes(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = event.dataTransfer.types.includes(FILES_DRAG_TYPE) ? "move" : "copy";
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!takes(event)) return;
        event.preventDefault();
        const ids = readDraggedFiles(event);
        if (ids.length) options.onFiles(ids);
        else options.onUpload?.(options.read(event));
      },
    },
  };
}
