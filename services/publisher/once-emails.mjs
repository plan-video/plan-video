// Emails each person gets once, like the welcome: a database function lists who's due, a table notes who's had it.
// Emails sent once per something else, like a scan, pass `key` and `note` to note them by their own row.

export const MAX_TRIES = 5;
const BATCH = 50;

/**
 * `due(args)` reads the people waiting, each with user_id, email and attempts; `compose(person)` makes their email.
 * `table` notes each one, and `name` keys it in Resend. `headers(person)` adds mail headers, like List-Unsubscribe.
 */
export function createOnceEmails({
  db,
  mailer,
  name,
  table,
  due,
  compose,
  key = (person) => person.user_id,
  note = (person, fields) => db.upsert(table, { user_id: person.user_id, ...fields }, "user_id"),
  headers = () => undefined,
  now = () => Date.now(),
  log = console,
}) {
  const iso = (time) => new Date(time).toISOString();
  let quietUntil = 0;
  /** A function that isn't there yet is said once an hour, not every pass. */
  const complain = (what, error) => {
    const message = error instanceof Error ? error.message : String(error);
    if (/PGRST20[25]/.test(message)) {
      if (now() < quietUntil) return;
      quietUntil = now() + 60 * 60_000;
    }
    log.error(`[publisher] ${what}`, message);
  };

  let sending = false;

  return {
    async send() {
      if (sending) return 0;
      sending = true;
      try {
        let people;
        try {
          people = await due({ now: now(), max_attempts: MAX_TRIES, size: BATCH });
        } catch (error) {
          complain(`couldn't read who's due a ${name} email`, error);
          return 0;
        }
        let sent = 0;
        for (const person of people ?? []) {
          try {
            // One key per email: if noting it fails after Resend took it, the next pass's try is the same email and isn't sent again.
            const outcome = await mailer.send({ to: person.email, ...compose(person), key: `${name}-${key(person)}`, headers: headers(person) });
            const attempts = outcome === "refused" ? MAX_TRIES : (person.attempts ?? 0) + 1;
            const done = outcome === "sent" || attempts >= MAX_TRIES;
            await note(person, { attempts, sent_at: done ? iso(now()) : null });
            if (outcome === "sent") sent++;
          } catch (error) {
            complain(`couldn't send a ${name} email`, error);
          }
        }
        return sent;
      } finally {
        sending = false;
      }
    },
  };
}
