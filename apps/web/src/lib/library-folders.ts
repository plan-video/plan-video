/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The Library's folders, stars and Trash. What's in them stays in its own store (media-library, vault, post-templates),
// so an app that knows nothing of folders still reads those as they are.

import { createSignal } from "solid-js";

import { queueAccountSync } from "@/lib/account-sync-bus";
import { TRASH_RETENTION_MS } from "@/lib/db";
import { msg, t } from "@/lib/i18n";
import { onWorkspaceChange, storageKeyFor, workspaceKey, workspaceOwner } from "@/lib/workspaces";

export type FileStore = "media" | "vault" | "template";

/** `name` is empty for one every workspace has that wasn't renamed. `gone` marks one of those deleted for good. */
export type FolderRow = { id: string; name: string; createdAt: string; starred?: true; gone?: true };

/** Where a file is, once it was moved or starred. A null folder is the top. */
export type PlaceRow = { id: string; folder?: string | null; starred?: true };

export type TrashRow = {
  id: string;
  kind: FileStore | "folder";
  at: string;
  folder?: string | null;
  starred?: true;
  /** The folder it was deleted along with. */
  with?: string;
  /** The caption, template or folder itself; media's once it's on the account, without its picture. */
  item?: unknown;
};

export type LibraryRows = { folders: FolderRow[]; places: PlaceRow[]; trash: TrashRow[] };

export type LibraryFolder = { id: string; name: string; starred: boolean };

export const CAPTIONS_FOLDER = "starter-captions";
export const TEMPLATES_FOLDER = "starter-templates";
/** Files attached to posts are kept here. It only shows once there are any. */
export const POSTS_FOLDER = "starter-posts";

/** Told apart by id, so two browsers never make their own, and in each person's language until renamed. */
const STARTERS: readonly { id: string; name: string }[] = [
  { id: "starter-intros", name: msg("Intros and outros") },
  { id: "starter-logos", name: msg("Logos") },
  { id: "starter-music", name: msg("Music") },
  { id: CAPTIONS_FOLDER, name: msg({ message: "Captions", context: "posts' text, not video subtitles" }) },
  { id: TEMPLATES_FOLDER, name: msg("Templates") },
  { id: POSTS_FOLDER, name: msg("From posts") },
];

const HOME: Partial<Record<FileStore, string>> = { vault: CAPTIONS_FOLDER, template: TEMPLATES_FOLDER };

const MAX_NAME = 40;
const KEY = "plan.video.library";
const EMPTY: LibraryRows = { folders: [], places: [], trash: [] };

const [rows, setRows] = createSignal<LibraryRows>(EMPTY);
let loadedKey: string | undefined;

const isRow = (value: unknown): value is { id: string } => !!value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string";

export function isFolderRow(value: unknown): value is FolderRow {
  return isRow(value) && typeof (value as FolderRow).name === "string";
}

export function isPlaceRow(value: unknown): value is PlaceRow {
  if (!isRow(value)) return false;
  const folder = (value as PlaceRow).folder;
  return folder === undefined || folder === null || typeof folder === "string";
}

export function isTrashRow(value: unknown): value is TrashRow {
  return isRow(value) && ["media", "vault", "template", "folder"].includes((value as TrashRow).kind) && !Number.isNaN(Date.parse((value as TrashRow).at));
}

function readRows(key: string): LibraryRows {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Record<keyof LibraryRows, unknown>> | null;
    const list = <T>(value: unknown, holds: (row: unknown) => row is T) => (Array.isArray(value) ? value.filter(holds) : []);
    return { folders: list(parsed?.folders, isFolderRow), places: list(parsed?.places, isPlaceRow), trash: list(parsed?.trash, isTrashRow) };
  } catch {
    return EMPTY;
  }
}

export const readLibraryRows = (userId: string, workspaceId: string) => readRows(storageKeyFor(KEY, userId, workspaceId));

