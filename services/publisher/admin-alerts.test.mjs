import { test } from "node:test";
import assert from "node:assert/strict";

import { QUIET_MS, createAdminAlerts, findProblems } from "./admin-alerts.mjs";

test("finds what the admin page shows in red, and leaves plan limits and quiet networks out", () => {
  const found = findProblems({
    deliveries: [
      { platform: "x", sent_day: 0, failed_day: 3, refused_day: 3, overdue: 0 },
      { platform: "tiktok", sent_day: 1, failed_day: 6, refused_day: 0, overdue: 2 },
      { platform: "youtube", sent_day: 6, failed_day: 1, refused_day: 0, overdue: 0 },
      { platform: "threads", sent_day: 0, failed_day: 0, overdue: 0 },
    ],
    conversion: { checkout_failures_week: 2, checkout_failure_last: { message: "No such price" } },
    health: ["12 posts from 3 people failed in the last 2 hours and none went out"],
  });
  assert.deepEqual(found, [
    { key: "publisher:# posts from # people failed in the last # hours and none went out", text: "Publisher: 12 posts from 3 people failed in the last 2 hours and none went out" },
    { key: "checkout", text: "Checkout: 2 failed in the last 7 days. Last: No such price" },
    { key: "late:tiktok", text: "TikTok: 2 posts are over 15 minutes late" },
    { key: "failing:tiktok", text: "TikTok: 6 posts failed and 1 went out in 24 hours" },
  ]);
});

function setup() {
  let at = Date.parse("2026-12-16T10:00:00Z");
  let current = [];
  let answer = "sent";
  const sent = [];
  const alerts = createAdminAlerts({
    problems: async () => current,
    recipients: async () => ["a@example.com", "b@example.com"],
    mailer: { send: async (message) => (sent.push(message), answer) },
    publicUrl: "https://plan.video",
    now: () => at,
    log: { error() {} },
  });
  return {
    sent,
    check: () => alerts.check(),
    set: (list) => (current = list),
    wait: (ms) => (at += ms),
    answer: (value) => (answer = value),
  };
}

const failing = (failed) => ({ key: "failing:tiktok", text: `TikTok: ${failed} posts failed and 0 went out in 24 hours` });

test("emails each admin once when something goes wrong, and once more when it's gone", async () => {
  const alerts = setup();
  alerts.set([failing(2)]);
  await alerts.check();
  assert.deepEqual(alerts.sent.map((message) => [message.to, message.subject]), [
    ["a@example.com", "plan.video: TikTok: 2 posts failed and 0 went out in 24 hours"],
    ["b@example.com", "plan.video: TikTok: 2 posts failed and 0 went out in 24 hours"],
  ]);
  assert.match(alerts.sent[0].text, /https:\/\/plan\.video\/dashboard\?dashboard=admin/);

  alerts.set([failing(5)]);
  await alerts.check();
  assert.equal(alerts.sent.length, 2, "the same problem with a new count isn't emailed again");
  alerts.wait(QUIET_MS * 2);
  await alerts.check();
  assert.equal(alerts.sent.length, 2, "nor when it goes on for hours");

  alerts.set([]);
  await alerts.check();
  assert.equal(alerts.sent.length, 4);
  assert.equal(alerts.sent[2].subject, "plan.video fixed: TikTok: 5 posts failed and 0 went out in 24 hours");
  assert.match(alerts.sent[2].text, /No longer happening:\n- TikTok/);

  await alerts.check();
  assert.equal(alerts.sent.length, 4, "nothing more once it's quiet");
});

test("a problem that comes and goes isn't emailed again for a few hours", async () => {
  const alerts = setup();
  alerts.set([failing(1)]);
  await alerts.check();
  alerts.set([]);
  await alerts.check();
  assert.equal(alerts.sent.length, 4);

  alerts.wait(QUIET_MS - 60_000);
  alerts.set([failing(1)]);
  await alerts.check();
  alerts.set([]);
  await alerts.check();
  assert.equal(alerts.sent.length, 4, "back within the quiet time: no email, so no fixed email either");

  alerts.wait(60_000);
  alerts.set([failing(1)]);
  await alerts.check();
  assert.equal(alerts.sent.length, 6);
});

test("a new problem's email also says what's fixed and what's still wrong", async () => {
  const alerts = setup();
  const late = { key: "late:x", text: "X: 1 post is over 15 minutes late" };
  const checkout = { key: "checkout", text: "Checkout: 1 failed in the last 7 days" };
  alerts.set([failing(1), late]);
  await alerts.check();
  assert.equal(alerts.sent[0].subject, "plan.video: 2 things are wrong");

  alerts.set([late, checkout]);
  await alerts.check();
  assert.equal(alerts.sent.length, 4);
  assert.equal(alerts.sent[2].text.split("\n\nThe admin page")[0], ["Something's wrong:", `- ${checkout.text}`, "", "No longer happening:", `- ${failing(1).text}`, "", "Still going on:", `- ${late.text}`].join("\n"));

  alerts.set([checkout]);
  await alerts.check();
  assert.equal(alerts.sent[4].subject, `plan.video fixed: ${late.text}`);
});

test("an email Resend couldn't take is tried again at the next check", async () => {
  const alerts = setup();
  alerts.set([failing(1)]);
  alerts.answer("retry");
  await alerts.check();
  assert.equal(alerts.sent.length, 2);
  alerts.answer("sent");
  await alerts.check();
  assert.equal(alerts.sent.length, 4);
  assert.equal(alerts.sent[2].key, alerts.sent[0].key, "the same key, so Resend sends it once if the first did get through");
  await alerts.check();
  assert.equal(alerts.sent.length, 4);
});

test("a check that can't read the problems sends nothing and doesn't throw", async () => {
  const sent = [];
  const alerts = createAdminAlerts({
    problems: async () => Promise.reject(new Error("database down")),
    recipients: async () => ["a@example.com"],
    mailer: { send: async (message) => (sent.push(message), "sent") },
    log: { error() {} },
  });
  await alerts.check();
  assert.deepEqual(sent, []);
});
