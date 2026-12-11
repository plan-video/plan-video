// Once, to someone on Free who used their free scan on a Twitch stream: that channel just finished another
// one, and the free trial clips it. Plain text from the founder, like the trial emails. We never know whose
// channel it is (people clip other streamers too), so the words don't say.

import { createOnceEmails } from "./once-emails.mjs";
import { firstName, notesOff } from "./trial-thanks.mjs";

/** Scans older than this get no email. */
export const SCANNED_WITHIN_MS = 30 * 24 * 60 * 60_000;
/** Each person's channel is looked at no more often than this. */
export const CHECK_EVERY_MS = 60 * 60_000;
/** A stream that ended longer ago than this isn't "just finished". */
export const ENDED_WITHIN_MS = 12 * 60 * 60_000;
const PER_PASS = 20;

const GQL = "https://gql.twitch.tv/gql";
// twitch.tv's own web client id, the one its player sends without a login, as services/clips reads streams.
const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const TIMEOUT_MS = 10_000;

/** The scanned broadcast's channel and its latest past broadcasts, or null when Twitch no longer has it. */
export async function twitchChannelOf(stream, fetchImpl = fetch) {
  const query = `{ video(id: ${JSON.stringify(String(stream))}) { createdAt owner { login displayName videos(first: 3, type: ARCHIVE, sort: TIME) { edges { node { id title createdAt lengthSeconds status } } } } } }`;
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
    videos: (video.owner.videos?.edges ?? []).map((edge) => edge?.node).filter((node) => node?.id),
  };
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

export function composeNextStream({ name, channel, stream }, { publicUrl = "https://plan.video" } = {}) {
  const site = publicUrl.replace(/\/+$/, "");
  const link = `${site}/dashboard?dashboard=clips&link=${encodeURIComponent(`https://www.twitch.tv/videos/${stream.id}`)}`;
  const title = String(stream.title ?? "").replace(/\s+/g, " ").trim();
  const text = [
    `Hi ${firstName(name) || "there"},`,
    "",
    `${channel} just finished streaming${title ? `: "${title}"` : ""}. Want the best moments from it?`,
    "",
    "Your free stream is used, but Creator is free for 7 days: 5 more streams to clip, and no watermark. Nothing to pay today, and if you cancel before the 7 days end you pay nothing.",
    "",
    link,
    "",
    "If something got in the way last time, just reply to this email. It comes straight to me.",
    "",
    "Cihan",
    "",
    notesOff(publicUrl),
  ].join("\n");
  return { subject: `${channel} just finished a stream`, text };
}

export function createNextStreams({ db, mailer, unsubscribe, publicUrl, fetchImpl = fetch, now = () => Date.now(), log = console }) {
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
        let fresh = null;
        let channel = null;
        try {
          channel = await twitchChannelOf(person.stream, fetchImpl);
          fresh = channel && freshStream(channel, person, at);
        } catch {
          failed++;
        }
        if (fresh) ready.push({ ...person, channel: channel.name, next: fresh });
        else await checked(person, at);
      }
      if (failed) log.error(`[publisher] Twitch didn't answer for ${failed} next-stream check(s); they're tried again in an hour`);
      return ready;
    },
    compose: (person) => composeNextStream({ name: person.name, channel: person.channel, stream: person.next }, { publicUrl }),
    headers: (person) => unsubscribe?.headers(person.user_id, "notes"),
    now,
    log,
  });
}
