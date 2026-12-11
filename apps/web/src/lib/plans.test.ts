/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";
import { PLANS, currencyFor, planPrice, setCurrency, trialFits } from "./plans";

test.each([
  ["Europe/Amsterdam", "eur"],
  ["Europe/London", "eur"],
  ["Asia/Nicosia", "eur"],
  ["Atlantic/Canary", "eur"],
  ["America/New_York", "usd"],
  ["Asia/Kolkata", "inr"],
  ["Asia/Calcutta", "inr"],
  ["Asia/Karachi", "usd"],
  ["Atlantic/Bermuda", "usd"],
  ["Asia/Nicosia_Fake", "usd"],
  [undefined, "usd"],
] as const)("%s pays in %s", (zone, currency) => expect(currencyFor(zone)).toBe(currency));

test("a rupee charge above UPI's ₹15,000 starts without a trial", () => {
  const [, creator, pro, agency] = PLANS;
  setCurrency("inr");
  expect(planPrice(creator!, "monthly")).toBe(1999);
  expect(trialFits(creator!, "monthly")).toBe(true);
  expect(trialFits(pro!, "yearly")).toBe(false);
  expect(trialFits(agency!, "monthly")).toBe(true);
  expect(trialFits(agency!, "yearly")).toBe(false);
  expect(trialFits(agency!, "monthly", 400)).toBe(false);
  setCurrency("usd");
  expect(planPrice(creator!, "monthly")).toBe(19);
  expect(trialFits(agency!, "yearly")).toBe(true);
});
