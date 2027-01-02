// The email someone gets once a stream's videos from VOD Studio are up on their YouTube channel, Auto-published or
// sent by hand: one per stream, for the videos that go up together (publisher_vod_posted_due).

import { createHash } from "node:crypto";

import { ADDRESS, INK, MUTED, button as buttonRow, capsule, email, escape, heading, lit, paragraph, picture, rows, shorten, signOff, spacer } from "./email-look.mjs";
import { createOnceEmails } from "./once-emails.mjs";

/** Up for longer than this, a video isn't emailed: the news is old. */
export const WITHIN_MS = 24 * 60 * 60_000;
/** The most videos the email lists one by one; the rest are counted. */
const LISTED = 8;

/** The pictures' folder in /email/vod-posted (apps/web/public). A changed picture goes in a new folder, as in vod-review.mjs. */
const PICTURES = 1;

const SEEN_BY = {
  public: "Public",
  unlisted: "Unlisted, only people with the link can see it",
  private: "Private, only you can see it",
};
/** What YouTube did differently (networks/youtube.mjs `check`). */
const NOTES = {
  private: "YouTube kept it private. Change that in YouTube Studio.",
  thumbnail: "YouTube didn't take the thumbnail. Add it in YouTube Studio.",
};

function lengthOf(seconds) {
  const minutes = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  const hours = Math.floor(minutes / 60);
  return [hours ? `${hours} h` : "", minutes % 60 ? `${minutes % 60} min` : ""].filter(Boolean).join(" ");
}

export function composeVodPosted({ channel_id, vod, channel, title, account, videos }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const all = (Array.isArray(videos) ? videos : []).map((video) => ({
    title: shorten(video.title, 100) || "Your video",
    about: [lengthOf(video.seconds), video.note === "private" ? "" : (SEEN_BY[video.privacy] ?? "")].filter(Boolean).join(" · "),
    note: NOTES[video.note] ?? "",
    url: video.url,
  }));
  const one = all.length === 1;
  const who = shorten(channel, 40);
  const stream = shorten(title, 60);
  const where = account ? `@${shorten(account, 60)}` : "your YouTube channel";
  const from = stream ? `“${stream}”` : who ? `${who}'s stream` : "your stream";
  const subject = one ? `“${shorten(all[0].title, 70)}” is on YouTube` : `${all.length} videos from ${from} are on YouTube`;
  const headline = one ? "Your video is on YouTube." : `${all.length} videos are on YouTube.`;
  const subline = shorten(one ? all[0].title : title, 48) || (who ? `From ${who}'s stream.` : "");
  const intro = `VOD Studio put ${one ? "this video" : "these videos"}${who ? ` from ${who}'s stream` : ""} on ${where}.`;
  const studio = `${site}/dashboard?dashboard=vods&channel=${encodeURIComponent(channel_id)}&stream=${encodeURIComponent(vod)}`;
  const link = one ? all[0].url : studio;
  const button = one ? "Watch on YouTube" : "Open VOD Studio";
  const footer = `You got this email because VOD Studio put ${one ? "a video" : "videos"} on your YouTube channel.`;
  const settings = `${site}/dashboard?dashboard=emails`;
  const listed = all.slice(0, LISTED);
  const more = all.length - listed.length;
  const rest = more > 0 ? `And ${more} more ${more === 1 ? "video" : "videos"}.` : "";

  const text = [
    intro,
    "",
    ...listed.flatMap((video) => [video.title, video.about, ...(video.note ? [video.note] : []), video.url, ""]),
    ...(rest ? [rest, ""] : []),
    ...(one ? [] : [`${button}: ${link}`, ""]),
    footer,
    `Unsubscribe or choose which emails you get: ${settings}`,
    ADDRESS,
  ].join("\n");

  const row = (video) => [
    [
      "",
      "",
      lit(
        `<a href="${escape(video.url)}" target="_blank" style="font-size:17px;line-height:24px;font-weight:500;letter-spacing:-0.01em;color:${INK};text-decoration:none;">${escape(video.title)}</a>` +
          [video.about, video.note].filter(Boolean).map((line) => `<br /><span style="font-size:14px;line-height:20px;color:${MUTED};">${escape(line)}</span>`).join(""),
      ),
    ],
  ];
  // One video's title is the headline's already, so only what's left to say about it goes under it.
  const list = one
    ? `${spacer(22)}${capsule(all[0].about)}${all[0].note ? `${spacer(18)}${paragraph(all[0].note)}` : ""}`
    : `${spacer(36)}${rows(listed, row)}${rest ? `${spacer(4)}${paragraph(rest)}` : ""}`;
  const images = `${site}/email/vod-posted/${PICTURES}`;
  const html = email({
    subject,
    preview: intro,
    links: [["VOD Studio guide", `${site}/docs/vod-studio`], ["Support", `${site}/support`], ["Unsubscribe", settings]],
    footer,
    body: `${picture(`${images}/hero.jpg`, "Your videos are on YouTube.", link)}${spacer(20)}${heading(headline, subline)}${spacer(18)}${paragraph(intro)}${list}${spacer(30)}${buttonRow(link, button)}${spacer(56)}${signOff(images, "Happy posting", "The plan.video team")}`,
  });
  return { subject, html, text };
}

export function createVodPosted({ db, mailer, unsubscribe, publicUrl = "https://plan.video", now = () => Date.now(), log = console }) {
  return createOnceEmails({
    db,
    mailer,
    name: "vod-posted",
    due: ({ now: at, max_attempts, size }) => db.rpc("publisher_vod_posted_due", { since: new Date(at - WITHIN_MS).toISOString(), max_attempts, size }),
    compose: (stream) => composeVodPosted(stream, { publicUrl }),
    // The same videos make the same key, so a retry is never sent twice. Resend takes up to 256 characters.
    key: (stream) => createHash("sha256").update(stream.parts.join()).digest("hex"),
    headers: (stream) => unsubscribe?.headers(stream.user_id, "posted"),
    note: (stream, fields) => db.upsert("vod_posted_emails", stream.parts.map((part_id) => ({ part_id, user_id: stream.user_id, ...fields })), "part_id"),
    now,
    log,
  });
}
