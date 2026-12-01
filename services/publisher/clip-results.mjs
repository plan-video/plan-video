// A week after a clip Clip Studio found goes out, its post's numbers are kept with the clip (clip_feedback),
// so the finder can learn which clips do well. Read-only towards the networks, and apart from sending.
// Numbers come from YouTube, TikTok, Instagram, Facebook and Threads; LinkedIn, X, Bluesky and Pinterest
// give none for these posts, so a clip posted only there is closed with no numbers.

import { analyticsFor as metaAnalyticsFor } from "./meta-analytics.mjs";
import { tiktok } from "../tiktok/handler.mjs";

const DAY_MS = 24 * 60 * 60_000;
/** Long enough for most of a short video's views. */
export const SETTLE_MS = 7 * DAY_MS;
/** A clip that was scheduled but never went out stops being looked for. */
const GIVE_UP_MS = 60 * DAY_MS;
const PAGE = 500;
const MEASURED = new Set(["youtube", "tiktok", "instagram", "facebook", "threads"]);
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

const iso = (ms) => new Date(ms).toISOString();
const count = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
};

async function youtubeNumbers(session, delivery) {
  if (!VIDEO_ID.test(delivery.publish_id ?? "")) return null;
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "statistics");
  url.searchParams.set("id", delivery.publish_id);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${session.accessToken}` }, signal: AbortSignal.timeout(15_000) });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  const stats = payload?.items?.[0]?.statistics;
  // Deleted since: nothing to count.
  return stats ? { views: count(stats.viewCount), likes: count(stats.likeCount), comments: count(stats.commentCount) } : null;
}

async function tiktokNumbers(session, delivery) {
  if (!delivery.publish_id) return null;
  const status = await tiktok(session.accessToken, "POST", "/v2/post/publish/status/fetch/", { publish_id: delivery.publish_id });
  if ("error" in status) throw new Error(`TikTok: ${status.error}`);
  // TikTok's own spelling. Only a public post has an id that can be asked about.
  const id = status.data?.publicaly_available_post_id?.[0];
  if (!id) return null;
  const found = await tiktok(session.accessToken, "POST", "/v2/video/query/?fields=id,view_count,like_count,comment_count", { filters: { video_ids: [String(id)] } });
  if ("error" in found) throw new Error(`TikTok: ${found.error}`);
  const video = found.data?.videos?.[0];
  return video ? { views: count(video.view_count), likes: count(video.like_count), comments: count(video.comment_count) } : null;
}

async function metaNumbers(network, session, delivery) {
  const listed = await metaAnalyticsFor(network, session);
  if (listed.error) throw new Error(listed.error);
  const post = listed.videos.find((item) => (delivery.publish_id && item.id === String(delivery.publish_id)) || (delivery.url && item.url === delivery.url));
  return post ? { views: post.views, likes: post.likes, comments: post.comments } : null;
}

export function numbersFor(platform, session, delivery) {
  if (platform === "youtube") return youtubeNumbers(session, delivery);
  if (platform === "tiktok") return tiktokNumbers(session, delivery);
  return metaNumbers(platform, session, delivery);
}

export function createClipResults({ db, vault, numbers = numbersFor, now = () => Date.now(), log = console }) {
  let running = false;

  async function measureUser(userId, rows, counts) {
    const keys = new Set(rows.map((row) => row.project_key));
    const posts = await db.select("posts", { owner_id: userId, status: "posted" }, "id,project:data->>projectId", `&data->>projectId=not.is.null&updated_at=gte.${iso(now() - GIVE_UP_MS - SETTLE_MS)}`);
    const postsOf = new Map();
    for (const post of posts) if (keys.has(post.project)) postsOf.set(post.project, [...(postsOf.get(post.project) ?? []), post.id]);
    const ids = [...new Set([...postsOf.values()].flat())];
    const deliveries = ids.length ? await db.select("post_deliveries", { user_id: userId, state: "sent", post_id: ids }, "id,post_id,platform,connection_id,publish_id,url,due_at") : [];
    const logins = new Map();
    const loginFor = (connectionId) => {
      if (!logins.has(connectionId)) logins.set(connectionId, vault.fresh(userId, connectionId).catch(() => null));
      return logins.get(connectionId);
    };

    for (const row of rows) {
      const own = new Set(postsOf.get(row.project_key) ?? []);
      const sent = deliveries.filter((delivery) => own.has(delivery.post_id));
      if (!sent.length) {
        if (Date.parse(row.updated_at) < now() - GIVE_UP_MS) await close(userId, row.id, null, counts);
        continue;
      }
      if (sent.some((delivery) => Date.parse(delivery.due_at) > now() - SETTLE_MS)) continue;
      const measurable = sent.filter((delivery) => MEASURED.has(delivery.platform));
      let total = null;
      let failed = false;
      for (const delivery of measurable) {
        const login = await loginFor(delivery.connection_id);
        if (!login?.session) continue;
        try {
          const found = await numbers(delivery.platform, login.session, delivery);
          if (found) total = { views: (total?.views ?? 0) + found.views, likes: (total?.likes ?? 0) + found.likes, comments: (total?.comments ?? 0) + found.comments };
        } catch (error) {
          failed = true;
          log.error(`[clip results] ${delivery.platform}: ${error instanceof Error ? error.message : error}`);
        }
      }
      // A network that failed to answer is asked again tomorrow, unless it's been failing for weeks.
      if (failed && Date.parse(row.updated_at) > now() - GIVE_UP_MS) continue;
      await close(userId, row.id, total, counts);
    }
  }

  async function close(userId, id, total, counts) {
    await db.update("clip_feedback", { user_id: userId, id }, { views: total?.views ?? null, likes: total?.likes ?? null, comments: total?.comments ?? null, measured_at: iso(now()) });
    counts[total ? "measured" : "closed"]++;
  }

  return {
    async run() {
      if (running) return null;
      running = true;
      const counts = { measured: 0, closed: 0, failed: 0 };
      try {
        const rows = (await db.select("clip_feedback", { scheduled: true }, "user_id,id,project_key,updated_at,measured_at", `&measured_at=is.null&project_key=not.is.null&order=updated_at.asc&limit=${PAGE}`)).filter(
          (row) => !row.measured_at && row.project_key,
        );
        const byUser = new Map();
        for (const row of rows) byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]);
        for (const [userId, own] of byUser) {
          await measureUser(userId, own, counts).catch((error) => {
            counts.failed++;
            log.error(`[clip results] ${error instanceof Error ? error.message : error}`);
          });
        }
        if (counts.measured || counts.closed || counts.failed) log.log(`[clip results] ${counts.measured} measured, ${counts.closed} closed without numbers, ${counts.failed} people failed`);
        return counts;
      } finally {
        running = false;
      }
    },
  };
}
