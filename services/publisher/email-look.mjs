// The designed emails' look: the homepage hero's, white words on the site's black. Each email's own module writes
// what's in it. Their pictures are drawn by the website's repository (scripts/og-image/emails.mjs).
//
// Gmail's dark mode on iPhone can turn an email's backgrounds and words around, but never its pictures. So no
// background here is an image, with words over it: then both turn together and stay readable.

export const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** The hero pictures' own black, so no edge shows where they end. */
export const PAGE = "#0b0a08";
export const INK = "#ffffff";
export const BODY = "#b8b6b4";
export const MUTED = "#8b8886";
export const LINE = "#262423";
/** The hero's capsules, and their lit edge. */
export const RAISED = "#1f1d1c";
export const EDGE = "#353231";

export const ADDRESS = "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands";

export const escape = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export const shorten = (text, max) => {
  const chars = [...String(text ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("");
};

export const spacer = (height) => `
            <tr><td style="height:${height}px;line-height:${height}px;font-size:0;">&nbsp;</td></tr>`;

export const picture = (src, alt, href) => {
  const img = `<img src="${escape(src)}" width="600" alt="${escape(alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:24px;" />`;
  return `
            <tr>
              <td style="padding:0;">${href ? `<a href="${escape(href)}" target="_blank" style="text-decoration:none;">${img}</a>` : img}</td>
            </tr>`;
};

/** A white heading with a grey line under it, when there is one. */
export const heading = (first, second) => `
            <tr>
              <td class="pad headline" style="padding:0 40px;text-align:center;font-size:30px;line-height:37px;font-weight:500;letter-spacing:-0.03em;color:${INK};">
                ${escape(first)}${second ? `<br /><span style="color:${MUTED};">${escape(second)}</span>` : ""}
              </td>
            </tr>`;

export const paragraph = (text) => `
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:17px;line-height:27px;color:${BODY};">${escape(text)}</td>
            </tr>`;

export const button = (href, label) => `
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                  <tr>
                    <td align="center" bgcolor="${INK}" style="border-radius:999px;background-color:${INK};">
                      <a href="${escape(href)}" target="_blank" style="display:inline-block;padding:15px 28px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:500;letter-spacing:-0.01em;color:${PAGE};text-decoration:none;border-radius:999px;">${escape(label)}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>`;

export const capsule = (label) => `
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:separate;"><tr><td bgcolor="${RAISED}" style="border:1px solid ${EDGE};border-radius:999px;background-color:${RAISED};padding:5px 13px;font-size:13px;line-height:18px;font-weight:500;color:${INK};">${escape(label)}</td></tr></table>
              </td>
            </tr>`;

/** Rows with a line between them; each cell's words and style come from `cells`, as [attributes, style, html]. */
export const rows = (items, cells) => `
            <tr>
              <td class="pad" style="padding:0 64px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items
                  .map((item, index) => {
                    const edge = `padding-top:${index ? 14 : 0}px;padding-bottom:14px;${index < items.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}`;
                    return `
                  <tr>${cells(item, index)
                    .map(([attributes, style, html]) => `<td valign="middle"${attributes} style="${edge}${style}">${html}</td>`)
                    .join("")}</tr>`;
                  })
                  .join("")}
                </table>
              </td>
            </tr>`;

/** `line` is HTML. */
export const signOff = (images, name, line) => `
            <tr>
              <td align="center" style="padding:0;">
                <img src="${escape(images)}/mark-tile.png" width="44" height="44" alt="plan.video" style="display:block;width:44px;height:44px;margin:0 auto;border:0;" />
              </td>
            </tr>
            <tr>
              <td style="padding:16px 40px 0 40px;text-align:center;font-size:15px;line-height:22px;font-weight:500;color:${INK};">${escape(name)}<br /><span style="color:${MUTED};font-weight:400;">${line}</span></td>
            </tr>`;

/** The whole email around its rows. `links` are the footer's, as [label, address]. */
export const email = ({ subject, preview, links, footer, body }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <meta name="supported-color-schemes" content="dark" />
    <title>${escape(subject)}</title>
    <style>
      :root { color-scheme: dark; supported-color-schemes: dark; }
      @media (max-width: 620px) {
        .pad { padding-left: 20px !important; padding-right: 20px !important; }
        .headline { font-size: 26px !important; line-height: 33px !important; }
        .thumb-cell { width: 108px !important; }
        .thumb { width: 96px !important; height: 54px !important; }
      }
    </style>
  </head>
  <body class="body" bgcolor="${PAGE}" style="margin:0;padding:0;background-color:${PAGE};-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background-color:${PAGE};">
      <tr>
        <td align="center" style="padding:12px 12px 48px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:${FONT};">${body}
            <tr>
              <td style="padding:48px 40px 0 40px;"><div style="height:1px;line-height:1px;font-size:0;background-color:${LINE};">&nbsp;</div></td>
            </tr>
            <tr>
              <td class="pad" style="padding:24px 40px 0 40px;text-align:center;font-size:12px;line-height:19px;color:${MUTED};">
                ${links.map(([label, href]) => `<a href="${escape(href)}" target="_blank" style="color:${BODY};text-decoration:none;">${escape(label)}</a>`).join("&nbsp;&nbsp;·&nbsp;&nbsp;")}<br /><br />
                ${escape(footer)}<br />
                ${escape(ADDRESS)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
