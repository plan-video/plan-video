// Run as helpers.mjs says.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";

import { ANON, SERVICE, call, makeUser, refuses, rpc, setLevel, sql } from "./helpers.mjs";

const KEY = randomBytes(32).toString("base64url");
const SCAN_KEY = randomBytes(32).toString("base64url");
const hashOf = (key) => createHash("sha256").update(key).digest("hex");
const store = (name, hex) =>
  sql(`insert into private.service_keys (name, hash) values ('${name}', decode('${hex}', 'hex')) on conflict (name) do update set hash = excluded.hash;`);

// A stack's own keys are put back after.
const kept = {};
before(() => {
  for (const [name, key] of [["billing", KEY], ["scans", SCAN_KEY]]) {
    kept[name] = sql(`select encode(hash, 'hex') from private.service_keys where name = '${name}';`);
    store(name, hashOf(key));
  }
});
after(() => {
  for (const name of ["billing", "scans"]) {
    if (kept[name]) store(name, kept[name]);
    else sql(`delete from private.service_keys where name = '${name}';`);
  }
});

const billing = (name, args, token = ANON) => rpc(token, name, { key: KEY, ...args });
const countScan = (person, name, broadcast, key = SCAN_KEY) => rpc(ANON, name, { key, person: person.id, broadcast });
/** Only clips counts a scan: without SCAN_KEY, even the person themselves can't count "333". */
async function countingNeedsScanKey(person, name) {
  await refuses(rpc(person.token, name, { broadcast: "333" }), "PGRST202");
  for (const key of [null, "guess", KEY]) await refuses(countScan(person, name, "333", key), "42501");
  for (const key of [null, "guess"]) await refuses(rpc(person.token, name, { key, person: person.id, broadcast: "333" }), "42501");
  await refuses(rpc(ANON, name, { key: SCAN_KEY, person: null, broadcast: "333" }), "22023");
}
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
    ["billing_set_bonus", { customer: "cus_thief", scans: 1000 }],
    ["billing_set_streams", { customer: "cus_thief", streams: 1000 }],
    ["billing_claim_trial_card", { card: "fp_thief", subscription: "sub_thief" }],
    ["billing_set_conversion", { customer: "cus_thief", trial_started: null, paid: "2026-01-01T00:00:00Z" }],
    ["billing_checkout_failed", { person: person.id, plan: "pro", message: "made up" }],
    ["billing_checkout_opened", { person: person.id }],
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

test("billing's key sets and clears bonus streams, which the person can read but not change", async () => {
  const person = await makeUser("billing-bonus");
  await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_bonus" });
  const bonus = () => sql(`select bonus_scans from public.user_data where id = '${person.id}';`);
  assert.equal(bonus(), "0");
  assert.equal(await billing("billing_set_bonus", { customer: "cus_bonus", scans: 10 }), true);
  assert.equal(bonus(), "10");
  await refuses(rpc(person.token, "billing_set_bonus", { key: KEY, customer: "cus_bonus", scans: 1000 }), "42501");
  assert.equal(await billing("billing_set_bonus", { customer: "cus_bonus", scans: 0 }), true);
  assert.equal(bonus(), "0");
});

test("Creator's streams are shared: one used in both studios counts once, and VOD Studio stops at the number bought", async () => {
  const person = await makeUser("billing-streams");
  await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_streams" });
  await billing("billing_set_plan", { customer: "cus_streams", level: 2, extras: 0 });
  const take = (vod) => sql(`select private.take_vod_stream('${person.id}', '${vod}', false);`);
  const allowed = () => sql(`select private.vod_allowance_of('${person.id}');`);
  assert.equal(allowed(), "30");

  assert.equal(await billing("billing_set_streams", { customer: "cus_streams", streams: 2 }), true);
  await refuses(billing("billing_set_streams", { customer: "cus_streams", streams: 0 }), "22023");
  await refuses(rpc(person.token, "billing_set_streams", { key: KEY, customer: "cus_streams", streams: 1000 }), "42501");
  assert.equal(allowed(), "2");
  await countScan(person, "count_clip_scan", "111");
  assert.equal(take("111"), "t");
  assert.equal(take("222"), "t");
  assert.equal(take("333"), "f");

  assert.equal(await billing("billing_set_streams", { customer: "cus_streams", streams: null }), true);
  assert.equal(allowed(), "30");
  assert.equal(take("333"), "t");
});

