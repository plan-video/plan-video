// Run as helpers.mjs says.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";

import { ANON, call, makeUser, refuses, rpc, sql } from "./helpers.mjs";

const KEY = randomBytes(32).toString("base64url");
const hashOf = (key) => createHash("sha256").update(key).digest("hex");
const store = (hex) =>
  sql(`insert into private.service_keys (name, hash) values ('billing', decode('${hex}', 'hex')) on conflict (name) do update set hash = excluded.hash;`);

// A stack's own billing key is put back after.
let kept = "";
before(() => {
  kept = sql("select encode(hash, 'hex') from private.service_keys where name = 'billing';");
  store(hashOf(KEY));
});
after(() => (kept ? store(kept) : sql("delete from private.service_keys where name = 'billing';")));

const billing = (name, args, token = ANON) => rpc(token, name, { key: KEY, ...args });
const planOf = (id) => sql(`select coalesce(stripe_customer_id, '-') || ' ' || access_level || ' ' || extra_accounts from public.user_data where id = '${id}';`);

test("billing's key links a customer once and sets the plan", async () => {
  const person = await makeUser("billing");
  assert.deepEqual(await billing("billing_user", { person: person.id }), [{ stripe_customer_id: null, access_level: 1 }]);

  assert.equal(await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_first" }), true);
  assert.equal(await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_second" }), false);

  assert.equal(await billing("billing_set_plan", { customer: "cus_first", level: 3, extras: 0 }), true);
  assert.equal(await billing("billing_set_plan", { customer: "cus_nobody", level: 4, extras: 0 }), false);
  assert.equal(planOf(person.id), "cus_first 3 0");

  assert.equal(await billing("billing_set_plan", { customer: "cus_agency", level: 4, extras: 25, person: person.id }), true);
  assert.deepEqual(await billing("billing_user", { person: person.id }), [{ stripe_customer_id: "cus_agency", access_level: 4 }]);
  assert.equal(planOf(person.id), "cus_agency 4 25");
});

test("without billing's key, or signed in as a person, nothing is read or changed", async () => {
  const person = await makeUser("billing-refused");
  const calls = [
    ["billing_user", { person: person.id }],
    ["billing_link_customer", { person: person.id, previous: null, customer: "cus_thief" }],
    ["billing_set_plan", { customer: "cus_thief", level: 4, extras: 900, person: person.id }],
    ["billing_set_trial", { customer: "cus_thief", until: "2099-01-01T00:00:00Z" }],
    ["billing_claim_trial_card", { card: "fp_thief", subscription: "sub_thief" }],
  ];
  for (const [name, args] of calls) {
    await refuses(rpc(ANON, name, { ...args, key: "wrong" }), "42501");
    await refuses(rpc(ANON, name, { ...args, key: null }), "42501");
    await refuses(billing(name, args, person.token), "42501");
  }
  assert.equal(planOf(person.id), "- 1 0");
});

test("billing's key sets and clears a trial's end, which the person can read but not change", async () => {
  const person = await makeUser("billing-trial");
  await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_trial" });
  assert.equal(await billing("billing_set_trial", { customer: "cus_trial", until: "2026-12-06T12:00:00Z" }), true);
  assert.equal(await billing("billing_set_trial", { customer: "cus_nobody", until: "2026-12-06T12:00:00Z" }), false);
  assert.equal(sql(`select trial_until = '2026-12-06T12:00:00Z' from public.user_data where id = '${person.id}';`), "t");
  await refuses(rpc(person.token, "billing_set_trial", { key: KEY, customer: "cus_trial", until: null }), "42501");
  assert.equal(await billing("billing_set_trial", { customer: "cus_trial", until: null }), true);
  assert.equal(sql(`select trial_until is null from public.user_data where id = '${person.id}';`), "t");
});

test("a plan is a level from 1 to 4 with no fewer than 0 extra accounts", async () => {
  const person = await makeUser("billing-levels");
  await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_levels" });
  await refuses(billing("billing_set_plan", { customer: "cus_levels", level: 9, extras: 0 }), "22023");
  await refuses(billing("billing_set_plan", { customer: "cus_levels", level: 0, extras: 0 }), "22023");
  await refuses(billing("billing_set_plan", { customer: "cus_levels", level: 2, extras: -1 }), "22023");
  assert.equal(planOf(person.id), "cus_levels 1 0");
});

test("a card's first trial keeps it, so another subscription on that card is refused one", async () => {
  const card = `fp_${randomBytes(6).toString("hex")}`;
  assert.equal(await billing("billing_claim_trial_card", { card, subscription: "sub_first" }), true);
  assert.equal(await billing("billing_claim_trial_card", { card, subscription: "sub_first" }), true);
  assert.equal(await billing("billing_claim_trial_card", { card, subscription: "sub_second" }), false);
  assert.equal(await billing("billing_claim_trial_card", { card: `${card}_other`, subscription: "sub_second" }), true);
  await refuses(billing("billing_claim_trial_card", { card: "", subscription: "sub_first" }), "22023");
});

test("trial clip scans count each stream once, are read by their owner only, and can't be taken back", async () => {
  const person = await makeUser("trial-scans");
  const other = await makeUser("trial-scans-other");
  assert.equal(await rpc(person.token, "count_trial_scan", { broadcast: "111" }), 1);
  assert.equal(await rpc(person.token, "count_trial_scan", { broadcast: "111" }), 1);
  assert.equal(await rpc(person.token, "count_trial_scan", { broadcast: "kick:abc" }), 2);
  await refuses(rpc(ANON, "count_trial_scan", { broadcast: "111" }), "42501");

  const own = await call(`/rest/v1/trial_clip_scans?select=stream&user_id=eq.${person.id}`, { token: person.token });
  assert.deepEqual(own.data.map((row) => row.stream).sort(), ["111", "kick:abc"]);
  const theirs = await call(`/rest/v1/trial_clip_scans?select=stream&user_id=eq.${person.id}`, { token: other.token });
  assert.deepEqual(theirs.data, []);

  await call(`/rest/v1/trial_clip_scans?user_id=eq.${person.id}`, { token: person.token, method: "DELETE" });
  const added = await call("/rest/v1/trial_clip_scans", { token: other.token, method: "POST", body: { user_id: other.id, stream: "222" } });
  assert.ok(added.status >= 400, `a person added a row: ${added.status}`);
  assert.equal(sql(`select count(*) from public.trial_clip_scans where user_id = '${person.id}';`), "2");
  assert.equal(sql(`select count(*) from public.trial_clip_scans where user_id = '${other.id}';`), "0");

  assert.equal(Number(await rpc(person.token, "add_trial_scan_seconds", { amount: 60 })), 60);
  assert.equal(Number(await rpc(person.token, "add_trial_scan_seconds", { amount: 30 })), 90);
  await refuses(rpc(person.token, "add_trial_scan_seconds", { amount: -60 }), "P0001");
  await refuses(rpc(ANON, "add_trial_scan_seconds", { amount: 60 }), "42501");
  const listened = await call(`/rest/v1/trial_scan_seconds?select=seconds&user_id=eq.${person.id}`, { token: other.token });
  assert.deepEqual(listened.data, []);
  await call(`/rest/v1/trial_scan_seconds?user_id=eq.${person.id}`, { token: person.token, method: "PATCH", body: { seconds: 0 } });
  assert.equal(sql(`select seconds from public.trial_scan_seconds where user_id = '${person.id}';`), "90");
});

test("a paid plan's clip scans count each stream once a month, are read by their owner only, and can't be taken back", async () => {
  const person = await makeUser("month-scans");
  const other = await makeUser("month-scans-other");
  assert.equal(await rpc(person.token, "count_clip_scan", { broadcast: "111" }), 1);
  assert.equal(await rpc(person.token, "count_clip_scan", { broadcast: "111" }), 1);
  // Last month's streams don't count towards this one.
  sql(`insert into public.clip_scans (user_id, month, stream) values ('${person.id}', date_trunc('month', now() at time zone 'utc')::date - interval '1 month', '999');`);
  assert.equal(await rpc(person.token, "count_clip_scan", { broadcast: "kick:abc" }), 2);
  await refuses(rpc(ANON, "count_clip_scan", { broadcast: "111" }), "42501");

  const theirs = await call(`/rest/v1/clip_scans?select=stream&user_id=eq.${person.id}`, { token: other.token });
  assert.deepEqual(theirs.data, []);
  await call(`/rest/v1/clip_scans?user_id=eq.${person.id}`, { token: person.token, method: "DELETE" });
  const added = await call("/rest/v1/clip_scans", { token: other.token, method: "POST", body: { user_id: other.id, month: "2026-12-01", stream: "222" } });
  assert.ok(added.status >= 400, `a person added a row: ${added.status}`);
  assert.equal(sql(`select count(*) from public.clip_scans where user_id = '${person.id}';`), "3");

  assert.equal(Number(await rpc(person.token, "add_scan_seconds", { amount: 60 })), 60);
  assert.equal(Number(await rpc(person.token, "add_scan_seconds", { amount: 30 })), 90);
  await refuses(rpc(person.token, "add_scan_seconds", { amount: 7201 }), "P0001");
  await refuses(rpc(ANON, "add_scan_seconds", { amount: 60 }), "42501");
  const listened = await call(`/rest/v1/scan_usage?select=seconds&user_id=eq.${person.id}`, { token: other.token });
  assert.deepEqual(listened.data, []);
  await call(`/rest/v1/scan_usage?user_id=eq.${person.id}`, { token: person.token, method: "PATCH", body: { seconds: 0 } });
  assert.equal(sql(`select seconds from public.scan_usage where user_id = '${person.id}';`), "90");
});
