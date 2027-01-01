// The plan is always worked out afresh from the customer's Stripe subscriptions and written
// to user_data.access_level (1 Free … 4 Agency), so late, repeated or out-of-order webhooks
// still leave the right plan. Prices are found by lookup key, made by scripts/setup-stripe.mjs:
// planvideo_creator_<streams>_<billing> for the plan on sale, planvideo_<plan>_<billing> for the ones people
// bought before it. Extra accounts are a second line, planvideo_accounts_<billing>.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const STRIPE_URL = "https://api.stripe.com/v1";
/** Every request names its API version, so a Stripe account's default can't change what's sent or read. */
export const STRIPE_VERSION = "2026-09-30.endive";
export const LEVELS = { creator: 2, pro: 3, agency: 4 };
export const BILLINGS = ["monthly", "yearly"];
/** past_due keeps the plan while Stripe retries the card, unless nothing was ever paid (see unpaidAfterTrial). */
const LIVE = new Set(["active", "trialing", "past_due"]);
const JSON_MAX = 16 * 1024;
const WEBHOOK_MAX = 1024 * 1024;
const SIGNATURE_TOLERANCE = 5 * 60;

export const lookupKey = (plan, billing) => `planvideo_${plan}_${billing}`;
export const accountsKey = (billing) => `planvideo_accounts_${billing}`;
/** What Creator is sold with, in streams a month. STREAM_PRICES in apps/web/src/lib/plans.ts must match. */
export const STREAM_STEPS = [20, 30, 50, 100, 200];
export const streamsKey = (streams, billing) => `planvideo_creator_${streams}_${billing}`;
/** Creator's streams before they were picked, in each studio. */
const OLD_CREATOR_STREAMS = 30;
/** Each one past these is paid for. ACCOUNTS_BY_LEVEL in services/publisher/accounts.mjs must match. */
export const INCLUDED_ACCOUNTS = { creator: 15, pro: 40, agency: 100 };
export const MAX_ACCOUNTS = 1000;
/** Only for someone who has never had a subscription, and Checkout always takes a card. */
export const TRIAL_DAYS = 7;
/** Streams a month on top of the plan's, for as long as a plan started without its free trial lasts. START_BONUS_SCANS in apps/web/src/lib/plans.ts must match. */
export const START_BONUS_SCANS = 10;
/**
 * Emailed when a free trial ends without a payment (services/publisher/comeback.mjs, which says the same numbers),
 * and taken off a monthly checkout while the offer lasts. scripts/setup-stripe.mjs makes the coupon. It comes off
 * the first invoice only, which on a yearly plan would be the whole year, so yearly checkouts don't get it.
 */
export const COMEBACK = { coupon: "planvideo_comeback_streams", percent: 30 };

export function extrasFor(plan, total) {
  if (typeof total !== "number" || !Number.isFinite(total)) return undefined;
  return Math.max(0, Math.min(MAX_ACCOUNTS, Math.trunc(total)) - INCLUDED_ACCOUNTS[plan]);
}

export class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class StripeError extends Error {
  constructor(status, payload) {
    super(payload?.error?.message || `Stripe answered ${status}`);
    this.status = status;
    this.code = payload?.error?.code;
  }
}

