// The email someone gets when a streamer they auto-scan has a new stream whose parts wait for them in
// VOD Studio: the database notes the broadcast in vod_review_emails, and this sends it once it's been heard.

import { ADDRESS, button as buttonRow, email, heading, paragraph, picture, shorten, signOff, spacer } from "./email-look.mjs";
import { createOnceEmails } from "./once-emails.mjs";

/** Noted this long before it's emailed, so the stream's hearing has started and the parts are settled. */
export const HOLD_MS = 10 * 60_000;
/** Older than this, it isn't emailed: the next stream is likely in by then. */
export const WITHIN_MS = 24 * 60 * 60_000;
/** Noted broadcasts are kept this long, like notices, then removed. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

/**
 * The pictures' folder in /email/vod-review (apps/web/public). A changed picture goes in a new folder: Gmail keeps
 * its own copy of each address, and emails already sent still load the old ones.
 */
const PICTURES = 1;

export function composeVodReview({ channel_id, vod, channel, title, parts, moments }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const count = Math.max(1, Number(parts) || 1);
  const found = Math.max(0, Number(moments) || 0);
  const one = count === 1;
  const who = shorten(channel, 40);
  const name = shorten(title, 60);
  const what = one ? "A part" : `${count} parts`;
  const from = name ? ` from “${name}”` : who ? ` from ${who}'s stream` : "";
  const subject = `${what}${from} ${one ? "is" : "are"} ready to review`;
  const headline = `${one ? "1 part" : `${count} parts`} from ${who ? `${who}'s stream` : "your stream"}.`;
  const subline = shorten(title, 48) || "Ready when you are.";
  const heard = found ? ` and found ${found === 1 ? "1 moment" : `${found} moments`} worth a look` : "";
  const intro = `VOD Studio split the stream into ${one ? "a part" : "parts"}${heard}. Check ${one ? "it" : "them"}, pick a thumbnail, then send ${one ? "it" : "them"} to YouTube.`;
  const link = `${site}/dashboard?dashboard=vods&channel=${encodeURIComponent(channel_id)}&stream=${encodeURIComponent(vod)}`;
  const button = one ? "Review the part" : "Review the parts";
  const footer = `You got this email because Auto-scan is on for ${who || "this streamer"} in VOD Studio.`;
  const settings = `${site}/dashboard?dashboard=emails`;

  const text = [
    intro,
    "",
    `${headline} ${subline}`,
    "",
    `${button}: ${link}`,
    "",
    footer,
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  const images = `${site}/email/vod-review/${PICTURES}`;
  const html = email({
    subject,
    preview: intro,
    links: [["VOD Studio guide", `${site}/docs/vod-studio`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer,
    body: `${picture(`${images}/hero.jpg`, "New videos, ready for YouTube.", link)}${spacer(20)}${heading(headline, subline)}${spacer(18)}${paragraph(intro)}${spacer(30)}${buttonRow(link, button)}${spacer(56)}${signOff(images, "Happy posting", "The plan.video team")}`,
  });
  return { subject, html, text };
}

export function createVodReviews({ db, mailer, unsubscribe, publicUrl = "https://plan.video", now = () => Date.now(), log = console }) {
  const emails = createOnceEmails({
    db,
    mailer,
    name: "vod-review",
    due: ({ now: at, max_attempts, size }) =>
      db.rpc("publisher_vod_review_due", { since: new Date(at - WITHIN_MS).toISOString(), ready_before: new Date(at - HOLD_MS).toISOString(), max_attempts, size }),
    compose: (broadcast) => composeVodReview(broadcast, { publicUrl }),
    key: (broadcast) => broadcast.id,
    headers: (broadcast) => unsubscribe?.headers(broadcast.user_id, "vods"),
    note: (broadcast, fields) => db.update("vod_review_emails", { id: broadcast.id }, fields),
    now,
    log,
  });
  return { send: emails.send, prune: () => db.pruneVodReviews(new Date(now() - KEEP_MS).toISOString()) };
}
