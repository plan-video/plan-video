// Once, to someone on Free who used their free scan on a Twitch stream: that channel just finished another
// one, and the free trial clips it. Laid out like the clips-ready email, signed by the founder. We never know whose
// channel it is (people clip other streamers too), so the words don't say.

import { ADDRESS, BODY, EDGE, INK, MUTED, RAISED, button as buttonRow, capsule, email, escape, heading, lit, paragraph, picture as pictureRow, rows, shorten, signOff, spacer } from "./email-look.mjs";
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
const PICTURES = 3;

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
    ADDRESS,
  ].join("\n");

  const card = `
            <tr>
              <td class="pad" style="padding:0 64px;">
                <a href="${escape(link)}" target="_blank" style="display:block;text-decoration:none;">
                  <table class="gmail-edge" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${EDGE};border-radius:16px;border-collapse:separate;"><tr><td style="padding:1px;">
                  <table class="gmail-raised" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${RAISED};border-radius:15px;border-collapse:separate;">
                    <tr>
                      <td class="thumb-cell" width="148" valign="middle" style="padding:12px 0 12px 12px;"><img class="thumb" src="${escape(thumbnail)}" width="136" height="77" alt="${escape(`${who}'s stream`)}" style="display:block;width:136px;height:77px;border:0;border-radius:10px;background-color:#18181b;object-fit:cover;" /></td>
                      <td valign="middle" style="padding:12px 16px 12px 14px;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${avatar ? `
                          <td valign="middle" style="padding:0 8px 0 0;"><img src="${escape(avatar)}" width="20" height="20" alt="" style="display:block;width:20px;height:20px;border:0;border-radius:999px;" /></td>` : ""}
                          <td valign="middle" style="font-size:14px;line-height:20px;font-weight:600;color:${INK};">${lit(escape(who))}</td>
                        </tr></table>
                        <div style="padding-top:4px;font-size:14px;line-height:20px;color:${BODY};">${lit(escape(shorten(stream.title, 60) || "Past broadcast"))}</div>
                        <div style="padding-top:2px;font-size:13px;line-height:18px;color:${MUTED};white-space:nowrap;">${lit(escape(length))}</div>
                      </td>
                    </tr>
                  </table></td></tr></table>
                </a>
              </td>
            </tr>`;
  const perk = (line) => [
    [' width="36"', "", `<img src="${escape(images)}/check.png" width="36" height="36" alt="✓" style="display:block;width:36px;height:36px;border:0;" />`],
    ["", `padding-left:14px;font-size:17px;line-height:24px;font-weight:500;letter-spacing:-0.01em;color:${INK};`, lit(escape(line))],
  ];
  const html = email({
    subject,
    preview,
    links: [["Clip Studio guide", `${site}/docs/clip-studio`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer,
    body: `${pictureRow(`${images}/hero.jpg`, "A new stream to turn into clips.", link)}${spacer(24)}${heading(headline, thumbnail ? "" : subline)}${thumbnail ? `${spacer(28)}${card}${spacer(28)}` : spacer(18)}${paragraph(intro)}${spacer(30)}${buttonRow(link, button)}${spacer(56)}${capsule("Free for 7 days")}${spacer(20)}${rows(PERKS, perk)}${spacer(40)}
            <tr>
              <td class="pad" style="padding:0 64px;text-align:center;font-size:15px;line-height:24px;color:${BODY};">${lit(escape(reply))}</td>
            </tr>${spacer(32)}${signOff(images, "Happy clipping", "Cihan, who makes plan.video")}`,
  });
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