export function writeLibraryRows(userId: string, workspaceId: string, next: LibraryRows) {
  try {
    localStorage.setItem(storageKeyFor(KEY, userId, workspaceId), JSON.stringify(next));
  } catch {
    // Storage full or blocked: this browser keeps the previous copy.
  }
}

/** Does nothing when the open workspace's are already loaded. */
export function loadLibraryFolders() {
  const owner = workspaceOwner();
  const key = owner ? workspaceKey(KEY, owner) : undefined;
  if (key === loadedKey) return;
  loadedKey = key;
  setRows(key ? readRows(key) : EMPTY);
}

export function reloadLibraryFolders() {
  loadedKey = undefined;
  loadLibraryFolders();
}

onWorkspaceChange(loadLibraryFolders);

/** False when it couldn't be saved, and nothing changed. */
function write(change: (current: LibraryRows) => LibraryRows): boolean {
  loadLibraryFolders();
  if (!loadedKey) return false;
  const next = change(rows());
  try {
    localStorage.setItem(loadedKey, JSON.stringify(next));
  } catch {
    return false;
  }
  setRows(next);
  queueAccountSync();
  return true;
}

let known: { rows: LibraryRows; folders: Map<string, FolderRow>; places: Map<string, PlaceRow>; trashed: Set<string> } | undefined;

/** Every tile asks where it is, so the lookups are made once per change. */
function lookups() {
  const current = rows();
  if (known?.rows === current) return known;
  const saved = new Map(current.folders.map((row) => [row.id, row]));
  const folders = new Map<string, FolderRow>();
  for (const starter of STARTERS) {
    if (starter.id === POSTS_FOLDER && !saved.has(starter.id) && !current.places.some((row) => row.folder === starter.id)) continue;
    folders.set(starter.id, { id: starter.id, name: "", createdAt: "" });
  }
  for (const row of saved.values()) {
    if (row.gone) folders.delete(row.id);
    else folders.set(row.id, row);
  }
  known = {
    rows: current,
    folders,
    places: new Map(current.places.map((row) => [row.id, row])),
    trashed: new Set(current.trash.flatMap((row) => (row.kind === "media" ? row.id : []))),
  };
  return known;
}

/** One every workspace has carries no name of its own until renamed. */
export const folderRowName = (row: FolderRow) => row.name || t(STARTERS.find((starter) => starter.id === row.id)?.name ?? msg("Folder"));

