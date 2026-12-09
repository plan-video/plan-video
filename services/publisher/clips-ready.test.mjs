import assert from "node:assert/strict";
import test from "node:test";

import { composeClipsReady, createClipsReady, WITHIN_MS } from "./clips-ready.mjs";
import { MAX_TRIES } from "./once-emails.mjs";

const T0 = Date.parse("2026-12-08T12:00:00Z");

/** Like publisher_clips_ready_due over clip_ready_emails. */
function setup({ scans, outcome = () => "sent" }) {
  const rows = new Map(scans.map((scan) => [scan.id, { attempts: 0, sent_at: null, ...scan }]));
  const asked = [];
  const db = {
    rows,
    async rpc(name, args) {
      assert.equal(name, "publisher_clips_ready_due");
      asked.push(args);
      return [...rows.values()].filter((row) => row.sent_at === null && row.attempts < args.max_attempts);
    },
    async update(table, filter, values) {
      assert.equal(table, "clip_ready_emails");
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
  const ready = createClipsReady({ db, mailer, publicUrl: "https://plan.video", now: () => T0, log: { error() {} } });
  return { db, emails, ready, asked };
}

const scan = (id, extra = {}) => ({ id, user_id: "u1", email: "ada@example.com", stream: "2940471431", title: "Ranked grind", channel: "Ada", clips: 12, best: ["No way", "The clutch"], ...extra });

test("each finished scan is emailed once, keyed by its own row, so two scans of one person both go out", async () => {
  const { db, emails, ready, asked } = setup({ scans: [scan(1), scan(2, { stream: "yt:abc", clips: 4 })] });
  assert.equal(await ready.send(), 2);
  assert.deepEqual(emails.map((email) => email.key), ["clips-ready-1", "clips-ready-2"]);
  assert.equal(asked[0].since, new Date(T0 - WITHIN_MS).toISOString());
  assert.equal(db.rows.get(1).sent_at, new Date(T0).toISOString());

  assert.equal(await ready.send(), 0);
  assert.equal(emails.length, 2);
});

test("a scan Resend can't take yet is tried again, and let go after the last try", async () => {
  const { db, emails, ready } = setup({ scans: [scan(7)], outcome: () => "retry" });
  for (let pass = 1; pass <= MAX_TRIES; pass++) {
    await ready.send();
    assert.equal(db.rows.get(7).attempts, pass);
  }
  assert.equal(db.rows.get(7).sent_at, new Date(T0).toISOString());
  await ready.send();
  assert.equal(emails.length, MAX_TRIES);
  // The same key every try, so Resend never sends one twice.
  assert.equal(new Set(emails.map((email) => email.key)).size, 1);
});

test("the email names the stream, lists the best clips and opens that stream's clips", () => {
  const email = composeClipsReady(scan(1, { stream: "kick:ada-1f2e", title: "<b>Ranked</b> grind" }));
  assert.equal(email.subject, "Your 12 clips from “<b>Ranked</b> grind” are ready");
  assert.match(email.html, /&lt;b&gt;Ranked&lt;\/b&gt; grind/);
  assert.doesNotMatch(email.html, /<b>Ranked/);
  assert.match(email.html, /href="https:\/\/plan\.video\/dashboard\?dashboard=clips&amp;vod=kick%3Aada-1f2e"/);
  assert.match(email.text, /1\. No way\n2\. The clutch/);
  assert.match(email.text, /Open your clips: https:\/\/plan\.video\/dashboard\?dashboard=clips&vod=kick%3Aada-1f2e/);
  assert.match(email.html, /href="https:\/\/plan\.video\/dashboard\?dashboard=emails"[^>]*>Unsubscribe<\/a>/);
  assert.match(email.text, /Unsubscribe or choose which emails you get: https:\/\/plan\.video\/dashboard\?dashboard=emails\n/);
});

test("without a title the subject falls back to the channel, then to the clips alone, and one clip reads as one", () => {
  assert.equal(composeClipsReady(scan(1, { title: "  " })).subject, "Your 12 clips from Ada's stream are ready");
  assert.equal(composeClipsReady(scan(1, { title: "", channel: "", clips: 1 })).subject, "Your clip is ready");
  assert.match(composeClipsReady(scan(1, { title: "x".repeat(200) })).subject, /“x{59}…” are ready$/);
});
