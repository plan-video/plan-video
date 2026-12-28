import assert from "node:assert/strict";
import test from "node:test";

import { MAX_TRIES } from "./once-emails.mjs";
import { createUpdateEmails } from "./update-emails.mjs";
import { composeWhatsNew } from "./whats-new-email.mjs";

/** Like publisher_update_emails_due over update_emails: people not yet sent or let go. */
function setup({ people, outcome = () => "sent", rows = new Map() }) {
  const db = {
    rows,
    async rpc(name, args) {
      assert.equal(name, "publisher_update_emails_due");
      assert.equal(args.campaign, "whats-new-2026-12");
      return people
        .filter((person) => {
          const row = rows.get(person.user_id);
          return !row || (row.sent_at === null && row.attempts < args.max_attempts);
        })
        .map((person) => ({ ...person, attempts: rows.get(person.user_id)?.attempts ?? 0 }))
        .slice(0, args.size);
    },
    async upsert(table, row, conflict) {
      assert.equal(table, "update_emails");
      assert.equal(conflict, "campaign,user_id");
      rows.set(row.user_id, row);
    },
  };
  const sent = [];
  const mailer = {
    async send(email) {
      sent.push(email);
      return outcome(email);
    },
  };
  const unsubscribe = { headers: (person, kind) => ({ "List-Unsubscribe": `<${person}:${kind}>` }) };
  const emails = createUpdateEmails({ db, mailer, unsubscribe, campaign: "whats-new-2026-12", email: composeWhatsNew(), log: { error() {} } });
  return { db, sent, emails };
}

const person = (n) => ({ user_id: `u${n}`, email: `p${n}@example.com` });

test("everyone due gets the email once, keyed by campaign, with the Product updates unsubscribe", async () => {
  const { sent, emails } = setup({ people: [person(1), person(2)] });
  assert.equal(await emails.send(), 2);
  assert.deepEqual(sent.map((email) => email.to), ["p1@example.com", "p2@example.com"]);
  assert.equal(sent[0].key, "whats-new-2026-12-u1");
  assert.deepEqual(sent[0].headers, { "List-Unsubscribe": "<u1:updates>" });
  assert.equal(await emails.send(), 0);
});

test("an email Resend can't take yet is tried again with the same key, and let go after the last try", async () => {
  const { db, sent, emails } = setup({ people: [person(3)], outcome: () => "retry" });
  for (let pass = 1; pass <= MAX_TRIES; pass++) await emails.send();
  assert.notEqual(db.rows.get("u3").sent_at, null);
  assert.equal(sent.length, MAX_TRIES);
  assert.equal(new Set(sent.map((email) => email.key)).size, 1);
  assert.equal(await emails.send(), 0);
});

test("the email carries the code, the way to unsubscribe, and links Umami can count", () => {
  const email = composeWhatsNew();
  assert.match(email.html, /utm_source=email&amp;utm_campaign=whats-new/);
  for (const part of [email.html, email.text]) {
    assert.match(part, /NEWYEAR30/);
    assert.match(part, /dashboard\?dashboard=emails/);
  }
});
