// The email someone gets when Clip Studio finishes a scan: services/clips notes the scan in clip_ready_emails,
// and this sends it once, through Resend. Scans from one queue go out together, in one email.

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
const PICTURES = 1;

// Gmail's dark mode recolours backgrounds and words but never pictures, so the sky and the numbered tiles are
// pictures and the words sit on the plain page, as in the welcome email.
export const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const INK = "#0a0a0a";
export const BODY = "#3f3f46";
export const MUTED = "#a1a1aa";
export const BLUE = "#2f6ff0";
export const LINE = "#ececee";

export const escape = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export const shorten = (text, max) => {
  const chars = [...String(text ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
};

export const spacer = (height) => `
            <tr><td style="height:${height}px;line-height:${height}px;font-size:0;">&nbsp;</td></tr>`;

/** The email around its middle part, as both clips-ready emails share it. */
function page({ subject, preview, link, headline, subline, intro, button, footer, middle, site, images, settings, address }) {
  return `<!doctype html>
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
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
      <tr>
        <td align="center" style="padding:24px 12px 48px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:${FONT};">
            <tr>
              <td style="padding:0;"><a href="${escape(link)}" target="_blank" style="text-decoration:none;"><img src="${images}/hero.jpg" width="600" alt="Your clips are ready. The best moments, cut for phones." style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:24px;" /></a></td>
            </tr>${spacer(44)}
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
            </tr>${middle}${spacer(64)}
            <tr>
              <td align="center" style="padding:0;">
                <img src="${images}/mark-tile.png" width="44" height="44" alt="plan.video" style="display:block;width:44px;height:44px;margin:0 auto;border:0;border-radius:12px;" />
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
                <a href="${escape(site)}/docs/clip-studio" target="_blank" style="color:#71717a;text-decoration:none;">Clip Studio guide</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${escape(site)}/support" target="_blank" style="color:#71717a;text-decoration:none;">Support</a>&nbsp;&nbsp;·&nbsp;&nbsp;<a href="${escape(settings)}" target="_blank" style="color:#71717a;text-decoration:none;">Unsubscribe</a><br /><br />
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
}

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
  const address = "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands";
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
    address,
  ].join("\n");

  const pick = (line, index) => `
                  <tr>
                    <td width="44" valign="middle" style="padding:${index ? 14 : 0}px 0 14px 0;${index < tops.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}"><img src="${images}/rank-${index + 1}.png" width="36" height="36" alt="${index + 1}." style="display:block;width:36px;height:36px;border:0;" /></td>
                    <td valign="middle" style="padding:${index ? 14 : 0}px 0 14px 12px;${index < tops.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}font-size:17px;line-height:24px;font-weight:600;letter-spacing:-0.01em;color:${INK};">${escape(line)}</td>
                  </tr>`;

  const picks = tops.length
    ? `${spacer(56)}
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td bgcolor="#ffd88a" style="border-radius:999px;background-color:#ffd88a;padding:5px 12px;font-size:13px;line-height:18px;font-weight:500;color:${INK};">Top picks</td></tr></table>
              </td>
            </tr>${spacer(20)}
            <tr>
              <td class="pad" style="padding:0 64px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${tops.map(pick).join("")}
                </table>
              </td>
            </tr>`
    : "";

  const html = page({ subject, preview, link, headline, subline, intro, button, footer, middle: picks, site, images, settings, address });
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
  const address = "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands";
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
    address,
  ].join("\n");

  const row = (scan, index) => `
                  <tr>
                    <td style="padding:${index ? 14 : 0}px 0 14px 0;${index < listed.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}">
                      <a href="${escape(scan.link)}" target="_blank" style="font-size:17px;line-height:24px;font-weight:600;letter-spacing:-0.01em;color:${INK};text-decoration:none;">${escape(scan.title)}</a><br />
                      <span style="font-size:14px;line-height:20px;color:${MUTED};">${escape(scan.meta)}</span>
                    </td>
                  </tr>`;

  const middle = `${spacer(56)}
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td bgcolor="#ffd88a" style="border-radius:999px;background-color:#ffd88a;padding:5px 12px;font-size:13px;line-height:18px;font-weight:500;color:${INK};">Your streams</td></tr></table>
              </td>
            </tr>${spacer(20)}
            <tr>
              <td class="pad" style="padding:0 64px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${listed.map(row).join("")}
                </table>
              </td>
            </tr>${
              rest
                ? `${spacer(8)}
            <tr>
              <td class="pad" style="padding:0 64px;font-size:14px;line-height:20px;color:${MUTED};">${escape(rest)}</td>
            </tr>`
                : ""
            }`;

  const html = page({ subject, preview, link, headline, subline, intro, button, footer, middle, site, images, settings, address });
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
