/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));

import { attention, gauges, networkHealth, networkSummaries, warnings, xSpend, type AdminReport } from "./admin";

function report(over: Partial<AdminReport> = {}): AdminReport {
  return {
    // 03:00 UTC: still the 20th in Pacific time, the 21st in UTC.
    at: "2026-11-21T03:00:00Z",
    deliveries: [],
    busiest: [],
    youtube_uploads_today: 0,
    x_posts_month: 0,
    x_links_month: 0,
    x_owners: [],
    caption_seconds_month: 0,
    people: 0,
    people_week: 0,
    plans: {},
    database_bytes: 0,
    api_usage: [],
    limits: [],
    networks: ["youtube", "x", "instagram"],
    health: { problems: [], lastPass: null },
    caps: { youtubeDailyUnits: 10_000, youtubeDailyUploads: 100, xPostsByLevel: { 1: 0, 2: 150, 3: 400, 4: 800 }, xLinksByLevel: { 1: 0, 2: 10, 3: 25, 4: 40 }, xPostsPerDay: 50 },
    prices: { xPost: 0.015, xLinkPost: 0.2, captionHour: 0.22 },
    costs: [],
    ...over,
  };
}

const row = (day: string, network: string, units = 0, limited = 0) => ({ day, network, kind: "upload", calls: 1, failed: 0, limited, units });

