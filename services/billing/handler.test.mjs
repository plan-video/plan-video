import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Readable } from "node:stream";

import { bestSubscription, form, handleBilling, planOfPrice, syncCustomer, verifySignature } from "./handler.mjs";

const PRICES = ["creator_20_monthly", "creator_20_yearly", "creator_50_monthly", "creator_50_yearly", "creator_monthly", "creator_yearly", "pro_monthly", "pro_yearly", "agency_monthly", "agency_yearly", "accounts_monthly", "accounts_yearly"];
const sub = (status, lookup_key, extra = {}) => ({ id: `sub_${lookup_key}_${status}`, status, items: { data: [{ price: { lookup_key } }] }, ...extra });

test("form encodes nested objects and arrays the way Stripe reads them", () => {
  const body = form({ mode: "subscription", line_items: [{ price: "p_1", quantity: 1 }], expand: ["a", "b"], skip: undefined, meta: { user_id: "u" } }).toString();
  assert.equal(decodeURIComponent(body), "mode=subscription&line_items[0][price]=p_1&line_items[0][quantity]=1&expand[0]=a&expand[1]=b&meta[user_id]=u");
});

test("planOfPrice reads the lookup key, then metadata", () => {
  assert.deepEqual(planOfPrice({ lookup_key: "planvideo_pro_yearly" }), { plan: "pro", billing: "yearly" });
  assert.deepEqual(planOfPrice({ lookup_key: "old", metadata: { plan: "agency" }, recurring: { interval: "month" } }), { plan: "agency", billing: "monthly" });
  assert.equal(planOfPrice({ lookup_key: "something_else" }), null);
  assert.deepEqual(planOfPrice({ lookup_key: "planvideo_creator_50_yearly" }), { plan: "creator", billing: "yearly", streams: 50 });
  assert.deepEqual(planOfPrice({ lookup_key: null, metadata: { plan: "creator", streams: "50" }, recurring: { interval: "month" } }), { plan: "creator", billing: "monthly", streams: 50 });
  // Creator from before its streams were picked has none.
  assert.deepEqual(planOfPrice({ lookup_key: "planvideo_creator_monthly" }), { plan: "creator", billing: "monthly" });
});

test("bestSubscription keeps the highest plan still paid for", () => {
  assert.equal(bestSubscription([]), null);
  assert.equal(bestSubscription([sub("canceled", "planvideo_agency_monthly"), sub("incomplete", "planvideo_pro_monthly")]), null);
  const best = bestSubscription([sub("active", "planvideo_creator_yearly"), sub("past_due", "planvideo_pro_monthly"), sub("unpaid", "planvideo_agency_monthly")]);
  assert.equal(best.plan, "pro");
  assert.equal(best.level, 3);
  assert.equal(bestSubscription([sub("active", "planvideo_creator_20_monthly"), sub("active", "planvideo_creator_100_monthly"), sub("active", "planvideo_creator_monthly")]).streams, 100);
});

test("checkout charges in the currency shown, unless the customer is already billed in one", async () => {
  const { checkoutCurrency } = await import("./handler.mjs");
  const both = { currency: "eur", currency_options: { eur: {}, usd: {} } };
  const euroOnly = { currency: "eur" };
  assert.equal(checkoutCurrency("usd", null, [both]), "usd");
  assert.equal(checkoutCurrency("eur", null, [both]), "eur");
  assert.equal(checkoutCurrency("usd", "eur", [both]), "eur");
  assert.equal(checkoutCurrency("gbp", null, [both]), undefined);
  assert.equal(checkoutCurrency(undefined, null, [both]), undefined);
  // Every line has to exist in that currency, Agency's extra accounts too.
  assert.equal(checkoutCurrency("usd", null, [both, euroOnly]), undefined);  assert.equal(checkoutCurrency("inr", null, [{ currency: "eur", currency_options: { inr: {} } }]), "inr");
});

test("a rupee charge above UPI's ₹15,000 starts without a trial", async () => {
  const { trialFitsUpi } = await import("./handler.mjs");
  const rupees = (paise) => ({ currency: "eur", unit_amount: 1900, currency_options: { inr: { unit_amount: paise } } });
  assert.equal(trialFitsUpi("eur", [{ price: rupees(9_999_900), quantity: 1 }]), true);
  assert.equal(trialFitsUpi("inr", [{ price: rupees(1_438_800), quantity: 1 }]), true);
  assert.equal(trialFitsUpi("inr", [{ price: rupees(2_878_800), quantity: 1 }]), false);
  // Agency's extra accounts count towards the charge.
  assert.equal(trialFitsUpi("inr", [{ price: rupees(299_900), quantity: 1 }, { price: rupees(4_900), quantity: 300 }]), false);
});

test("verifySignature takes Stripe's signature and refuses others", () => {
  const secret = "whsec_test";
  const payload = '{"id":"evt_1"}';
  const t = 1_800_000_000;
  const v1 = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  assert.equal(verifySignature(payload, `t=${t},v1=${v1}`, secret, t + 10), true);
  assert.equal(verifySignature(payload, `t=${t},v0=x,v1=${"0".repeat(64)},v1=${v1}`, secret, t), true);
  assert.equal(verifySignature(payload + " ", `t=${t},v1=${v1}`, secret, t), false);
  assert.equal(verifySignature(payload, `t=${t},v1=${v1}`, "whsec_other", t), false);
  assert.equal(verifySignature(payload, `t=${t},v1=${v1}`, secret, t + 3600), false);
  assert.equal(verifySignature(payload, undefined, secret, t), false);
});

test("waitsForRenewal holds back smaller plans and yearly to monthly", async () => {
  const { waitsForRenewal } = await import("./handler.mjs");
  assert.equal(waitsForRenewal({ plan: "pro", billing: "monthly" }, { plan: "creator", billing: "monthly" }), true);
  assert.equal(waitsForRenewal({ plan: "pro", billing: "monthly" }, { plan: "creator", billing: "yearly" }), true);
  assert.equal(waitsForRenewal({ plan: "pro", billing: "yearly" }, { plan: "pro", billing: "monthly" }), true);
  assert.equal(waitsForRenewal({ plan: "pro", billing: "monthly" }, { plan: "pro", billing: "yearly" }), false);
  assert.equal(waitsForRenewal({ plan: "creator", billing: "yearly" }, { plan: "pro", billing: "monthly" }), false);
  assert.equal(waitsForRenewal({ plan: "agency", billing: "monthly" }, { plan: "pro", billing: "yearly" }), true);
  const creator = (streams, billing = "monthly") => ({ plan: "creator", billing, streams });
  assert.equal(waitsForRenewal(creator(50), creator(20, "yearly")), true);
  assert.equal(waitsForRenewal(creator(20, "yearly"), creator(50)), false);
  assert.equal(waitsForRenewal(creator(50, "yearly"), creator(50)), true);
  // Creator from before its streams were picked has 30.
  assert.equal(waitsForRenewal(creator(undefined), creator(20)), true);
  assert.equal(waitsForRenewal(creator(undefined), creator(50)), false);
});

