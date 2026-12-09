// Day 2 of a free trial, to people who haven't clipped a stream in it yet. Plain text from the founder, like the
// trial thank-you, so a reply about what got in the way goes straight to him.

import { createOnceEmails } from "./once-emails.mjs";
import { firstName, notesOff } from "./trial-thanks.mjs";

export const DELAY_MS = 48 * 60 * 60_000;
/** Trials that started longer ago get no email, so a publisher that was down doesn't send it on day 5. */
export const WITHIN_MS = 72 * 60 * 60_000;

export function composeTrialNudge({ name }, { publicUrl = "https://plan.video" } = {}) {
  const clips = `${publicUrl.replace(/\/+$/, "")}/dashboard?dashboard=clips`;
  const text = [
    `Hi ${firstName(name) || "there"},`,
    "",
    "You have 5 streams to clip in your free trial, and none used yet. Paste your next stream link and plan.video finds the best moments in it:",
    "",
    clips,
    "",
    "If something got in the way, just reply to this email. It comes straight to me.",
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
  ].join("\n");
  return { subject: "you have 5 streams to clip", text };
}

export function createTrialNudges({ db, mailer, unsubscribe, publicUrl, now = () => Date.now(), log = console }) {
  const iso = (time) => new Date(time).toISOString();
  return createOnceEmails({
    db,
    mailer,
    name: "trial-nudge",
    table: "trial_nudges",
    due: ({ now: at, max_attempts, size }) =>
      db.rpc("publisher_trial_nudges_due", { since: iso(at - WITHIN_MS), ready_before: iso(at - DELAY_MS), max_attempts, size }),
    compose: (person) => composeTrialNudge(person, { publicUrl }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
