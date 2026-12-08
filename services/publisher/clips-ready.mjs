// The email someone gets when Clip Studio finishes a scan while no page of theirs is open: services/clips notes
// the scan in clip_ready_emails, and this sends it once, through Resend.

import { createOnceEmails } from "./once-emails.mjs";

/**
 * Scans noted longer ago than this aren't emailed, so a publisher that was down doesn't send stale news.
 * Well inside the 48 hours services/clips keeps the clips for a page to collect.
 */
export const WITHIN_MS = 6 * 60 * 60_000;
/** Noted scans are kept this long, like notices, then removed. */
const KEEP_MS = 30 * 24 * 60 * 60_000;

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const shorten = (text, max) => {
  const chars = [...String(text ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
};

export function composeClipsReady({ stream, title, channel, clips, best = [] }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const count = Math.max(1, Number(clips) || 1);
  const name = shorten(title, 60);
  const who = shorten(channel, 40);
  const what = count === 1 ? "Your clip" : `Your ${count} clips`;
  const from = name ? ` from “${name}”` : who ? ` from ${who}'s stream` : "";
  const subject = `${what}${from} ${count === 1 ? "is" : "are"} ready`;
  const intro = `Clip Studio finished going through ${who ? `${who}'s stream` : "your stream"}. ${
    count === 1 ? "The best moment is" : "The best moments are"
  } framed for phones with captions, ready to tweak and schedule.`;
  const tops = (Array.isArray(best) ? best : []).map((line) => shorten(line, 90)).filter(Boolean).slice(0, 3);
  const link = `${site}/dashboard?dashboard=clips&vod=${encodeURIComponent(stream)}`;
  const button = count === 1 ? "Open your clip" : "Open your clips";
  const footer = "You got this email because Clip Studio finished a scan while you were away.";

  const text = [
    subject,
    "",
    intro,
    "",
    ...(tops.length ? [...tops.map((line, index) => `${index + 1}. ${line}`), ""] : []),
    `${button}: ${link}`,
    "",
    footer,
    "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands",
  ].join("\n");

  const row = (line, index) => `
            <tr>
              <td style="padding:${index === 0 ? 24 : 12}px 40px 0 40px;font-family:${FONT};">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                  <tr>
                    <td width="28" valign="top" style="font-size:15px;line-height:22px;font-weight:600;color:#a3a3a3;">${index + 1}</td>
                    <td valign="top" style="font-size:15px;line-height:22px;font-weight:600;color:#0a0a0a;">${escape(line)}</td>
                  </tr>
                </table>
              </td>
            </tr>`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escape(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f5f5f5;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(tops[0] ?? intro)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5f5f5;">
      <tr>
        <td align="center" style="padding:48px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background-color:#ffffff;border:1px solid #e8e8e8;border-radius:8px;">
            <tr>
              <td style="padding:40px 40px 0 40px;">
                <img src="${site}/apple-touch-icon.png" width="40" height="40" alt="plan.video" style="display:block;width:40px;height:40px;border:0;border-radius:8px;" />
              </td>
            </tr>
            <tr>
              <td style="padding:32px 40px 0 40px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#0a0a0a;">
                ${escape(subject)}
              </td>
            </tr>
            <tr>
              <td style="padding:12px 40px 0 40px;font-family:${FONT};font-size:15px;line-height:24px;color:#525252;">
                ${escape(intro)}
              </td>
            </tr>${tops.map(row).join("")}
            <tr>
              <td style="padding:28px 40px 40px 40px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="center" bgcolor="#2f6ff0" style="border-radius:8px;">
                      <a href="${escape(link)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escape(button)}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
            <tr>
              <td align="center" style="padding:24px 40px 0 40px;font-family:${FONT};font-size:12px;line-height:18px;color:#a3a3a3;">
                ${escape(footer)}<br />
                plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands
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

export function createClipsReady({ db, mailer, publicUrl = "https://plan.video", now = () => Date.now(), log = console }) {
  const emails = createOnceEmails({
    db,
    mailer,
    name: "clips-ready",
    due: ({ now: at, max_attempts, size }) => db.rpc("publisher_clips_ready_due", { since: new Date(at - WITHIN_MS).toISOString(), max_attempts, size }),
    compose: (scan) => composeClipsReady(scan, { publicUrl }),
    key: (scan) => scan.id,
    note: (scan, fields) => db.update("clip_ready_emails", { id: scan.id }, fields),
    now,
    log,
  });
  return { send: emails.send, prune: () => db.pruneClipsReady(new Date(now() - KEEP_MS).toISOString()) };
}