test("bestSubscription finds the plan whichever line comes first, and counts the extra accounts", async () => {
  const { isAccountsPrice } = await import("./handler.mjs");
  const lines = (...items) => ({ id: "sub_x", status: "active", items: { data: items } });
  const extra = { price: { lookup_key: "planvideo_accounts_monthly" }, quantity: 25 };
  const agency = { price: { lookup_key: "planvideo_agency_monthly" }, quantity: 1 };
  assert.equal(isAccountsPrice(extra.price), true);
  assert.equal(isAccountsPrice({ lookup_key: "old", metadata: { addon: "accounts" } }), true);
  assert.equal(isAccountsPrice(agency.price), false);
  assert.equal(planOfPrice(extra.price), null);

  const best = bestSubscription([lines(extra, agency)]);
  assert.equal(best.plan, "agency");
  assert.equal(best.extraAccounts, 25);
  assert.equal(bestSubscription([lines(agency)]).extraAccounts, 0);
  assert.equal(bestSubscription([lines(extra, { price: { lookup_key: "planvideo_creator_20_monthly" } })]).extraAccounts, 25);
});

test("extrasFor turns the accounts asked for into the ones past what the plan includes", async () => {
  const { extrasFor } = await import("./handler.mjs");
  assert.equal(extrasFor("agency", 100), 0);
  assert.equal(extrasFor("agency", 40), 0);
  assert.equal(extrasFor("agency", 150.7), 50);
  assert.equal(extrasFor("creator", 40), 25);
  assert.equal(extrasFor("pro", 40), 0);
  assert.equal(extrasFor("agency", 5000), 900);
  assert.equal(extrasFor("agency", "150"), undefined);
  assert.equal(extrasFor("agency", Number.NaN), undefined);
  assert.equal(extrasFor("agency", undefined), undefined);
});

test("the prices are asked for ten at a time, as many as Stripe takes", async () => {
  const { priceKeys } = await import("./handler.mjs");
  assert.ok(priceKeys().every((keys) => keys.length <= 10));
  assert.ok(["planvideo_creator_200_yearly", "planvideo_creator_monthly", "planvideo_pro_yearly", "planvideo_accounts_monthly"].every((key) => priceKeys().flat().includes(key)));
});

test("end, for a deleted account, expires open checkouts and cancels every subscription not over yet, on every page", async (t) => {
  const calls = [];
  const subscriptions = [
    [sub("active", "planvideo_pro_monthly"), sub("canceled", "planvideo_creator_monthly")],
    [sub("unpaid", "planvideo_agency_monthly"), sub("paused", "planvideo_creator_yearly"), sub("incomplete_expired", "planvideo_pro_yearly")],
  ];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    calls.push(`${method} ${pathname}`);
    if (pathname === "/auth/v1/user") return Response.json({ id: "user-1", email: "a@b.test" });
    if (pathname === "/rest/v1/rpc/billing_user") return Response.json([{ stripe_customer_id: "cus_1", access_level: 3 }]);
    if (pathname === "/rest/v1/rpc/billing_set_plan") return Response.json(true);
    if (pathname === "/v1/customers/cus_1") return Response.json({ id: "cus_1" });
    if (pathname === "/v1/checkout/sessions" && method === "GET") {
      assert.equal(searchParams.get("status"), "open");
      return Response.json({ data: [{ id: "cs_1" }, { id: "cs_done" }], has_more: false });
    }
    if (pathname === "/v1/checkout/sessions/cs_done/expire") return Response.json({ error: { message: "Only open sessions can be expired." } }, { status: 400 });
    if (pathname === "/v1/subscriptions" && method === "GET") {
      if (searchParams.get("status") === "all") return Response.json({ data: [], has_more: false });
      assert.equal(searchParams.get("status"), null);
      const page = searchParams.get("starting_after") ? 1 : 0;
      return Response.json({ data: subscriptions[page], has_more: page === 0 });
    }
    return Response.json({});
  });
  t.mock.method(console, "error", () => undefined);

  const req = Object.assign(Readable.from([Buffer.from("{}")]), { method: "POST", headers: { authorization: `Bearer x.${Buffer.from("{}").toString("base64url")}.y` } });
  let status = 0;
  let answer = "";
  const res = { writableEnded: false, writeHead: (code) => (status = code), end: (text) => (answer = text) };
  await handleBilling(req, res, "/api/billing/end", { stripeKey: "sk", webhookSecret: "wh", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", databaseKey: "billing" });

  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(answer), { ended: 3 });
  assert.deepEqual(calls.filter((call) => call.startsWith("POST /v1/checkout") || call.startsWith("DELETE")), [
    "POST /v1/checkout/sessions/cs_1/expire",
    "POST /v1/checkout/sessions/cs_done/expire",
    "DELETE /v1/subscriptions/sub_planvideo_pro_monthly_active",
    "DELETE /v1/subscriptions/sub_planvideo_agency_monthly_unpaid",
    "DELETE /v1/subscriptions/sub_planvideo_creator_yearly_paused",
  ]);
});

