// The email someone gets when Clip Studio finishes a scan: services/clips notes the scan in clip_ready_emails,
// and this sends it once, through Resend. Scans from one queue go out together, in one email.

import { ADDRESS, BODY, EDGE, INK, MUTED, RAISED, button as buttonRow, capsule, email, escape, heading, lit, paragraph, picture, rows, shorten, signOff, spacer } from "./email-look.mjs";
import { createOnceEmails } from "./once-emails.mjs";

/**
 * Scans noted longer ago than this aren't emailed, so a publisher that was down doesn't send stale news.
 * Well inside the 48 hours services/clips keeps the clips for a page to collect.
 */
export const WITHIN_MS = 6 * 60 * 60_000;
/** Noted scans are kept this long, like notices, then removed. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

/**
 * The pictures' folder in /email/clips-ready (apps/web/public). A changed picture goes in a new folder: Gmail keeps
 * its own copy of each address, and emails already sent still load the old ones.
 */
const PICTURES = 2;

/** The email around its middle part, as both clips-ready emails share it. */
const page = ({ subject, preview, link, headline, subline, intro, button, footer, middle, site, images, settings }) =>
  email({
    subject,
    preview,
    links: [["Clip Studio guide", `${site}/docs/clip-studio`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer,
    body: `${picture(`${images}/hero.jpg`, "Your viral clips are ready to post.", link)}${spacer(24)}${heading(headline, subline)}${spacer(18)}${paragraph(intro)}${spacer(30)}${buttonRow(link, button)}${middle}${spacer(56)}${signOff(images, "Happy posting", "The plan.video team")}`,
  });

export function composeClipsReady({ stream, title, channel, clips, best = [] }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/clips-ready/${PICTURES}`;
  const count = Math.max(1, Number(clips) || 1);
  const name = shorten(title, 60);
  const who = shorten(channel, 40);
  const what = count === 1 ? "Your clip" : `Your ${count} clips`;
  const from = name ? ` from “${name}”` : who ? ` from ${who}'s stream` : "";
  const subject = `${what}${from} ${count === 1 ? "is" : "are"} ready`;
  const headline = `${count === 1 ? "1 clip" : `${count} clips`} from ${who ? `${who}'s stream` : "your stream"}.`;
  const subline = shorten(title, 48) || "Ready when you are.";
  const intro = `Clip Studio went through the whole stream and picked the ${count === 1 ? "moment" : "moments"} most likely to do well, framed for phones with captions. Tweak ${count === 1 ? "it" : "them"} if you like, then schedule ${count === 1 ? "it" : "them"} everywhere.`;
  const tops = (Array.isArray(best) ? best : []).map((line) => shorten(line, 90)).filter(Boolean).slice(0, 3);
  const link = `${site}/dashboard?dashboard=clips&vod=${encodeURIComponent(stream)}`;
  const button = count === 1 ? "Open your clip" : "Open your clips";
  const footer = "You got this email because Clip Studio finished finding clips in a stream you picked.";
  const settings = `${site}/dashboard?dashboard=emails`;

  const preview = tops[0] ? `Top pick: ${tops[0]}` : intro;
  // Gmail can take its inbox preview from the start of this, so it doesn't open with the subject again.
  const text = [
    preview,
    "",
    `${headline} ${subline}`,
    "",
    intro,
    "",
    ...(tops.length ? ["Top picks:", ...tops.map((line, index) => `${index + 1}. ${line}`), ""] : []),
    `${button}: ${link}`,
    "",
    footer,
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  const pick = (line, index) => [
    [' width="36"', "", lit(`<div style="width:34px;height:34px;border:1px solid ${EDGE};border-radius:10px;background-color:${RAISED};text-align:center;font-size:15px;line-height:34px;font-weight:500;color:${INK};">${index + 1}</div>`)],
    ["", `padding-left:14px;font-size:17px;line-height:24px;font-weight:500;letter-spacing:-0.01em;color:${INK};`, lit(escape(line))],
  ];
  const picks = tops.length ? `${spacer(56)}${capsule("Top picks")}${spacer(20)}${rows(tops, pick)}` : "";

  const html = page({ subject, preview, link, headline, subline, intro, button, footer, middle: picks, site, images, settings });
  return { subject, html, text };
}

/** The most streams the email lists one by one; the rest are counted. */
const LISTED = 5;

/** Several streams' clips in one email, from one queue of scans. */
export function composeClipsDigest(scans, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/clips-ready/${PICTURES}`;
  const streams = scans.map((scan) => ({ ...scan, clips: Math.max(1, Number(scan.clips) || 1) }));
  const total = streams.reduce((sum, scan) => sum + scan.clips, 0);
  const subject = `Your clips from ${streams.length} streams are ready`;
  const headline = `${total} clips from ${streams.length} streams.`;
  const subline = "Ready when you are.";
  const intro = "Clip Studio went through every stream you queued and picked the moments most likely to do well, framed for phones with captions. Tweak them if you like, then schedule them everywhere.";
  const link = `${site}/dashboard?dashboard=clips`;
  const button = "Open your clips";
  const footer = "You got this email because Clip Studio finished finding clips in streams you picked.";
  const settings = `${site}/dashboard?dashboard=emails`;
  const listed = streams.slice(0, LISTED).map((scan) => ({
    title: shorten(scan.title, 70) || (scan.channel ? `${shorten(scan.channel, 40)}'s stream` : "Your stream"),
    meta: [scan.clips === 1 ? "1 clip" : `${scan.clips} clips`, shorten(scan.channel, 40)].filter(Boolean).join(" · "),
    link: `${site}/dashboard?dashboard=clips&vod=${encodeURIComponent(scan.stream)}`,
  }));
  const more = streams.length - listed.length;
  const rest = more > 0 ? `And ${more} more ${more === 1 ? "stream" : "streams"}.` : "";

  const preview = listed.map((scan) => scan.title).join(" · ");
  const text = [
    preview,
    "",
    `${headline} ${subline}`,
    "",
    intro,
    "",
    ...listed.flatMap((scan) => [scan.title, `${scan.meta}: ${scan.link}`, ""]),
    ...(rest ? [rest, ""] : []),
    `${button}: ${link}`,
    "",
    footer,
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  const row = (scan) => [
    [
      "",
      "",
      lit(`<a href="${escape(scan.link)}" target="_blank" style="font-size:17px;line-height:24px;font-weight:500;letter-spacing:-0.01em;color:${INK};text-decoration:none;">${escape(scan.title)}</a><br />` +
        `<span style="font-size:14px;line-height:20px;color:${MUTED};">${escape(scan.meta)}</span>`),
    ],
  ];
  const others = rest
    ? `${spacer(8)}
            <tr>
              <td class="pad" style="padding:0 64px;font-size:14px;line-height:20px;color:${BODY};">${lit(escape(rest))}</td>
            </tr>`
    : "";
  const middle = `${spacer(56)}${capsule("Your streams")}${spacer(20)}${rows(listed, row)}${others}`;

  const html = page({ subject, preview, link, headline, subline, intro, button, footer, middle, site, images, settings });
  return { subject, html, text };
}

/** A person's finished scans waiting to be emailed: one stream's email as before, or several in one. */
export const composeBatch = (batch, options) => {
  const scans = Array.isArray(batch.streams) ? batch.streams : [];
  return scans.length === 1 ? composeClipsReady(scans[0], options) : composeClipsDigest(scans, options);
};

export function createClipsReady({ db, mailer, unsubscribe, publicUrl = "https://plan.video", now = () => Date.now(), log = console }) {
  const emails = createOnceEmails({
    db,
    mailer,
    name: "clips-ready",
    // A person's scans wait while more of theirs are queued, then come as one (publisher_clips_ready_batches).
    due: ({ now: at, max_attempts, size }) => db.rpc("publisher_clips_ready_batches", { since: new Date(at - WITHIN_MS).toISOString(), max_attempts, size }),
    compose: (batch) => composeBatch(batch, { publicUrl }),
    // The same scans make the same key, so a retry is never sent twice.
    key: (batch) => batch.ids.join("-"),
    headers: (batch) => unsubscribe?.headers(batch.user_id, "clips"),
    note: (batch, fields) => db.update("clip_ready_emails", { id: batch.ids }, fields),
    now,
    log,
  });
  return { send: emails.send, prune: () => db.pruneClipsReady(new Date(now() - KEEP_MS).toISOString()) };
}
