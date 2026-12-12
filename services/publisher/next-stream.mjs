// Once, to someone on Free who used their free scan on a Twitch stream: that channel just finished another
// one, and the free trial clips it. Laid out like the clips-ready email, signed by the founder. We never know whose
// channel it is (people clip other streamers too), so the words don't say.

import { BLUE, BODY, escape, FONT, INK, LINE, MUTED, shorten, spacer } from "./clips-ready.mjs";
import { createOnceEmails } from "./once-emails.mjs";
import { isThrowaway } from "./throwaway.mjs";
import { firstName, notesOff } from "./trial-thanks.mjs";

/** Scans older than this get no email. */
export const SCANNED_WITHIN_MS = 30 * 24 * 60 * 60_000;
/** Each person's channel is looked at no more often than this. */
export const CHECK_EVERY_MS = 10 * 60_000;
/** A stream that ended longer ago than this isn't "just finished". */
export const ENDED_WITHIN_MS = 3 * 60 * 60_000;
/** Twitch makes a past broadcast's thumbnail a while after it ends: wait this long for it, then send without one. */
export const THUMBNAIL_WAIT_MS = 60 * 60_000;
const PER_PASS = 20;

const GQL = "https://gql.twitch.tv/gql";
// twitch.tv's own web client id, the one its player sends without a login, as services/clips reads streams.
const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const TIMEOUT_MS = 10_000;