test("more streams with extra accounts on the plan moves both lines at once, charged now", async (t) => {
  const posts = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    if (pathname === "/auth/v1/user") return Response.json({ id: "user-1", email: "a@b.test" });
    if (pathname === "/rest/v1/rpc/billing_user") return Response.json([{ stripe_customer_id: "cus_1", access_level: 3 }]);
    if (pathname === "/rest/v1/rpc/billing_set_plan") return Response.json(true);
    if (pathname === "/v1/customers/cus_1") return Response.json({ id: "cus_1" });
    if (pathname === "/v1/prices")
      return Response.json({ data: PRICES.map((key) => ({ id: `price_${key}`, lookup_key: `planvideo_${key}` })) });
    if (pathname === "/v1/subscriptions" && method === "GET")
      return Response.json({ data: [{ id: "sub_1", status: "active", items: { data: [{ id: "si_plan", price: { lookup_key: "planvideo_creator_20_monthly" } }, { id: "si_acc", quantity: 10, price: { lookup_key: "planvideo_accounts_monthly" } }] } }] });
    if (method === "POST" && pathname.startsWith("/v1/")) posts.push({ path: pathname, body: new URLSearchParams(init.body) });
    return Response.json({});
  });

  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ plan: "creator", billing: "yearly", streams: 50 }))]), {
    method: "POST",
    headers: { authorization: `Bearer x.${Buffer.from("{}").toString("base64url")}.y` },
  });
  let status = 0;
  let answer = "";
  const res = { writableEnded: false, writeHead: (code) => (status = code), end: (text) => (answer = text) };
  await handleBilling(req, res, "/api/billing/checkout", { stripeKey: "sk", webhookSecret: "wh", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", databaseKey: "billing", publicUrl: "https://plan.test" });

  assert.equal(status, 200, answer);
  assert.deepEqual(JSON.parse(answer), { updated: true });
  assert.deepEqual(posts.map((post) => post.path), ["/v1/subscriptions/sub_1"]);
  const body = posts[0].body;
  assert.equal(body.get("items[0][id]"), "si_plan");
  assert.equal(body.get("items[0][price]"), "price_creator_50_yearly");
  assert.equal(body.get("items[1][id]"), "si_acc");
  assert.equal(body.get("items[1][price]"), "price_accounts_yearly");
  assert.equal(body.get("items[1][quantity]"), "10");
  assert.equal(body.get("proration_behavior"), "always_invoice");
  assert.equal(body.get("payment_behavior"), "pending_if_incomplete");
});

/** Calls a billing route as a signed-in person, with Stripe and the database answered by `answer`. One `id` is let through 30 times a minute. */
async function asPerson(t, path, body, answer, verb = "POST", id = "user-1") {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const form = method === "GET" ? searchParams : new URLSearchParams(init.body);
    sent.push({ method, path: pathname, headers: init.headers ?? {}, body: method === "GET" ? form : pathname.startsWith("/rest/") ? JSON.parse(init.body) : form });
    const answered = await answer?.(method, pathname, form);
    if (answered) return answered;
    if (pathname === "/auth/v1/user") return Response.json({ id, email: "a@b.test" });
    if (pathname === "/rest/v1/rpc/billing_user") return Response.json([{ stripe_customer_id: "cus_1", access_level: 1 }]);
    if (pathname === "/rest/v1/rpc/billing_set_plan") return Response.json(true);
    if (pathname === "/v1/customers/cus_1") return Response.json({ id: "cus_1" });
    if (pathname === "/v1/billing_portal/configurations") return Response.json({ data: [{ id: "bpc_1", metadata: { app: "planvideo" } }] });
    if (pathname === "/v1/prices") return Response.json({ data: PRICES.map((key) => ({ id: `price_${key}`, lookup_key: `planvideo_${key}` })) });
    return Response.json({ id: "x", url: "https://stripe.test/x" });
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: verb, headers: { authorization: `Bearer ${id}.${Buffer.from("{}").toString("base64url")}.y` } });
  let status = 0;
  let answered = "";
  const res = { writableEnded: false, writeHead: (code) => (status = code), end: (text) => (answered = text) };
  await handleBilling(req, res, path, { stripeKey: "sk", webhookSecret: "wh", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", databaseKey: "billing", publicUrl: "https://plan.test" }).catch((error) => {
    throw Object.assign(error, { sent });
  });
  return { status, answer: JSON.parse(answered), sent };
}

const listed = (data) => (method, pathname) => {
  if (method === "GET" && pathname === "/v1/subscriptions") return Response.json({ data, has_more: false });
  if (method === "GET" && pathname === "/v1/invoices") return Response.json({ data: [], has_more: false });
  return undefined;
};

test("checkout gives a 7-day trial, card asked, only to someone who has never had a subscription", async (t) => {
  const first = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, listed([]));
  assert.equal(first.status, 200);
  const call = first.sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions");
  assert.equal(call.headers["Stripe-Version"], "2026-09-30.endive");
  const session = call.body;
  assert.equal(session.get("subscription_data[trial_period_days]"), "7");
  assert.equal(session.get("subscription_data[metadata][trial]"), "true");
  assert.equal(session.get("subscription_data[trial_settings][end_behavior][missing_payment_method]"), "cancel");
  assert.equal(session.get("payment_method_collection"), "always");
  // Managed Payments refuses any limit on payment methods, and API version endive refuses the old field.
  assert.equal(session.get("allowed_payment_method_types[0]"), null);
  assert.equal(session.get("payment_method_types[0]"), null);

  t.mock.restoreAll();
  const again = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, listed([sub("canceled", "planvideo_pro_monthly", { metadata: { trial: "true" } })]));
  const paid = again.sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").body;
  assert.equal(paid.get("subscription_data[trial_period_days]"), null);
  assert.equal(paid.get("subscription_data[metadata][trial]"), null);
  assert.equal(paid.get("discounts[0][coupon]"), null);
  assert.equal(paid.get("allow_promotion_codes"), "true");
  assert.equal(paid.get("allowed_payment_method_types[0]"), null);
  assert.equal(paid.get("payment_method_types[0]"), null);
});

test("the offer emailed after a trial ended unpaid comes off a monthly checkout, and a Stripe without the coupon still sells", async (t) => {
  const ended = listed([sub("canceled", "planvideo_creator_monthly", { metadata: { trial: "true" } })]);
  const offered = (refuse) => (method, pathname, form) => {
    if (pathname === "/rest/v1/rpc/billing_comeback_offer") return Response.json("2027-01-04T12:00:00+00:00");
    if (refuse && method === "POST" && pathname === "/v1/checkout/sessions" && form.get("discounts[0][coupon]")) return Response.json({ error: { message: "No such coupon" } }, { status: 400 });
    return ended(method, pathname);
  };
  const sessions = (sent) => sent.filter((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").map((call) => call.body);

  const { sent } = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, offered(false));
  assert.deepEqual(sent.find((call) => call.path === "/rest/v1/rpc/billing_comeback_offer").body, { key: "billing", person: "user-1" });
  const [discounted] = sessions(sent);
  assert.equal(discounted.get("discounts[0][coupon]"), "planvideo_comeback_streams");
  // Stripe refuses a session with both.
  assert.equal(discounted.get("allow_promotion_codes"), null);
  assert.equal(discounted.get("subscription_data[trial_period_days]"), null);

  t.mock.restoreAll();
  t.mock.method(console, "error", () => undefined);
  const refused = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, offered(true));
  assert.equal(refused.status, 200);
  assert.deepEqual(sessions(refused.sent).map((body) => [body.get("discounts[0][coupon]"), body.get("allow_promotion_codes")]), [["planvideo_comeback_streams", null], [null, "true"]]);

  t.mock.restoreAll();
  const account = await asPerson(t, "/api/billing/account", {}, offered(false), "GET");
  assert.deepEqual(account.answer.comeback, { percent: 30, until: Date.parse("2027-01-04T12:00:00Z") });

  // Off the first invoice only, so a yearly plan would get the whole year for 30% less.
  t.mock.restoreAll();
  const yearly = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "yearly" }, offered(false));
  assert.deepEqual(sessions(yearly.sent).map((body) => [body.get("discounts[0][coupon]"), body.get("allow_promotion_codes")]), [[null, "true"]]);
});

