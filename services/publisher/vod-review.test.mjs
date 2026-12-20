import assert from "node:assert/strict";
import test from "node:test";

import { MAX_TRIES } from "./once-emails.mjs";
import { HOLD_MS, WITHIN_MS, composeVodReview, createVodReviews } from "./vod-review.mjs";

const T0 = Date.parse("2026-12-20T18:00:00Z");

/** Like publisher_vod_review_due over vod_review_emails. */
function setup({ broadcasts, outcome = () => "sent" }) {
  const rows = new Map(broadcasts.map((row) => [row.id, { attempts: 0, sent_at: null, ...row }]));
  const asked = [];
  const db = {
    rows,
    async rpc(name, args) {
      assert.equal(name, "publisher_vod_review_due");
      asked.push(args);
      return [...rows.values()].filter((row) => row.sent_at === null && row.attempts < args.max_attempts);
    },
    async update(table, filter, values) {
      assert.equal(table, "vod_review_emails");
      Object.assign(rows.get(filter.id), values);
    },
  };
  const emails = [];
  const mailer = {
    async send(email) {
      emails.push(email);
      return outcome(email);
    },
  };
  const unsubscribe = { headers: (person, kind) => ({ "List-Unsubscribe": `<${person}:${kind}>` }) };
  const reviews = createVodReviews({ db, mailer, unsubscribe, publicUrl: "https://plan.video", now: () => T0, log: { error() {} } });
  return { db, emails, reviews, asked };
}

const broadcast = (id, extra = {}) => ({ id, user_id: "u1", email: "zoxi@example.com", channel_id: "c1", vod: "2956820085", channel: "Zoxi", title: "Ranked all day", parts: 3, moments: 8, ...extra });

test("a new stream's parts are emailed once, after they've had time to settle, with the VOD Studio unsubscribe", async () => {
  const { db, emails, reviews, asked } = setup({ broadcasts: [broadcast(1)] });
  assert.equal(await reviews.send(), 1);
  assert.equal(asked[0].since, new Date(T0 - WITHIN_MS).toISOString());
  assert.equal(asked[0].ready_before, new Date(T0 - HOLD_MS).toISOString());
  assert.equal(emails[0].key, "vod-review-1");
  assert.deepEqual(emails[0].headers, { "List-Unsubscribe": "<u1:vods>" });
  assert.equal(db.rows.get(1).sent_at, new Date(T0).toISOString());
  assert.equal(await reviews.send(), 0);
});

test("a new stream Resend can't take yet is tried again with the same key, and let go after the last try", async () => {
  const { db, emails, reviews } = setup({ broadcasts: [broadcast(4)], outcome: () => "retry" });
  for (let pass = 1; pass <= MAX_TRIES; pass++) await reviews.send();
  assert.equal(db.rows.get(4).sent_at, new Date(T0).toISOString());
  assert.equal(new Set(emails.map((email) => email.key)).size, 1);
});

test("the email counts the parts and moments, names the stream and opens it in VOD Studio", () => {
  const email = composeVodReview(broadcast(1, { title: "<b>Ranked</b> all day" }));
  assert.equal(email.subject, "3 parts from “<b>Ranked</b> all day” are ready to review");
  assert.match(email.text, /^VOD Studio split the stream into parts and found 8 moments worth a look\. Check them, pick a thumbnail, then send them to YouTube\./);
  assert.match(email.html, /&lt;b&gt;Ranked&lt;\/b&gt; all day/);
  assert.doesNotMatch(email.html, /<b>Ranked/);
  assert.match(email.text, /Review the parts: https:\/\/plan\.video\/dashboard\?dashboard=vods&channel=c1&stream=2956820085\n/);
  assert.match(email.html, /href="https:\/\/plan\.video\/dashboard\?dashboard=emails"[^>]*>Unsubscribe<\/a>/);
  assert.match(email.text, /automatic replays are on for Zoxi in VOD Studio/);
});

test("one part and no moments read as such, and the subject falls back to the channel", () => {
  const email = composeVodReview(broadcast(1, { title: " ", parts: 1, moments: 0 }));
  assert.equal(email.subject, "A part from Zoxi's stream is ready to review");
  assert.match(email.text, /^VOD Studio split the stream into a part\. Check it, pick a thumbnail, then send it to YouTube\./);
  assert.match(email.text, /Review the part: /);
});
