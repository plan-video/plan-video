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

it("a plan picked on /pricing before signing in is still picked after it, once", async () => {
  rememberCheckout({ plan: "creator", billing: "yearly", streams: 50 });
  expect(await takeCheckout()).toEqual({ plan: "creator", billing: "yearly", accounts: undefined, streams: 50 });
  expect(await takeCheckout()).toBeNull();
});