test("starting now skips the trial and marks the subscription for the bonus, only for someone who could have had a trial", async (t) => {
  const first = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly", now: true }, listed([]));
  const session = first.sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").body;
  assert.equal(session.get("subscription_data[trial_period_days]"), null);
  assert.equal(session.get("subscription_data[metadata][trial]"), null);
  assert.equal(session.get("subscription_data[metadata][start_bonus]"), "true");

  t.mock.restoreAll();
  const again = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly", now: true }, listed([sub("canceled", "planvideo_creator_monthly")]));
  const paid = again.sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").body;
  assert.equal(paid.get("subscription_data[metadata][start_bonus]"), null);
});

test("checkout sends Clip Studio's buyers back to Clip Studio, anyone else to Billing", async (t) => {
  const urls = async (body) => {
    t.mock.restoreAll();
    const { sent } = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly", ...body }, listed([]));
    const session = sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").body;
    return [session.get("success_url"), session.get("cancel_url")];
  };
  assert.deepEqual(await urls({ back: "clips" }), ["https://plan.test/dashboard?dashboard=clips&checkout=success", "https://plan.test/dashboard?dashboard=clips"]);
  assert.deepEqual(await urls({}), ["https://plan.test/dashboard?dashboard=billing&checkout=success", "https://plan.test/dashboard?dashboard=billing"]);
  assert.deepEqual(await urls({ back: "https://evil.test" }), ["https://plan.test/dashboard?dashboard=billing&checkout=success", "https://plan.test/dashboard?dashboard=billing"]);
});

test("a switch during the trial happens now, charges nothing, keeps the trial and undoes a cancel", async (t) => {
  const trialing = { id: "sub_t", status: "trialing", cancel_at: 1_900_000_000, metadata: { trial: "true" }, items: { data: [{ id: "si_plan", price: { lookup_key: "planvideo_pro_monthly" } }] } };
  const { status, answer, sent } = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, listed([trialing]));
  assert.equal(status, 200);
  assert.deepEqual(answer, { updated: true });
  const posts = sent.filter((call) => call.method === "POST" && call.path.startsWith("/v1/"));
  // Downgrades otherwise wait for the renewal through a schedule; none is made.
  assert.deepEqual(posts.map((call) => call.path), ["/v1/subscriptions/sub_t"]);
  const body = posts[0].body;
  assert.equal(body.get("items[0][id]"), "si_plan");
  assert.equal(body.get("items[0][price]"), "price_creator_20_monthly");
  assert.equal(body.get("proration_behavior"), "none");
  assert.equal(body.get("cancel_at"), "");
  assert.equal(body.get("trial_end"), null);
});