describe("admin numbers", () => {
  it("bills a post with a link at the link price only", () => {
    expect(xSpend(report({ x_posts_month: 100, x_links_month: 10 }))).toBeCloseTo(90 * 0.015 + 10 * 0.2);
  });

  it("reads YouTube's quota on its Pacific day and the others on the UTC day", () => {
    const networks = networkSummaries(
      report({ api_usage: [row("2026-11-20", "youtube", 1600), row("2026-11-21", "youtube", 50), row("2026-11-20", "x"), row("2026-11-21", "x")] }),
    );
    const youtube = networks.find((network) => network.id === "youtube")!;
    expect(youtube.meters[0]).toMatchObject({ used: 1600, limit: 10_000 });
    expect(youtube.meters[1]).toMatchObject({ label: "Uploads today, whole app", used: 0, limit: 100 });
    const uploading = networkSummaries(report({ api_usage: [{ day: "2026-11-20", network: "youtube", kind: "insert", calls: 85, failed: 0, limited: 0, units: 0 }] }));
    expect(uploading.find((network) => network.id === "youtube")!.meters[1]).toMatchObject({ used: 85, limit: 100 });
    expect(attention(report({ api_usage: [{ day: "2026-11-20", network: "youtube", kind: "insert", calls: 85, failed: 0, limited: 0, units: 0 }] }), uploading, null)).toContain("YouTube: Uploads today, whole app at 85%");
    expect(networks.find((network) => network.id === "x")!.calls).toBe(1);
    expect(networks.find((network) => network.id === "tiktok")!.configured).toBe(false);
  });

  it("warns about limits near full, refusals and late posts, the pressing first", () => {
    const busy = report({
      api_usage: [row("2026-11-20", "youtube", 9000)],
      busiest: [{ platform: "instagram", posts: 10 }],
      deliveries: [{ platform: "x", sent_day: 4, failed_day: 0, sent_week: 4, failed_week: 0, waiting: 2, overdue: 2 }],
      limits: [{ network: "x", label: "posts-24h", scope: "app", used: 10, limit: 100, resetAt: null, seenAt: "2026-11-21T02:00:00Z" }],
    });
    busy.api_usage.push(row("2026-11-21", "x", 0, 3));
    const warnings = attention(busy, networkSummaries(busy), { model: "m", usdPerMillion: 0.1, spent: 90, budget: 100, freeSpent: 0, resetsAt: null });
    expect(warnings[0]).toBe("X: 2 posts are over 15 minutes late");
    expect(warnings).toContain("YouTube: Quota today at 90%");
    expect(warnings).toContain("X refused 3 calls for a limit today");

    const turnedDown = report({ deliveries: [{ platform: "x", sent_day: 0, failed_day: 3, refused_day: 3, sent_week: 0, failed_week: 3, waiting: 0, overdue: 0 }] });
    expect(attention(turnedDown, networkSummaries(turnedDown), null), "a plan limit turning posts down isn't X failing").toEqual([]);
    const failing = report({ deliveries: [{ platform: "x", sent_day: 0, failed_day: 3, refused_day: 2, sent_week: 0, failed_week: 3, waiting: 0, overdue: 0 }] });
    expect(attention(failing, networkSummaries(failing), null)).toEqual(["X: 1 posts failed and 0 went out in 24 hours"]);
    expect(warnings).toContain("Assistant: 90% of today's spending cap used");
    expect(warnings.some((warning) => warning.startsWith("Instagram"))).toBe(false);

    const credits = { tier: "creator", status: "active", used: 95, limit: 100, resetsAt: null };
    expect(attention(busy, networkSummaries(busy), null, credits)).toContain("ElevenLabs: 95% of this period's credits used");
    expect(attention(busy, networkSummaries(busy), null, { ...credits, used: 10 }).some((warning) => warning.startsWith("ElevenLabs"))).toBe(false);
  });

  it("puts a checkout Stripe refused this week first, since nobody else hears of it", () => {
    const conversion = { checkout_failures_week: 2, checkout_failures_month: 2, checkout_failure_last: { at: "2026-11-21T02:00:00Z", plan: "pro", message: "No such price." } };
    const failing = report({ conversion: conversion as AdminReport["conversion"] });
    expect(attention(failing, networkSummaries(failing), null)[0]).toBe("Checkout: 2 failed in the last 7 days. Last: No such price.");
    const quiet = report({ conversion: { ...conversion, checkout_failures_week: 0 } as AdminReport["conversion"] });
    expect(attention(quiet, networkSummaries(quiet), null).some((warning) => warning.startsWith("Checkout"))).toBe(false);
  });

  it("warns when the server's memory, disk, a service's memory cap or Hetzner's included traffic is nearly used", () => {
    const GB = 1e9;
    const machine = {
      host: "plan-video",
      cores: 2,
      load: [0.4, 0.5, 0.6],
      memory: { total: 4 * GB, free: 0.4 * GB },
      disk: { total: 80 * GB, free: 40 * GB },
      uptime: 86_400,
      services: [
        { name: "publisher", memory: 0.9 * GB, max: GB },
        { name: "caddy", memory: 0.9 * GB, max: null },
      ],
    };
    const hetzner = {
      name: "plan-video",
      status: "running",
      type: "cpx22",
      cores: 2,
      memoryGb: 4,
      diskGb: 80,
      location: "Nuremberg",
      traffic: { out: 17e12, in: 1e12, included: 20e12 },
      cpu: null,
      backups: { window: null, count: null, latest: null, sizeGb: 0 },
      price: null,
    };
    const full = report({ server: { machine, hetzner } });
    const warnings = attention(full, networkSummaries(full), null);
    expect(warnings).toEqual(["Server: Memory in use at 90%", "Server: publisher is using 90% of its memory cap", "Hetzner: 85% of this month's included traffic used"]);

    // Fullest first, calm ones included; YouTube's quota and uploads are unused, so they're left out.
    const listed = gauges(full, networkSummaries(full), null).map(({ source, meter }) => `${source}: ${meter.label}`);
    expect(listed).toEqual(["Server: Memory in use", "Server: publisher", "Hetzner: Traffic out this month", "Server: Disk in use", "Server: Load, last 5 minutes"]);

    const calm = report({ server: { machine: { ...machine, memory: { total: 4 * GB, free: 3 * GB }, services: [] }, hetzner: { problem: "refused" } } });
    expect(attention(calm, networkSummaries(calm), null)).toEqual([]);
    expect(attention(report(), networkSummaries(report()), null)).toEqual([]);
  });

  it("uses Instagram's and Threads' own limits when Meta gave them, and the documented ones otherwise", () => {
    const live = report({
      busiest: [{ platform: "instagram", posts: 10 }, { platform: "threads", posts: 2 }],
      publishing: {
        instagram: { checked: 2, failed: 0, posts: { used: 48, total: 100 } },
        threads: { checked: 0, failed: 1, posts: null },
      },
    });
    const networks = networkSummaries(live);
    expect(networks.find((network) => network.id === "instagram")!.meters).toEqual([{ label: "Fullest account's posts, 24 hours", used: 48, limit: 100, unit: "count" }]);
    expect(networks.find((network) => network.id === "threads")!.meters).toEqual([{ label: "Busiest account, 24 hours (estimate)", used: 2, limit: 250, unit: "count" }]);
  });

  it("says how each network is doing, worst first, without blaming it for plan limits", () => {
    const day = report({
      networks: ["x", "youtube", "tiktok", "instagram"],
      deliveries: [
        { platform: "x", sent_day: 0, failed_day: 3, refused_day: 3, sent_week: 0, failed_week: 3, waiting: 0, overdue: 0 },
        { platform: "youtube", sent_day: 2, failed_day: 1, sent_week: 2, failed_week: 1, waiting: 0, overdue: 0 },
        { platform: "tiktok", sent_day: 0, failed_day: 2, sent_week: 0, failed_week: 2, waiting: 0, overdue: 0 },
        { platform: "instagram", sent_day: 5, failed_day: 0, sent_week: 5, failed_week: 0, waiting: 0, overdue: 1 },
      ],
    });
    const health = Object.fromEntries(networkSummaries(day).map((network) => [network.id, networkHealth(network)]));
    expect(health.x).toEqual({ level: "idle", text: "Only plan limits" });
    expect(health.youtube).toEqual({ level: "near", text: "Some failed" });
    expect(health.tiktok).toEqual({ level: "broken", text: "Failing" });
    expect(health.instagram).toEqual({ level: "broken", text: "Late" });
    expect(health.linkedin).toEqual({ level: "idle", text: "Not set up" });
  });

  it("tells what's broken apart from what's only near a limit", () => {
    const late = report({
      api_usage: [row("2026-11-20", "youtube", 9000)],
      deliveries: [{ platform: "x", sent_day: 4, failed_day: 0, sent_week: 4, failed_week: 0, waiting: 2, overdue: 2 }],
    });
    expect(warnings(late, networkSummaries(late), null)).toEqual([
      { text: "X: 2 posts are over 15 minutes late", level: "broken" },
      { text: "YouTube: Quota today at 90%", level: "near" },
    ]);
  });
});
