// Moves everyone on Creator from before its streams were picked to the price setup-stripe.mjs made for them, from
// their next bill. They keep 30 streams in each studio; nothing is charged or credited now. Run it after
// setup-stripe.mjs: without --write it only says what it would do. Safe to run again.

import { pathToFileURL } from "node:url";

import { STRIPE_VERSION, form, lookupKey, planOfPrice } from "../handler.mjs";

const LIVE = new Set(["active", "trialing", "past_due"]);

/** `move` with the line to change, `skip` for one a person has to look at, or null when there's nothing to do. */
export function moveFor(sub, prices) {
  const item = sub.items.data.find((line) => planOfPrice(line.price)?.plan === "creator");
  const found = planOfPrice(item?.price);
  if (!LIVE.has(sub.status) || !found || found.streams) return null;
  const price = prices.get(lookupKey("creator", found.billing));
  if (!price) return { skip: `has no ${found.billing} price to move to` };
  if (item.price.id === price.id) return null;
  if (sub.currency !== price.currency && !price.currency_options?.[sub.currency]) return { skip: `is billed in ${sub.currency}, which the new price doesn't have` };
  // A schedule would put the old price back.
  if (sub.schedule) return { skip: "has a switch waiting for the renewal" };
  const now = item.price.unit_amount;
  if (!(price.unit_amount < now)) return { skip: `pays ${now / 100}, no more than the new ${price.unit_amount / 100}` };
  return { move: { item: item.id, price: price.id, from: now / 100, to: price.unit_amount / 100, billing: found.billing } };
}

async function run() {
  const key = process.env.STRIPE_SECRET_KEY;
  const write = process.argv.includes("--write");
  if (!key) {
    console.error("Set STRIPE_SECRET_KEY.");
    process.exit(1);
  }

  const stripe = async (method, path, params = {}) => {
    const body = form(params).toString();
    const response = await fetch(`https://api.stripe.com/v1${path}${method === "GET" && body ? `?${body}` : ""}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_VERSION, "Content-Type": "application/x-www-form-urlencoded" },
      body: method === "GET" ? undefined : body,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${payload?.error?.message}`);
    return payload;
  };

  const keys = ["monthly", "yearly"].map((billing) => lookupKey("creator", billing));
  const prices = new Map((await stripe("GET", "/prices", { active: true, lookup_keys: keys, expand: ["data.currency_options"] })).data.map((price) => [price.lookup_key, price]));

  let after;
  let moved = 0;
  do {
    const page = await stripe("GET", "/subscriptions", { limit: 100, starting_after: after });
    for (const sub of page.data) {
      const answer = moveFor(sub, prices);
      if (answer?.skip) console.log(`  ${sub.id} ${answer.skip}: left as it is`);
      if (!answer?.move) continue;
      const { item, price, from, to, billing } = answer.move;
      if (write) await stripe("POST", `/subscriptions/${sub.id}`, { items: [{ id: item, price }], proration_behavior: "none" });
      console.log(`  ${sub.id} ${write ? "moved" : "would move"} from ${from} to ${to}, billed ${billing}`);
      moved += 1;
    }
    after = page.has_more ? page.data.at(-1)?.id : undefined;
  } while (after);
  console.log(write ? `Moved ${moved}.` : `${moved} to move. Run again with --write to do it.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await run();
