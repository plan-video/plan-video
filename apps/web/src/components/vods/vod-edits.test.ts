/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { VodPart } from "@/lib/vod-studio";

import { createPartEdits, type PartChange } from "./vod-edits";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** The server's copy, read back into `loaded` by each refresh. */
function setup() {
  const server = { id: "a", start_s: 100, end_s: 500, label: "", chat: false } as VodPart;
  let loaded = { ...server };
  const saved: PartChange[] = [];
  const errors: unknown[] = [];
  let hold: Promise<void> | undefined;
  let fail = false;
  const edits = createPartEdits({
    part: (id) => (id === "a" ? loaded : undefined),
    async save(_, change) {
      saved.push(change);
      await hold;
      if (fail) throw new Error("No");
      Object.assign(server, { start_s: change.start, end_s: change.end, label: change.label, chat: change.chat });
    },
    async refresh() {
      loaded = { ...server };
    },
    onError: (error) => errors.push(error),
    waitMs: 300,
  });
  const range = () => {
    const { start, end } = edits.of(loaded);
    return [start, end];
  };
  return { edits, saved, errors, range, server, holdOn: (gate: Promise<void> | undefined) => void (hold = gate), failing: () => void (fail = true) };
}

it("shows a change at once and saves only the last of a quick few", async () => {
  const { edits, saved, range } = setup();
  edits.move("a", { start: 120, end: 500 });
  edits.move("a", { start: 130, end: 500 });
  expect(range()).toEqual([130, 500]);
  expect(saved).toEqual([]);
  await vi.advanceTimersByTimeAsync(300);
  expect(saved).toEqual([{ start: 130, end: 500, label: "", chat: false }]);
  expect(range()).toEqual([130, 500]);
});

it("keeps a change made while the one before it is being saved, and saves it after", async () => {
  const { edits, saved, range, server, holdOn } = setup();
  let open!: () => void;
  holdOn(new Promise<void>((resolve) => (open = resolve)));
  edits.move("a", { start: 120, end: 500 });
  await vi.advanceTimersByTimeAsync(300);
  edits.move("a", { start: 90, end: 500 });
  await vi.advanceTimersByTimeAsync(300);
  expect(saved).toHaveLength(1);
  open();
  await edits.flush();
  expect(saved.map((change) => change.start)).toEqual([120, 90]);
  expect(range()).toEqual([90, 500]);
  expect(server.start_s).toBe(90);
});

it("goes back to what's saved when a change can't be, and says so", async () => {
  const { edits, errors, range, failing } = setup();
  failing();
  edits.move("a", { start: 120, end: 500 });
  expect(await edits.flush()).toBe(false);
  expect(range()).toEqual([100, 500]);
  expect(errors).toHaveLength(1);
});

it("takes moves back one at a time, leaving the name alone", async () => {
  const { edits, server } = setup();
  edits.move("a", { start: 120, end: 500 });
  edits.change("a", { label: "Finals" });
  edits.move("a", { start: 120, end: 400 });
  expect(edits.undo()).toBe("a");
  await edits.flush();
  expect([server.start_s, server.end_s, server.label]).toEqual([120, 500, "Finals"]);
  edits.undo();
  await edits.flush();
  expect([server.start_s, server.end_s, server.label]).toEqual([100, 500, "Finals"]);
  expect(edits.undo()).toBeNull();
});
