/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import { intlLocale, msg, t } from "./i18n";

export type Billing = "monthly" | "yearly";

export type Plan = {
  /** As the billing service names it; the access level is the index in PLANS plus one. */
  id: "free" | "creator" | "pro" | "agency";
  name: string;
  text: string;
  /** A month, for each billing period, in the currency shown: the same number in dollars and euros, India's own in rupees. */
  price: Record<Billing, number>;
  builds?: string;
  /**
   * Each kind of line sits at the same index on every plan, as the pricing page sets them side by side:
   * Clip Studio, VOD Studio, the video editor, posts, X, accounts, storage, then the rest. A plan lists only what it adds to the one below.
   */
  features: string[];
  recommended?: boolean;
  /** Across all workspaces. services/publisher/accounts.mjs must match. */
  accounts: number;
  /** Auto-captions a month. MONTHLY_HOURS in services/transcribe/handler.mjs must match. */
  captionHours: number;
  /** Streams Clip Studio finds clips in: a month on paid plans, ever on Free. SCANS_BY_LEVEL in services/clips/handler.mjs must match. */
  clipScans: number;
  /** Twitch streams VOD Studio sends to YouTube a month, or on Free ever. private.vod_allowance in the latest migration that defines it must match. */
  vodStreams: number;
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
/** Streams VOD Studio sends during the trial, whatever the plan. private.vod_allowance must match. */
export const TRIAL_VOD_STREAMS = 5;
/** Posts to X during a trial, whatever the plan. X_TRIAL in services/publisher/plans.mjs must match. */
export const TRIAL_X_POSTS = { posts: 25, links: 5 };
/** Streams a month on top of the plan's for starting it without the free trial, while it lasts. START_BONUS_SCANS in services/billing/handler.mjs must match. */
export const START_BONUS_SCANS = 10;

const [scheduledLimit, setScheduledLimit] = createSignal<number | undefined>();

/** Undefined means no limit: a paid plan, or a plan not known yet. context/auth.tsx sets it. */
export { scheduledLimit, setScheduledLimit };

const [accountsLimit, setAccountsLimit] = createSignal<number | undefined>();

/** Undefined until the plan is known. context/auth.tsx sets it. */
export { accountsLimit, setAccountsLimit };

export const YEARLY_PERCENT = "20%";

export const YEARLY_SAVING = msg("(-20% off)");

export type Currency = "usd" | "eur" | "inr";

/** Europe's time zones, Cyprus's and the Atlantic islands that belong to European countries. */
const EUROPE = /^(Europe\/|Asia\/(Nicosia|Famagusta)$|Atlantic\/(Canary|Madeira|Azores|Faroe|Reykjavik)$|Arctic\/)/;

const INDIA = /^Asia\/(Kolkata|Calcutta)$/;

/** Europe pays in euros, India in rupees and everyone else in dollars. Without a browser (the build), dollars. */
export function currencyFor(timeZone: string | undefined): Currency {
  if (timeZone && EUROPE.test(timeZone)) return "eur";
  return timeZone && INDIA.test(timeZone) ? "inr" : "usd";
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
  if (code === "usd" || code === "eur" || code === "inr") setCurrencySignal(code);
}

/** India pays about the dollar price, in rupees so UPI can pay it. services/billing/scripts/setup-stripe.mjs must match. */
function local<T>(dollarsOrEuros: T, rupees: T): T {
  return currency() === "inr" ? rupees : dollarsOrEuros;
}

/** Agency's accounts past the 100 it includes, a month, billed monthly or yearly alike. */
export function extraAccountPrice(): number {
  return local(1, 99);
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: msg("Free"),
    text: msg("For trying it out."),
    price: { monthly: 0, yearly: 0 },
    accounts: 3,
    captionHours: 0.25,
    clipScans: 1,
    vodStreams: 1,
    features: [
      msg("Clip Studio, 1 stream to try"),
      msg("VOD Studio, 1 stream to try"),
      msg("Video editor, with a watermark"),
      msg("10 posts a month"),
      msg("Every network but X"),
      msg("3 social accounts"),
      msg("5 GB storage"),
      msg("Posts, carousels, stories and videos"),
      msg("Multiple accounts per network"),
    ],
  },
  {
    id: "creator",
    name: msg("Creator"),
    text: msg("For creators who post every day."),
    get price() {
      return local({ monthly: 19, yearly: 15 }, { monthly: 1999, yearly: 1599 });
    },
    accounts: 15,
    captionHours: 10,
    clipScans: 30,
    vodStreams: 30,
    builds: msg("Free"),
    features: [
      msg("Clip Studio, 30 streams a month"),
      msg("VOD Studio, 30 streams a month"),
      msg("Video editor, 4K with no watermark"),
      msg("Unlimited posts per month"),
      msg("150 posts to X a month"),
      msg("15 social accounts"),
      msg("50 GB storage"),
      msg("Bulk and CSV scheduling"),
      msg("Templates and saved captions"),
      msg("Client preview links"),
      msg("Client connect links"),
    ],
    recommended: true,
  },
  {
    id: "pro",
    name: msg("Pro"),
    text: msg("For running several brands."),
    get price() {
      return local({ monthly: 39, yearly: 31 }, { monthly: 4199, yearly: 3299 });
    },
    accounts: 40,
    captionHours: 20,
    clipScans: 100,
    vodStreams: 100,
    builds: msg("Creator"),
    features: [msg("Clip Studio, 100 streams a month"), msg("VOD Studio, 100 streams a month"), msg("Unlimited team members"), msg("400 posts to X a month"), msg("40 social accounts"), msg("150 GB storage")],
  },
  {
    id: "agency",
    name: msg("Agency"),
    text: msg("For agencies and clients."),
    get price() {
      return local({ monthly: 99, yearly: 79 }, { monthly: 10599, yearly: 8399 });
    },
    accounts: 100,
    captionHours: 40,
    clipScans: 200,
    vodStreams: 200,
    builds: msg("Pro"),
    features: [msg("Clip Studio, 200 streams a month"), msg("VOD Studio, 200 streams a month"), msg("100 social accounts, then {price} each"), msg("800 posts to X a month"), msg("250 GB storage")],
    extraAccounts: {
      included: 100,
      get price() {
        return extraAccountPrice();
      },
    },
  },
];

