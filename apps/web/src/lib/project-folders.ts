/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Keyed by projectKey, which survives a rename. Folders belong to a person, like projects (projects/owners.ts).

import { createSignal } from "solid-js";

import type { StoredEvent } from "@/components/calendar/types";
import { accountRead, queueAccountSync } from "@/lib/account-sync-bus";
import { ownerOf } from "@/lib/guest";
import { msg, t } from "@/lib/i18n";

export type ProjectFolder = {
  id: string;
  /** Saved empty for a starter that wasn't renamed; `projectFolders` fills it in. */
  name: string;
  /** Each in this folder only. */
  projects: string[];
  createdAt: string;
  /** A starter that was deleted, so it doesn't come back. */
  gone?: true;
  /** On Posted: when the newest post that put each project here was made, so one moved out again stays out. */
  filed?: Record<string, string>;
};

export const POSTED_FOLDER = "starter-posted";

/** For people without folders of their own. Told apart by id, so two browsers never make their own, and in each person's language until renamed. */
const STARTERS: readonly { id: string; name: string }[] = [
  { id: "starter-to-edit", name: msg({ message: "To edit", context: "a folder of video projects" }) },
  { id: "starter-ready", name: msg({ message: "Ready to post", context: "a folder of video projects" }) },
  { id: POSTED_FOLDER, name: msg({ message: "Posted", context: "a folder of video projects" }) },
];
const starterRows = (): ProjectFolder[] => STARTERS.map(({ id }) => ({ id, name: "", projects: [], createdAt: "" }));
const starterAt = (id: string) => STARTERS.findIndex((starter) => starter.id === id);

const MAX_NAME = 40;

export const projectFoldersKey = (userId: string) => `plan.video.project-folders.${userId}`;

const [folders, setFolders] = createSignal<ProjectFolder[]>([]);
const [offered, setOffered] = createSignal(false);
let loadedKey: string | undefined;

/** The starters show once there's a project to put in one. They're saved with the first change to any folder. */
export { setOffered as offerStarterFolders };

/** An empty list is only known to be the person's own once the account was read. */
const rowsNow = () => (!folders().length && offered() && accountRead() ? starterRows() : folders());

const nameOf = (row: ProjectFolder) => row.name || t(STARTERS[starterAt(row.id)]?.name ?? msg("Folder"));

/** Sorted here, the starters first: the synced copy keeps its rows in id order. */
export const projectFolders = (): ProjectFolder[] =>
  rowsNow()
    .filter((row) => !row.gone)
    .map((row) => (row.name ? row : { ...row, name: nameOf(row) }))
    .sort((a, b) => (starterAt(a.id) + 1 || Infinity) - (starterAt(b.id) + 1 || Infinity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

export function isProjectFolder(value: unknown): value is ProjectFolder {
  if (!value || typeof value !== "object") return false;
  const row = value as ProjectFolder;
  return (
    typeof row.id === "string" &&
    typeof row.name === "string" &&
    Array.isArray(row.projects) &&
    row.projects.every((key) => typeof key === "string")
  );
}

/** `loadProjectFolders` does nothing when this person's are already loaded. */
export function reloadProjectFolders(userId: string | undefined) {
  loadedKey = undefined;
  loadProjectFolders(userId);
}

export function loadProjectFolders(userId: string | undefined) {
  // A guest keeps theirs under the guest id, and they never sync.
  const owner = ownerOf(userId);
  if (!owner) {
    loadedKey = undefined;
    setFolders([]);
    return;
  }
  const key = projectFoldersKey(owner);
  if (loadedKey === key) return;
  loadedKey = key;
  setFolders(saved(key));
}

function saved(key: string): ProjectFolder[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isProjectFolder) : [];
  } catch {
    return [];
  }
}

function write(update: (current: ProjectFolder[]) => ProjectFolder[]) {
  if (!loadedKey) return;
  setFolders(update(rowsNow()));
  try {
    localStorage.setItem(loadedKey, JSON.stringify(folders()));
  } catch {
    // Storage full or blocked: the change holds until the page reloads.
    return;
  }
  queueAccountSync();
}

function cleanName(name: string) {
  return name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
}

