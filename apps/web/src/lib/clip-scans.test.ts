/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test, vi } from "vitest";

/** What each table answers; `single` for a row read on its own. */
const tables: Record<string, { rows?: unknown[]; single?: unknown }> = {};
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from(name: string) {
      const { rows = [], single = null } = tables[name] ?? {};
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: single, error: null }),
        then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: rows, count: rows.length, error: null }).then(done),
      };
      return query;
    },
  },
}));

vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

const { clipScans } = await import("./clip-scans");
const { monthOfStreams } = await import("./vod-studio");

/** Two streams scanned and two sent, one of them both. */
function used(plan: object) {
  tables.user_data = { single: plan };
  tables.clip_scans = { rows: [{ stream: "one" }, { stream: "both" }] };
  tables.vod_usage = { rows: [{ vod: "both" }, { vod: "two" }] };
}

test("Creator's streams are shared by both studios, one used in both counts once, with the bonus on top", async () => {
  used({ access_level: 2, streams: 20, bonus_scans: 10 });
  expect(await clipScans("me", 2)).toMatchObject({ allowance: 30, left: 27, shared: true });
  expect(await monthOfStreams("me")).toEqual({ allowance: 30, counted: ["one", "both", "two"], ever: false, shared: true });
});

test("a plan from before they were shared has its own number in each studio", async () => {
  used({ access_level: 2, streams: null, bonus_scans: 10 });
  expect(await clipScans("me", 2)).toMatchObject({ allowance: 40, left: 38, shared: false });
  expect(await monthOfStreams("me")).toEqual({ allowance: 30, counted: ["both", "two"], ever: false, shared: false });
});

test("a free trial of Creator keeps its own few in each", async () => {
  used({ access_level: 2, streams: 20, trial_until: new Date(Date.now() + 86_400_000).toISOString() });
  expect(await clipScans("me", 2)).toMatchObject({ allowance: 6, shared: false });
  expect(await monthOfStreams("me")).toMatchObject({ allowance: 5, shared: false });
});
