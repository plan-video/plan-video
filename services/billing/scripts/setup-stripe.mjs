// Safe to run again: everything is found by lookup key, metadata or URL first. Run once in test
// mode and once live. It prints STRIPE_WEBHOOK_SECRET the first time; put that in
// /etc/plan-video/billing.env. --no-webhook for local testing with
// `stripe listen --forward-to localhost:5173/api/billing/webhook`.

import { BILLINGS, COMEBACK, STRIPE_VERSION, accountsKey, form, lookupKey, priceKeys, streamsKey } from "../handler.mjs";

const key = process.env.STRIPE_SECRET_KEY;
const publicUrl = (process.env.PUBLIC_URL || "https://plan.video").replace(/\/$/, "");
const makeWebhook = !process.argv.includes("--no-webhook");
if (!key) {
  console.error("Set STRIPE_SECRET_KEY.");
  process.exit(1);
}

/** Must match lib/plans.ts; yearly is billed as 12 of its month. Rupees are about the dollar price, rounded. */
const STREAMS = {
  20: { monthly: 15, yearly: 12, rupees: { monthly: 1599, yearly: 1299 } },
  30: { monthly: 20, yearly: 16, rupees: { monthly: 2099, yearly: 1699 } },
  50: { monthly: 29, yearly: 23, rupees: { monthly: 3099, yearly: 2499 } },
  100: { monthly: 49, yearly: 39, rupees: { monthly: 5199, yearly: 4199 } },
  200: { monthly: 89, yearly: 71, rupees: { monthly: 9499, yearly: 7599 } },
};

/**
 * What a subscription can be for, a product each: Stripe's portal takes ten at most. Checkout sells only the ones with
 * streams; the others are for whoever bought them before, who keep their price.
 */
const PLANS = [
  ...Object.entries(STREAMS).map(([streams, spec]) => ({ ...spec, name: `Creator, ${streams} streams a month`, about: { plan: "creator", streams }, lookup: (billing) => streamsKey(streams, billing) })),
  { name: "Creator", monthly: 19, yearly: 15, rupees: { monthly: 1999, yearly: 1599 }, about: { plan: "creator" }, lookup: (billing) => lookupKey("creator", billing) },
  { name: "Pro", monthly: 39, yearly: 31, rupees: { monthly: 4199, yearly: 3299 }, about: { plan: "pro" }, lookup: (billing) => lookupKey("pro", billing) },
  { name: "Agency", monthly: 99, yearly: 79, rupees: { monthly: 10599, yearly: 8399 }, about: { plan: "agency" }, lookup: (billing) => lookupKey("agency", billing) },
];
const ACCOUNTS = {
  name: "extra social account",
  description: "One more social account, past the ones the plan includes.",
  monthly: 1,
  yearly: 1,
  rupees: { monthly: 99, yearly: 99 },
  about: { addon: "accounts" },
  lookup: accountsKey,
};

// Europe pays in euros, India in rupees (so UPI can pay) and everyone else in dollars at the euro
// number. Both are currency options on each euro price, so a price keeps its id and subscribers when
// they're added. Stripe can't take a currency option away again.
const options = (cents, paise) => ({ usd: { unit_amount: cents, tax_behavior: "inclusive" }, inr: { unit_amount: paise, tax_behavior: "inclusive" } });
const hasOptions = (price, cents, paise) =>
  Object.entries(options(cents, paise)).every(([currency, want]) => {
    const has = price.currency_options?.[currency];
    return has?.unit_amount === want.unit_amount && has.tax_behavior === want.tax_behavior;
  });

const EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
];

async function stripe(method, path, params = {}) {
  const body = form(params).toString();
  const response = await fetch(`https://api.stripe.com/v1${path}${method === "GET" && body ? `?${body}` : ""}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_VERSION, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "GET" ? undefined : body,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${payload?.error?.message}`);
  return payload;
}

const mode = key.startsWith("sk_live") || key.startsWith("rk_live") ? "LIVE" : "test";
console.log(`Setting up Stripe (${mode} mode) for ${publicUrl}`);

const products = (await stripe("GET", "/products", { limit: 100, active: true })).data;
const existingPrices = new Map();
for (const keys of priceKeys()) {
  const found = await stripe("GET", "/prices", { active: true, limit: 100, expand: ["data.currency_options"], lookup_keys: keys });
  for (const price of found.data) existingPrices.set(price.lookup_key, price);
}

/** Software as a service. Stripe's Managed Payments won't sell a product without a tax code. */
const TAX_CODE = "txcd_10103000";

