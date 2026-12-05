/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { intlLocale, msg, t } from "./i18n";

export type Billing = "monthly" | "yearly";

export const EXTRA_ACCOUNT_PRICE = 1;

export type Plan = {
  /** As the billing service names it; the access level is the index in PLANS plus one. */
  id: "free" | "creator" | "pro" | "agency";
  name: string;
  text: string;
  /** A month, for each billing period, in dollars or euros: the same number in both. */
  price: Record<Billing, number>;
  builds?: string;
  /**
   * Every plan lists the same things in the same order, so the pricing page sets them side
   * by side: accounts and storage, posts, networks, posting, Clip Studio and the editor, then the rest.
   */
  features: string[];
  popular?: boolean;
  /** Across all workspaces. services/publisher/accounts.mjs must match. */
  accounts: number;
  /** Auto-captions a month. MONTHLY_HOURS in services/transcribe/handler.mjs must match. */
  captionHours: number;
  /** Streams Clip Studio finds clips in: a month on paid plans, ever on Free. SCANS_BY_LEVEL in services/clips/handler.mjs must match. */
  clipScans: number;
  extraAccounts?: { included: number; price: number };
};

/** Networks only paid plans can connect: X charges for posting through its API. */
export const PAID_NETWORKS: ReadonlySet<string> = new Set(["x"]);

/** Posts the Free plan sends in 30 days, each account a post goes to counted once. services/publisher/plans.mjs must match. */
export const FREE_POSTS_PER_MONTH = 10;

/** Paid plans' free trial, for anyone who has never had one; services/billing gives it. */
export const TRIAL_DAYS = 7;
/** Auto-captions during a trial, whatever the plan. TRIAL_HOURS in services/transcribe/handler.mjs must match. */
export const TRIAL_CAPTION_HOURS = 1;
/** Streams a trial finds clips in on top of Free's, whatever the plan. TRIAL_SCANS in services/clips/handler.mjs must match. */
export const TRIAL_CLIP_SCANS = 5;
/** Posts to X during a trial, whatever the plan. X_TRIAL in services/publisher/plans.mjs must match. */
export const TRIAL_X_POSTS = { posts: 25, links: 5 };

const [scheduledLimit, setScheduledLimit] = createSignal<number | undefined>();

/** Undefined means no limit: a paid plan, or a plan not known yet. context/auth.tsx sets it. */
export { scheduledLimit, setScheduledLimit };

const [accountsLimit, setAccountsLimit] = createSignal<number | undefined>();

/** Undefined until the plan is known. context/auth.tsx sets it. */
export { accountsLimit, setAccountsLimit };

export const YEARLY_PERCENT = "20%";

export const YEARLY_SAVING = msg("(-20% off)");

export const PLANS: Plan[] = [
  {
    id: "free",
    name: msg("Free"),
    text: msg("For trying it out."),
    price: { monthly: 0, yearly: 0 },
    accounts: 3,
    captionHours: 0.25,
    clipScans: 1,
    features: [
      msg("3 social accounts"),
      msg("5 GB storage"),
      msg("10 posts a month"),
      msg("Every network but X"),
      msg("Posts, carousels, stories and videos"),
      msg("Clip Studio finds clips in 1 stream"),
      msg("Built-in video editor, 1080p export"),
      msg("Multiple accounts per network"),
    ],
  },
  {
    id: "creator",
    name: msg("Creator"),
    text: msg("For creators who post every day."),
    price: { monthly: 19, yearly: 15 },
    accounts: 15,
    captionHours: 10,
    clipScans: 30,
    builds: msg("Free"),
    features: [
      msg("15 social accounts"),
      msg("50 GB storage"),
      msg("Unlimited posts per month"),
      msg("All networks, X included"),
      msg("Bulk and CSV scheduling"),
      msg("Clip Studio finds clips in 30 streams a month"),
      msg("4K video export"),
      msg("Templates and saved captions"),
      msg("Client preview links"),
      msg("Client connect links"),
    ],
  },
  {
    id: "pro",
    name: msg("Pro"),
    text: msg("For running several brands."),
    price: { monthly: 39, yearly: 31 },
    accounts: 40,
    captionHours: 20,
    clipScans: 100,
    builds: msg("Creator"),
    features: [msg("40 social accounts"), msg("150 GB storage"), msg("Unlimited posts per month"), msg("Clip Studio finds clips in 100 streams a month"), msg("Unlimited team members")],
    popular: true,
  },
  {
    id: "agency",
    name: msg("Agency"),
    text: msg("For agencies and clients."),
    price: { monthly: 79, yearly: 63 },
    accounts: 100,
    captionHours: 40,
    clipScans: 200,
    builds: msg("Pro"),
    features: [msg("100 social accounts, then {price} each"), msg("250 GB storage"), msg("Unlimited posts per month"), msg("Clip Studio finds clips in 200 streams a month"), msg("Unlimited team members")],
    extraAccounts: { included: 100, price: EXTRA_ACCOUNT_PRICE },
  },
];

