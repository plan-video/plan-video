/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { toast } from "somoto";

import { track } from "./analytics";
import { t } from "./i18n";
import { currency, setCurrency, type Billing } from "./plans";
import { supabase } from "./supabase";

export type PaidPlan = "creator" | "pro" | "agency";

export const LEVEL_OF_PLAN: Record<PaidPlan, number> = { creator: 2, pro: 3, agency: 4 };

/** Amounts are in cents, times in ms. */
export type BillingSummary = {
  plan: PaidPlan;
  billingPeriod: "month" | "year";
  amount: number;
  currency: string;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
  status: "active" | "trialing" | "past_due";
  /** Accounts bought past the ones Agency includes; 0 on the other plans. */
  extraAccounts: number;
  /** The streams a month Creator was bought with; left out for a plan from before they were picked. */
  streams?: number;
  /** A cheaper plan (or monthly instead of yearly) waiting for the renewal. */
  scheduled: ScheduledChange | null;
  /** When the free trial ends and the first charge is made; null outside a trial, and for a gifted plan. */
  trialEnd: number | null;
  /** Stripe's page for an overdue bill: retries never pass a bank's check, and a new card doesn't pay it. */
  payUrl: string | null;
  /** The first charge after the trial is unpaid, so the plan waits for it (the account is on Free). */
  owed: boolean;
};

/** Money off the first months, emailed when a free trial ended unpaid and taken off at checkout until `until` (ms). */
export type ComebackOffer = { percent: number; until: number };

/** `at` is in ms. */
export type ScheduledChange = { plan: PaidPlan; billing: Billing; streams?: number; at: number };

/** `accounts` is for Agency with more than it includes, `streams` for Creator. */
export type ChosenPlan = { plan: PaidPlan; billing: Billing; accounts?: number; streams?: number };

/** Where the checkout was started, for analytics. */
export type CheckoutFrom = "plans" | "site" | "clips_limit" | "watermark" | "clips_offer" | "vods_limit" | "timeline_export" | "own_styles";

export type CheckoutResult = { scheduled?: ScheduledChange; updated?: boolean };