test("billing's key writes when a trial started and when someone first paid; a null keeps what's there", async () => {
  const person = await makeUser("billing-conversion");
  await billing("billing_link_customer", { person: person.id, previous: null, customer: "cus_conversion" });
  const dates = () => sql(`select coalesce(trial_started_at::text, '-') || ' ' || coalesce(first_paid_at::text, '-') from public.user_data where id = '${person.id}';`);
  assert.equal(await billing("billing_set_conversion", { customer: "cus_conversion", trial_started: "2026-12-01T10:00:00Z", paid: null }), true);
  assert.equal(dates(), "2026-12-01 10:00:00+00 -");
  assert.equal(await billing("billing_set_conversion", { customer: "cus_conversion", trial_started: null, paid: "2026-12-08T10:00:00Z" }), true);
  assert.equal(dates(), "2026-12-01 10:00:00+00 2026-12-08 10:00:00+00");
  assert.equal(await billing("billing_set_conversion", { customer: "cus_nobody", trial_started: null, paid: null }), false);
  await refuses(billing("billing_set_conversion", { customer: "", trial_started: null, paid: null }), "22023");
});

test("the conversion report counts each week's sign-ups and how far they got, leaves admins out, and only the service reads it", async () => {
  const report = async () => rpc(SERVICE, "admin_conversion_report");
  const was = await report();
  const thisWeek = (answer) => answer.weeks[0];

  const connected = await makeUser("conversion-connected");
  await call("/rest/v1/social_tokens", { method: "POST", body: { user_id: connected.id, connection_id: "c1", platform: "x", sealed: "x" } });
  const paying = await makeUser("conversion-paying");
  await billing("billing_link_customer", { person: paying.id, previous: null, customer: `cus_paying_${paying.id.slice(0, 8)}` });
  await billing("billing_set_plan", { customer: `cus_paying_${paying.id.slice(0, 8)}`, level: 2, extras: 0 });
  await billing("billing_set_conversion", { customer: `cus_paying_${paying.id.slice(0, 8)}`, trial_started: new Date().toISOString(), paid: new Date().toISOString() });
  const admin = await makeUser("conversion-admin");
  sql(`insert into public.admins (user_id) values ('${admin.id}');`);
  await billing("billing_checkout_failed", { person: paying.id, plan: "pro", message: "No such price." });

  const now = await report();
  const grew = (key) => thisWeek(now)[key] - thisWeek(was)[key];
  assert.equal(now.weeks.length, 8);
  assert.deepEqual(["signed_up", "connected", "posted", "trial", "paid"].map(grew), [2, 1, 0, 1, 1]);
  assert.equal(now.total.signed_up - was.total.signed_up, 2);
  assert.equal(now.paying - was.paying, 1);
  assert.equal(now.checkout_failures_week - was.checkout_failures_week, 1);
  assert.equal(now.checkout_failure_last.message, "No such price.");

  await refuses(rpc(paying.token, "admin_conversion_report"), "42501");
  await refuses(rpc(ANON, "admin_conversion_report"), "42501");
});

