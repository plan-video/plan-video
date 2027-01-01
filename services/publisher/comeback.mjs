// Once, when someone's free trial ends without a payment: money off if they come back within a week. Billing takes
// it off at checkout by itself (billing_comeback_offer), so there's no code to copy. Signed by the founder, so a
// reply about what didn't work goes straight to him.

import { ADDRESS, BODY, INK, MUTED, button as buttonRow, capsule, email, escape, lit, paragraph, rows, signOff, spacer } from "./email-look.mjs";
import { createOnceEmails } from "./once-emails.mjs";
import { firstName, notesOff } from "./trial-thanks.mjs";

/** COMEBACK in services/billing/handler.mjs must match; the database gives the offer `days`, a day more at checkout. */
export const OFFER = { percent: 30, days: 7 };
/** TRIAL_DAYS in services/billing/handler.mjs: the database knows when a trial started, and it ends this long after. */
export const TRIAL_MS = 7 * 24 * 60 * 60_000;
/** After the trial's end, so a first charge that went through has reached the database. */
export const DELAY_MS = 60 * 60_000;
/** Trials that ended longer ago get no email. */
export const WITHIN_MS = 30 * 24 * 60 * 60_000;

/** The pictures' folder in /email/comeback (apps/web/public). A changed picture goes in a new folder. */
const PICTURES = 1;

const PERKS = ["20 streams a month or more, for Clip Studio and VOD Studio", "Unlimited posts", "4K video, without the watermark", "Cancel anytime"];

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function composeComeback({ name }, { publicUrl = "https://plan.video", now = Date.now() } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/comeback/${PICTURES}`;
  const link = `${site}/dashboard?dashboard=billing&utm_source=email&utm_campaign=comeback`;
  const settings = `${site}/dashboard?dashboard=emails`;
  const { percent } = OFFER;
  const until = DAY.format(now + OFFER.days * 24 * 60 * 60_000);
  const hi = `Hi ${firstName(name) || "there"},`;

  const subject = `Your trial ended. Here's ${percent}% off.`;
  const preview = `${percent}% off your first month on any plan, until ${until}.`;
  const intro = `thanks for trying plan.video. If it wasn't worth the full price to you yet, come back for ${percent}% less on your first month.`;
  const button = `Get ${percent}% off`;
  const note = `No code needed: it comes off at checkout when you pay monthly. Until ${until}.`;
  const reply = "If something didn't work for you in the trial, just reply to this email. It comes straight to me.";

  const text = [
    hi,
    "",
    `Thanks for trying plan.video. If it wasn't worth the full price to you yet, here's ${percent}% off your first month on any plan.`,
    "",
    `${button}: ${link}`,
    "",
    note,
    "",
    reply,
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
    ADDRESS,
  ].join("\n");

  const figure = `
            <tr>
              <td class="pad" style="padding:0 40px;text-align:center;font-size:96px;line-height:96px;font-weight:600;letter-spacing:-0.06em;color:${INK};">${lit(`${percent}%`)}</td>
            </tr>
            <tr>
              <td class="pad headline" style="padding:10px 40px 0 40px;text-align:center;font-size:30px;line-height:37px;font-weight:500;letter-spacing:-0.03em;color:${INK};">
                ${lit(`off your first month<br /><span style="color:${MUTED};">on any plan</span>`)}
              </td>
            </tr>`;
  const small = (words) => `
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:14px;line-height:22px;color:${MUTED};">${lit(escape(words))}</td>
            </tr>`;
  const perk = (line) => [
    [' width="36"', "", `<img src="${escape(images)}/check.png" width="36" height="36" alt="✓" style="display:block;width:36px;height:36px;border:0;" />`],
    ["", `padding-left:14px;font-size:17px;line-height:24px;font-weight:500;letter-spacing:-0.01em;color:${INK};`, lit(escape(line))],
  ];
  const html = email({
    subject,
    preview,
    links: [["Plans", `${site}/pricing`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer: "You got this email because your free trial of plan.video ended.",
    body: `${spacer(40)}${capsule("Your free trial has ended")}${spacer(32)}${figure}${spacer(24)}${paragraph(`${hi} ${intro}`)}${spacer(30)}${buttonRow(link, button)}${spacer(16)}${small(note)}${spacer(56)}${capsule("On every plan")}${spacer(20)}${rows(PERKS, perk)}${spacer(40)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:15px;line-height:24px;color:${BODY};">${lit(escape(reply))}</td>
            </tr>${spacer(32)}${signOff(images, "See you soon", "Cihan, who makes plan.video")}`,
  });
  return { subject, html, text };
}

export function createComebacks({ db, mailer, unsubscribe, publicUrl, now = () => Date.now(), log = console }) {
  const iso = (time) => new Date(time).toISOString();
  return createOnceEmails({
    db,
    mailer,
    name: "comeback",
    table: "comeback_offers",
    due: ({ now: at, max_attempts, size }) =>
      db.rpc("publisher_comeback_offers_due", { since: iso(at - WITHIN_MS - TRIAL_MS), ready_before: iso(at - DELAY_MS - TRIAL_MS), max_attempts, size }),
    compose: (person) => composeComeback(person, { publicUrl, now: now() }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
