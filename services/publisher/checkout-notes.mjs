// The founder's note a few hours after someone opens Stripe Checkout and leaves without a trial or plan.
// Plain text, so it reads like a note typed by hand, and a reply goes straight to the founder.

import { createOnceEmails } from "./once-emails.mjs";
import { firstName, notesOff } from "./trial-thanks.mjs";

/** Counted from the last Checkout they opened, so someone still deciding isn't written to. */
export const DELAY_MS = 3 * 60 * 60_000;
/** Checkout pages expire after a day; older ones get no note, so a publisher that was down doesn't send late. */
export const WITHIN_MS = 24 * 60 * 60_000;

export function composeCheckoutNote({ name, publicUrl = "https://plan.video" }) {
  const first = firstName(name);
  const text = [
    `Hi ${first || "there"},`,
    "",
    "I'm Cihan, I built plan.video. I saw you got as far as the checkout page earlier but didn't go through with it, and I'd love to know why.",
    "",
    "Was it being asked for a card, the price, or something else? Just reply to this email. It comes straight to me, and every answer helps.",
    "",
    `If you'd like to pick up where you left off: ${publicUrl.replace(/\/+$/, "")}/dashboard?dashboard=billing`,
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
  ].join("\n");
  return { subject: "what stopped you?", text };
}

export function createCheckoutNotes({ db, mailer, unsubscribe, publicUrl, now = () => Date.now(), log = console }) {
  const iso = (time) => new Date(time).toISOString();
  return createOnceEmails({
    db,
    mailer,
    name: "checkout-note",
    table: "checkout_notes",
    due: ({ now: at, max_attempts, size }) =>
      db.rpc("publisher_checkout_notes_due", { since: iso(at - WITHIN_MS), ready_before: iso(at - DELAY_MS), max_attempts, size }),
    compose: (person) => composeCheckoutNote({ ...person, publicUrl }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