/** The plan for a user_data.access_level: 1 Free, 2 Creator, 3 Pro, 4 Agency. */
export function planOfLevel(level: number): Plan {
  return PLANS[Math.min(PLANS.length, Math.max(1, Math.trunc(level) || 1)) - 1];
}

export function accountLimit(level: number, extra = 0): number {
  return planOfLevel(level).accounts + Math.max(0, Math.trunc(extra) || 0);
}

/** Accounts past the included ones cost the same billed monthly or yearly. */
export function planPrice(plan: Plan, billing: Billing, accounts?: number): number {
  const extra = plan.extraAccounts;
  const added = extra && accounts ? Math.max(0, accounts - extra.included) * extra.price : 0;
  return plan.price[billing] + added;
}

/** Plan text that names the price of one more account, which is "{price}" in the words. */
export function planWords(source: string): string {
  return t(source, { price: formatPrice(EXTRA_ACCOUNT_PRICE) });
}

export type Currency = "usd" | "eur";

/** Europe's time zones, Cyprus's and the Atlantic islands that belong to European countries. */
const EUROPE = /^(Europe\/|Asia\/(Nicosia|Famagusta)$|Atlantic\/(Canary|Madeira|Azores|Faroe|Reykjavik)$|Arctic\/)/;

/** Europe pays in euros and everyone else in dollars. Without a browser (the build), dollars. */
export function currencyFor(timeZone: string | undefined): Currency {
  return timeZone && EUROPE.test(timeZone) ? "eur" : "usd";
}

function startingCurrency(): Currency {
  if (!(globalThis as { document?: unknown }).document) return "usd";
  try {
    return currencyFor(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return "usd";
  }
}

const [currency, setCurrencySignal] = createSignal<Currency>(startingCurrency());

export { currency };

/** Someone who has paid before keeps the currency Stripe bills them in. */
export function setCurrency(code: string | null | undefined): void {
  if (code === "usd" || code === "eur") setCurrencySignal(code);
}

/** Every price exists in both: services/billing/scripts/setup-stripe.mjs makes them. */
export function formatPrice(amount: number): string {
  return new Intl.NumberFormat(intlLocale("en"), { style: "currency", currency: currency().toUpperCase(), currencyDisplay: "narrowSymbol", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
}

/** priceNote for someone who can still start a free trial. */
export function trialNote(plan: Plan, billing: Billing, accounts?: number): string {
  if (billing === "yearly") return t("Free for {count} days, then {price} billed yearly", { count: TRIAL_DAYS, price: formatPrice(planPrice(plan, billing, accounts) * 12) });
  return t("Free for {count} days, then billed monthly", { count: TRIAL_DAYS });
}

/** What a free trial holds back, said wherever the trial is offered. */
export function trialLimits(): string {
  const hours = new Intl.NumberFormat(intlLocale(), { style: "unit", unit: "hour", unitDisplay: "long" }).format(TRIAL_CAPTION_HOURS);
  return t("The free trial has everything in the plan, with {hours} of auto-captions, clips found in {streams} streams and {posts} posts to X ({links} with a link). One trial per card.", {
    hours,
    streams: TRIAL_CLIP_SCANS,
    posts: TRIAL_X_POSTS.posts,
    links: TRIAL_X_POSTS.links,
  });
}

export function priceNote(plan: Plan, billing: Billing, accounts?: number): string {
  const price = planPrice(plan, billing, accounts);
  if (!price) return t("Free forever, no card needed");
  return billing === "yearly" ? t("{price} billed yearly", { price: formatPrice(price * 12) }) : t("Billed monthly");
}
