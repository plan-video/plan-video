/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";
import { currencyFor } from "./plans";

test.each([
  ["Europe/Amsterdam", "eur"],
  ["Europe/London", "eur"],
  ["Asia/Nicosia", "eur"],
  ["Atlantic/Canary", "eur"],
  ["America/New_York", "usd"],
  ["Asia/Kolkata", "usd"],
  ["Atlantic/Bermuda", "usd"],
  ["Asia/Nicosia_Fake", "usd"],
  [undefined, "usd"],
] as const)("%s pays in %s", (zone, currency) => expect(currencyFor(zone)).toBe(currency));
