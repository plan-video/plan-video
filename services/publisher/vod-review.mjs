// The email someone gets when a channel with automatic replays has a new stream whose parts wait for them in
// VOD Studio: the database notes the broadcast in vod_review_emails, and this sends it once it's been heard.

import { BLUE, BODY, FONT, INK, LINE, MUTED, escape, shorten, spacer } from "./clips-ready.mjs";
import { createOnceEmails } from "./once-emails.mjs";

/** Noted this long before it's emailed, so the stream's hearing has started and the parts are settled. */
export const HOLD_MS = 10 * 60_000;
/** Older than this, it isn't emailed: the next stream is likely in by then. */
export const WITHIN_MS = 24 * 60 * 60_000;
/** Noted broadcasts are kept this long, like notices, then removed. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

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
  const footer = `You got this email because automatic replays are on for ${who || "a channel"} in VOD Studio.`;
  const address = "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands";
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
    address,
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light only" />
    <meta name="supported-color-schemes" content="light only" />
    <title>${escape(subject)}</title>
    <style>
      :root { color-scheme: light only; }
      u + .body .gmail-screen { background: #000; mix-blend-mode: screen; }
      u + .body .gmail-difference { background: #000; mix-blend-mode: difference; }
      @media (max-width: 620px) {
        .pad { padding-left: 20px !important; padding-right: 20px !important; }
        .headline { font-size: 26px !important; line-height: 32px !important; }
      }
    </style>
  </head>
  <body class="body" style="margin:0;padding:0;background-color:#ffffff;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(intro)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
      <tr>
        <td align="center" style="padding:48px 12px 48px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:${FONT};">
            <tr>
              <td class="pad headline" style="padding:0 40px;text-align:center;font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.03em;color:${INK};">
                ${escape(headline)}<br /><span style="color:${MUTED};">${escape(subline)}</span>
              </td>
            </tr>${spacer(20)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:17px;line-height:28px;color:${BODY};">${escape(intro)}</td>
            </tr>${spacer(32)}
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                  <tr>
                    <td align="center" bgcolor="${BLUE}" style="border-radius:999px;background-color:${BLUE};background-image:linear-gradient(${BLUE},${BLUE});">
                      <a href="${escape(link)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;"><span class="gmail-screen"><span class="gmail-difference">${escape(button)}</span></span></a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>${spacer(64)}
            <tr>
              <td align="center" style="padding:0;">
                <img src="${site}/email/clips-ready/1/mark-tile.png" width="44" height="44" alt="plan.video" style="display:block;width:44px;height:44px;margin:0 auto;border:0;border-radius:12px;" />
              </td>
            </tr>
            <tr>
              <td style="padding:16px 40px 0 40px;text-align:center;font-size:15px;line-height:22px;font-weight:500;color:${INK};">Happy posting<br /><span style="color:${MUTED};font-weight:400;">The plan.video team</span></td>
            </tr>
            <tr>
              <td style="padding:40px 40px 0 40px;"><div style="height:1px;line-height:1px;font-size:0;background-color:${LINE};">&nbsp;</div></td>
            </tr>
            <tr>
              <td class="pad" style="padding:24px 40px 0 40px;text-align:center;font-size:12px;line-height:19px;color:${MUTED};">
                <a href="${escape(site)}/docs/vod-studio" target="_blank" style="color:#71717a;text-decoration:none;">VOD Studio guide</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${escape(site)}/support" target="_blank" style="color:#71717a;text-decoration:none;">Support</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${escape(settings)}" target="_blank" style="color:#71717a;text-decoration:none;">Unsubscribe</a><br /><br />
                ${escape(footer)}<br />
                ${escape(address)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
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