export function libraryFolders(): LibraryFolder[] {
  return [...lookups().folders.values()]
    .map((row) => ({ id: row.id, name: folderRowName(row), starred: !!row.starred }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
}

export function libraryFolder(id: string | undefined): LibraryFolder | undefined {
  const row = id === undefined ? undefined : lookups().folders.get(id);
  return row && { id: row.id, name: folderRowName(row), starred: !!row.starred };
}

/** Null at the top, as for a file whose folder is gone. */
export function placeOf(id: string, store: FileStore): { folder: string | null; starred: boolean } {
  const { folders, places } = lookups();
  const row = places.get(id);
  const folder = row?.folder === undefined ? HOME[store] : row.folder;
  return { folder: folder && folders.has(folder) ? folder : null, starred: !!row?.starred };
}

/** Media only: a deleted caption or template has left its own list. */
export const isTrashed = (id: string) => lookups().trashed.has(id);

function withPlaces(current: PlaceRow[], changes: ReadonlyMap<string, Omit<PlaceRow, "id"> | null>): PlaceRow[] {
  const next = new Map(current.map((row) => [row.id, row]));
  for (const [id, change] of changes) {
    if (!change) {
      next.delete(id);
      continue;
    }
    const { folder, starred } = { ...next.get(id), ...change };
    if (folder === undefined && !starred) next.delete(id);
    else next.set(id, { id, ...(folder === undefined ? {} : { folder }), ...(starred ? { starred } : {}) });
  }
  return [...next.values()];
}

export function moveToFolder(ids: readonly string[], folder: string | null) {
  return write((current) => ({ ...current, places: withPlaces(current.places, new Map(ids.map((id) => [id, { folder }]))) }));
}

export function setStarred(ids: readonly string[], starred: boolean) {
  return write((current) => ({ ...current, places: withPlaces(current.places, new Map(ids.map((id) => [id, { starred: starred || undefined }]))) }));
}

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);

export function createLibraryFolder(): LibraryFolder | undefined {
  const taken = new Set(libraryFolders().map((folder) => folder.name.toLowerCase()));
  const base = t("New folder");
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  const row: FolderRow = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
  return write((current) => ({ ...current, folders: [...current.folders, row] })) ? { id: row.id, name, starred: false } : undefined;
}

function changeFolder(id: string, change: Partial<Pick<FolderRow, "name" | "starred" | "gone">>) {
  const row = lookups().folders.get(id);
  if (!row) return false;
  const { starred, gone, ...rest } = { ...row, ...change };
  const next: FolderRow = { ...rest, ...(starred ? { starred } : {}), ...(gone ? { gone } : {}) };
  return write((current) => ({ ...current, folders: [...current.folders.filter((folder) => folder.id !== id), next] }));
}

/** An empty name keeps the old one. */
export function renameLibraryFolder(id: string, name: string) {
  const clean = cleanName(name);
  if (clean && clean !== libraryFolder(id)?.name) changeFolder(id, { name: clean });
}

export const starLibraryFolder = (id: string, starred: boolean) => changeFolder(id, { starred: starred || undefined });

export const trashRows = () => rows().trash;

/** The rows must reach storage before anything leaves its own list: false means nothing was deleted. */
export function putInTrash(deleted: readonly Omit<TrashRow, "at">[], folderId?: string): boolean {
  const at = new Date().toISOString();
  const ids = new Set(deleted.map((row) => row.id));
  const folder = folderId === undefined ? undefined : lookups().folders.get(folderId);
  return write((current) => ({
    folders: folder
      ? [...current.folders.filter((row) => row.id !== folder.id), ...(STARTERS.some((starter) => starter.id === folder.id) ? [{ id: folder.id, name: "", createdAt: "", gone: true as const }] : [])]
      : current.folders,
    places: current.places.filter((row) => !ids.has(row.id)),
    trash: [
      ...current.trash.filter((row) => !ids.has(row.id) && row.id !== folder?.id),
      ...deleted.map((row) => ({ ...row, at, ...(folder ? { with: folder.id } : {}) })),
      ...(folder ? [{ id: folder.id, kind: "folder" as const, at, item: folder }] : []),
    ],
  }));
}

/** Back where they were, folders included. */
export function takeFromTrash(ids: ReadonlySet<string>): boolean {
  return write((current) => {
    const back = current.trash.filter((row) => ids.has(row.id));
    const folders = back.flatMap((row) => (row.kind === "folder" && isFolderRow(row.item) ? [row.item] : []));
    const returned = new Set(folders.map((row) => row.id));
    const places = back.filter((row) => row.kind !== "folder" && (row.folder !== undefined || row.starred)).map((row) => [row.id, { folder: row.folder, starred: row.starred }] as const);
    return {
      folders: [...current.folders.filter((row) => !returned.has(row.id)), ...folders],
      places: withPlaces(current.places, new Map(places)),
      trash: current.trash.filter((row) => !ids.has(row.id)),
    };
  });
}

/** Once what they name is deleted for good. */
export function forgetTrash(ids: ReadonlySet<string>): boolean {
  return write((current) => ({ ...current, trash: current.trash.filter((row) => !ids.has(row.id)) }));
}

export const expiredTrash = (now = Date.now()) => trashRows().filter((row) => now - Date.parse(row.at) > TRASH_RETENTION_MS);
