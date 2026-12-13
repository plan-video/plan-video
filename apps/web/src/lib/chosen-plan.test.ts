/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, it, vi } from "vitest";

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { rememberCheckout, takeCheckout } = await import("./billing");

it("a plan picked on /pricing to start now, before signing in, still starts now after it", async () => {
  rememberCheckout({ plan: "pro", billing: "yearly", now: true });
  expect(await takeCheckout()).toEqual({ plan: "pro", billing: "yearly", accounts: undefined, now: true });
  rememberCheckout({ plan: "creator", billing: "monthly" });
  expect(await takeCheckout()).toEqual({ plan: "creator", billing: "monthly", accounts: undefined });
});
