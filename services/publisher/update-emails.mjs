// Emails sent once to everyone with Product updates on, one campaign at a time, like What's new.

import { createOnceEmails } from "./once-emails.mjs";

export function createUpdateEmails({ db, mailer, unsubscribe, campaign, email, now, log }) {
  return createOnceEmails({
    db,
    mailer,
    name: campaign,
    table: "update_emails",
    due: ({ max_attempts, size }) => db.rpc("publisher_update_emails_due", { campaign, max_attempts, size }),
    compose: () => email,
    note: (person, fields) => db.upsert("update_emails", { campaign, user_id: person.user_id, ...fields }, "campaign,user_id"),
    headers: (person) => unsubscribe?.headers(person.user_id, "updates"),
    ...(now && { now }),
    ...(log && { log }),
  });
}
