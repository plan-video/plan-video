// The admin page's numbers: the database's counts (admin_usage_report, admin_conversion_report, admin_scan_report), the calls counted since the last
// flush, the limits networks reported, the sending's health, and the caps and prices the page measures
// against. Only people in public.admins get it; anyone else is told the route doesn't exist.

import { findProblems } from "./admin-alerts.mjs";
import { readMachine } from "./machine.mjs";
import { X_LINK_POSTS_BY_LEVEL, X_POSTS_BY_LEVEL, X_POSTS_PER_DAY, YOUTUBE_UPLOADS_BY_LEVEL, refusedByPlan } from "./plans.mjs";

/** What each X post costs plan.video, in US dollars (developer console pricing, pay per use). */
export const X_POST_USD = 0.015;
export const X_LINK_POST_USD = 0.2;
/** ElevenLabs Scribe batch, per hour of audio Auto-Captions sends. */
export const CAPTION_HOUR_USD = 0.2;
/** Google's default daily quota for a project's YouTube Data API: units for most calls, and a bucket of its own for starting uploads. */
export const YOUTUBE_DAILY_UNITS = 10_000;
export const YOUTUBE_DAILY_UPLOADS = 100;

/** "Hetzner=7.5,Supabase=25" from ADMIN_MONTHLY_COSTS: fixed monthly costs in US dollars, for the page's cost table. */
export function monthlyCosts(text) {
  return String(text ?? "")
    .split(",")
    .map((part) => part.split("="))
    .map(([name, amount]) => ({ name: String(name ?? "").trim().slice(0, 60), usd: Number(amount) }))
    .filter((cost) => cost.name && Number.isFinite(cost.usd) && cost.usd >= 0);
}

/** Today's counts in memory, added to the rows the database has. */
export function withPending(rows, pending) {
  const merged = new Map(rows.map((row) => [`${row.day}|${row.network}|${row.kind}`, { ...row }]));
  for (const row of pending) {
    const key = `${row.day}|${row.network}|${row.kind}`;
    const before = merged.get(key);
    if (!before) merged.set(key, { ...row });
    else for (const name of ["calls", "failed", "limited", "units"]) before[name] = Number(before[name] ?? 0) + row[name];
  }
  return [...merged.values()].sort((a, b) => String(a.day).localeCompare(String(b.day)));
}

/** The size limits networks/*.mjs check before sending. Not Bluesky's own "That file is too large", for a picture we should have shrunk. */
const tooLargeFor = (error) => typeof error === "string" && /^(That video|That picture|A picture) is too large for |takes videos up to /.test(error);

export function createAdmin({ db, usage, networks, health, passes, publishing, youtubeDailyUnits, youtubeDailyUploads, xCaps, youtubeShares, costs = [], machine = readMachine, hetzner = null, now = () => Date.now() }) {
  const allowed = async (userId) => !!(await db.selectOne("admins", { user_id: userId }, "user_id").catch(() => null));

  // The same rows as the report's failed_day, so plan limits or a person's too-large file can be told apart from a network failing.
  const failures = () => db.select("post_deliveries", { state: "failed" }, "platform,error", `&attempts=gt.0&updated_at=gt.${new Date(now() - 24 * 60 * 60_000).toISOString()}`);
  const withRefused = (deliveries, failed) => {
    const refused = new Map();
    for (const row of failed) if (refusedByPlan(row.error) || tooLargeFor(row.error)) refused.set(row.platform, (refused.get(row.platform) ?? 0) + 1);
    return deliveries.map((row) => ({ ...row, refused_day: refused.get(row.platform) ?? 0 }));
  };

  async function report() {
    // Meta's own count can be slow or refused, and the conversion and scan reports need their migrations; the page goes on without them.
    const [counted, failed, conversion, scans, live, box, cloud] = await Promise.all([
      db.rpc("admin_usage_report"),
      failures().catch(() => null),
      db.rpc("admin_conversion_report").catch(() => null),
      db.rpc("admin_scan_report").catch(() => null),
      publishing ? publishing.read().catch(() => null) : null,
      machine().catch(() => null),
      hetzner ? hetzner.read() : null,
    ]);
    return {
      ...(counted ?? {}),
      ...(counted?.deliveries && failed ? { deliveries: withRefused(counted.deliveries, failed) } : {}),
      conversion,
      scans,
      publishing: live,
      at: new Date(now()).toISOString(),
      api_usage: withPending(counted?.api_usage ?? [], usage.pending()),
      limits: usage.limits().map((limit) => ({ ...limit, seenAt: new Date(limit.seenAt).toISOString(), resetAt: limit.resetAt ? new Date(limit.resetAt).toISOString() : null })),
      networks: Object.keys(networks).sort(),
      health: { problems: health.report(), lastPass: passes.last() },
      caps: {
        youtubeDailyUnits: youtubeDailyUnits || YOUTUBE_DAILY_UNITS,
        youtubeDailyUploads: youtubeDailyUploads || YOUTUBE_DAILY_UPLOADS,
        youtubeUploadsByLevel: youtubeShares ?? YOUTUBE_UPLOADS_BY_LEVEL,
        xPostsByLevel: xCaps?.posts ?? X_POSTS_BY_LEVEL,
        xLinksByLevel: xCaps?.links ?? X_LINK_POSTS_BY_LEVEL,
        xPostsPerDay: X_POSTS_PER_DAY,
      },
      prices: { xPost: X_POST_USD, xLinkPost: X_LINK_POST_USD, captionHour: CAPTION_HOUR_USD },
      costs,
      server: { machine: box, hetzner: cloud },
    };
  }

  /** The page's red lines for admin-alerts.mjs, without Meta's and Hetzner's calls. Unlike the page, it fails rather than guess at refusals. */
  async function problems() {
    const [counted, failed, conversion] = await Promise.all([db.rpc("admin_usage_report"), failures(), db.rpc("admin_conversion_report").catch(() => null)]);
    return findProblems({ deliveries: withRefused(counted?.deliveries ?? [], failed), conversion, health: health.report() });
  }

  return { allowed, report, problems };
}
