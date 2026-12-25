/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({}));
vi.mock("@/lib/guest", () => ({ ownerOf: (id?: string) => id, inGuestMode: () => false }));
vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/components/calendar/store", () => ({}));
vi.mock("@/lib/media-library", () => ({}));
vi.mock("@/lib/cloud-storage", () => ({}));
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { asSlice, canonicalSlice, emptySlice, fillLibrary, mergeSlice } = await import("./account-sync");

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `${id}.mp4`,
  kind: "video",
  type: "video/mp4",
  size: 1,
  width: 1,
  height: 1,
  duration: 1,
  createdAt: "2026-12-01T00:00:00Z",
  uses: 0,
  cloud: { key: `media/u1/${id}`, url: "" },
  ...over,
});
const slice = (over: Record<string, unknown>) => canonicalSlice(asSlice({ ...emptySlice(), ...over }));
const folder = { id: "f1", name: "Sponsors", createdAt: "2026-12-01T00:00:00Z" };
const trashed = { id: "a", kind: "media", at: "2026-12-20T00:00:00Z", folder: "f1" };

/** What a tab from before the Library had folders writes back. */
const fromOldTab = (over: Record<string, unknown>) =>
  canonicalSlice(asSlice(Object.fromEntries(Object.entries({ ...emptySlice(), ...over }).filter(([key]) => !/^library./.test(key)))));

describe("syncing the Library's folders and Trash", () => {
  it("keeps them when an old tab's copy says nothing of them", () => {
    const known = slice({ library: [item("b")], libraryFolders: [folder], libraryPlaces: [{ id: "b", folder: "f1" }], libraryTrash: [trashed] });
    const remote = canonicalSlice(fillLibrary(fromOldTab({ library: [item("b"), item("c")] }), known));
    const merged = mergeSlice(known, known, remote);
    expect(merged.library.map((row) => row.id)).toEqual(["b", "c"]);
    expect(merged.libraryFolders).toEqual([folder]);
    expect(merged.libraryPlaces).toEqual([{ id: "b", folder: "f1" }]);
    expect(merged.libraryTrash).toEqual([trashed]);
  });

  it("joins a file deleted here with one moved in another browser", () => {
    const base = slice({ library: [item("a"), item("b")], libraryFolders: [folder] });
    const here = slice({ library: [item("b")], libraryFolders: [folder], libraryTrash: [trashed] });
    const there = slice({ library: [item("a"), item("b")], libraryFolders: [folder], libraryPlaces: [{ id: "b", folder: "f1" }] });
    const merged = mergeSlice(base, here, there);
    expect(merged.library.map((row) => row.id)).toEqual(["b"]);
    expect(merged.libraryTrash.map((row) => row.id)).toEqual(["a"]);
    expect(merged.libraryPlaces).toEqual([{ id: "b", folder: "f1" }]);
  });

  it("reads a song an old tab saved as a video as a song again", () => {
    expect(slice({ library: [item("s", { type: "audio/mpeg" })] }).library[0]?.kind).toBe("audio");
  });
});