function freeName() {
  const base = t("New folder");
  const taken = new Set(projectFolders().map((folder) => folder.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const name = `${base} ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export function createProjectFolder(projects: readonly string[] = []): ProjectFolder | undefined {
  if (!loadedKey) return;
  const folder: ProjectFolder = { id: crypto.randomUUID(), name: freeName(), projects: [...new Set(projects)].sort(), createdAt: new Date().toISOString() };
  const moving = new Set(projects);
  write((current) => [...current.map((row) => (row.projects.some((key) => moving.has(key)) ? { ...row, projects: row.projects.filter((key) => !moving.has(key)) } : row)), folder]);
  return folder;
}

/** False when the name is empty, which keeps the old one. */
export function renameProjectFolder(id: string, name: string): boolean {
  const clean = cleanName(name);
  if (!clean) return false;
  if (projectFolder(id)?.name === clean) return true;
  write((current) => current.map((folder) => (folder.id === id ? { ...folder, name: clean } : folder)));
  return true;
}

export function deleteProjectFolder(id: string) {
  write((current) => {
    const left = current.flatMap((folder) => (folder.id !== id ? folder : starterAt(id) < 0 ? [] : { ...folder, name: "", projects: [], gone: true as const }));
    // Deleting the last one isn't asking for the starters.
    return left.length ? left : starterRows().map((row) => ({ ...row, gone: true as const }));
  });
}

/** Projects moved elsewhere since stay where they went. */
export function restoreProjectFolder(folder: ProjectFolder) {
  write((current) => {
    if (current.some((row) => row.id === folder.id && !row.gone)) return current;
    const elsewhere = new Set(current.flatMap((row) => row.projects));
    const starter = STARTERS[starterAt(folder.id)];
    const name = starter && folder.name === t(starter.name) ? "" : folder.name;
    return [...current.filter((row) => row.id !== folder.id), { ...folder, name, projects: folder.projects.filter((key) => !elsewhere.has(key)) }];
  });
}

type SentPost = Pick<StoredEvent, "createdAt" | "deliveries" | "projectId" | "status">;

const wentOut = (post: SentPost) => post.status === "posted" || Object.values(post.deliveries ?? {}).some((delivery) => delivery?.state === "sent");

/**
 * Moves projects whose post went out to Posted, once per post. One in a folder of the person's own stays there.
 * `keys` are this person's projects: a team's posts name other people's too.
 */
export function filePostedProjects(posts: readonly SentPost[], keys: ReadonlySet<string>) {
  if (!accountRead()) return;
  const newest = new Map<string, string>();
  for (const post of posts) {
    const key = post.projectId;
    if (key && keys.has(key) && wentOut(post) && post.createdAt > (newest.get(key) ?? "")) newest.set(key, post.createdAt);
  }
  const unfiled = (rows: ProjectFolder[]) => {
    const posted = rows.find((row) => row.id === POSTED_FOLDER && !row.gone);
    return posted ? [...newest].filter(([key, at]) => at > (posted.filed?.[key] ?? "")) : [];
  };
  if (!unfiled(rowsNow()).length || !loadedKey) return;
  // The account's copy is saved a moment before it shows here, and this mustn't write over it.
  setFolders(saved(loadedKey));
  const due = unfiled(rowsNow());
  if (!due.length) return;
  write((current) => {
    const own = new Set(current.flatMap((row) => (starterAt(row.id) < 0 ? row.projects : [])));
    const moving = new Set(due.flatMap(([key]) => (own.has(key) ? [] : key)));
    return current.map((row) => {
      if (starterAt(row.id) < 0) return row;
      const kept = row.projects.filter((key) => !moving.has(key));
      return row.id === POSTED_FOLDER
        ? { ...row, projects: [...kept, ...moving].sort(), filed: { ...row.filed, ...Object.fromEntries(due) } }
        : { ...row, projects: kept };
    });
  });
}

/** `null` takes them out of every folder. */
export function moveProjectsToFolder(keys: readonly string[], folderId: string | null) {
  const moving = new Set(keys);
  if (!moving.size) return;
  write((current) =>
    current.map((folder) => {
      const kept = folder.projects.filter((key) => !moving.has(key));
      const projects = folder.id === folderId ? [...new Set([...kept, ...moving])].sort() : kept;
      return projects.length === folder.projects.length && projects.every((key, index) => key === folder.projects[index]) ? folder : { ...folder, projects };
    }),
  );
}

export function folderOfProject(key: string): ProjectFolder | undefined {
  return projectFolders().find((folder) => folder.projects.includes(key));
}

export function projectFolder(id: string | undefined): ProjectFolder | undefined {
  return id ? projectFolders().find((folder) => folder.id === id) : undefined;
}
