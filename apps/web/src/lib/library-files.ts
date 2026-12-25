/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Media, captions and post templates as one list of files, for the Library page.

import {
  expiredTrash,
  folderRowName,
  forgetTrash,
  loadLibraryFolders,
  placeOf,
  putInTrash,
  setStarred,
  takeFromTrash,
  trashRows,
  isFolderRow,
  type FileStore,
  type TrashRow,
} from "@/lib/library-folders";
import { deleteMedia, mediaItems, trashedMedia, type MediaItem } from "@/lib/media-library";
import { deleteTemplates, postTemplates, readPostTemplate, restoreTemplate, toggleTemplatePin, type PostTemplate } from "@/lib/post-templates";
import { deleteVaultItems, restoreVaultItem, toggleVaultPin, vaultItems, type VaultItem, type VaultKind } from "@/lib/vault";

type Common = { id: string; name: string; createdAt: string; uses: number; folder: string | null; starred: boolean };

export type MediaLibraryFile = Common & { store: "media"; kind: MediaItem["kind"]; media: MediaItem };
export type TextLibraryFile = Common & { store: "vault"; kind: VaultKind; text: VaultItem };
export type TemplateLibraryFile = Common & { store: "template"; kind: "template"; template: PostTemplate };
export type LibraryFile = MediaLibraryFile | TextLibraryFile | TemplateLibraryFile;

/** The same file while nothing about it changed, so a list only draws again what did. */
const made = new WeakMap<object, LibraryFile>();

function kept<T extends LibraryFile>(source: object, next: T): T {
  const before = made.get(source);
  if (before && before.folder === next.folder && before.starred === next.starred) return before as T;
  made.set(source, next);
  return next;
}

const common = (row: { id: string; createdAt: string; uses: number }, name: string, folder: string | null, starred: boolean): Common => ({
  id: row.id,
  name,
  createdAt: row.createdAt,
  uses: row.uses,
  folder,
  starred,
});

const mediaFileOf = (media: MediaItem, folder: string | null, starred: boolean) =>
  kept<MediaLibraryFile>(media, { ...common(media, media.name.replace(/\.[^.]+$/, "") || media.name, folder, starred), store: "media", kind: media.kind, media });
const textFileOf = (text: VaultItem, folder: string | null) => kept<TextLibraryFile>(text, { ...common(text, text.title, folder, text.pinned), store: "vault", kind: text.kind, text });
const templateFileOf = (template: PostTemplate, folder: string | null) =>
  kept<TemplateLibraryFile>(template, { ...common(template, template.name, folder, template.pinned), store: "template", kind: "template", template });

export function libraryFiles(): LibraryFile[] {
  return [
    ...mediaItems().map((item) => {
      const { folder, starred } = placeOf(item.id, "media");
      return mediaFileOf(item, folder, starred);
    }),
    ...vaultItems().map((item) => textFileOf(item, placeOf(item.id, "vault").folder)),
    ...postTemplates().map((item) => templateFileOf(item, placeOf(item.id, "template").folder)),
  ];
}

/** A caption's and template's star is its pin, which also puts it first in New post. */
export function starFile(file: LibraryFile, starred: boolean) {
  if (file.starred === starred) return;
  if (file.store === "media") setStarred([file.id], starred);
  else if (file.store === "vault") toggleVaultPin(file.id);
  else toggleTemplatePin(file.id);
}

function rowOf(file: LibraryFile): Omit<TrashRow, "at"> {
  const place = { id: file.id, kind: file.store, folder: file.folder, ...(file.store === "media" && file.starred ? { starred: true as const } : {}) };
  if (file.store === "vault") return { ...place, item: file.text };
  if (file.store === "template") return { ...place, item: file.template };
  if (!file.media.cloud || !file.media.cloudPoster) return place;
  return { ...place, item: { ...file.media, poster: undefined } };
}

/** With `folderId`, the folder goes too, and comes back with them. False when nothing could be deleted. */
export function trashFiles(files: readonly LibraryFile[], folderId?: string): boolean {
  if (!putInTrash(files.map(rowOf), folderId)) return false;
  const of = (store: FileStore) => new Set(files.flatMap((file) => (file.store === store ? file.id : [])));
  const [texts, templates] = [of("vault"), of("template")];
  if (texts.size) deleteVaultItems(texts);
  if (templates.size) deleteTemplates(templates);
  return true;
}

export type TrashedFile = { id: string; row: TrashRow; file: LibraryFile | null; name: string; at: string };

/** What came back another way, such as edited in another browser as it was deleted here, isn't in the Trash. */
function fileOfRow(row: TrashRow): LibraryFile | null {
  if (row.kind === "media") {
    const media = trashedMedia(row.id);
    return media ? mediaFileOf(media, null, false) : null;
  }
  if (row.kind === "vault") return vaultItems().some((item) => item.id === row.id) || !isText(row.item) ? null : textFileOf(row.item, null);
  if (row.kind !== "template" || postTemplates().some((item) => item.id === row.id)) return null;
  const template = readPostTemplate(row.item);
  return template && templateFileOf(template, null);
}

const isText = (item: unknown): item is VaultItem => !!item && typeof (item as VaultItem).body === "string" && typeof (item as VaultItem).title === "string";

/** What a deleted folder held stays inside it. Newest first. */
export function trashedFiles(): TrashedFile[] {
  const rows = trashRows();
  const folders = new Set(rows.flatMap((row) => (row.kind === "folder" ? row.id : [])));
  return rows
    .filter((row) => !row.with || !folders.has(row.with))
    .flatMap((row): TrashedFile[] => {
      if (row.kind === "folder") return isFolderRow(row.item) ? [{ id: row.id, row, file: null, name: folderRowName(row.item), at: row.at }] : [];
      const file = fileOfRow(row);
      return file ? [{ id: row.id, row, file, name: file.name, at: row.at }] : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name));
}

function withContents(ids: ReadonlySet<string>): TrashRow[] {
  const rows = trashRows();
  const folders = new Set(rows.flatMap((row) => (row.kind === "folder" && ids.has(row.id) ? row.id : [])));
  return rows.filter((row) => ids.has(row.id) || (row.with !== undefined && folders.has(row.with)));
}

/** False when any couldn't be: it stays in the Trash. */
export function restoreFiles(ids: ReadonlySet<string>): boolean {
  const rows = withContents(ids);
  const back = rows.filter((row) => {
    if (row.kind === "vault") return restoreVaultItem(row.item);
    if (row.kind === "template") return restoreTemplate(row.item);
    return true;
  });
  return takeFromTrash(new Set(back.map((row) => row.id))) && back.length === rows.length;
}

export async function deleteForever(ids: ReadonlySet<string>) {
  const rows = withContents(ids);
  const media = rows.flatMap((row) => (row.kind === "media" ? row.id : []));
  if (media.length) await deleteMedia(media);
  forgetTrash(new Set(rows.map((row) => row.id)));
}

/** Once the account's copy is in: another browser may have taken one out again. */
export async function deleteExpired() {
  loadLibraryFolders();
  const expired = expiredTrash();
  if (expired.length) await deleteForever(new Set(expired.map((row) => row.id)));
}
