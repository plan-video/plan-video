/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MediaItem } from "./media-library";

const media = vi.hoisted(() => ({ items: [] as { id: string }[], trashed: (_id: string) => false as boolean, full: false }));

vi.mock("@/lib/account-sync-bus", () => ({ queueAccountSync: () => {} }));
vi.mock("@/lib/db", () => ({ TRASH_RETENTION_MS: 30 * 24 * 60 * 60 * 1000 }));
vi.mock("@/lib/guest", () => ({ ownerOf: (id?: string) => id, inGuestMode: () => false }));
vi.mock("@/lib/workspaces", () => ({
  activeScope: () => null,
  onWorkspaceChange: () => {},
  storageKeyFor: (base: string, user: string, workspace: string) => `${base}.${user}.${workspace}`,
  workspaceKey: (base: string, id: string) => `${base}.${id}`,
  workspaceOwner: () => "u1",
}));
vi.mock("@/lib/social-connections", () => ({ readChoices: () => ({}) }));
vi.mock("@/lib/media-library", () => ({
  mediaItems: () => media.items.filter((item) => !media.trashed(item.id)),
  trashedMedia: (id: string) => media.items.find((item) => item.id === id),
  deleteMedia: async (ids: string[]) => void (media.items = media.items.filter((item) => !ids.includes(item.id))),
}));

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (media.full) throw new Error("QuotaExceededError");
    stored.set(key, value);
  },
  removeItem: (key: string) => void stored.delete(key),
});

const folders = await import("./library-folders");
const { deleteExpired, deleteForever, libraryFiles, restoreFiles, starFile, trashFiles, trashedFiles } = await import("./library-files");
const { createVaultItem, reloadVault, vaultItems } = await import("./vault");
media.trashed = folders.isTrashed;

const song = (id: string): MediaItem => ({ id, name: `${id}.mp3`, kind: "audio", type: "audio/mpeg", size: 1, width: 0, height: 0, duration: 3, poster: "", createdAt: "2026-12-01T00:00:00Z", uses: 0 }) as MediaItem;
const file = (id: string) => libraryFiles().find((entry) => entry.id === id)!;
const names = () => folders.libraryFolders().map((folder) => folder.name);

let caption = "";

beforeEach(() => {
  media.full = false;
  stored.clear();
  media.items = [song("intro"), song("outro")];
  folders.reloadLibraryFolders();
  reloadVault("u1");
  const made = createVaultItem({ kind: "caption", title: "Sign-off", body: "See you tomorrow" });
  if ("error" in made) throw new Error(made.error);
  caption = made.id;
});

describe("folders", () => {
  it("start with one for each kind of file, captions already in theirs", () => {
    expect(names()).toEqual(["Captions", "Intros and outros", "Logos", "Music", "Templates"]);
    expect(file(caption).folder).toBe(folders.CAPTIONS_FOLDER);
    expect(file("intro").folder).toBeNull();
  });

  it("shows From posts only once something is kept there", () => {
    folders.moveToFolder(["intro"], folders.POSTS_FOLDER);
    expect(names()).toContain("From posts");
  });

  it("keeps a file's star as it moves, and lets a caption leave its own folder for the top", () => {
    starFile(file("intro"), true);
    folders.moveToFolder(["intro", caption], null);
    expect(file("intro").starred).toBe(true);
    expect(file(caption).folder).toBeNull();
  });
});

describe("the Trash", () => {
  it("brings a file back to its folder, starred as it was", () => {
    folders.moveToFolder(["intro"], "starter-music");
    starFile(file("intro"), true);
    trashFiles([file("intro"), file(caption)]);
    expect(libraryFiles().map((entry) => entry.id)).toEqual(["outro"]);
    expect(vaultItems()).toEqual([]);

    expect(restoreFiles(new Set(["intro", caption]))).toBe(true);
    expect(file("intro")).toMatchObject({ folder: "starter-music", starred: true });
    expect(file(caption)).toMatchObject({ folder: folders.CAPTIONS_FOLDER, name: "Sign-off" });
    expect(trashedFiles()).toEqual([]);
  });

  it("takes a folder with what's in it as one entry, under the name it had, and brings both back", () => {
    folders.moveToFolder(["intro"], "starter-music");
    trashFiles([file("intro")], "starter-music");
    expect(names()).not.toContain("Music");
    expect(trashedFiles().map((entry) => entry.name)).toEqual(["Music"]);

    restoreFiles(new Set(["starter-music"]));
    expect(names()).toContain("Music");
    expect(file("intro").folder).toBe("starter-music");
  });

  it("deletes nothing when the browser can't save it", () => {
    media.full = true;
    expect(trashFiles([file("intro"), file(caption)])).toBe(false);
    expect(libraryFiles()).toHaveLength(3);
  });

  it("keeps a starter folder gone once it's deleted for good", async () => {
    trashFiles([], "starter-logos");
    await deleteForever(new Set(["starter-logos"]));
    folders.reloadLibraryFolders();
    expect(names()).not.toContain("Logos");
    expect(trashedFiles()).toEqual([]);
  });

  it("deletes for good only what has been there 30 days", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-01T12:00:00Z") });
    try {
      trashFiles([file("intro")]);
      vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
      trashFiles([file("outro")]);
      vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
      await deleteExpired();
    } finally {
      vi.useRealTimers();
    }
    expect(media.items.map((item) => item.id)).toEqual(["outro"]);
    expect(trashedFiles().map((entry) => entry.id)).toEqual(["outro"]);
  });
});
