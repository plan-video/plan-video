/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });

vi.mock("@/lib/guest", () => ({ ownerOf: (id?: string) => id }));

const { setAccountRead } = await import("./account-sync-bus");
const { POSTED_FOLDER, createProjectFolder, deleteProjectFolder, filePostedProjects, folderOfProject, moveProjectsToFolder, offerStarterFolders, projectFolders, projectFoldersKey, reloadProjectFolders, renameProjectFolder, restoreProjectFolder } =
  await import("./project-folders");

const STARTERS = ["To edit", "Ready to post", "Posted"];
const names = () => projectFolders().map((folder) => folder.name);
const save = (rows: unknown[]) => stored.set(projectFoldersKey("u1"), JSON.stringify(rows));
const post = (projectId: string, createdAt: string, state: "sent" | "failed" | "sending" = "sent") => ({ projectId, createdAt, status: "scheduled" as const, deliveries: { x: { state, attempts: 1, at: createdAt } } });
const mine = new Set(["a", "b"]);

beforeEach(() => {
  stored.clear();
  setAccountRead(true);
  offerStarterFolders(true);
  reloadProjectFolders("u1");
});

describe("starter folders", () => {
  it("wait for a first project and for the account, and stay out of the way of someone's own folders", () => {
    expect(names()).toEqual(STARTERS);
    offerStarterFolders(false);
    expect(names()).toEqual([]);
    offerStarterFolders(true);
    setAccountRead(false);
    expect(names()).toEqual([]);
    setAccountRead(true);
    save([{ id: "own", name: "Clients", projects: [], createdAt: "2026-12-01" }]);
    reloadProjectFolders("u1");
    expect(names()).toEqual(["Clients"]);
    // Deleting the last of their own doesn't bring them in.
    deleteProjectFolder("own");
    expect(names()).toEqual([]);
  });

  it("stay beside a new folder, stay deleted, and come back with undo", () => {
    createProjectFolder();
    expect(names()).toEqual([...STARTERS, "New folder"]);
    const [first, second] = projectFolders();
    renameProjectFolder(second!.id, "Finished");
    moveProjectsToFolder(["a"], first!.id);
    const deleted = projectFolders()[0]!;
    deleteProjectFolder(deleted.id);
    reloadProjectFolders("u1");
    expect(names()).toEqual(["Finished", "Posted", "New folder"]);
    restoreProjectFolder(deleted);
    expect(names()).toEqual(["To edit", "Finished", "Posted", "New folder"]);
    expect(folderOfProject("a")?.id).toBe(first!.id);
    // Unnamed when saved, so it follows the person's language.
    expect(JSON.parse(stored.get(projectFoldersKey("u1"))!).find((row: { id: string }) => row.id === first!.id).name).toBe("");
  });
});

describe("Posted", () => {
  it("takes a project once per post that went out, and leaves it where it's moved after", () => {
    moveProjectsToFolder(["a"], projectFolders()[1]!.id);
    filePostedProjects([post("a", "2026-12-01", "failed"), post("a", "2026-12-01", "sending"), post("theirs", "2026-12-01")], mine);
    expect(folderOfProject("a")?.name).toBe("Ready to post");
    expect(folderOfProject("theirs")).toBeUndefined();

    const first = post("a", "2026-12-01");
    filePostedProjects([first], mine);
    expect(folderOfProject("a")?.id).toBe(POSTED_FOLDER);
    expect(projectFolders().flatMap((folder) => folder.projects)).toEqual(["a"]);

    moveProjectsToFolder(["a"], projectFolders()[0]!.id);
    filePostedProjects([first], mine);
    expect(folderOfProject("a")?.name).toBe("To edit");
    filePostedProjects([post("a", "2026-12-05"), first], mine);
    expect(folderOfProject("a")?.id).toBe(POSTED_FOLDER);
  });

  it("waits for the account, which may know a project was moved out again", () => {
    moveProjectsToFolder(["a"], projectFolders()[0]!.id);
    setAccountRead(false);
    filePostedProjects([post("a", "2026-12-01")], mine);
    expect(folderOfProject("a")?.name).toBe("To edit");
  });

  it("leaves a project in someone's own folder, and does nothing once Posted is deleted", () => {
    const own = createProjectFolder(["a"])!;
    filePostedProjects([post("a", "2026-12-01")], mine);
    expect(folderOfProject("a")?.id).toBe(own.id);
    deleteProjectFolder(POSTED_FOLDER);
    filePostedProjects([post("b", "2026-12-01")], mine);
    expect(folderOfProject("b")).toBeUndefined();
  });

  it("never writes over folders the account just brought in", () => {
    const account = [{ id: "own", name: "Clients", projects: ["a"], createdAt: "2026-12-01" }];
    setAccountRead(false);
    filePostedProjects([post("a", "2026-12-01")], mine);
    expect(stored.size).toBe(0);
    setAccountRead(true);
    // Saved by the sync, not shown yet.
    save(account);
    filePostedProjects([post("a", "2026-12-01")], mine);
    expect(JSON.parse(stored.get(projectFoldersKey("u1"))!)).toEqual(account);
  });
});
