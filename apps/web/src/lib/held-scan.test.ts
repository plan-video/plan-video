/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { holdScan, takeHeldScan } = await import("./held-scan");

const scan = { link: "https://www.twitch.tv/videos/1", again: false, trial: true, find: "viral" as const, range: { from: 60, to: 600 } };
const HOUR = 60 * 60_000;

describe("the stream held across Checkout", () => {
  it("starts one scan for the person who left, once", () => {
    holdScan("u1", scan, 0);
    expect(takeHeldScan("u2", HOUR)).toBeNull();
    expect(takeHeldScan("u1", HOUR)).toEqual(scan);
    expect(takeHeldScan("u1", HOUR)).toBeNull();
  });

  it("is dropped once it's from an earlier checkout", () => {
    holdScan("u1", scan, 0);
    expect(takeHeldScan("u1", 4 * HOUR)).toBeNull();
    expect(stored.size).toBe(0);
  });

  it("is dropped when what's saved isn't one", () => {
    stored.set("clips-held-scan:u1", "{not json");
    expect(takeHeldScan("u1", 0)).toBeNull();
    stored.set("clips-held-scan:u1", JSON.stringify({ link: 5, at: 0 }));
    expect(takeHeldScan("u1", 0)).toBeNull();
  });
});