export function json(res, status, body) {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

const WINDOWS = new Map();

function limit(name, max, seconds) {
  const now = Date.now();
  const entry = WINDOWS.get(name);
  if (!entry || entry.reset <= now) {
    if (WINDOWS.size > 10_000) WINDOWS.clear();
    WINDOWS.set(name, { count: 1, reset: now + seconds * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > max) throw new Refused(429, "Too many billing requests. Wait a minute and try again.");
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) {
        reject(new Refused(413, "That request is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req, JSON_MAX);
  if (!raw.length) return {};
  try {
    const body = JSON.parse(raw.toString("utf8"));
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new Refused(400, "That request isn't valid JSON.");
  }
}

/** Stripe's form encoding: nested objects as a[b], arrays as a[0]. */
export function form(params, prefix = "", out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === "object") form(item, `${name}[${index}]`, out);
        else out.append(`${name}[${index}]`, String(item));
      });
    } else if (typeof value === "object") form(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

async function stripe(env, method, path, params = {}) {
  const body = form(params).toString();
  let response;
  try {
    response = await fetch(method === "GET" && body ? `${STRIPE_URL}${path}?${body}` : `${STRIPE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.stripeKey}`,
        "Stripe-Version": STRIPE_VERSION,
        ...(method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }),
      },
      body: method === "GET" ? undefined : body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Refused(502, "Stripe didn't answer. Try again in a moment.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error(`billing: Stripe ${method} ${path} answered ${response.status}: ${payload?.error?.message ?? ""}`);
    throw new StripeError(response.status, payload);
  }
  return payload;
}

/** user_data is written only through billing's own functions, which its key unlocks (supabase/migrations/*_billing_key.sql). */
async function rpc(env, name, args) {
  let response;
  try {
    response = await fetch(`${env.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ key: env.databaseKey, ...args }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Refused(502, "The database didn't answer. Try again in a moment.");
  }
  const text = await response.text();
  if (!response.ok) {
    console.error(`billing: database ${name} answered ${response.status}: ${text.slice(0, 300)}`);
    throw new Refused(502, "The database didn't answer. Try again in a moment.");
  }
  return text ? JSON.parse(text) : null;
}

// OAuth-client tokens (Claude's connector, say) carry `client_id` and only work at /mcp.
function grantedToApp(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))?.client_id != null;
  } catch {
    return false;
  }
}

const SESSIONS = new Map();

async function userFor(req, env) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096 || grantedToApp(token)) throw new Refused(401, "Sign in to manage your plan.");

  const cached = SESSIONS.get(token);
  if (cached && cached.until > Date.now()) return cached.user;

  let res;
  try {
    res = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Refused(502, "Sign-in couldn't be checked. Try again in a moment.");
  }
  const user = res.ok ? await res.json().catch(() => null) : null;
  if (typeof user?.id !== "string") throw new Refused(401, "Sign in to manage your plan.");

  if (SESSIONS.size > 5000) SESSIONS.clear();
  const found = { id: user.id, email: typeof user.email === "string" ? user.email : "" };
  SESSIONS.set(token, { user: found, until: Date.now() + 60_000 });
  return found;
}

async function rowOf(env, userId) {
  const rows = await rpc(env, "billing_user", { person: userId });
  return rows?.[0] ?? null;
}

async function existingCustomer(env, userId) {
  return (await liveCustomer(env, (await rowOf(env, userId))?.stripe_customer_id))?.id;
}

async function liveCustomer(env, id) {
  if (!id) return undefined;
  try {
    const customer = await stripe(env, "GET", `/customers/${encodeURIComponent(id)}`);
    return customer.deleted ? undefined : { id, currency: customer.currency ?? null };
  } catch (error) {
    // Made in test mode, or deleted in the dashboard: start over with a new one.
    if (error instanceof StripeError && error.status === 404) return undefined;
    throw error;
  }
}

async function customerFor(env, user) {
  // Read once, before making a customer: the guarded write below must compare against this,
  // not against what another request may have written since.
  const row = await rowOf(env, user.id);
  const existing = await liveCustomer(env, row?.stripe_customer_id);
  if (existing) return existing;

  const customer = await stripe(env, "POST", "/customers", {
    email: user.email || undefined,
    metadata: { user_id: user.id },
  });
  // Two requests at once (two tabs) each make a customer; the one written first is kept.
  const linked = await rpc(env, "billing_link_customer", { person: user.id, previous: row?.stripe_customer_id ?? null, customer: customer.id });
  if (linked === true) return { id: customer.id, currency: null };
  await stripe(env, "DELETE", `/customers/${customer.id}`).catch(() => undefined);
  const kept = (await rowOf(env, user.id))?.stripe_customer_id;
  if (!kept) throw new Refused(409, "Try again in a moment.");
  return { id: kept, currency: null };
}

/** Every price's lookup key, ten at a time: Stripe takes no more in one request. */
export function priceKeys() {
  const keys = BILLINGS.flatMap((billing) => [...STREAM_STEPS.map((streams) => streamsKey(streams, billing)), ...Object.keys(LEVELS).map((plan) => lookupKey(plan, billing)), accountsKey(billing)]);
  return Array.from({ length: Math.ceil(keys.length / 10) }, (_, index) => keys.slice(index * 10, index * 10 + 10));
}

let priceCache;

async function prices(env) {
  if (priceCache && priceCache.until > Date.now()) return priceCache.map;
  const lists = await Promise.all(priceKeys().map((keys) => stripe(env, "GET", "/prices", { active: true, lookup_keys: keys, limit: 100, expand: ["data.currency_options"] })));
  const map = new Map(lists.flatMap((list) => list.data).map((price) => [price.lookup_key, price]));
  priceCache = { map, until: Date.now() + 10 * 60_000 };
  return map;
}

/** `streams` only for Creator bought with a number of them. */
export function planOfPrice(price) {
  const creator = /^planvideo_creator_(\d+)_(monthly|yearly)$/.exec(price?.lookup_key ?? "");
  if (creator) return { plan: "creator", billing: creator[2], streams: Number(creator[1]) };
  const match = /^planvideo_(creator|pro|agency)_(monthly|yearly)$/.exec(price?.lookup_key ?? "");
  if (match) return { plan: match[1], billing: match[2] };
  const plan = price?.metadata?.plan ?? price?.product?.metadata?.plan;
  if (!(plan in LEVELS)) return null;
  const streams = plan === "creator" ? Math.trunc(Number(price?.metadata?.streams)) || 0 : 0;
  return { plan, billing: price?.recurring?.interval === "year" ? "yearly" : "monthly", ...(streams > 0 ? { streams } : {}) };
}

export function isAccountsPrice(price) {
  return /^planvideo_accounts_(monthly|yearly)$/.test(price?.lookup_key ?? "") || price?.metadata?.addon === "accounts";
}

/** Gifted plans are trials too, but without this mark. */
export const isTrial = (sub) => sub?.status === "trialing" && sub.metadata?.trial === "true";

const planItem = (items) => items?.find((item) => planOfPrice(item.price));
const accountsItem = (items) => items?.find((item) => isAccountsPrice(item.price));

/** Newer API versions keep the period end on the item. */
const periodEnd = (sub) => (sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end ?? 0) * 1000;
const periodStart = (sub) => sub.items?.data?.[0]?.current_period_start ?? sub.current_period_start ?? 0;

/** The first charge after a trial failed: nothing was ever paid, so Stripe's retries don't keep the plan. */
// Ending a trial early with trial_end=now starts the period a second or so after trial_end.
const unpaidAfterTrial = (sub) => sub.status === "past_due" && !!sub.trial_end && periodStart(sub) - sub.trial_end < 3600;

export function bestSubscription(subscriptions) {
  let best = null;
  for (const sub of subscriptions) {
    if (!LIVE.has(sub.status)) continue;
    const found = planOfPrice(planItem(sub.items?.data)?.price);
    if (!found) continue;
    const level = LEVELS[found.plan];
    const extraAccounts = accountsItem(sub.items.data)?.quantity ?? 0;
    if (!best || level > best.level || (level === best.level && streamsOf(found) > streamsOf(best))) best = { sub, level, extraAccounts, ...found };
  }
  return best;
}

const streamsOf = (plan) => (plan.plan === "creator" ? plan.streams ?? OLD_CREATOR_STREAMS : 0);

/** A lower plan, fewer streams, or the same plan monthly instead of yearly, waits for renewal; upgrades charge now. */
export function waitsForRenewal(from, to) {
  if (LEVELS[to.plan] !== LEVELS[from.plan]) return LEVELS[to.plan] < LEVELS[from.plan];
  if (streamsOf(to) !== streamsOf(from)) return streamsOf(to) < streamsOf(from);
  return from.billing === "yearly" && to.billing === "monthly";
}

const idOf = (value) => (value && typeof value === "object" ? value.id : value);

async function scheduledChange(env, sub) {
  const scheduleId = idOf(sub.schedule);
  if (!scheduleId) return null;
  const schedule = await stripe(env, "GET", `/subscription_schedules/${encodeURIComponent(scheduleId)}`, { expand: ["phases.items.price"] });
  if (schedule.status !== "active" && schedule.status !== "not_started") return null;
  const now = Date.now() / 1000;
  const next = schedule.phases?.find((phase) => phase.start_date > now);
  const found = next && planOfPrice(planItem(next.items)?.price);
  return found ? { ...found, at: next.start_date * 1000 } : null;
}

async function releaseSchedule(env, sub) {
  const scheduleId = idOf(sub.schedule);
  if (scheduleId) await stripe(env, "POST", `/subscription_schedules/${encodeURIComponent(scheduleId)}/release`);
}

// The current period stays as paid for, the next starts on `price`, nothing is charged or
// credited now. Replaces any switch set before.
async function scheduleSwitch(env, sub, price, extras = 0, extrasPrice) {
  await releaseSchedule(env, sub);
  if (sub.cancel_at || sub.cancel_at_period_end) await stripe(env, "POST", `/subscriptions/${sub.id}`, { cancel_at: "" });
  const schedule = await stripe(env, "POST", "/subscription_schedules", { from_subscription: sub.id });
  const current = schedule.phases[0];
  const updated = await stripe(env, "POST", `/subscription_schedules/${schedule.id}`, {
    end_behavior: "release",
    proration_behavior: "none",
    metadata: { app: "planvideo" },
    phases: [
      {
        // Stripe drops whatever the update leaves out, so the current phase is passed back whole.
        items: current.items.map((item) => ({ price: idOf(item.price), quantity: item.quantity ?? 1 })),
        start_date: current.start_date,
        end_date: current.end_date,
        discounts: current.discounts?.length
          ? current.discounts.map((discount) => (discount.discount ? { discount: idOf(discount.discount) } : { coupon: idOf(discount.coupon) }))
          : undefined,
        metadata: current.metadata,
      },
      {
        items: [{ price: price.id, quantity: 1 }, ...(extras > 0 && extrasPrice ? [{ price: extrasPrice.id, quantity: extras }] : [])],
        duration: { interval: price.recurring?.interval ?? "month", interval_count: 1 },
        proration_behavior: "none",
        metadata: { plan: planOfPrice(price)?.plan },
      },
    ],
  });
  return updated.phases[1].start_date * 1000;
}

/** Stripe's page for the subscription's unpaid bill, where a declined card can be changed or a bank's check passed. */
async function openInvoiceUrl(env, sub) {
  const full = await stripe(env, "GET", `/subscriptions/${sub.id}`, { expand: ["latest_invoice"] });
  return full.latest_invoice?.status === "open" ? full.latest_invoice.hosted_invoice_url ?? null : null;
}

async function subscriptionsOf(env, customer) {
  const list = await stripe(env, "GET", "/subscriptions", {
    customer,
    status: "all",
    limit: 20,
    expand: ["data.default_payment_method"],
  });
  return list.data;
}

/** Safe to run any number of times, in any order. */
export async function syncCustomer(env, customer, knownUserId) {
  let subscriptions = await subscriptionsOf(env, customer);
  let best = bestSubscription(subscriptions);
  if (best && isTrial(best.sub) && !(await firstTrialOfCard(env, best.sub))) {
    await refuseTrial(env, best.sub);
    subscriptions = subscriptions.filter((sub) => sub !== best.sub);
    best = bestSubscription(subscriptions);
  }
  // Billing still shows and manages the overdue subscription; only the plan it gives waits for a payment.
  const owed = best && unpaidAfterTrial(best.sub) ? best.sub : null;
  if (owed) best = bestSubscription(subscriptions.filter((sub) => !unpaidAfterTrial(sub)));
  const level = best?.level ?? 1;
  const trialSub = best ? (isTrial(best.sub) ? best.sub : null) : owed;

  const plan = { customer, level, extras: best?.extraAccounts ?? 0 };
  if ((await rpc(env, "billing_set_plan", plan)) === true) {
    await setTrial(env, customer, trialSub);
    await setStreams(env, customer, best);
    await setBonus(env, customer, best);
    await setConversion(env, customer, subscriptions);
    return level;
  }

  let userId = knownUserId;
  if (!userId) {
    const found = await stripe(env, "GET", `/customers/${encodeURIComponent(customer)}`).catch(() => null);
    userId = typeof found?.metadata?.user_id === "string" ? found.metadata.user_id : undefined;
  }
  if (!userId) {
    console.error(`billing: customer ${customer} belongs to nobody on plan.video`);
    return level;
  }
  // Only a paying customer takes over the link; a lapsed one leaves the current one alone.
  if (best) {
    await rpc(env, "billing_set_plan", { ...plan, person: userId });
    await setTrial(env, customer, trialSub);
    await setStreams(env, customer, best);
    await setBonus(env, customer, best);
    await setConversion(env, customer, subscriptions);
  }
  return level;
}

// Its own call, so the plan is still written to a database without trial_until. While a trial's first
// charge is owed it stays on the trial's end, which the publisher reads to send what was scheduled.
async function setTrial(env, customer, sub) {
  const until = sub?.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null;
  await rpc(env, "billing_set_trial", { customer, until }).catch((error) => console.error(`billing: trial for ${customer} not written: ${error.message}`));
}

/** The streams both studios share, or null for a plan from before they did, which has its own number in each. */
async function setStreams(env, customer, best) {
  await rpc(env, "billing_set_streams", { customer, streams: best?.streams ?? null }).catch((error) => console.error(`billing: streams for ${customer} not written: ${error.message}`));
}

/** Kept on the subscription, so plan switches keep it and a cancelled plan ends it. */
const bonusScans = (best) => (best && !isTrial(best.sub) && best.sub.metadata?.start_bonus === "true" ? START_BONUS_SCANS : 0);

async function setBonus(env, customer, best) {
  await rpc(env, "billing_set_bonus", { customer, scans: bonusScans(best) }).catch((error) => console.error(`billing: bonus for ${customer} not written: ${error.message}`));
}

/** When the customer first started a free trial and first paid anything: a gift or a 100% discount isn't paying. */
export function conversionDates(subscriptions, invoices) {
  const first = (times) => (times.length ? new Date(Math.min(...times) * 1000).toISOString() : null);
  return {
    trial_started: first(subscriptions.filter((sub) => sub.metadata?.trial === "true" && sub.metadata?.trial_refused !== "card").map((sub) => sub.created)),
    paid: first(invoices.filter((invoice) => invoice.amount_paid > 0).map((invoice) => invoice.status_transitions?.paid_at ?? invoice.created)),
  };
}

// For the admin page only, so a failure here never stops the plan being written.
async function setConversion(env, customer, subscriptions) {
  try {
    const invoices = await listAll(env, "/invoices", { customer, status: "paid" });
    await rpc(env, "billing_set_conversion", { customer, ...conversionDates(subscriptions, invoices) });
  } catch (error) {
    console.error(`billing: conversion for ${customer} not written: ${error.message}`);
  }
}

/** The admin page counts these, as a checkout that fails tells nobody else. A wrong pick isn't counted. */
async function noteFailedCheckout(env, user, body, error) {
  if (error instanceof Refused && error.status < 500) return;
  await rpc(env, "billing_checkout_failed", { person: user.id, plan: text(body, "plan").slice(0, 20), message: String(error.message).slice(0, 500) }).catch(() => undefined);
}

/**
 * Who pays, the same on every account: a card's fingerprint, or a hash of the Link account's email or the
 * UPI ID, which show no fingerprint. Null for a method that shows neither.
 */
function trialPayer(method) {
  if (method?.card?.fingerprint) return method.card.fingerprint;
  const hashed = (kind, value) => `${kind}:${createHash("sha256").update(value.trim().toLowerCase()).digest("hex")}`;
  if (typeof method?.link?.email === "string" && method.link.email.trim()) return hashed("link", method.link.email);
  if (typeof method?.upi?.vpa === "string" && method.upi.vpa.trim()) return hashed("upi", method.upi.vpa);
  return null;
}

// One free trial per card, Link account or UPI ID, on any account. The check runs again on every sync,
// so a database that couldn't answer once doesn't let a trial through.
async function firstTrialOfCard(env, sub) {
  const card = trialPayer(sub.default_payment_method);
  if (!card) return true;
  try {
    return (await rpc(env, "billing_claim_trial_card", { card, subscription: sub.id })) !== false;
  } catch (error) {
    console.error(`billing: the card of ${sub.id} couldn't be checked: ${error.message}`);
    return true;
  }
}

/** Nothing has been charged during a trial, so it's cancelled rather than charged early. */
async function refuseTrial(env, sub) {
  await stripe(env, "POST", `/subscriptions/${sub.id}`, { metadata: { trial_refused: "card" } });
  await stripe(env, "DELETE", `/subscriptions/${sub.id}`, { prorate: false });
}

/** The newest subscription is a trial stopped because its card had one before. Stripe lists newest first. */
export const trialRefused = (subscriptions) => subscriptions[0]?.metadata?.trial_refused === "card";

async function liveSubscription(env, customer) {
  return bestSubscription(await subscriptionsOf(env, customer));
}

let portalCache;

async function portalConfiguration(env) {
  if (portalCache && portalCache.until > Date.now()) return portalCache.id;
  const list = await stripe(env, "GET", "/billing_portal/configurations", { active: true, limit: 100 });
  const id = list.data.find((config) => config.metadata?.app === "planvideo")?.id;
  portalCache = { id, until: Date.now() + 10 * 60_000 };
  return id;
}

const pageUrl = (env, page, extra = "") => `${env.publicUrl}/dashboard?dashboard=${page}${extra}`;
const billingUrl = (env, extra = "") => pageUrl(env, "billing", extra);
/** Dashboard pages Checkout may return to; Clip Studio picks up the stream it was about to clip. */
const BACK_PAGES = new Set(["billing", "clips"]);

function text(body, key) {
  return typeof body[key] === "string" ? body[key] : "";
}

async function portalSession(env, customer, flow) {
  const session = await stripe(env, "POST", "/billing_portal/sessions", {
    customer,
    return_url: billingUrl(env),
    configuration: await portalConfiguration(env),
    flow_data: flow,
  });
  return { url: session.url };
}

// Stripe makes a charged change only once its invoice is paid. A bank that wants the person to confirm
// (3D Secure) or declines leaves the plan as it was, and they pay on Stripe's page for that invoice.
const PAY_FIRST = { payment_behavior: "pending_if_incomplete" };

/** Stripe's page for a change still waiting on its payment, undefined once it's made. Needs `latest_invoice` expanded. */
function payPage(sub) {
  if (!sub?.pending_update) return undefined;
  const url = sub.latest_invoice?.hosted_invoice_url;
  if (!url) throw new Refused(402, "Your bank didn't take the payment. Try again, or change your card in Billing.");
  return url;
}

/** Card declines, worded by Stripe for the person paying, are passed on as they are. */
async function charging(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StripeError && error.status === 402) throw new Refused(402, error.message);
    throw error;
  }
}

export const trialAllowed = (subscriptions) => subscriptions.length === 0;

const CURRENCIES = ["usd", "eur", "inr"];

/**
 * The currency the page showed, unless Stripe already bills this customer in one: a customer can't
 * mix currencies. Undefined leaves it to Stripe, as when a price doesn't have that currency yet.
 */
export function checkoutCurrency(asked, billed, prices) {
  const wanted = billed || (CURRENCIES.includes(asked) ? asked : undefined);
  if (!wanted) return undefined;
  return prices.every((price) => price.currency === wanted || price.currency_options?.[wanted]) ? wanted : undefined;
}

/**
 * UPI AutoPay takes at most ₹15,000 a charge, and Managed Payments can't leave UPI out. Checkout
 * without a trial offers UPI only within that, so a bigger rupee charge starts paid. lib/plans.ts must match.
 */
const UPI_MAX_PAISE = 1_500_000;

export function trialFitsUpi(currency, lines) {
  if (currency !== "inr") return true;
  return lines.reduce((total, { price, quantity }) => total + (price.currency_options?.inr?.unit_amount ?? Infinity) * quantity, 0) <= UPI_MAX_PAISE;
}

// Any switch in a trial happens now and charges nothing: the trial keeps its end, then bills the new plan.
// Picking a plan also undoes a cancel made during the trial.
async function switchInTrial(env, sub, price, kept, extrasPrice) {
  await releaseSchedule(env, sub);
  const extrasLine = accountsItem(sub.items.data);
  if (kept > 0 && !extrasPrice) throw new Refused(503, "Extra social accounts can't be bought yet.");
  const extrasItem = kept > 0 ? (extrasLine ? { id: extrasLine.id, price: extrasPrice.id, quantity: kept } : { price: extrasPrice.id, quantity: kept }) : extrasLine ? { id: extrasLine.id, deleted: true } : undefined;
  await stripe(env, "POST", `/subscriptions/${sub.id}`, {
    items: [{ id: planItem(sub.items.data).id, price: price.id, quantity: 1 }, ...(extrasItem ? [extrasItem] : [])],
    proration_behavior: "none",
    cancel_at: sub.cancel_at || sub.cancel_at_period_end ? "" : undefined,
  });
}

/** When the offer emailed after their trial ends, or null when there's none. A database without offers has none. */
async function comebackUntil(env, person) {
  const until = await rpc(env, "billing_comeback_offer", { person }).catch((error) => console.error(`billing: offer for ${person} not read: ${error.message}`));
  return typeof until === "string" ? Date.parse(until) : null;
}

// Managed Payments refuses some Checkout fields with a 400: a currency it won't take, or a coupon this copy
// of Stripe hasn't made, mustn't stop the sale. The currency goes first, so the promised discount stays.
async function openCheckout(env, params) {
  try {
    return await stripe(env, "POST", "/checkout/sessions", params);
  } catch (error) {
    if (!(error instanceof StripeError) || error.status !== 400) throw error;
    if (params.currency) return openCheckout(env, { ...params, currency: undefined });
    if (!params.discounts) throw error;
    console.error(`billing: Stripe refused the ${COMEBACK.coupon} coupon: ${error.message}`);
    return openCheckout(env, { ...params, discounts: undefined, allow_promotion_codes: true });
  }
}

async function checkout(env, user, body) {
  const plan = text(body, "plan");
  const billing = text(body, "billing");
  const picked = body.streams === undefined ? undefined : Number(body.streams);
  if (!(plan in LEVELS) || !BILLINGS.includes(billing)) throw new Refused(400, "Pick a plan to buy.");
  if (plan === "creator" && picked !== undefined && !STREAM_STEPS.includes(picked)) throw new Refused(400, "Pick how many streams you need.");
  const all = await prices(env);
  // Undefined when not asked: a switch then keeps the extras already paid for.
  const asked = extrasFor(plan, body.accounts);
  const extras = asked ?? 0;
  const extrasPrice = all.get(accountsKey(billing));
  if (extras > 0 && !extrasPrice) throw new Refused(503, "Extra social accounts can't be bought yet.");

  const { id: customer, currency: billed } = await customerFor(env, user);
  const subscriptions = await subscriptionsOf(env, customer);
  const current = bestSubscription(subscriptions);
  // Pro, Agency and Creator with its streams in each studio aren't sold any more: whoever has one can still change how it's billed.
  const old = current?.plan === plan && !current.streams && picked === undefined;
  if (plan !== "creator" && !old) throw new Refused(409, "That plan isn't sold any more. Pick Creator with the streams you need.");
  const streams = old ? undefined : picked ?? STREAM_STEPS[0];
  const price = all.get(old ? lookupKey(plan, billing) : streamsKey(streams, billing));
  if (!price) throw new Refused(503, "That plan can't be bought yet.");
  if (current) {
    // What's owed comes first: a switch would bill on top of it and leave the plan still waiting.
    if (unpaidAfterTrial(current.sub)) {
      const owed = await openInvoiceUrl(env, current.sub);
      if (owed) return { pay: owed };
    }
    // By plan rather than price: someone on an older price of the same plan keeps it.
    if (current.plan === plan && current.billing === billing && current.streams === streams) throw new Refused(409, "You're on this plan already.");
    const kept = asked ?? (current.plan === plan ? current.extraAccounts : 0);
    if (isTrial(current.sub)) {
      await switchInTrial(env, current.sub, price, kept, extrasPrice);
      await syncCustomer(env, customer, user.id);
      return { updated: true };
    }
    if (waitsForRenewal(current, { plan, billing, streams })) {
      const at = await scheduleSwitch(env, current.sub, price, kept, extrasPrice);
      return { scheduled: { plan, billing, ...(streams ? { streams } : {}), at } };
    }
    await releaseSchedule(env, current.sub);
    // One subscription bills one way, so both lines move at once, and Stripe's confirm page takes
    // one line only: charged here, as the Plans tab said before asking.
    const extrasLine = accountsItem(current.sub.items.data);
    if (extrasLine || kept > 0) {
      if (!extrasPrice) throw new Refused(503, "Extra social accounts can't be bought yet.");
      const extrasItem = !extrasLine
        ? { price: extrasPrice.id, quantity: kept }
        : kept > 0
          ? { id: extrasLine.id, price: extrasPrice.id, quantity: kept }
          : { id: extrasLine.id, deleted: true };
      const updated = await charging(() =>
        stripe(env, "POST", `/subscriptions/${current.sub.id}`, {
          items: [{ id: planItem(current.sub.items.data).id, price: price.id }, extrasItem],
          proration_behavior: "always_invoice",
          ...PAY_FIRST,
          expand: ["latest_invoice"],
        }),
      );
      const pay = payPage(updated);
      if (pay) return { pay };
      await syncCustomer(env, customer, user.id);
      return { updated: true };
    }
    return portalSession(env, customer, {
      type: "subscription_update_confirm",
      subscription_update_confirm: {
        subscription: current.sub.id,
        items: [{ id: planItem(current.sub.items.data).id, price: price.id, quantity: 1 }],
      },
      after_completion: { type: "redirect", redirect: { return_url: billingUrl(env, "&checkout=success") } },
    });
  }

  const lines = [{ price, quantity: 1 }, ...(extras > 0 ? [{ price: extrasPrice, quantity: extras }] : [])];
  const currency = checkoutCurrency(text(body, "currency"), billed, lines.map((line) => line.price));
  // Skipping the trial someone could have had earns START_BONUS_SCANS.
  const startNow = body.now === true && trialAllowed(subscriptions);
  const trial = !startNow && trialAllowed(subscriptions) && trialFitsUpi(currency, lines);
  const comeback = billing === "monthly" && !trialAllowed(subscriptions) && !!(await comebackUntil(env, user.id));
  const back = BACK_PAGES.has(text(body, "back")) ? text(body, "back") : "billing";
  const params = {
    mode: "subscription",
    customer,
    currency,
    payment_method_collection: "always",
    // No limit on payment methods: Stripe's Managed Payments, which sells for us, refuses one with a 400.
    client_reference_id: user.id,
    line_items: lines.map((line) => ({ price: line.price.id, quantity: line.quantity })),
    success_url: pageUrl(env, back, "&checkout=success"),
    cancel_url: pageUrl(env, back),
    // Stripe takes a discount or a box for codes, not both.
    ...(comeback ? { discounts: [{ coupon: COMEBACK.coupon }] } : { allow_promotion_codes: true }),
    billing_address_collection: "auto",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    automatic_tax: env.automaticTax ? { enabled: true } : undefined,
    subscription_data: trial
      ? {
          metadata: { user_id: user.id, plan, trial: "true" },
          trial_period_days: TRIAL_DAYS,
          trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
        }
      : { metadata: { user_id: user.id, plan, ...(startNow ? { start_bonus: "true" } : {}) } },
    metadata: { user_id: user.id },
  };
  const session = await openCheckout(env, params);
  // For the founder's note to people who leave Checkout; a database without it mustn't stop the sale.
  await rpc(env, "billing_checkout_opened", { person: user.id }).catch((error) => console.error(`billing: checkout for ${user.id} not noted: ${error.message}`));
  return { url: session.url };
}

async function portal(env, user, body) {
  const customer = await existingCustomer(env, user.id);
  if (!customer) throw new Refused(404, "There's no billing to manage yet. Pick a plan first.");
  const flow = text(body, "flow");
  if (flow === "cancel") {
    const current = await liveSubscription(env, customer);
    if (!current) throw new Refused(409, "You're on Free already.");
    await releaseSchedule(env, current.sub);
    return portalSession(env, customer, {
      type: "subscription_cancel",
      subscription_cancel: { subscription: current.sub.id },
      after_completion: { type: "redirect", redirect: { return_url: billingUrl(env) } },
    });
  }
  if (flow === "payment") return portalSession(env, customer, { type: "payment_method_update" });
  return portalSession(env, customer);
}

function cardOf(method) {
  const card = method && typeof method === "object" ? method.card : null;
  return card ? { brand: card.brand ?? "", last4: card.last4 ?? "", expMonth: card.exp_month, expYear: card.exp_year } : null;
}

async function account(env, user) {
  const customerId = await existingCustomer(env, user.id);
  if (!customerId) return { summary: null, info: null, trialDays: TRIAL_DAYS };
  const [customer, subscriptions] = await Promise.all([
    stripe(env, "GET", `/customers/${encodeURIComponent(customerId)}`, {
      expand: ["invoice_settings.default_payment_method", "tax_ids"],
    }),
    subscriptionsOf(env, customerId),
  ]);
  const best = bestSubscription(subscriptions);
  const items = best?.sub.items.data ?? [];
  const summary = best
    ? {
        plan: best.plan,
        ...(best.streams ? { streams: best.streams } : {}),
        billingPeriod: best.billing === "yearly" ? "year" : "month",
        amount: items.reduce((sum, item) => sum + (item.price.unit_amount ?? 0) * (item.quantity ?? 1), 0),
        // A price's own currency is euros even where it bills in dollars; the subscription says which.
        currency: best.sub.currency ?? planItem(items).price.currency,
        extraAccounts: best.extraAccounts,
        currentPeriodEnd: periodEnd(best.sub),
        cancelAtPeriodEnd: !!(best.sub.cancel_at_period_end || best.sub.cancel_at),
        status: best.sub.status,
        scheduled: await scheduledChange(env, best.sub),
        trialEnd: isTrial(best.sub) && best.sub.trial_end ? best.sub.trial_end * 1000 : null,
        payUrl: best.sub.status === "past_due" ? await openInvoiceUrl(env, best.sub) : null,
        owed: unpaidAfterTrial(best.sub),
      }
    : null;

  const address = customer.address;
  const info = {
    email: customer.email ?? "",
    address: address
      ? {
          legalName: customer.name ?? "",
          line1: address.line1 ?? "",
          line2: address.line2 ?? "",
          city: address.city ?? "",
          state: address.state ?? "",
          postalCode: address.postal_code ?? "",
          country: address.country ?? "",
        }
      : null,
    taxId: customer.tax_ids?.data?.[0]?.value ?? null,
    paymentMethod: cardOf(best?.sub.default_payment_method) ?? cardOf(customer.invoice_settings?.default_payment_method),
    billingPeriod: summary?.billingPeriod ?? null,
  };
  const until = summary || trialAllowed(subscriptions) ? null : await comebackUntil(env, user.id);
  const comeback = until ? { percent: COMEBACK.percent, until } : null;
  return { summary, info, trialDays: trialAllowed(subscriptions) ? TRIAL_DAYS : 0, currency: customer.currency ?? null, comeback };
}

async function invoices(env, user) {
  const customer = await existingCustomer(env, user.id);
  if (!customer) return [];
  const list = await stripe(env, "GET", "/invoices", { customer, limit: 50 });
  return list.data
    .filter((invoice) => invoice.status !== "void" && invoice.status !== "draft")
    .map((invoice) => ({
      id: invoice.number || invoice.id,
      status: invoice.status,
      total: invoice.total,
      currency: invoice.currency,
      dueDate: (invoice.due_date ?? invoice.status_transitions?.paid_at ?? invoice.created) * 1000,
      hostedUrl: invoice.hosted_invoice_url ?? null,
    }));
}

async function setAccounts(env, user, body) {
  if (typeof body.accounts !== "number" || !Number.isFinite(body.accounts)) throw new Refused(400, "Say how many social accounts you need.");
  const customer = await existingCustomer(env, user.id);
  const current = customer ? await liveSubscription(env, customer) : null;
  if (!current) throw new Refused(409, "More social accounts come with a paid plan. Pick one first.");
  const extras = extrasFor(current.plan, body.accounts);
  // A schedule would put the old count back at the renewal.
  if (idOf(current.sub.schedule)) throw new Refused(409, "Your plan changes at the renewal. Keep your plan to change your accounts.");

  const line = accountsItem(current.sub.items.data);
  const had = line?.quantity ?? 0;
  if (extras === had) return { extraAccounts: had };
  const more = extras > had;
  const charge = more ? { proration_behavior: "always_invoice", ...PAY_FIRST } : { proration_behavior: "create_prorations" };
  await charging(async () => {
    if (!extras) await stripe(env, "DELETE", `/subscription_items/${line.id}`, { proration_behavior: "create_prorations" });
    else if (line) await stripe(env, "POST", `/subscription_items/${line.id}`, { quantity: extras, ...charge });
    else {
      const price = (await prices(env)).get(accountsKey(current.billing));
      if (!price) throw new Refused(503, "Extra social accounts can't be bought yet.");
      await stripe(env, "POST", "/subscription_items", { subscription: current.sub.id, price: price.id, quantity: extras, ...charge });
    }
  });
  if (more) {
    const pay = payPage(await stripe(env, "GET", `/subscriptions/${current.sub.id}`, { expand: ["latest_invoice"] }));
    if (pay) return { pay };
  }
  await syncCustomer(env, customer, user.id);
  return { extraAccounts: extras };
}

async function keep(env, user) {
  const customer = await existingCustomer(env, user.id);
  const current = customer ? await liveSubscription(env, customer) : null;
  if (!current) throw new Refused(409, "There's no plan to keep. Pick one first.");
  await releaseSchedule(env, current.sub);
  if (current.sub.cancel_at || current.sub.cancel_at_period_end) await stripe(env, "POST", `/subscriptions/${current.sub.id}`, { cancel_at: "" });
  return { kept: true };
}

/** Ends the free trial now: the card is charged and the plan's full allowances start. */
async function startNow(env, user) {
  const customer = await existingCustomer(env, user.id);
  const current = customer ? await liveSubscription(env, customer) : null;
  if (!current || !isTrial(current.sub)) throw new Refused(409, "There's no free trial to end.");
  // First, on its own: a waiting change can't carry cancel_at, and a cancel left on would end the
  // new period at the old trial end with nothing charged.
  if (current.sub.cancel_at || current.sub.cancel_at_period_end) await stripe(env, "POST", `/subscriptions/${current.sub.id}`, { cancel_at: "" });
  const updated = await charging(() =>
    stripe(env, "POST", `/subscriptions/${current.sub.id}`, { trial_end: "now", proration_behavior: "none", ...PAY_FIRST, expand: ["latest_invoice"] }),
  );
  const pay = payPage(updated);
  if (pay) return { pay };
  await syncCustomer(env, customer, user.id);
  return { started: true };
}

async function listAll(env, path, params) {
  const found = [];
  let after;
  do {
    const page = await stripe(env, "GET", path, { ...params, limit: 100, starting_after: after });
    found.push(...page.data);
    after = page.has_more ? page.data.at(-1)?.id : undefined;
  } while (after);
  return found;
}

// Open checkouts are expired first so none can start a plan afterwards; then every subscription
// not over yet, unpaid and paused too. Cancelling also stops Stripe collecting open invoices.
async function endAll(env, user) {
  const customer = await existingCustomer(env, user.id);
  if (!customer) return { ended: 0 };
  for (const session of await listAll(env, "/checkout/sessions", { customer, status: "open" })) {
    // One finished meanwhile: its subscription is listed below.
    await stripe(env, "POST", `/checkout/sessions/${session.id}/expire`).catch((error) => {
      if (!(error instanceof StripeError)) throw error;
    });
  }
  // Without a status, Stripe lists every subscription not cancelled yet.
  const live = (await listAll(env, "/subscriptions", { customer })).filter((sub) => sub.status !== "canceled" && sub.status !== "incomplete_expired");
  for (const sub of live) await stripe(env, "DELETE", `/subscriptions/${sub.id}`, { prorate: false });
  await syncCustomer(env, customer, user.id);
  return { ended: live.length };
}

export function verifySignature(payload, header, secret, now = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  let timestamp = 0;
  const signatures = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=", 2);
    if (key === "t") timestamp = Number(value);
    else if (key === "v1" && value) signatures.push(value);
  }
  if (!timestamp || Math.abs(now - timestamp) > SIGNATURE_TOLERANCE) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex"));
  return signatures.some((signature) => {
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

async function webhook(req, res, env) {
  const raw = await readBody(req, WEBHOOK_MAX);
  if (!verifySignature(raw.toString("utf8"), req.headers["stripe-signature"], env.webhookSecret)) {
    json(res, 400, { error: "Bad signature." });
    return;
  }
  const event = JSON.parse(raw.toString("utf8"));
  const object = event?.data?.object ?? {};
  const customer = typeof object.customer === "string" ? object.customer : object.object === "customer" ? object.id : null;
  if (customer) {
    const userId = object.metadata?.user_id || object.client_reference_id || undefined;
    await syncCustomer(env, customer, typeof userId === "string" ? userId : undefined);
  }
  json(res, 200, { received: true });
}

export async function handleBilling(req, res, path, env) {
  if (!env.stripeKey || !env.supabaseUrl || !env.supabaseAnonKey || !env.databaseKey) throw new Refused(503, "Payments aren't set up yet.");

  if (path === "/api/billing/webhook" && req.method === "POST") return webhook(req, res, env);

  const user = await userFor(req, env);
  limit(user.id, 30, 60);

  if (req.method === "GET" && path === "/api/billing/account") return json(res, 200, await account(env, user));
  if (req.method === "GET" && path === "/api/billing/invoices") return json(res, 200, await invoices(env, user));
  if (req.method !== "POST") throw new Refused(405, "That method isn't allowed here.");

  const body = await readJson(req);
  if (path === "/api/billing/checkout") {
    const answer = await checkout(env, user, body).catch(async (error) => {
      await noteFailedCheckout(env, user, body, error);
      throw error;
    });
    return json(res, 200, answer);
  }
  if (path === "/api/billing/portal") return json(res, 200, await portal(env, user, body));
  if (path === "/api/billing/keep") return json(res, 200, await keep(env, user));
  if (path === "/api/billing/start") return json(res, 200, await startNow(env, user));
  if (path === "/api/billing/accounts") return json(res, 200, await setAccounts(env, user, body));
  if (path === "/api/billing/sync") {
    const customer = await existingCustomer(env, user.id);
    if (!customer) return json(res, 200, { level: (await rowOf(env, user.id))?.access_level ?? 1 });
    const level = await syncCustomer(env, customer, user.id);
    const refused = level === 1 && trialRefused(await subscriptionsOf(env, customer));
    return json(res, 200, refused ? { level, trialRefused: true } : { level });
  }
  if (path === "/api/billing/end") return json(res, 200, await endAll(env, user));
  throw new Refused(404, "Unknown billing route.");
}

export function fail(res, error) {
  if (error instanceof Refused) json(res, error.status, { error: error.message });
  else {
    if (!(error instanceof StripeError)) console.error("billing:", error);
    json(res, error instanceof StripeError ? 502 : 500, { error: "Payments aren't available right now. Try again in a moment." });
  }
}
