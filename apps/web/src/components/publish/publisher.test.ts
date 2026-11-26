/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { FakeIdb } from "@/lib/fake-idb";

const shared = vi.hoisted(() => ({ idb: null as unknown as FakeIdb, online: true, handed: [] as string[], rows: [] as object[] }));

const saved = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => void saved.set(key, value),
  removeItem: (key: string) => void saved.delete(key),
});

vi.mock("idb", () => ({ openDB: async () => shared.idb.open() }));
vi.mock("somoto", () => ({ toast: Object.assign(() => {}, { error: () => {}, success: () => {}, warning: () => {} }) }));
vi.mock("@/components/brand/mascot", () => ({ SquirrelPhone: () => null }));
vi.mock("@/lib/account-sync-bus", () => ({ queueAccountSync: () => {}, waitForAccountSync: async () => {} }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, ownerOf: (id?: string) => id }));
vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/cloud-storage", () => ({ cloudEnabled: false, cloudHoldUps: () => new Map(), cloudUploads: () => new Set(), queueCloud: () => {} }));
vi.mock("@/lib/account-sync", () => ({ flushAccountSync: async () => shared.online }));
vi.mock("@/lib/team-sync", () => ({ flushTeamSync: async () => shared.online }));
vi.mock("@/lib/post-sync", () => ({
  flushPostSync: async () => shared.online,
  postSyncProblem: createSignal(null)[0],
  refusedPosts: createSignal(new Map())[0],
  unsyncedPosts: createSignal(new Set())[0],
}));
vi.mock("@/lib/publishing", () => ({
  requestSend: async (id: string) => {
    shared.handed.push(id);
    return shared.rows;
  },
}));

const { loadWorkspaces } = await import("@/lib/workspaces");
loadWorkspaces("user-1");
const { allPosts, createEvent, hydrateCalendar } = await import("@/components/calendar/store");
const { localDateKey } = await import("@/components/calendar/utils");
const { timeOf } = await import("./save");
const { rememberRows } = await import("./deliveries");
const { OVER_PLAN, failureFix, sendPost } = await import("./publisher");

const statusOf = (id: string) => allPosts().find((post) => post.id === id)?.status;

const row = (id: string, state: string) => ({ id: `${id}-x`, post_id: id, occurrence: "once", platform: "x", connection_id: "c1", state, error: null, publish_id: null, url: null, attempts: 1, due_at: new Date().toISOString(), updated_at: new Date().toISOString() });

async function scheduled(id: string, change: { at?: Date; repeat?: string } = {}) {
  const when = change.at ?? new Date();
  const problem = await createEvent({ id, allDay: false, calendarId: "posts", day: localDateKey(when), description: "Words", duration: 15, link: "", platforms: ["x"], accounts: {}, repeat: change.repeat ?? "", repeatEnd: "", start: timeOf(when), status: "scheduled", title: id });
  expect(problem).toBeUndefined();
}

beforeEach(async () => {
  shared.idb ??= new FakeIdb();
  shared.online = true;
  shared.handed = [];
  shared.rows = [];
  await hydrateCalendar();
});

describe("Post now that never reached the publisher", () => {
  test("becomes a draft, so it can't go by itself once it syncs", async () => {
    await scheduled("offline");
    shared.online = false;
    await expect(sendPost("offline", "user-1")).resolves.toBe("failed");
    expect(statusOf("offline")).toBe("draft");
    expect(shared.idb.rows("events").find((item) => item.id === "offline")?.status).toBe("draft");
  });

  test("Retry on that draft still hands it over", async () => {
    await scheduled("retried");
    shared.online = false;
    await sendPost("retried", "user-1");
    shared.online = true;
    shared.rows = [row("retried", "sent")];
    await expect(sendPost("retried", "user-1")).resolves.toBe("sent");
    expect(shared.handed).toEqual(["retried"]);
  });

  test("a repeating post keeps going: one failed Post now doesn't end the series", async () => {
    await scheduled("series", { repeat: "every:1:day" });
    shared.online = false;
    await sendPost("series", "user-1");
    expect(statusOf("series")).toBe("scheduled");
  });

  test("a post whose time is still ahead stays scheduled, and goes at that time", async () => {
    await scheduled("later", { at: new Date(Date.now() + 2 * 60 * 60_000) });
    shared.online = false;
    await sendPost("later", "user-1");
    expect(statusOf("later")).toBe("scheduled");
  });

  test("a repeating post stays scheduled for its next runs", async () => {
    await scheduled("series", { repeat: "weekday" });
    shared.online = false;
    await sendPost("series", "user-1");
    expect(statusOf("series")).toBe("scheduled");
  });

  test("one the publisher already has rows for stays as it is", async () => {
    await scheduled("known");
    rememberRows([row("known", "failed") as never]);
    shared.online = false;
    await sendPost("known", "user-1");
    expect(statusOf("known")).toBe("scheduled");
  });
});

describe("what fixes a failed post", () => {
  const failed = (error: string) => ({ state: "failed" as const, error, attempts: 4, at: new Date().toISOString() });
  // Each is the publisher's own words, from services/publisher.
  const cases: [string, ReturnType<typeof failureFix>][] = [
    ["Instagram needs a picture between 4:5 and 1.91:1. Crop it to fit, then post it again.", "edit"],
    ["Bluesky posts can be 300 characters. Shorten the caption for Bluesky.", "edit"],
    ["That video is too large for LinkedIn. It can be 200 MB.", "edit"],
    ["Pick who can watch on TikTok in the post.", "edit"],
    ["Pick which X account it goes out from, then post it.", "edit"],
    ["TikTok photo posts aren't switched on for plan.video yet. Post a video, or leave TikTok off this post.", "edit"],
    ["Threads takes videos up to 5 minutes. Trim the video, then post it again.", "edit"],
    ["Instagram couldn't use one of the post's files: bad. Check its format and length, then post it again.", "edit"],
    ["Instagram login expired. Connect the account again in Connections.", "reconnect"],
    ["Connect X in Connections, then post it.", "reconnect"],
    ["YouTube login expired. Connect the account again.", "reconnect"],
    ["Instagram didn't let plan.video post for this account. Connect it again in Connections.", "reconnect"],
    ["Instagram couldn't fetch the post's file in time. Retry it in a few minutes.", "retry"],
    ["X didn't confirm the post. Check your X profile, and post it again if it isn't there.", "retry"],
    ["This TikTok account has too many drafts waiting in its inbox. Post or delete some in TikTok, then retry.", "retry"],
    ["Set the TikTok account to private, then post again. A sandbox app can only post to a private account, as Only me.", "retry"],
    [OVER_PLAN, "retry"],
  ];
  test.each(cases)("%s → %s", (error, fix) => expect(failureFix(failed(error))).toBe(fix));
});