export type BillingAddress = {
  legalName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type PaymentMethod = { brand: string; last4: string; expMonth: number; expYear: number };

export type BillingInfo = {
  email: string;
  address: BillingAddress | null;
  taxId: string | null;
  paymentMethod: PaymentMethod | null;
  billingPeriod: "month" | "year" | null;
};

export type RawInvoice = {
  id: string;
  status: string | null;
  total: number;
  currency: string;
  dueDate: number;
  hostedUrl: string | null;
};

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) throw new Error(t("Sign in to manage your plan."));
  let response: Response;
  try {
    response = await fetch(`/api/billing/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(t("Couldn't reach billing. Try again in a moment."));
  }
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error || t("Payments aren't available right now. Try again in a moment."));
  return payload;
}

/**
 * Both null for someone who has never paid. `trialDays` is 0 once someone has had a plan.
 * `currency` is the one Stripe bills them in, null before the first payment; prices are shown in it from then on.
 */
export async function billingAccount() {
  const account = await call<{ summary: BillingSummary | null; info: BillingInfo | null; trialDays: number; currency?: string | null; comeback?: ComebackOffer | null }>("GET", "account");
  setCurrency(account.currency);
  return account;
}

export function listInvoices() {
  return call<RawInvoice[]>("GET", "invoices");
}

/**
 * A change charged now waits for its payment when the bank wants it confirmed (3D Secure) or declines:
 * the person pays on Stripe's page for that invoice, which can ask. True when the page is leaving for it.
 */
function leaveToPay(pay: string | undefined): boolean {
  if (!pay) return false;
  window.location.href = pay;
  return true;
}

/**
 * `now` skips the free trial someone could have had, for START_BONUS_SCANS more streams a month.
 * Upgrades leave for Stripe and resolve null; a downgrade is set for the renewal; Agency with extra accounts
 * going yearly is charged at once and resolves `updated`. Errors are toasted and resolve null.
 */
export async function startCheckout(plan: PaidPlan, billing: Billing, accounts?: number, from?: CheckoutFrom, back?: "clips", now?: boolean, streams?: number): Promise<CheckoutResult | null> {
  // Before the request: once it answers, the page leaves for Stripe and could drop the event.
  track("checkout_started", { plan, billing, from, ...(now ? { now } : {}), ...(streams ? { streams } : {}) });
  try {
    const answer = await call<{ url?: string; pay?: string } & CheckoutResult>("POST", "checkout", { plan, billing, accounts, streams, currency: currency(), back, now: now || undefined });
    if (leaveToPay(answer.url ?? answer.pay)) return null;
    return { scheduled: answer.scheduled, updated: answer.updated };
  } catch (error) {
    toast.error(error instanceof Error ? error.message : t("Checkout failed"));
    return null;
  }
}

/** More are charged now for the rest of the period, fewer are credited on the next bill. False when it leaves to pay. */
export async function setAccounts(accounts: number): Promise<boolean> {
  return !leaveToPay((await call<{ extraAccounts?: number; pay?: string }>("POST", "accounts", { accounts })).pay);
}

/** Drops a switch waiting for the renewal, or the plan's end. */
export function keepPlan() {
  return call<{ kept: boolean }>("POST", "keep", {});
}

export async function openBillingPortal(flow?: "cancel" | "payment"): Promise<void> {
  try {
    const { url } = await call<{ url: string }>("POST", "portal", { flow });
    window.location.href = url;
  } catch (error) {
    toast.error(error instanceof Error ? error.message : t("Failed to open billing portal"));
  }
}

const CHOSEN_KEY = "plan.video.chosen-plan";
// Long enough to sign in by email, short enough that a later visit doesn't open checkout out of nowhere.
const CHOSEN_MS = 30 * 60 * 1000;

/** Null forgets it. */
export function rememberCheckout(chosen: ChosenPlan | null): void {
  try {
    if (chosen) localStorage.setItem(CHOSEN_KEY, JSON.stringify({ ...chosen, at: Date.now() }));
    else localStorage.removeItem(CHOSEN_KEY);
  } catch {
    // Signing in still works; it just lands on the dashboard.
  }
}

/** Email sign-in opens a second tab and both see it, so they take turns: only the first finds the plan. */
export function takeCheckout(): Promise<ChosenPlan | null> {
  if (!navigator.locks) return Promise.resolve(takeChosen());
  return navigator.locks.request(CHOSEN_KEY, takeChosen).catch(() => null);
}

function takeChosen(): ChosenPlan | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CHOSEN_KEY) ?? "null") as { plan?: unknown; billing?: unknown; accounts?: unknown; streams?: unknown; at?: unknown } | null;
    localStorage.removeItem(CHOSEN_KEY);
    if (typeof saved?.plan !== "string" || !(saved.plan in LEVEL_OF_PLAN)) return null;
    if (saved.billing !== "monthly" && saved.billing !== "yearly") return null;
    if (typeof saved.at !== "number" || Date.now() - saved.at > CHOSEN_MS) return null;
    const count = (value: unknown) => (typeof value === "number" ? value : undefined);
    return { plan: saved.plan as PaidPlan, billing: saved.billing, accounts: count(saved.accounts), streams: count(saved.streams) };
  } catch {
    return null;
  }
}

/** Rather than waiting for Stripe's webhook. `trialRefused`: the card, Link account or UPI ID had a free trial before, so this one was stopped. */
export function syncPlan() {
  return call<{ level: number; trialRefused?: boolean }>("POST", "sync", {});
}

/** Ends the free trial now: the card is charged and the plan's full allowances start. False when it leaves to pay. */
export async function startPlanNow(): Promise<boolean> {
  return !leaveToPay((await call<{ started?: boolean; pay?: string }>("POST", "start", {})).pay);
}
