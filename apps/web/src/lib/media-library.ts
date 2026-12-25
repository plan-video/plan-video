/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// An item reaches the account's list only once its file and picture are both in cloud storage.
// Other browsers fetch the picture at once and the file on first use.

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { createSignal } from "solid-js";

import {
  MEDIA_LIMITS,
  POSTABLE_FILES,
  fileKey,
  formatBytes,
  imageFileProblem,
  isPostableVideo,
  mediaKind,
  postableTooLarge,
  readMedia,
  releaseMedia,
  type PostMedia,
} from "@/lib/social-media";
import { inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { POSTS_FOLDER, isTrashed, loadLibraryFolders, moveToFolder, takeFromTrash } from "@/lib/library-folders";
import { keepBrowserStorage } from "@/lib/persistent-storage";
import { queueAccountSync } from "@/lib/account-sync-bus";
import { cloudEnabled, cloudReadUrl, cloudReadUrls, deleteFromCloud, queueCloud, uploadToCloud, type CloudCopy } from "@/lib/cloud-storage";
import { activeScope, isActiveWorkspace, onWorkspaceChange, workspaceDatabase, workspaceDatabaseFor, type TeamScope } from "@/lib/workspaces";

export type MediaItem = {
  id: string;
  name: string;
  /** Audio is for videos: a post can't be a song alone. */
  kind: "video" | "image" | "audio";
  type: string;
  size: number;
  width: number;
  height: number;
  /** Seconds. 0 for a picture. */
  duration: number;
  /** A data URL. Empty until another browser's copy comes down. */
  poster: string;
  /** Name, size and change time, so the same file is kept once. */
  fingerprint: string;
  lastModified: number;
  createdAt: string;
  uses: number;
  lastUsedAt: string | null;
  cloud?: CloudCopy;
  /** Under `<id>-poster`. */
  cloudPoster?: boolean;
};

/** The picture is fetched from cloud storage instead. */
export type LibraryItem = Omit<MediaItem, "poster">;

const onAccount = (item: Pick<MediaItem, "cloud" | "cloudPoster">) => !!item.cloud && !!item.cloudPoster;

export const posterId = (id: string) => `${id}-poster`;

interface MediaDB extends DBSchema {
  items: { key: string; value: MediaItem };
  /** Kept apart from the list, so listing never reads them. */
  files: { key: string; value: { id: string; blob: Blob } };
}

const DB_BASE = "plan-video-media";

let dbPromise: Promise<IDBPDatabase<MediaDB>> | null = null;

function openMediaDb(name: string, blocking?: (event: Event) => void) {
  return openDB<MediaDB>(name, 1, {
    upgrade(database) {
      database.createObjectStore("items", { keyPath: "id" });
      database.createObjectStore("files", { keyPath: "id" });
    },
    blocking: blocking && ((_current, _blocked, event) => blocking(event)),
  });
}

function db() {
  dbPromise ??= openMediaDb(workspaceDatabase(DB_BASE), (event) => {
    (event.target as IDBDatabase).close();
    dbPromise = null;
  });
  return dbPromise;
}

async function withWorkspaceDb<T>(userId: string, workspaceId: string, work: (database: IDBPDatabase<MediaDB>) => Promise<T>): Promise<T> {
  if (isActiveWorkspace(userId, workspaceId)) return work(await db());
  const database = await openMediaDb(workspaceDatabaseFor(DB_BASE, userId, workspaceId));
  try {
    return await work(database);
  } finally {
    database.close();
  }
}

const newestFirst = (list: MediaItem[]) => list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const [items, setItems] = createSignal<MediaItem[]>([]);
const [loaded, setLoaded] = createSignal(false);
const [loadError, setLoadError] = createSignal<string | null>(null);

export { loaded as mediaLoaded, loadError as mediaLoadError };

/** Without what's in the Trash. */
export const mediaItems = () => items().filter((item) => !isTrashed(item.id));

export const trashedMedia = (id: string) => items().find((item) => item.id === id);

let hydrating: Promise<void> | null = null;
let generation = 0;

export function loadMediaLibrary() {
  hydrating ??= (async () => {
    const run = generation;
    loadLibraryFolders();
    try {
      const found = await (await db()).getAll("items");
      if (run === generation) {
        setItems(newestFirst(found));
        for (const item of found) if (!onAccount(item)) backUp(item.id);
        void fetchPosters();
      }
    } catch (error) {
      if (run === generation) setLoadError((error as Error).message || t("The media library could not be opened."));
    } finally {
      if (run === generation) setLoaded(true);
    }
  })();
  return hydrating;
}

onWorkspaceChange(() => {
  const reopen = hydrating !== null;
  const previous = dbPromise;
  generation++;
  dbPromise = null;
  hydrating = null;
  setItems([]);
  setLoaded(false);
  setLoadError(null);
  void previous?.then((database) => database.close()).catch(() => undefined);
  if (reopen) void loadMediaLibrary();
});

const AUDIO_MAX_BYTES = 100e6;
const AUDIO_TYPES: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4" };

/** What a post takes, and music for videos. */
export const LIBRARY_FILES = `${POSTABLE_FILES},audio/mpeg,audio/wav,audio/mp4,.mp3,.wav,.m4a`;

const isAudio = (file: Pick<File, "name" | "type">) => /^audio\//.test(file.type) || /\.(mp3|wav|m4a)$/i.test(file.name);

/** Browsers name the same file differently (audio/x-m4a, audio/wave); undefined for one the library doesn't take. */
const audioType = (name: string) => AUDIO_TYPES[name.split(".").pop()?.toLowerCase() ?? ""];

const audioTooLarge = (name: string, size: number) => (size > AUDIO_MAX_BYTES ? t("{name} is {size}. Music can be up to 100 MB.", { name, size: formatBytes(size) }) : null);

export const libraryTooLarge = (file: { name: string; size: number; mimeType: string }) =>
  isAudio({ name: file.name, type: file.mimeType }) ? audioTooLarge(file.name, file.size) : postableTooLarge(file);

/** Null when it can. */
export function libraryProblem(file: File): string | null {
  if (isAudio(file)) return audioType(file.name) ? audioTooLarge(file.name, file.size) : t("{name} isn't an MP3, WAV or M4A.", { name: file.name });
  const kind = mediaKind(file);
  if (kind === "image") return imageFileProblem(file);
  if (kind !== "video" || !isPostableVideo(file)) return t("{name} isn't an MP4, MOV, JPG, PNG, MP3, WAV or M4A.", { name: file.name });
  if (file.size > MEDIA_LIMITS.videoMaxBytes) return t("{name} is {size}. Videos can be up to 500 MB.", { name: file.name, size: formatBytes(file.size) });
  return null;
}

const THUMB_SIZE = 480;

/** No more than THUMB_SIZE on its longer side. */
async function pictureThumb(url: string): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, THUMB_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  context?.drawImage(image, 0, 0, canvas.width, canvas.height);
  // A logo keeps its clear background; a JPEG would turn it black.
  const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
  if (pixels?.some((value, index) => index % 4 === 3 && value < 250)) return canvas.toDataURL("image/png");
  return canvas.toDataURL("image/jpeg", 0.82);
}