test("sync writes when a trial ends, and none for a gifted plan", async (t) => {
  const until = 1_900_000_000;
  const trial = { id: "sub_t", status: "trialing", trial_end: until, metadata: { trial: "true" }, items: { data: [{ price: { lookup_key: "planvideo_creator_monthly" } }] } };
  const { sent } = await asPerson(t, "/api/billing/sync", {}, listed([trial]));
  assert.deepEqual(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_trial").body, { key: "billing", customer: "cus_1", until: new Date(until * 1000).toISOString() });

  t.mock.restoreAll();
  const gift = { ...trial, metadata: { user_id: "user-1" } };
  const gifted = await asPerson(t, "/api/billing/sync", {}, listed([gift]));
  assert.equal(gifted.sent.find((call) => call.path === "/rest/v1/rpc/billing_set_trial").body.until, null);
});

test("sync gives the bonus streams while a plan started without its trial is live, and takes them back after", async (t) => {
  const bonus = async (subs) => {
    t.mock.restoreAll();
    const { sent } = await asPerson(t, "/api/billing/sync", {}, listed(subs));
    return sent.find((call) => call.path === "/rest/v1/rpc/billing_set_bonus")?.body;
  };
  const started = { id: "sub_n", status: "active", metadata: { start_bonus: "true" }, items: { data: [{ price: { lookup_key: "planvideo_creator_monthly" } }] } };
  assert.deepEqual(await bonus([started]), { key: "billing", customer: "cus_1", scans: 10 });
  assert.equal((await bonus([{ ...started, status: "past_due" }])).scans, 10);
  assert.equal((await bonus([{ ...started, status: "canceled" }])).scans, 0);
  assert.equal((await bonus([{ ...started, metadata: {} }])).scans, 0);
  assert.equal((await bonus([{ ...started, metadata: { trial: "true" } }])).scans, 0);
  assert.equal((await bonus([{ ...started, status: "trialing", trial_end: 1_900_000_000, metadata: { trial: "true", start_bonus: "true" } }])).scans, 0);
});

test("a trial whose first charge failed drops to Free while Stripe retries; a failed renewal keeps the plan", async (t) => {
  const trialEnd = 1_900_000_000;
  const overdue = (periodStart, extra = {}) => ({
    id: "sub_t",
    status: "past_due",
    trial_end: trialEnd,
    metadata: { trial: "true" },
    items: { data: [{ current_period_start: periodStart, price: { lookup_key: "planvideo_pro_monthly" } }] },
    ...extra,
  });
  const level = async (subscriptions) => {
    t.mock.restoreAll();
    let written;
    t.mock.method(globalThis, "fetch", async (url, init = {}) => {
      const { pathname } = new URL(url);
      if (pathname === "/rest/v1/rpc/billing_set_plan") written = JSON.parse(init.body).level;
      if (pathname === "/rest/v1/rpc/billing_set_trial") until = JSON.parse(init.body).until;
      return listed(subscriptions)(init.method ?? "GET", pathname) ?? Response.json(true);
    });
    const level = await syncCustomer({ stripeKey: "sk", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", databaseKey: "billing" }, "cus_1");
    assert.equal(written, level);
    return level;
  };
  let until;
  // trial_until stays on the trial's end while its charge is owed, so the publisher still sends what was scheduled.
  assert.equal(await level([overdue(trialEnd)]), 1);
  assert.equal(until, new Date(trialEnd * 1000).toISOString());
  assert.equal(await level([overdue(trialEnd + 1)]), 1);
  assert.equal(await level([overdue(trialEnd), sub("active", "planvideo_creator_monthly")]), 2);
  assert.equal(until, null);
  assert.equal(await level([overdue(trialEnd + 30 * 86_400)]), 3);
  assert.equal(until, null);
  assert.equal(await level([overdue(1_800_000_000, { trial_end: null, metadata: {} })]), 3);
  assert.equal(await level([{ ...overdue(trialEnd), status: "active" }]), 3);
  assert.equal(until, null);
  assert.equal(await level([{ ...overdue(trialEnd), status: "canceled" }]), 1);
  assert.equal(until, null);
});

test("picking a plan while the first charge after a trial is unpaid opens that charge to pay, and changes nothing", async (t) => {
  const overdue = { id: "sub_t", status: "past_due", trial_end: 1_900_000_000, metadata: { trial: "true" }, items: { data: [{ id: "si_plan", current_period_start: 1_900_000_000, price: { lookup_key: "planvideo_creator_monthly" } }] } };
  const { status, answer, sent } = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, (method, pathname) =>
    method === "GET" && pathname === "/v1/subscriptions/sub_t"
      ? Response.json({ ...overdue, latest_invoice: { status: "open", hosted_invoice_url: "https://invoice.stripe.test/i/first" } })
      : listed([overdue])(method, pathname),
  );
  assert.equal(status, 200);
  assert.deepEqual(answer, { pay: "https://invoice.stripe.test/i/first" });
  assert.equal(sent.some((call) => call.method === "POST" && call.path.startsWith("/v1/")), false);
});

test("the plan is still written when the database can't take the trial or the bonus yet", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const trial = { id: "sub_t", status: "trialing", created: 1_899_400_000, trial_end: 1_900_000_000, metadata: { trial: "true" }, items: { data: [{ price: { lookup_key: "planvideo_creator_monthly" } }] } };
  const { status, answer, sent } = await asPerson(t, "/api/billing/sync", {}, (method, pathname) =>
    pathname === "/rest/v1/rpc/billing_set_trial" || pathname === "/rest/v1/rpc/billing_set_bonus" ? new Response("no such function", { status: 404 }) : listed([trial])(method, pathname),
  );
  assert.equal(status, 200);
  assert.deepEqual(answer, { level: 2 });
  assert.ok(sent.some((call) => call.path === "/rest/v1/rpc/billing_set_conversion"));
});

test("sync notes when the customer started a trial and first paid, and nothing for a gift", async (t) => {
  const iso = (seconds) => new Date(seconds * 1000).toISOString();
  const trial = { id: "sub_t", status: "active", created: 1_800_000_000, trial_end: 1_800_604_800, metadata: { trial: "true" }, items: { data: [{ price: { lookup_key: "planvideo_creator_monthly" } }] } };
  const invoices = [
    { amount_paid: 1900, created: 1_800_604_700, status_transitions: { paid_at: 1_800_604_900 } },
    { amount_paid: 0, created: 1_800_000_000, status_transitions: { paid_at: 1_800_000_000 } },
  ];
  const { sent } = await asPerson(t, "/api/billing/sync", {}, (method, pathname) =>
    pathname === "/v1/invoices" ? Response.json({ data: invoices, has_more: false }) : listed([trial])(method, pathname),
  );
  assert.deepEqual(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_conversion").body, { key: "billing", customer: "cus_1", trial_started: iso(1_800_000_000), paid: iso(1_800_604_900) });

  t.mock.restoreAll();
  const gift = { ...trial, status: "trialing", metadata: { user_id: "user-1" } };
  const gifted = await asPerson(t, "/api/billing/sync", {}, (method, pathname) =>
    pathname === "/v1/invoices" ? Response.json({ data: [invoices[1]], has_more: false }) : listed([gift])(method, pathname),
  );
  assert.deepEqual(gifted.sent.find((call) => call.path === "/rest/v1/rpc/billing_set_conversion").body, { key: "billing", customer: "cus_1", trial_started: null, paid: null });
});

test("a checkout Stripe refuses is noted for the admin page; a wrong pick isn't", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const refused = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, (method, pathname) =>
    method === "POST" && pathname === "/v1/checkout/sessions"
      ? Response.json({ error: { message: "The `payment_method_types` parameter is no longer supported." } }, { status: 400 })
      : listed([])(method, pathname),
  ).catch((error) => error);
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.sent.find((call) => call.path === "/rest/v1/rpc/billing_checkout_failed").body, {
    key: "billing",
    person: "user-1",
    plan: "creator",
    message: "The `payment_method_types` parameter is no longer supported.",
  });

  t.mock.restoreAll();
  const wrong = await asPerson(t, "/api/billing/checkout", { plan: "gold", billing: "monthly" }, listed([])).catch((error) => error);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.sent.find((call) => call.path === "/rest/v1/rpc/billing_checkout_failed"), undefined);
  assert.equal([...refused.sent, ...wrong.sent].find((call) => call.path === "/rest/v1/rpc/billing_checkout_opened"), undefined);
});

test("an opened checkout is noted for the note to people who leave it, and a database that can't note it doesn't stop the sale", async (t) => {
  const opened = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, listed([]));
  assert.deepEqual(opened.sent.find((call) => call.path === "/rest/v1/rpc/billing_checkout_opened").body, { key: "billing", person: "user-1" });

  t.mock.restoreAll();
  t.mock.method(console, "error", () => undefined);
  const down = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly" }, (method, pathname) =>
    pathname === "/rest/v1/rpc/billing_checkout_opened" ? new Response("no such function", { status: 404 }) : listed([])(method, pathname),
  );
  assert.equal(down.status, 200);
  assert.deepEqual(down.answer, { url: "https://stripe.test/x" });
});

/** Prices as Stripe lists them once setup-stripe.mjs has added dollars to the euro prices. */
const withDollars = (method, pathname) =>
  pathname === "/v1/prices"
    ? Response.json({
        data: PRICES.map((key) => ({ id: `price_${key}`, lookup_key: `planvideo_${key}`, currency: "eur", currency_options: { eur: {}, usd: {} } })),
      })
    : undefined;