test("someone who opened Checkout is due the note 3 hours on, unless they got a plan or trial, had it already, or are an admin", async () => {
  const people = {};
  for (const name of ["left", "deciding", "trialing", "paying", "noted", "admin"]) {
    people[name] = await makeUser(`checkout-${name}`);
    await billing("billing_checkout_opened", { person: people[name].id });
  }
  const ids = Object.values(people).map((person) => `'${person.id}'`).join(",");
  sql(`update public.checkout_notes set opened_at = now() - interval '4 hours' where user_id in (${ids});`);
  // Opening Checkout again counts from then.
  await billing("billing_checkout_opened", { person: people.deciding.id });
  sql(`update public.user_data set trial_until = now() + interval '7 days', access_level = 2 where id = '${people.trialing.id}';`);
  await setLevel(people.paying.id, 3);
  sql(`update public.checkout_notes set sent_at = now() where user_id = '${people.noted.id}';`);
  sql(`insert into public.admins (user_id) values ('${people.admin.id}');`);

  const hour = 60 * 60_000;
  const due = async (token = SERVICE) =>
    (await rpc(token, "publisher_checkout_notes_due", { since: new Date(Date.now() - 24 * hour).toISOString(), ready_before: new Date(Date.now() - 3 * hour).toISOString(), max_attempts: 5, size: 1000 }))
      .filter((row) => Object.values(people).some((person) => person.id === row.user_id));
  assert.deepEqual(await due(), [{ user_id: people.left.id, email: people.left.email, name: null, attempts: 0 }]);

  await refuses(due(people.left.token), "42501");
  assert.equal((await call(`/rest/v1/checkout_notes?user_id=eq.${people.left.id}`, { token: people.left.token })).data.code, "42501");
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

test("trial clip scans are counted by clips only, each stream once, are read by their owner only, and can't be taken back", async () => {
  const person = await makeUser("trial-scans");
  const other = await makeUser("trial-scans-other");
  assert.equal(await countScan(person, "count_trial_scan", "111"), 1);
  assert.equal(await countScan(person, "count_trial_scan", "111"), 1);
  assert.equal(await countScan(person, "count_trial_scan", "kick:abc"), 2);
  await countingNeedsScanKey(person, "count_trial_scan");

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

test("a connection's free scan goes to one account a week, only claimed by clips, and the addresses aren't kept as given", async () => {
  const first = await makeUser("free-network");
  const second = await makeUser("free-network-other");
  const address = `203.0.113.${Math.floor(Math.random() * 250)}`;
  const claim = (token, args) => rpc(token, "claim_free_scan_network", { key: SCAN_KEY, ...args });
  await refuses(rpc(second.token, "claim_free_scan_network", { key: "guess", address }), "42501");
  await refuses(rpc(second.token, "claim_free_scan_network", { key: KEY, address }), "42501");
  assert.equal(await claim(first.token, { address }), true, "a guessed key claimed nothing");
  assert.equal(await claim(first.token, { address }), true, "the same account scans again");
  assert.equal(await claim(second.token, { address }), false);
  await refuses(claim(ANON, { address }), "42501");
  await refuses(claim(second.token, { address: "" }), "22023");
  assert.equal(sql(`select count(*) from private.free_scan_networks where position(convert_to('${address}', 'UTF8') in network) > 0 or octet_length(network) <> 32;`), "0");

  sql(`update private.free_scan_networks set created_at = now() - interval '8 days' where user_id = '${first.id}';`);
  assert.equal(await claim(second.token, { address }), true, "a week later the connection is free again");
  assert.equal(sql(`select count(*) from private.free_scan_networks where user_id = '${first.id}';`), "0", "old claims are cleared");
});

test("a paid plan's clip scans are counted by clips only, each stream once a month, are read by their owner only, and can't be taken back", async () => {
  const person = await makeUser("month-scans");
  const other = await makeUser("month-scans-other");
  assert.equal(await countScan(person, "count_clip_scan", "111"), 1);
  assert.equal(await countScan(person, "count_clip_scan", "111"), 1);
  // Last month's streams don't count towards this one.
  sql(`insert into public.clip_scans (user_id, month, stream) values ('${person.id}', date_trunc('month', now() at time zone 'utc')::date - interval '1 month', '999');`);
  assert.equal(await countScan(person, "count_clip_scan", "kick:abc"), 2);
  await countingNeedsScanKey(person, "count_clip_scan");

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

test("the day-2 trial email goes once to running trials with no stream clipped since the trial started", async () => {
  const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const trial = async (name, { started = 50, until = 100, scannedAt = [] } = {}) => {
    const person = await makeUser(name);
    sql(`update public.user_data set trial_started_at = '${hoursAgo(started)}', trial_until = '${hoursAgo(-until)}' where id = '${person.id}';`);
    scannedAt.forEach((hours, index) =>
      sql(`insert into public.trial_clip_scans (user_id, stream, created_at) values ('${person.id}', 'stream-${index}', '${hoursAgo(hours)}');`));
    return person;
  };
  const idle = await trial("nudge-idle");
  const freeScanOnly = await trial("nudge-free-scan", { scannedAt: [60] });
  const clipped = await trial("nudge-clipped", { scannedAt: [60, 10] });
  const ended = await trial("nudge-ended", { until: -1 });
  const tooSoon = await trial("nudge-too-soon", { started: 20 });
  const ours = new Set([idle, freeScanOnly, clipped, ended, tooSoon].map((person) => person.id));
  const due = async () => {
    const people = await rpc(SERVICE, "publisher_trial_nudges_due", { since: hoursAgo(72), ready_before: hoursAgo(48), max_attempts: 5, size: 500 });
    return people.filter((person) => ours.has(person.user_id)).map((person) => person.user_id).sort();
  };
  assert.deepEqual(await due(), [idle.id, freeScanOnly.id].sort());
  sql(`insert into public.trial_nudges (user_id, attempts, sent_at) values ('${idle.id}', 1, now());`);
  assert.deepEqual(await due(), [freeScanOnly.id]);
  await refuses(rpc(idle.token, "publisher_trial_nudges_due", { since: hoursAgo(72), ready_before: hoursAgo(48), max_attempts: 5, size: 500 }), "42501");
});
