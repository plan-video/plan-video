// The founder's thank-you a few minutes after someone starts a free trial. Plain text, so it reads like a note
// typed by hand, and a reply goes straight to the founder.

import { createOnceEmails } from "./once-emails.mjs";

/** Passes run every 30 s, so it goes out 2½ to 3 minutes after the trial starts. */
export const DELAY_MS = 150_000;
/** Trials that started longer ago get no note, so a publisher that was down doesn't send late thanks. */
export const WITHIN_MS = 24 * 60 * 60_000;

/** The first word of their name, if it looks like one. Sign-in names are often handles or whole emails. */
export function firstName(name) {
  const first = String(name ?? "").trim().split(/\s+/)[0];
  if (!/^\p{L}[\p{L}'-]{0,29}$/u.test(first)) return "";
  return first === first.toLowerCase() ? first[0].toUpperCase() + first.slice(1) : first;
}

/** The last line of every note from the founder, so turning them off is one click away. */
export function notesOff(publicUrl = "https://plan.video") {
  return `Rather not get notes like this? Turn them off: ${publicUrl.replace(/\/+$/, "")}/dashboard?dashboard=emails`;
}

export function composeTrialThanks({ name, publicUrl }) {
  const first = firstName(name);
  const text = [
    `Hi ${first || "there"},`,
    "",
    "I'm Cihan, I built plan.video. You're one of the very first people to start a free trial, and I wanted to say thank you. It means a lot this early on.",
    "",
    "If anything feels confusing, broken or missing, just reply to this email. It comes straight to me, and I'll get it fixed or added.",
    "",
    "What made you try plan.video, and what are you hoping to use it for?",
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
  ].join("\n");
  return { subject: "you're one of the first", text };
}

export function createTrialThanks({ db, mailer, unsubscribe, publicUrl, now = () => Date.now(), log = console }) {
  const iso = (time) => new Date(time).toISOString();
  return createOnceEmails({
    db,
    mailer,
    name: "trial-thanks",
    table: "trial_thanks",
    due: ({ now: at, max_attempts, size }) =>
      db.rpc("publisher_trial_thanks_due", { since: iso(at - WITHIN_MS), ready_before: iso(at - DELAY_MS), max_attempts, size }),
    compose: (person) => composeTrialThanks({ ...person, publicUrl }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