type ReadFile = Pick<PostMedia, "file" | "width" | "height" | "duration" | "poster"> & { kind: MediaItem["kind"]; url?: string };

async function audioSeconds(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
      audio.onerror = () => reject(new Error(t("{name} could not be read.", { name: file.name })));
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Bars on nothing, drawn in the page's own colour by masking with it. */
function waveform(peaks: ArrayLike<number>): string {
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_SIZE;
  canvas.height = 120;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const step = canvas.width / peaks.length;
  const loudest = Math.max(1, ...Array.from(peaks));
  context.fillStyle = "#fff";
  for (let index = 0; index < peaks.length; index++) {
    const height = Math.max(3, (peaks[index]! / loudest) * canvas.height);
    context.beginPath();
    context.roundRect(index * step + step * 0.2, (canvas.height - height) / 2, step * 0.6, height, step * 0.3);
    context.fill();
  }
  return canvas.toDataURL("image/png");
}

async function readAudio(picked: File): Promise<ReadFile> {
  const file = new File([picked], picked.name, { type: audioType(picked.name), lastModified: picked.lastModified });
  const duration = await audioSeconds(file);
  const { derivePeaks } = await import("@plan.video/assets");
  const peaks = await derivePeaks(file, 64).catch(() => null);
  return { file, kind: "audio", width: 0, height: 0, duration, poster: peaks ? waveform(peaks) : "" };
}

async function store(media: ReadFile): Promise<MediaItem> {
  const file = media.file;
  const item: MediaItem = {
    id: crypto.randomUUID(),
    name: file.name,
    kind: media.kind,
    type: file.type || (media.kind === "video" ? "video/mp4" : "image/jpeg"),
    size: file.size,
    width: media.width,
    height: media.height,
    duration: media.duration,
    poster: media.kind === "image" && media.url ? await pictureThumb(media.url) : media.poster,
    fingerprint: fileKey(file),
    lastModified: file.lastModified,
    createdAt: new Date().toISOString(),
    uses: 0,
    lastUsedAt: null,
  };
  const database = await db();
  const tx = database.transaction(["items", "files"], "readwrite");
  await Promise.all([tx.objectStore("items").put(item), tx.objectStore("files").put({ id: item.id, blob: file }), tx.done]);
  setItems((current) => [item, ...current]);
  backUp(item.id);
  return item;
}

/** Skipped if the item is gone when its turn comes. The account lists it once both are up. */
function backUp(id: string) {
  if (!cloudEnabled) return;
  const run = generation;
  // A shared workspace's library is in its owner's cloud storage.
  const team = activeScope();
  const current = () => (run === generation ? items().find((row) => row.id === id) : undefined);
  queueCloud(`media:${id}`, async () => {
    const item = current();
    if (!item) return;
    if (!item.cloud) {
      const stored = await (await db()).get("files", id);
      if (!stored) return;
      const cloud = await uploadToCloud({ purpose: "media", id }, new File([stored.blob], item.name, { type: item.type }), { team });
      const latest = current();
      if (!latest) return;
      putItem({ ...latest, cloud });
    }
    const latest = current();
    if (!latest?.poster || latest.cloudPoster) return;
    const poster = await (await fetch(latest.poster)).blob();
    await uploadToCloud({ purpose: "media", id: posterId(id) }, new Blob([poster], { type: poster.type === "image/png" ? "image/png" : "image/jpeg" }), { team });
    const done = current();
    if (done) putItem({ ...done, cloudPoster: true });
  });
}

let fetchingPosters = false;
let fetchAgain = false;

/** So the library shows them before their files. */
async function fetchPosters() {
  if (!cloudEnabled) return;
  if (fetchingPosters) {
    fetchAgain = true;
    return;
  }
  fetchingPosters = true;
  fetchAgain = false;
  const run = generation;
  const team = activeScope();
  try {
    const missing = items().filter((item) => !item.poster && item.cloudPoster);
    if (!missing.length) return;
    const urls = await cloudReadUrls(missing.map((item) => ({ purpose: "media" as const, id: posterId(item.id) })), team);
    for (const [index, item] of missing.entries()) {
      const response = await fetch(urls[index]!).catch(() => null);
      if (run !== generation) return;
      if (!response?.ok) continue;
      const poster = await dataUrl(await response.blob());
      const latest = items().find((row) => row.id === item.id);
      if (latest && run === generation) putItem({ ...latest, poster }, { sync: false });
    }
  } catch {
    // The next visit tries again. Until then the item shows without its picture.
  } finally {
    fetchingPosters = false;
    if (fetchAgain) void fetchPosters();
  }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** With the ones in the Trash. */
export async function readLibrarySnapshot(userId: string, workspaceId: string): Promise<LibraryItem[]> {
  const found = await withWorkspaceDb(userId, workspaceId, (database) => database.getAll("items"));
  return found.filter(onAccount).map(({ poster: _poster, ...item }) => item);
}

/** `incoming` has the ones in the Trash too. Items not uploaded yet stay and join the copy once they are. Files download on first use (`mediaFile`). */
export async function writeLibrarySnapshot(userId: string, workspaceId: string, incoming: readonly LibraryItem[]) {
  const run = generation;
  const next = await withWorkspaceDb(userId, workspaceId, async (database) => {
    const existing = await database.getAll("items");
    const byId = new Map(existing.map((item) => [item.id, item]));
    const keep = new Set(incoming.map((item) => item.id));
    const gone = existing.filter((item) => onAccount(item) && !keep.has(item.id));
    const merged = incoming.map((item) => ({ ...item, poster: byId.get(item.id)?.poster ?? "" }));
    const tx = database.transaction(["items", "files"], "readwrite");
    await Promise.all([
      ...gone.flatMap((item) => [tx.objectStore("items").delete(item.id), tx.objectStore("files").delete(item.id)]),
      ...merged.map((item) => tx.objectStore("items").put(item)),
      tx.done,
    ]);
    return [...existing.filter((item) => !onAccount(item) && !keep.has(item.id)), ...merged];
  });
  if (run !== generation || !isActiveWorkspace(userId, workspaceId) || !hydrating) return;
  setItems(newestFirst(next));
  void fetchPosters();
}

/** Without their files: guest demo footage, whose files come from the site when first used (lib/guest-demo.ts). */
export async function putLibraryItems(userId: string, workspaceId: string, list: readonly MediaItem[]) {
  await withWorkspaceDb(userId, workspaceId, async (database) => {
    const tx = database.transaction("items", "readwrite");
    await Promise.all([...list.map((item) => tx.store.put(item)), tx.done]);
  });
}

async function demoFile(id: string): Promise<File | null> {
  return (await (await import("@/lib/guest-demo")).demoFile(id)) ?? null;
}

/** So a file dropped twice at once is kept once. */
const adding = new Set<string>();

const known = (file: File) => items().find((item) => item.fingerprint === fileKey(file));

export type AddResult = { added: MediaItem[]; existing: MediaItem[]; problems: string[] };

/** A file already in the library comes back as `existing`, and one in the Trash comes out of it. Null puts them at the top. */
export async function addToLibrary(files: readonly File[], onProgress?: (done: number) => void, folder: string | null = null): Promise<AddResult> {
  keepBrowserStorage();
  await loadMediaLibrary();
  const result: AddResult = { added: [], existing: [], problems: [] };
  let done = 0;
  for (const file of files) {
    const problem = libraryProblem(file);
    const existing = known(file);
    const fingerprint = fileKey(file);
    if (problem) result.problems.push(problem);
    else if (existing && isTrashed(existing.id)) {
      takeFromTrash(new Set([existing.id]));
      moveToFolder([existing.id], folder);
      result.added.push(existing);
    } else if (existing) result.existing.push(existing);
    else if (!adding.has(fingerprint)) {
      adding.add(fingerprint);
      try {
        const media = isAudio(file) ? await readAudio(file) : await readMedia(file);
        try {
          const item = await store(media);
          if (folder) moveToFolder([item.id], folder);
          result.added.push(item);
        } finally {
          if (media.url) releaseMedia({ url: media.url });
        }
      } catch (error) {
        result.problems.push((error as Error).message || t("{name} could not be read.", { name: file.name }));
      } finally {
        adding.delete(fingerprint);
      }
    }
    onProgress?.(++done);
  }
  return result;
}

/** From the copy the post already read. */
export async function keepInLibrary(read: readonly PostMedia[]) {
  await loadMediaLibrary();
  for (const media of read) {
    const fingerprint = fileKey(media.file);
    if (libraryProblem(media.file) || known(media.file) || adding.has(fingerprint)) continue;
    adding.add(fingerprint);
    try {
      moveToFolder([(await store(media)).id], POSTS_FOLDER);
    } catch {
      // The post still has it. It just isn't in the library.
    } finally {
      adding.delete(fingerprint);
    }
  }
}

const downloads = new Map<string, Promise<Blob | null>>();

/** Once. */
function download(item: MediaItem): Promise<Blob | null> {
  let job = downloads.get(item.id);
  if (job) return job;
  const run = generation;
  const team = activeScope();
  job = (async () => {
    try {
      const response = await fetch(await cloudReadUrl({ purpose: "media", id: item.id }, team));
      if (!response.ok) return null;
      const blob = await response.blob();
      if (run === generation && items().some((row) => row.id === item.id)) await (await db()).put("files", { id: item.id, blob });
      return blob;
    } catch {
      return null;
    } finally {
      downloads.delete(item.id);
    }
  })();
  downloads.set(item.id, job);
  return job;
}

/** Downloaded first when another browser added it. */
export async function mediaFile(item: MediaItem): Promise<File | null> {
  const stored = await (await db()).get("files", item.id);
  const blob = stored?.blob ?? (item.cloud && cloudEnabled ? await download(item) : inGuestMode() ? await demoFile(item.id) : null);
  return blob ? new File([blob], item.name, { type: item.type, lastModified: item.lastModified }) : null;
}

/** `sync: false` for what only this browser keeps, like a picture fetched from the cloud. */
function putItem(next: MediaItem, options?: { sync?: boolean }) {
  setItems((current) => current.map((item) => (item.id === next.id ? next : item)));
  void db().then((database) => database.put("items", next));
  if (options?.sync !== false && onAccount(next)) queueAccountSync();
}

/** The extension stays. Returns what is wrong, or nothing. */
export function renameMedia(id: string, name: string): string | undefined {
  const item = items().find((row) => row.id === id);
  if (!item) return t("This file is no longer in the library.");
  const extension = item.name.match(/\.[^.]+$/)?.[0] ?? "";
  const base = name.trim().replace(/\.[^.]+$/, "").replace(/[\\/]/g, "-").slice(0, 120);
  if (!base) return t("Give it a name.");
  if (`${base}${extension}` !== item.name) putItem({ ...item, name: `${base}${extension}` });
}

export function markMediaUsed(ids: readonly string[]) {
  const at = new Date().toISOString();
  for (const id of ids) {
    const item = items().find((row) => row.id === id);
    if (item) putItem({ ...item, uses: item.uses + 1, lastUsedAt: at });
  }
}

/** Kept so a tab closed before they are deleted does it on the next visit. */
const DELETES_KEY = "plan.video.media-deletes";

/** Shared workspace copies are in the owner's storage. */
type WaitingDelete = { id: string; team?: TeamScope };

function waitingDeletes(): WaitingDelete[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(DELETES_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown): WaitingDelete[] => {
      // Older saves hold a bare id.
      if (typeof entry === "string") return [{ id: entry }];
      const row = entry as WaitingDelete | null;
      if (typeof row?.id !== "string") return [];
      const team = row.team && typeof row.team.owner === "string" && typeof row.team.workspace === "string" ? row.team : undefined;
      return [{ id: row.id, ...(team ? { team } : {}) }];
    });
  } catch {
    return [];
  }
}