export const FREE = PLANS[0]!;

/** What Creator is sold with: the streams a month, and the price that goes with them. The first is the plan as it starts. */
const STREAM_PRICES: { streams: number; price: Record<Billing, number>; rupees: Record<Billing, number> }[] = [
  { streams: 20, price: { monthly: 15, yearly: 12 }, rupees: { monthly: 1599, yearly: 1299 } },
  { streams: 30, price: { monthly: 20, yearly: 16 }, rupees: { monthly: 2099, yearly: 1699 } },
  { streams: 50, price: { monthly: 29, yearly: 23 }, rupees: { monthly: 3099, yearly: 2499 } },
  { streams: 100, price: { monthly: 49, yearly: 39 }, rupees: { monthly: 5199, yearly: 4199 } },
  { streams: 200, price: { monthly: 89, yearly: 71 }, rupees: { monthly: 9499, yearly: 7599 } },
];

export const STREAM_STEPS = STREAM_PRICES.map((step) => step.streams);

/** Creator as it's sold, with this many streams a month. PLANS has Creator, Pro and Agency as people bought them before. */
export function creatorWith(streams: number): Plan {
  const step = STREAM_PRICES.find((item) => item.streams >= streams) ?? STREAM_PRICES.at(-1)!;
  return {
    id: "creator",
    name: msg("Creator"),
    text: msg("For creators who post every day."),
    get price() {
      return local(step.price, step.rupees);
    },
    accounts: 15,
    captionHours: 10,
    clipScans: step.streams,
    vodStreams: step.streams,
    features: [],
  };
}

export const CREATOR = creatorWith(STREAM_STEPS[0]!);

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
  return t(source, { price: formatPrice(extraAccountPrice()) });
}

/** Every price exists in all three: services/billing/scripts/setup-stripe.mjs makes them. */
export function formatPrice(amount: number): string {
  return new Intl.NumberFormat(intlLocale("en"), { style: "currency", currency: currency().toUpperCase(), currencyDisplay: "narrowSymbol", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
}

/**
 * UPI AutoPay takes at most ₹15,000 a charge, and Managed Payments can't leave UPI out, so a bigger
 * rupee plan starts without a trial: Stripe then offers cards only. services/billing must match.
 */
export const UPI_MAX_RUPEES = 15_000;

/** Whether this plan can start with a free trial, for someone who still has one. */
export function trialFits(plan: Plan, billing: Billing, accounts?: number): boolean {
  return currency() !== "inr" || planPrice(plan, billing, accounts) * (billing === "yearly" ? 12 : 1) <= UPI_MAX_RUPEES;
}

/** priceNote for someone who can still start a free trial. */
export function trialNote(plan: Plan, billing: Billing, accounts?: number): string {
  if (billing === "yearly") return t("Free for {count} days, then {price} billed yearly", { count: TRIAL_DAYS, price: formatPrice(planPrice(plan, billing, accounts) * 12) });
  return t("Free for {count} days, then billed monthly", { count: TRIAL_DAYS });
}

/** When a free trial started today first charges. */
export const trialChargeDate = () => new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric" }).format(Date.now() + TRIAL_DAYS * 86_400_000);

/** What starting a free trial today charges, and when the first charge comes. */
export function trialCharge(plan: Plan, billing: Billing, accounts?: number): string {
  const first = planPrice(plan, billing, accounts) * (billing === "yearly" ? 12 : 1);
  return t("{free} today, {price} on {date}. Cancel anytime.", { free: formatPrice(0), price: formatPrice(first), date: trialChargeDate() });
}

/** What a free trial holds back, said wherever the trial is offered. */
export function trialLimits(): string {
  const hours = new Intl.NumberFormat(intlLocale(), { style: "unit", unit: "hour", unitDisplay: "long" }).format(TRIAL_CAPTION_HOURS);
  return t("During the free trial: {hours} of auto-captions, clips from {streams} streams and {posts} posts to X. One trial per card.", {
    hours,
    streams: TRIAL_CLIP_SCANS,
    posts: TRIAL_X_POSTS.posts,
  });
}

export function priceNote(plan: Plan, billing: Billing, accounts?: number): string {
  const price = planPrice(plan, billing, accounts);
  if (!price) return t("Free forever, no card needed");
  return billing === "yearly" ? t("{price} billed yearly", { price: formatPrice(price * 12) }) : t("Billed monthly");
}