/** Makes what's missing of a product and its two prices, and returns their ids. */
async function setUp(spec) {
  const about = { app: "planvideo", ...spec.about };
  const same = (item) => ["app", "plan", "streams", "addon"].every((field) => (item.metadata?.[field] ?? "") === (about[field] ?? ""));
  let product = products.find(same);
  if (!product) {
    product = await stripe("POST", "/products", { name: `plan.video ${spec.name}`, description: spec.description, tax_code: TAX_CODE, metadata: about });
    console.log(`  made product ${product.id} (${spec.name})`);
  } else if (spec.description && product.description !== spec.description) {
    product = await stripe("POST", `/products/${product.id}`, { description: spec.description });
    console.log(`  updated what ${product.id} (${spec.name}) says`);
  }

  if (!product.tax_code) {
    product = await stripe("POST", `/products/${product.id}`, { tax_code: TAX_CODE });
    console.log(`  gave ${product.id} (${spec.name}) a tax code`);
  }

  const ids = [];
  for (const billing of BILLINGS) {
    const lookup = spec.lookup(billing);
    const months = billing === "yearly" ? 12 : 1;
    const cents = spec[billing] * months * 100;
    const paise = spec.rupees[billing] * months * 100;
    const interval = billing === "yearly" ? "year" : "month";
    let price = existingPrices.get(lookup);
    const fits =
      price &&
      price.product === product.id &&
      price.unit_amount === cents &&
      price.currency === "eur" &&
      price.recurring?.interval === interval &&
      price.tax_behavior === "inclusive";
    if (!fits) {
      // Prices can't change, so a new one takes the lookup key over; subscribers keep the old price.
      const old = price;
      price = await stripe("POST", "/prices", {
        product: product.id,
        currency: "eur",
        unit_amount: cents,
        recurring: { interval },
        currency_options: options(cents, paise),
        lookup_key: lookup,
        transfer_lookup_key: true,
        // What the plan costs is what's paid, tax included: Stripe takes VAT and sales tax out of it.
        tax_behavior: "inclusive",
        metadata: { ...about, billing },
      });
      // The old price loses its lookup key, so its metadata tells the billing service what it is.
      if (old) {
        // Stripe won't archive a product's default price, so the new one becomes the default first.
        if (product.default_price === old.id) product = await stripe("POST", `/products/${product.id}`, { default_price: price.id });
        await stripe("POST", `/prices/${old.id}`, { active: false, metadata: { ...about, billing } });
      }
      console.log(`  made price ${price.id} ${lookup} €/$${cents / 100}/${interval}`);
    } else if (!hasOptions(price, cents, paise)) {
      price = await stripe("POST", `/prices/${price.id}`, { currency_options: options(cents, paise) });
      console.log(`  added $${cents / 100} and ₹${paise / 100}/${interval} to ${lookup}`);
    } else console.log(`  price ${lookup} is up to date`);
    ids.push(price.id);
  }
  return { product: product.id, prices: ids };
}

const portalProducts = [];
for (const plan of PLANS) portalProducts.push(await setUp(plan));
await setUp(ACCOUNTS);

// The offer emailed when a free trial ends unpaid. Plans only, not extra accounts. A coupon can't be
// changed once made, the products it's for included: to change it, give it a new id in handler.mjs and run this again.
{
  const wanted = { percent_off: COMEBACK.percent, duration: "once" };
  const found = await stripe("GET", `/coupons/${COMEBACK.coupon}`).catch(() => null);
  if (!found) {
    await stripe("POST", "/coupons", {
      id: COMEBACK.coupon,
      name: `Welcome back, ${COMEBACK.percent}% off`,
      ...wanted,
      applies_to: { products: portalProducts.map((item) => item.product) },
      metadata: { app: "planvideo" },
    });
    console.log(`  made coupon ${COMEBACK.coupon}`);
  } else if (Object.entries(wanted).some(([field, value]) => found[field] !== value)) {
    console.log(`  coupon ${COMEBACK.coupon} differs from the offer the email makes: give it a new id in handler.mjs and run this again`);
  } else console.log(`  coupon ${COMEBACK.coupon} is up to date`);
}

const portal = {
  business_profile: { privacy_policy_url: `${publicUrl}/privacy`, terms_of_service_url: `${publicUrl}/terms` },
  default_return_url: `${publicUrl}/dashboard?dashboard=billing`,
  features: {
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name", "tax_id"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: {
      enabled: true,
      mode: "at_period_end",
      cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] },
    },
    // Upgrades are charged straight away. Downgrades never come through here: the
    // billing service sets them for the renewal with a subscription schedule.
    subscription_update: { enabled: true, default_allowed_updates: ["price"], proration_behavior: "always_invoice", products: portalProducts },
  },
  metadata: { app: "planvideo" },
};
const configs = (await stripe("GET", "/billing_portal/configurations", { active: true, limit: 100 })).data;
const config = configs.find((item) => item.metadata?.app === "planvideo");
if (config) {
  await stripe("POST", `/billing_portal/configurations/${config.id}`, portal);
  console.log(`  updated billing portal ${config.id}`);
} else {
  const made = await stripe("POST", "/billing_portal/configurations", portal);
  console.log(`  made billing portal ${made.id}`);
}

if (makeWebhook) {
  const url = `${publicUrl}/api/billing/webhook`;
  const hooks = (await stripe("GET", "/webhook_endpoints", { limit: 100 })).data;
  const hook = hooks.find((item) => item.url === url);
  if (hook) {
    await stripe("POST", `/webhook_endpoints/${hook.id}`, { enabled_events: EVENTS, disabled: false });
    console.log(`  updated webhook ${hook.id}; its signing secret is in the Stripe dashboard (Developers > Webhooks).`);
  } else {
    const made = await stripe("POST", "/webhook_endpoints", { url, enabled_events: EVENTS, description: "plan.video billing", api_version: STRIPE_VERSION });
    console.log(`  made webhook ${made.id}\n\nSTRIPE_WEBHOOK_SECRET=${made.secret}`);
  }
}
console.log("Done.");