test("checkout charges in dollars when the page showed them, and still opens if Stripe refuses the currency", async (t) => {
  t.mock.method(console, "error", () => undefined);
  // Past the 10-minute price cache, so these prices are read.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
  const { status, answer, sent } = await asPerson(t, "/api/billing/checkout", { plan: "creator", billing: "monthly", currency: "usd" }, (method, pathname, form) => {
    if (method === "POST" && pathname === "/v1/checkout/sessions" && form.get("currency")) return Response.json({ error: { message: "currency isn't supported here" } }, { status: 400 });
    return withDollars(method, pathname) ?? listed([])(method, pathname);
  });
  assert.equal(status, 200);
  assert.deepEqual(answer, { url: "https://stripe.test/x" });
  const sessions = sent.filter((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").map((call) => call.body.get("currency"));
  assert.deepEqual(sessions, ["usd", null]);
});

test("the account shows a customer billed in dollars what they pay in dollars", async (t) => {
  const dollarSub = { ...sub("active", "planvideo_creator_monthly"), currency: "usd", items: { data: [{ price: { lookup_key: "planvideo_creator_monthly", currency: "eur", unit_amount: 1900 }, quantity: 1 }] } };
  const { answer } = await asPerson(t, "/api/billing/account", {}, (method, pathname) => {
    if (pathname === "/v1/customers/cus_1") return Response.json({ id: "cus_1", currency: "usd" });
    if (pathname.startsWith("/v1/subscription_schedules")) return Response.json({});
    return listed([dollarSub])(method, pathname);
  }, "GET");
  assert.equal(answer.summary.currency, "usd");
  assert.equal(answer.summary.amount, 1900);
  assert.equal(answer.currency, "usd");
});

test("an overdue account links Stripe's page for the bill, and says when the plan waits for it", async (t) => {
  const overdue = { id: "sub_t", status: "past_due", trial_end: 1_900_000_000, metadata: { trial: "true" }, items: { data: [{ current_period_start: 1_900_000_000, price: { lookup_key: "planvideo_creator_monthly", unit_amount: 1900 }, quantity: 1 }] } };
  const accountOf = async (subscription, invoice) =>
    (
      await asPerson(t, "/api/billing/account", {}, (method, pathname) => {
        if (pathname === "/v1/customers/cus_1") return Response.json({ id: "cus_1" });
        if (pathname.startsWith("/v1/subscription_schedules")) return Response.json({});
        if (pathname === "/v1/subscriptions/sub_t") return Response.json({ ...subscription, latest_invoice: invoice });
        return listed([subscription])(method, pathname);
      }, "GET")
    ).answer.summary;
  const open = { status: "open", hosted_invoice_url: "https://invoice.stripe.test/i/first" };

  const first = await accountOf(overdue, open);
  assert.equal(first.payUrl, open.hosted_invoice_url);
  assert.equal(first.owed, true);

  const renewal = await accountOf({ ...overdue, items: { data: [{ ...overdue.items.data[0], current_period_start: 1_900_000_000 + 30 * 86_400 }] } }, open);
  assert.equal(renewal.payUrl, open.hosted_invoice_url);
  assert.equal(renewal.owed, false);

  assert.equal((await accountOf(overdue, { ...open, status: "paid" })).payUrl, null);
  assert.equal((await accountOf({ ...overdue, status: "active" }, open)).payUrl, null);
});

const trialOnCard = (fingerprint) => ({
  id: "sub_t",
  status: "trialing",
  trial_end: 1_900_000_000,
  metadata: { trial: "true" },
  default_payment_method: { card: { fingerprint } },
  items: { data: [{ price: { lookup_key: "planvideo_creator_monthly" } }] },
});

test("a trial on a card that had one before is cancelled without a charge, and the account stays on Free", async (t) => {
  let sub = trialOnCard("fp_used");
  const { status, answer, sent } = await asPerson(t, "/api/billing/sync", {}, (method, pathname) => {
    if (pathname === "/rest/v1/rpc/billing_claim_trial_card") return Response.json(false);
    if (method === "DELETE" && pathname === "/v1/subscriptions/sub_t") sub = { ...sub, status: "canceled", metadata: { ...sub.metadata, trial_refused: "card" } };
    return listed([sub])(method, pathname);
  });
  assert.equal(status, 200);
  assert.deepEqual(answer, { level: 1, trialRefused: true });
  assert.deepEqual(sent.find((call) => call.path === "/rest/v1/rpc/billing_claim_trial_card").body, { key: "billing", card: "fp_used", subscription: "sub_t" });
  const changes = sent.filter((call) => call.path === "/v1/subscriptions/sub_t");
  assert.deepEqual(changes.map((call) => call.method), ["POST", "DELETE"]);
  assert.equal(changes[0].body.get("metadata[trial_refused]"), "card");
  assert.equal(changes[0].body.get("trial_end"), null);
  assert.equal(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_plan").body.level, 1);
  assert.equal(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_trial").body.until, null);
  assert.equal(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_conversion").body.trial_started, null);
});

test("a trial on a new card goes on, and one the database couldn't check is checked again on the next sync", async (t) => {
  const first = await asPerson(t, "/api/billing/sync", {}, (method, pathname) =>
    pathname === "/rest/v1/rpc/billing_claim_trial_card" ? Response.json(true) : listed([trialOnCard("fp_new")])(method, pathname),
  );
  assert.deepEqual(first.answer, { level: 2 });
  assert.equal(first.sent.some((call) => call.method === "DELETE"), false);

  t.mock.restoreAll();
  t.mock.method(console, "error", () => undefined);
  const down = await asPerson(t, "/api/billing/sync", {}, (method, pathname) =>
    pathname === "/rest/v1/rpc/billing_claim_trial_card" ? new Response("down", { status: 503 }) : listed([trialOnCard("fp_new")])(method, pathname),
  );
  assert.deepEqual(down.answer, { level: 2 });
  assert.equal(down.sent.some((call) => call.method === "DELETE"), false);
});

test("a trial paid with Link or UPI is claimed by its Link account or UPI ID, like a card", async (t) => {
  const paidWith = (method) => ({ ...trialOnCard(null), default_payment_method: method });
  const claims = [];
  for (const method of [
    { type: "link", link: { email: "Someone@Example.com" } },
    { type: "link", link: { email: " someone@example.com" } },
    { type: "upi", upi: { vpa: "someone@okbank" } },
  ]) {
    t.mock.restoreAll();
    let sub = paidWith(method);
    const { answer, sent } = await asPerson(t, "/api/billing/sync", {}, (verb, pathname) => {
      if (pathname === "/rest/v1/rpc/billing_claim_trial_card") return Response.json(false);
      if (verb === "DELETE" && pathname === "/v1/subscriptions/sub_t") sub = { ...sub, status: "canceled", metadata: { ...sub.metadata, trial_refused: "card" } };
      return listed([sub])(verb, pathname);
    });
    assert.deepEqual(answer, { level: 1, trialRefused: true }, `a ${method.type} that had a trial before is refused`);
    claims.push(sent.find((call) => call.path === "/rest/v1/rpc/billing_claim_trial_card").body.card);
  }
  assert.equal(claims[0], claims[1], "the same Link account, however it's typed");
  assert.notEqual(claims[0], claims[2]);
  assert.ok(claims.every((claim) => /^(link|upi):[0-9a-f]{64}$/.test(claim)), "kept as a hash, not the address itself");
});

test("starting the plan now undoes a cancel, then ends the trial once the card is charged; outside a trial it's refused", async (t) => {
  const trialing = { ...trialOnCard("fp_new"), cancel_at: 1_900_000_000 };
  let ended = false;
  const { status, answer, sent } = await asPerson(t, "/api/billing/start", {}, (method, pathname, form) => {
    if (pathname === "/rest/v1/rpc/billing_claim_trial_card") return Response.json(true);
    if (method === "POST" && pathname === "/v1/subscriptions/sub_t" && form.get("trial_end")) {
      ended = true;
      return Response.json({ id: "sub_t", status: "active", pending_update: null });
    }
    return listed([ended ? { ...trialing, status: "active", cancel_at: null } : trialing])(method, pathname);
  });
  assert.equal(status, 200);
  assert.deepEqual(answer, { started: true });
  const [uncancel, start] = sent.filter((call) => call.method === "POST" && call.path === "/v1/subscriptions/sub_t").map((call) => call.body);
  assert.equal(uncancel.get("cancel_at"), "");
  assert.equal(start.get("trial_end"), "now");
  assert.equal(start.get("cancel_at"), null);
  assert.equal(start.get("payment_behavior"), "pending_if_incomplete");
  assert.equal(sent.find((call) => call.path === "/rest/v1/rpc/billing_set_trial").body.until, null);

  t.mock.restoreAll();
  await assert.rejects(asPerson(t, "/api/billing/start", {}, listed([{ ...trialing, status: "active" }])), { status: 409 });
});

test("starting the plan now when the bank asks to confirm leaves the trial as it is and sends the person to pay", async (t) => {
  const trialing = trialOnCard("fp_new");
  const { status, answer, sent } = await asPerson(t, "/api/billing/start", {}, (method, pathname) => {
    if (method === "POST" && pathname === "/v1/subscriptions/sub_t")
      return Response.json({ ...trialing, pending_update: { trial_end: 1_800_000_000 }, latest_invoice: { status: "open", hosted_invoice_url: "https://invoice.stripe.test/i/1" } });
    return listed([trialing])(method, pathname);
  });
  assert.equal(status, 200);
  assert.deepEqual(answer, { pay: "https://invoice.stripe.test/i/1" });
  assert.equal(sent.some((call) => call.path === "/rest/v1/rpc/billing_set_plan"), false);
});

test("more social accounts the bank asks to confirm wait for the payment, on Stripe's page for it", async (t) => {
  const agency = {
    id: "sub_a",
    status: "active",
    items: { data: [{ id: "si_plan", price: { lookup_key: "planvideo_agency_monthly" } }, { id: "si_acc", quantity: 2, price: { lookup_key: "planvideo_accounts_monthly" } }] },
  };
  const { status, answer, sent } = await asPerson(t, "/api/billing/accounts", { accounts: 105 }, (method, pathname) => {
    if (method === "GET" && pathname === "/v1/subscriptions/sub_a") return Response.json({ ...agency, pending_update: {}, latest_invoice: { status: "open", hosted_invoice_url: "https://invoice.stripe.test/i/2" } });
    return listed([agency])(method, pathname);
  });
  assert.equal(status, 200);
  assert.deepEqual(answer, { pay: "https://invoice.stripe.test/i/2" });
  const change = sent.find((call) => call.method === "POST" && call.path === "/v1/subscription_items/si_acc").body;
  assert.equal(change.get("quantity"), "5");
  assert.equal(change.get("payment_behavior"), "pending_if_incomplete");
  assert.equal(sent.some((call) => call.path === "/rest/v1/rpc/billing_set_plan"), false);
});

test("an Agency customer on a retired price stays on Agency at that price, and can still add accounts", async (t) => {
  // What setup-stripe.mjs leaves behind when a plan's price changes: no lookup key, the plan in its metadata.
  const retired = { id: "price_agency_old", lookup_key: null, active: false, metadata: { app: "planvideo", plan: "agency", billing: "monthly" }, recurring: { interval: "month" } };
  const agency = { id: "sub_old", status: "active", items: { data: [{ id: "si_plan", price: retired }] } };

  const synced = await asPerson(t, "/api/billing/sync", {}, listed([agency]));
  assert.equal(synced.sent.find((call) => call.path === "/rest/v1/rpc/billing_set_plan").body.level, 4);

  t.mock.restoreAll();
  await assert.rejects(asPerson(t, "/api/billing/checkout", { plan: "agency", billing: "monthly" }, listed([agency])), { status: 409 });

  t.mock.restoreAll();
  const { status, sent } = await asPerson(t, "/api/billing/accounts", { accounts: 103 }, (method, pathname) => {
    if (method === "GET" && pathname === "/v1/subscriptions/sub_old") return Response.json({ ...agency, latest_invoice: { status: "paid" } });
    return listed([agency])(method, pathname);
  });
  assert.equal(status, 200);
  const added = sent.find((call) => call.method === "POST" && call.path === "/v1/subscription_items").body;
  assert.equal(added.get("subscription"), "sub_old");
  assert.equal(added.get("price"), "price_accounts_monthly");
  assert.equal(added.get("quantity"), "3");
  assert.equal(sent.some((call) => call.method === "POST" && call.path.startsWith("/v1/subscriptions/")), false);
});

/** Checkout asked by someone on `own`; returns the answer and what was sent to Stripe. */
const switchFrom = (t, own, body) => asPerson(t, "/api/billing/checkout", body, (method, pathname) => {
  if (method === "POST" && pathname === "/v1/subscription_schedules") return Response.json({ id: "sched_1", phases: [{ items: [{ price: "price_now", quantity: 1 }], start_date: 1_800_000_000, end_date: 1_802_000_000 }] });
  if (method === "POST" && pathname === "/v1/subscription_schedules/sched_1") return Response.json({ phases: [{}, { start_date: 1_802_000_000 }] });
  return listed([{ id: "sub_1", status: "active", items: { data: [{ id: "si_plan", price: { lookup_key: own } }] } }])(method, pathname);
}, "POST", "user-2");

test("a checkout sells Creator with the streams asked for, and 20 when it doesn't say", async (t) => {
  const bought = async (body) => {
    t.mock.restoreAll();
    const { sent } = await asPerson(t, "/api/billing/checkout", { billing: "monthly", plan: "creator", ...body }, listed([]), "POST", "user-2");
    return sent.find((call) => call.method === "POST" && call.path === "/v1/checkout/sessions").body.get("line_items[0][price]");
  };
  assert.equal(await bought({ streams: 50 }), "price_creator_50_monthly");
  assert.equal(await bought({}), "price_creator_20_monthly");
  await assert.rejects(bought({ streams: 25 }), { status: 400 });
});

test("Pro and Agency can't be bought any more, but whoever has one can change how it's billed", async (t) => {
  await assert.rejects(asPerson(t, "/api/billing/checkout", { plan: "pro", billing: "monthly" }, listed([]), "POST", "user-2"), { status: 409 });
  t.mock.restoreAll();
  await assert.rejects(switchFrom(t, "planvideo_creator_20_monthly", { plan: "agency", billing: "monthly" }), { status: 409 });
  t.mock.restoreAll();
  const { sent } = await switchFrom(t, "planvideo_pro_monthly", { plan: "pro", billing: "yearly" });
  assert.equal(sent.find((call) => call.path === "/v1/billing_portal/sessions").body.get("flow_data[subscription_update_confirm][items][0][price]"), "price_pro_yearly");
  t.mock.restoreAll();
  const down = await switchFrom(t, "planvideo_pro_monthly", { plan: "creator", billing: "monthly", streams: 50 });
  assert.deepEqual(down.answer, { scheduled: { plan: "creator", billing: "monthly", streams: 50, at: 1_802_000_000_000 } });
});

test("fewer streams wait for the renewal and more are charged now", async (t) => {
  const fewer = await switchFrom(t, "planvideo_creator_50_monthly", { plan: "creator", billing: "monthly", streams: 20 });
  assert.deepEqual(fewer.answer, { scheduled: { plan: "creator", billing: "monthly", streams: 20, at: 1_802_000_000_000 } });
  assert.equal(fewer.sent.find((call) => call.path === "/v1/subscription_schedules/sched_1").body.get("phases[1][items][0][price]"), "price_creator_20_monthly");

  t.mock.restoreAll();
  const more = await switchFrom(t, "planvideo_creator_20_monthly", { plan: "creator", billing: "monthly", streams: 50 });
  assert.deepEqual(more.answer, { url: "https://stripe.test/x" });
  assert.equal(more.sent.some((call) => call.path.startsWith("/v1/subscription_schedules")), false);

  t.mock.restoreAll();
  await assert.rejects(switchFrom(t, "planvideo_creator_50_monthly", { plan: "creator", billing: "monthly", streams: 50 }), { status: 409 });
});

test("Creator from before its streams were picked goes yearly at its own price", async (t) => {
  const { sent } = await switchFrom(t, "planvideo_creator_monthly", { plan: "creator", billing: "yearly" });
  assert.equal(sent.find((call) => call.path === "/v1/billing_portal/sessions").body.get("flow_data[subscription_update_confirm][items][0][price]"), "price_creator_yearly");
  t.mock.restoreAll();
  await assert.rejects(switchFrom(t, "planvideo_creator_monthly", { plan: "creator", billing: "monthly" }), { status: 409 });
});

test("sync writes the streams both studios share, and none for a plan from before they did", async (t) => {
  const written = async (...keys) => {
    t.mock.restoreAll();
    const { sent } = await asPerson(t, "/api/billing/sync", {}, listed(keys.map((key) => sub("active", key))), "POST", "user-2");
    return sent.find((call) => call.path === "/rest/v1/rpc/billing_set_streams").body;
  };
  assert.deepEqual(await written("planvideo_creator_50_monthly"), { key: "billing", customer: "cus_1", streams: 50 });
  assert.equal((await written("planvideo_creator_monthly")).streams, null);
  assert.equal((await written("planvideo_pro_monthly")).streams, null);
  assert.equal((await written()).streams, null);
});

test("Creator buys more social accounts past its 15", async (t) => {
  const own = { id: "sub_c", status: "active", items: { data: [{ id: "si_plan", price: { lookup_key: "planvideo_creator_20_monthly" } }] } };
  const { status, answer, sent } = await asPerson(t, "/api/billing/accounts", { accounts: 18 }, (method, pathname) => {
    if (method === "GET" && pathname === "/v1/subscriptions/sub_c") return Response.json({ ...own, latest_invoice: { status: "paid" } });
    return listed([own])(method, pathname);
  }, "POST", "user-2");
  assert.equal(status, 200);
  assert.deepEqual(answer, { extraAccounts: 3 });
  assert.equal(sent.find((call) => call.method === "POST" && call.path === "/v1/subscription_items").body.get("quantity"), "3");
});

test("old Creators move to their new price once, and nobody else does", async () => {
  const { moveFor } = await import("./scripts/move-creators.mjs");
  const price = (key, cents) => ({ id: `price_${key}`, lookup_key: `planvideo_${key}`, unit_amount: cents, currency: "eur", currency_options: { usd: {} } });
  const prices = new Map([price("creator_monthly", 1500), price("creator_yearly", 14_400)].map((item) => [item.lookup_key, item]));
  const retired = { id: "price_old", lookup_key: null, unit_amount: 1900, metadata: { plan: "creator" }, recurring: { interval: "month" } };
  const on = (own, extra = {}) => ({ id: "sub_1", status: "active", currency: "usd", items: { data: [{ id: "si_1", price: own }] }, ...extra });
  assert.deepEqual(moveFor(on(retired), prices), { move: { item: "si_1", price: "price_creator_monthly", from: 19, to: 15, billing: "monthly" } });
  assert.ok(moveFor(on(retired, { status: "trialing" }), prices).move);
  assert.equal(moveFor(on(prices.get("planvideo_creator_monthly")), prices), null);
  assert.equal(moveFor(on(retired, { status: "canceled" }), prices), null);
  assert.equal(moveFor(on(price("creator_50_monthly", 2900)), prices), null);
  assert.equal(moveFor(on(price("pro_monthly", 3900)), prices), null);
  assert.ok(moveFor(on(retired, { schedule: "sched_1" }), prices).skip);
  assert.ok(moveFor(on(retired, { currency: "inr" }), prices).skip);
  assert.ok(moveFor(on({ ...retired, unit_amount: 1200 }), prices).skip);
});
