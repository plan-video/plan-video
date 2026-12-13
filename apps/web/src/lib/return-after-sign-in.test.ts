/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { rememberReturn, takeReturn } from "./return-after-sign-in";

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

const roundTrip = (path: string) => {
  rememberReturn(path);
  return takeReturn();
};

describe("return after sign-in", () => {
  it("brings a stream link pasted on the homepage through sign-up", () => {
    const path = `/dashboard?dashboard=clips&link=${encodeURIComponent("https://www.twitch.tv/videos/123456789?t=1h&x=#y")}`;
    expect(roundTrip(path)).toBe(path);
    expect(roundTrip("/dashboard?dashboard=clips")).toBe("/dashboard?dashboard=clips");
  });

  it("brings a plan picked on the pricing page to Billing, where its checkout resumes", () => {
    expect(roundTrip("/dashboard?dashboard=billing")).toBe("/dashboard?dashboard=billing");
  });

  it("ignores anywhere else", () => {
    expect(roundTrip("//evil.example/dashboard?dashboard=clips")).toBeNull();
    expect(roundTrip("/dashboard?dashboard=account")).toBeNull();
    expect(roundTrip("/dashboard?dashboard=billing&next=//evil.example")).toBeNull();
    expect(roundTrip("/dashboard?dashboard=clips&link=a&dashboard=billing")).toBeNull();
    expect(roundTrip("/dashboard?dashboard=clips#x")).toBeNull();
  });
});
