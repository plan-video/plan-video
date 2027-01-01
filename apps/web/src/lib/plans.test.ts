/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { readFileSync, readdirSync } from "node:fs";

import { expect, test } from "vitest";
import { PLANS, STREAM_STEPS, TRIAL_VOD_STREAMS, creatorWith, currencyFor, planPrice, setCurrency, trialFits } from "./plans";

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
  expect(planPrice(creator!, "monthly")).toBe(1599);
  expect(trialFits(creator!, "monthly")).toBe(true);
  expect(trialFits(pro!, "yearly")).toBe(false);
  expect(trialFits(agency!, "monthly")).toBe(true);
  expect(trialFits(agency!, "yearly")).toBe(false);
  expect(trialFits(agency!, "monthly", 400)).toBe(false);
  setCurrency("usd");
  expect(planPrice(creator!, "monthly")).toBe(15);
  expect(trialFits(agency!, "yearly")).toBe(true);
});

test.each(["usd", "inr"] as const)("more streams cost more a month but less each, in %s", (currency) => {
  setCurrency(currency);
  for (const billing of ["monthly", "yearly"] as const) {
    const prices = STREAM_STEPS.map((streams) => planPrice(creatorWith(streams), billing));
    const each = STREAM_STEPS.map((streams, step) => prices[step]! / streams);
    expect(prices).toEqual([...new Set(prices)].sort((a, b) => a - b));
    expect(each).toEqual([...new Set(each)].sort((a, b) => b - a));
  }
  setCurrency("usd");
});

test("plan prices are the ones setup-stripe.mjs makes in Stripe", () => {
  const script = readFileSync(new URL("../../../../services/billing/scripts/setup-stripe.mjs", import.meta.url), "utf8");
  const made = (pattern: RegExp) => Object.fromEntries([...script.matchAll(pattern)].map(([, id, ...prices]) => [id!.toLowerCase(), prices.map(Number)]));
  const amounts = String.raw`monthly: (\d+), yearly: (\d+), rupees: \{ monthly: (\d+), yearly: (\d+) \}`;
  const prices = (plan: (typeof PLANS)[number]) => {
    setCurrency("usd");
    const { monthly, yearly } = plan.price;
    setCurrency("inr");
    return [monthly, yearly, plan.price.monthly, plan.price.yearly];
  };
  const before = Object.fromEntries(PLANS.filter((plan) => plan.id !== "free").map((plan) => [plan.id, prices(plan)]));
  const sold = Object.fromEntries(STREAM_STEPS.map((streams) => [streams, prices(creatorWith(streams))]));
  setCurrency("usd");
  expect(before).toEqual(made(new RegExp(String.raw`\{ name: "(\w+)", ${amounts}`, "g")));
  expect(sold).toEqual(made(new RegExp(String.raw`(\d+): \{ ${amounts}`, "g")));
});

test("VOD Studio's streams a month are the ones the database allows", () => {
  const folder = new URL("../../../../supabase/migrations/", import.meta.url);
  const latest = readdirSync(folder).sort().filter((name) => readFileSync(new URL(name, folder), "utf8").includes("function private.vod_allowance(")).at(-1)!;
  const sql = readFileSync(new URL(latest, folder), "utf8");
  const start = sql.indexOf("function private.vod_allowance(");
  const allowance = sql.slice(start, sql.indexOf("$$;", start));
  const [, free, creator, pro, agency] = /when 1 then (\d+) when 2 then (\d+) when 3 then (\d+) else (\d+)/.exec(allowance) ?? [];
  expect(PLANS.map((plan) => plan.vodStreams)).toEqual([free, creator, pro, agency].map(Number));
  expect(allowance).toContain(`least(${TRIAL_VOD_STREAMS}, x)`);
  for (const plan of PLANS.slice(1)) expect(plan.features).toContain(`VOD Studio, ${plan.vodStreams} streams a month`);
  expect(PLANS[0]!.features).toContain(`VOD Studio, ${PLANS[0]!.vodStreams} stream to try`);
});
