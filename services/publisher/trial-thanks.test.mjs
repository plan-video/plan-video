import assert from "node:assert/strict";
import test from "node:test";

import { createCheckoutNotes } from "./checkout-notes.mjs";
import { createComebacks } from "./comeback.mjs";
import { createTrialNudges } from "./trial-nudge.mjs";
import { composeTrialThanks, createTrialThanks, firstName } from "./trial-thanks.mjs";
import { createWelcomes } from "./welcome.mjs";

test("greets by first name only when the sign-in name looks like one", () => {
  assert.equal(firstName("Alessandra Fragnito"), "Alessandra");
  assert.equal(firstName("ahmad harun"), "Ahmad");
  assert.equal(firstName("  Zoë-Anne  O'Neil "), "Zoë-Anne");
  assert.equal(firstName("McKenzie"), "McKenzie");
  for (const handle of ["100clippp@gmail.com", "snap_velocity", "xX420Xx", "", null, undefined, "a".repeat(40)]) assert.equal(firstName(handle), "");
  assert.match(composeTrialThanks({ name: "snapvelocity@gmail.com" }).text, /^Hi there,\n/);
  assert.match(composeTrialThanks({ name: "Areez Azad" }).text, /^Hi Areez,\n/);
});

test("a thank-you to someone who also gets the welcome isn't swallowed by its Resend key", async () => {
  const sent = [];
  // Resend sends the first email for each key and quietly drops a second one with the same key.
  const mailer = { async send(email) { if (sent.some((other) => other.key === email.key)) return "sent"; sent.push(email); return "sent"; } };
  const person = { user_id: "u1", email: "ada@example.com", name: "Ada Lovelace", attempts: 0 };
  const db = { async rpc() { return [person]; }, async upsert() {} };
  await createWelcomes({ db, mailer, log: { error() {} } }).send();
  await createTrialThanks({ db, mailer, log: { error() {} } }).send();
  assert.deepEqual(sent.map((email) => email.subject), ["Welcome to plan.video", "you're one of the first"]);
  assert.match(sent[1].text, /Turn them off: https:\/\/plan\.video\/dashboard\?dashboard=emails$/);
});

test("asks only for trials that started more than 2½ minutes and less than a day ago", async () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  let args;
  const db = { async rpc(name, given) { assert.equal(name, "publisher_trial_thanks_due"); args = given; return []; }, async upsert() {} };
  await createTrialThanks({ db, mailer: { send() {} }, now: () => now }).send();
  assert.equal(args.ready_before, "2026-12-05T11:57:30.000Z");
  assert.equal(args.since, "2026-12-04T12:00:00.000Z");
});

test("the day-2 email asks for trials that started 2 to 3 days ago and links to the copy's own Clip Studio", async () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  let args;
  const sent = [];
  const db = { async rpc(name, given) { assert.equal(name, "publisher_trial_nudges_due"); args = given; return [{ user_id: "u1", email: "ada@example.com", name: "ada", attempts: 0 }]; }, async upsert() {} };
  const mailer = { async send(email) { sent.push(email); return "sent"; } };
  await createTrialNudges({ db, mailer, publicUrl: "https://clips.example.com/", now: () => now }).send();
  assert.equal(args.ready_before, "2026-12-06T12:00:00.000Z");
  assert.equal(args.since, "2026-12-05T12:00:00.000Z");
  assert.equal(sent[0].key, "trial-nudge-u1");
  assert.match(sent[0].text, /^Hi Ada,\n[\s\S]*\nhttps:\/\/clips\.example\.com\/dashboard\?dashboard=clips\n/);
  assert.match(sent[0].text, /Turn them off: https:\/\/clips\.example\.com\/dashboard\?dashboard=emails$/);
});

test("the checkout note waits 3 hours after the last Checkout opened, skips ones over a day old, and links back to the plans", async () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  let args;
  const sent = [];
  const db = {
    async rpc(name, given) {
      assert.equal(name, "publisher_checkout_notes_due");
      args = given;
      return [{ user_id: "u1", email: "ada@example.com", name: "Ada Lovelace", attempts: 0 }];
    },
    async upsert() {},
  };
  await createCheckoutNotes({ db, publicUrl: "https://plan.test/", mailer: { async send(email) { sent.push(email); return "sent"; } }, now: () => now }).send();
  assert.equal(args.ready_before, "2026-12-08T09:00:00.000Z");
  assert.equal(args.since, "2026-12-07T12:00:00.000Z");
  assert.equal(sent[0].key, "checkout-note-u1");
  assert.match(sent[0].text, /^Hi Ada,\n/);
  assert.match(sent[0].text, /https:\/\/plan\.test\/dashboard\?dashboard=billing\n/);
  assert.match(sent[0].text, /Turn them off: https:\/\/plan\.test\/dashboard\?dashboard=emails$/);
});

test("the offer after a trial asks for trials that ended an hour to 30 days ago, and names the last day it holds", async () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  let args;
  const sent = [];
  const db = {
    async rpc(name, given) {
      assert.equal(name, "publisher_comeback_offers_due");
      args = given;
      return [{ user_id: "u1", email: "ada@example.com", name: "Ada Lovelace", attempts: 0 }];
    },
    async upsert() {},
  };
  await createComebacks({ db, publicUrl: "https://plan.test/", mailer: { async send(email) { sent.push(email); return "sent"; } }, now: () => now }).send();
  // A 7-day trial that started then ended an hour ago.
  assert.equal(args.ready_before, "2026-12-21T11:00:00.000Z");
  assert.equal(args.since, "2026-11-21T12:00:00.000Z");
  assert.equal(sent[0].key, "comeback-u1");
  assert.match(sent[0].subject, /30% off/);
  assert.match(sent[0].text, /^Hi Ada,\n/);
  assert.match(sent[0].text, /https:\/\/plan\.test\/dashboard\?dashboard=billing&utm_source=email&utm_campaign=comeback\n/);
  assert.match(sent[0].text, /Until Monday 4 January\./);
  assert.match(sent[0].html, /Until Monday 4 January\./);
  assert.match(sent[0].text, /Turn them off: https:\/\/plan\.test\/dashboard\?dashboard=emails\n/);
});