/** The scanned broadcast's channel and its latest past broadcasts, or null when Twitch no longer has it. */
export async function twitchChannelOf(stream, fetchImpl = fetch) {
  const query = `{ video(id: ${JSON.stringify(String(stream))}) { createdAt owner { login displayName profileImageURL(width: 70) videos(first: 3, type: ARCHIVE, sort: TIME) { edges { node { id title createdAt lengthSeconds status previewThumbnailURL(width: 1280, height: 720) } } } } } }`;
  const res = await fetchImpl(GQL, {
    method: "POST",
    headers: { "Client-ID": WEB_CLIENT_ID, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Twitch answered ${res.status}`);
  const video = (await res.json())?.data?.video;
  if (!video?.owner?.login) return null;
  return {
    scannedAt: video.createdAt,
    login: video.owner.login,
    name: video.owner.displayName || video.owner.login,
    avatar: picture(video.owner.profileImageURL),
    videos: (video.owner.videos?.edges ?? []).map((edge) => edge?.node).filter((node) => node?.id),
  };
}

/** A Twitch picture's address, or null for none or the placeholder it shows while a broadcast is still processing. */
export function picture(url) {
  return typeof url === "string" && url.startsWith("https://") && !/\/_404\/|404_processing/.test(url) ? url : null;
}

/** Twitch's first frame is often a "starting soon" or break screen: use its second when it has one. */
export async function laterFrame(url, fetchImpl = fetch) {
  const later = url.replace(/\/thumb0-(\d+x\d+\.jpg)$/, "/thumb1-$1");
  if (later === url) return url;
  try {
    const res = await fetchImpl(later, { method: "HEAD", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? later : url;
  } catch {
    return url;
  }
}

/** The newest broadcast that started after the scanned one and the scan, and ended within the last ENDED_WITHIN_MS. */
export function freshStream(channel, { stream, scanned_at }, at) {
  const after = Math.max(Date.parse(channel.scannedAt) || 0, Date.parse(scanned_at) || 0);
  return (
    channel.videos
      .filter((video) => String(video.id) !== String(stream) && video.status !== "RECORDING")
      .map((video) => ({ ...video, start: Date.parse(video.createdAt), end: Date.parse(video.createdAt) + (Number(video.lengthSeconds) || 0) * 1000 }))
      .filter((video) => video.start > after && video.end <= at && at - video.end <= ENDED_WITHIN_MS)
      .sort((a, b) => b.start - a.start)[0] ?? null
  );
}

/**
 * The pictures' folder in /email/next-stream (apps/web/public). A changed picture goes in a new folder: Gmail keeps
 * its own copy of each address, and emails already sent still load the old ones.
 */
const PICTURES = 2;

const PERKS = ["5 more streams to clip", "Post as many clips as you like", "Cancel before day 7 and pay nothing"];

const clock = (seconds) => {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)];
  const two = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

export function composeNextStream({ name, channel, avatar, stream }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const images = `${site}/email/next-stream/${PICTURES}`;
  const link = `${site}/dashboard?dashboard=clips&link=${encodeURIComponent(`https://www.twitch.tv/videos/${stream.id}`)}&utm_source=email&utm_campaign=next-stream`;
  const settings = `${site}/dashboard?dashboard=emails`;
  const who = shorten(channel, 40) || "A channel you clipped";
  const title = shorten(stream.title, 60);
  const hi = `Hi ${firstName(name) || "there"},`;
  const subject = `${who} just finished a stream`;
  const headline = `${who} just finished a stream.`;
  const subline = shorten(stream.title, 48) || "Ready to clip.";
  const thumbnail = picture(stream.previewThumbnailURL);
  const length = Number(stream.lengthSeconds) > 0 ? `Stream ended · ${clock(Number(stream.lengthSeconds))}` : "Stream ended";
  const preview = "Its best moments, ready to clip. Creator is free for 7 days.";
  const intro = "Your free stream is used, but Creator is free for 7 days, so you can turn this one into clips too.";
  const button = "Clip this stream";
  const reply = "If something got in the way last time, just reply to this email. It comes straight to me.";
  const footer = `You got this email because you found clips in a stream from ${who} on plan.video.`;
  const address = "plan.video · Salland 1, 1948 RE Beverwijk, the Netherlands";

  const text = [
    hi,
    "",
    `${who} just finished streaming${title ? `: "${title}"` : ""}. Want the best moments from it?`,
    "",
    intro,
    "",
    ...PERKS.map((perk) => `- ${perk}`),
    "",
    `${button}: ${link}`,
    "",
    reply,
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
    address,
  ].join("\n");

  const perk = (line, index) => `
                  <tr>
                    <td width="44" valign="middle" style="padding:${index ? 14 : 0}px 0 14px 0;${index < PERKS.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}"><img src="${images}/check.png" width="36" height="36" alt="✓" style="display:block;width:36px;height:36px;border:0;" /></td>
                    <td valign="middle" style="padding:${index ? 14 : 0}px 0 14px 12px;${index < PERKS.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}font-size:17px;line-height:24px;font-weight:600;letter-spacing:-0.01em;color:${INK};">${escape(line)}</td>
                  </tr>`;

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
        .thumb-cell { width: 108px !important; }
        .thumb { width: 96px !important; height: 54px !important; }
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
              <td style="padding:0;"><a href="${escape(link)}" target="_blank" style="text-decoration:none;"><img src="${images}/hero.jpg" width="600" alt="A new stream to clip. Its best moments, cut for phones." style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:24px;" /></a></td>
            </tr>${spacer(44)}
            <tr>
              <td class="pad headline" style="padding:0 40px;text-align:center;font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.03em;color:${INK};">
                ${escape(headline)}${thumbnail ? "" : `<br /><span style="color:${MUTED};">${escape(subline)}</span>`}
              </td>
            </tr>${thumbnail ? `${spacer(28)}
            <tr>
              <td class="pad" style="padding:0 64px;">
                <a href="${escape(link)}" target="_blank" style="display:block;text-decoration:none;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:16px;border-collapse:separate;">
                    <tr>
                      <td class="thumb-cell" width="148" valign="middle" style="padding:12px 0 12px 12px;"><img class="thumb" src="${escape(thumbnail)}" width="136" height="77" alt="${escape(`${who}'s stream`)}" style="display:block;width:136px;height:77px;border:0;border-radius:10px;background-color:#18181b;object-fit:cover;" /></td>
                      <td valign="middle" style="padding:12px 16px 12px 14px;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${avatar ? `
                          <td valign="middle" style="padding:0 8px 0 0;"><img src="${escape(avatar)}" width="20" height="20" alt="" style="display:block;width:20px;height:20px;border:0;border-radius:999px;" /></td>` : ""}
                          <td valign="middle" style="font-size:14px;line-height:20px;font-weight:600;color:${INK};">${escape(who)}</td>
                        </tr></table>
                        <div style="padding-top:4px;font-size:14px;line-height:20px;color:${BODY};">${escape(shorten(stream.title, 60) || "Past broadcast")}</div>
                        <div style="padding-top:2px;font-size:13px;line-height:18px;color:${MUTED};white-space:nowrap;">${escape(length)}</div>
                      </td>
                    </tr>
                  </table>
                </a>
              </td>
            </tr>${spacer(28)}` : spacer(20)}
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
            </tr>${spacer(56)}
            <tr>
              <td align="center" style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td bgcolor="#ffd88a" style="border-radius:999px;background-color:#ffd88a;padding:5px 12px;font-size:13px;line-height:18px;font-weight:500;color:${INK};">Free for 7 days</td></tr></table>
              </td>
            </tr>${spacer(20)}
            <tr>
              <td class="pad" style="padding:0 64px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${PERKS.map(perk).join("")}
                </table>
              </td>
            </tr>${spacer(48)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:15px;line-height:24px;color:${BODY};">${escape(reply)}</td>
            </tr>${spacer(32)}
            <tr>
              <td align="center" style="padding:0;">
                <img src="${images}/mark-tile.png" width="44" height="44" alt="plan.video" style="display:block;width:44px;height:44px;margin:0 auto;border:0;border-radius:12px;" />
              </td>
            </tr>
            <tr>
              <td style="padding:16px 40px 0 40px;text-align:center;font-size:15px;line-height:22px;font-weight:500;color:${INK};">Happy clipping<br /><span style="color:${MUTED};font-weight:400;">Cihan, who makes plan.video</span></td>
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
  return { subject, html, text };
}

export function createNextStreams({ db, mailer, unsubscribe, publicUrl, fetchImpl = fetch, throwaway = isThrowaway, now = () => Date.now(), log = console }) {
  const iso = (time) => new Date(time).toISOString();
  const checked = (person, at) => db.upsert("next_stream_emails", { user_id: person.user_id, checked_at: iso(at) }, "user_id");

  return createOnceEmails({
    db,
    mailer,
    name: "next-stream",
    table: "next_stream_emails",
    async due({ now: at, max_attempts }) {
      const people = await db.rpc("publisher_next_streams_due", { since: iso(at - SCANNED_WITHIN_MS), checked_before: iso(at - CHECK_EVERY_MS), max_attempts, size: PER_PASS });
      const ready = [];
      let failed = 0;
      for (const person of people ?? []) {
        if (throwaway(person.email)) {
          await checked(person, at);
          continue;
        }
        let fresh = null;
        let channel = null;
        try {
          channel = await twitchChannelOf(person.stream, fetchImpl);
          fresh = channel && freshStream(channel, person, at);
        } catch {
          failed++;
        }
        if (fresh && !picture(fresh.previewThumbnailURL) && at - fresh.end < THUMBNAIL_WAIT_MS) fresh = null;
        if (fresh && picture(fresh.previewThumbnailURL)) fresh = { ...fresh, previewThumbnailURL: await laterFrame(fresh.previewThumbnailURL, fetchImpl) };
        if (fresh) ready.push({ ...person, channel: channel.name, avatar: channel.avatar, next: fresh });
        else await checked(person, at);
      }
      if (failed) log.error(`[publisher] Twitch didn't answer for ${failed} next-stream check(s); they're tried again in 10 minutes`);
      return ready;
    },
    compose: (person) => composeNextStream({ name: person.name, channel: person.channel, avatar: person.avatar, stream: person.next }, { publicUrl }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