function saveWaitingDeletes(entries: readonly WaitingDelete[]) {
  try {
    if (entries.length) localStorage.setItem(DELETES_KEY, JSON.stringify(entries));
    else localStorage.removeItem(DELETES_KEY);
  } catch {
    // Without it, a tab closed right away leaves that copy in the cloud.
  }
}

function deleteCopies(entries: readonly WaitingDelete[]) {
  const byWorkspace = new Map<string, WaitingDelete[]>();
  for (const entry of entries) {
    const key = entry.team ? `${entry.team.owner}/${entry.team.workspace}` : "";
    byWorkspace.set(key, [...(byWorkspace.get(key) ?? []), entry]);
  }
  for (const group of byWorkspace.values()) {
    const ids = group.map((entry) => entry.id);
    queueCloud(`media-delete:${ids.join(",")}`, async () => {
      await deleteFromCloud("media", ids.flatMap((id) => [id, posterId(id)]), group[0]!.team);
      const done = new Set(ids);
      saveWaitingDeletes(waitingDeletes().filter((entry) => !done.has(entry.id)));
    });
  }
}

export function flushMediaDeletes() {
  if (cloudEnabled) deleteCopies(waitingDeletes());
}

/** For good, in the cloud too. The Trash is what comes before it (lib/library-files.ts). */
export async function deleteMedia(ids: readonly string[]) {
  const team = activeScope();
  const database = await db();
  const gone = new Set(ids);
  const copied: WaitingDelete[] = items().flatMap((item) => (gone.has(item.id) && item.cloud ? [{ id: item.id, ...(team ? { team } : {}) }] : []));
  setItems((current) => current.filter((item) => !gone.has(item.id)));
  const tx = database.transaction(["items", "files"], "readwrite");
  await Promise.all([...ids.flatMap((id) => [tx.objectStore("items").delete(id), tx.objectStore("files").delete(id)]), tx.done]);
  queueAccountSync();
  if (!copied.length || !cloudEnabled) return;
  saveWaitingDeletes([...waitingDeletes().filter((entry) => !gone.has(entry.id)), ...copied]);
  deleteCopies(copied);
}
