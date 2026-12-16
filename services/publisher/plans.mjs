// Plan limits are checked here too, so someone writing their account straight to the database gets no
// more than the dashboard gives. Numbers follow apps/web/src/lib/plans.ts. YouTube uploads share one daily app quota,
// and X bills plan.video for every post, so Free doesn't post to X and paid owners are capped.

import { PublishError } from "./errors.mjs";

/** Posts the Free plan sends in 30 days, each account a post goes to counted once. Paid plans have no limit. */
export const FREE_POSTS_PER_MONTH = 10;
/** By access level (Free, Creator, Pro, Agency); YOUTUBE_UPLOADS_PER_DAY in publisher.env overrides. */
export const YOUTUBE_UPLOADS_BY_LEVEL = { 1: 3, 2: 50, 3: 100, 4: 200 };
/** By access level; X_POSTS_PER_MONTH and X_LINK_POSTS_PER_MONTH in publisher.env override. Must match apps/web/src/content/docs/x.md. */
export const X_POSTS_BY_LEVEL = { 1: 0, 2: 150, 3: 400, 4: 800 };
export const X_LINK_POSTS_BY_LEVEL = { 1: 0, 2: 10, 3: 25, 4: 40 };
export const X_POSTS_PER_DAY = 50;
/** For a paid plan's free trial (user_data.trial_until), whatever the plan; apps/web/src/lib/plans.ts must match. */
export const X_TRIAL = { posts: 25, links: 5 };
const DAY_MS = 24 * 60 * 60_000;
export const MONTH_MS = 30 * DAY_MS;
/** Billing keeps a past trial_until while Stripe retries the trial's first charge, which it gives up on within two weeks. */
const OWED_MS = 15 * DAY_MS;
/** The most any of the counts above can be: rows are counted by reading them, and PostgREST answers with up to 1000. */
const MOST_COUNTED = 1000;

export const OVER_MONTH = `On the Free plan, plan.video sends ${FREE_POSTS_PER_MONTH} posts a month across your accounts, and this month's are used, so this one wasn't sent. Upgrade for unlimited posts.`;

/** A plan's access level, 1 (Free) to 4 (Agency), from user_data.access_level. */
export const levelOf = (value) => Math.min(4, Math.max(1, Math.trunc(Number(value)) || 1));

/** Numbers by level, from "3,10,20,40"; any number missing or unreadable keeps its default from `defaults`. */
export function byLevel(text, defaults) {
  const parts = String(text ?? "").split(",");
  return Object.fromEntries(
    Object.entries(defaults).map(([level, most], index) => {
      const given = Number.parseInt(parts[index] ?? "", 10);
      return [level, Math.min(MOST_COUNTED, Number.isFinite(given) && given >= 0 ? given : most)];
    }),
  );
}

export const uploadsPerDay = (text) => byLevel(text, YOUTUBE_UPLOADS_BY_LEVEL);

const daysUntilFree = (rows, span, at) => Math.max(1, Math.ceil((Date.parse(rows[0]?.at ?? "") + span - at) / DAY_MS) || 1);

const inDays = (days) => (days === 1 ? "tomorrow" : `in ${days} days`);

/** Whether a failed send's error is a plan limit above turning it down, rather than the network failing. */
export const refusedByPlan = (error) => typeof error === "string" && (error.includes("so this one wasn't sent") || error.startsWith("Posting to X needs a paid plan"));

export function createPlanLimits({ db, now = () => Date.now(), log = console, youtube = YOUTUBE_UPLOADS_BY_LEVEL, x = { posts: X_POSTS_BY_LEVEL, links: X_LINK_POSTS_BY_LEVEL } }) {
  /** Someone with no plan row is on Free. */
  async function levels(ids) {
    const found = new Map(ids.map((id) => [id, 1]));
    for (let index = 0; index < ids.length; index += 100) {
      for (const row of await db.select("user_data", { id: ids.slice(index, index + 100) }, "id,access_level")) found.set(row.id, levelOf(row.access_level));
    }
    return found;
  }

  /** On Free while a trial's first charge is owed: what was scheduled still goes out as in the trial. */
  async function owed(userId) {
    const row = await db.selectOne("user_data", { id: userId }, "trial_until").catch(() => null);
    const ended = Date.parse(row?.trial_until ?? "");
    return ended <= now() && now() - ended < OWED_MS;
  }

  /** The plan a scheduled send goes out on: Creator's while a trial's first charge is owed. */
  async function sendingLevel(userId) {
    const level = (await levels([userId])).get(userId);
    return level <= 1 && (await owed(userId)) ? 2 : level;
  }

  // Sends this check let through and the database may still show as only claimed. The publisher is one
  // process, and checks take turns, so two sends at once can't both take the last of the month.
  const cleared = new Set();
  let turn = Promise.resolve();
  const alone = (work) => {
    const run = turn.then(work, work);
    turn = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  /** A failed send doesn't count, and one claimed by a send that hasn't been checked yet counts only once it is. */
  async function postsThisMonth(userId, except) {
    const rows = await db.postsSince(userId, new Date(now() - MONTH_MS).toISOString(), MOST_COUNTED);
    return rows.filter((row) => row.id !== except && (row.state !== "sending" || row.publish_id || cleared.has(row.id)));
  }

  /** Before a Free owner's send reaches the network. One an earlier try got to the network already counts. */
  async function postAllowed(row) {
    if (row.publish_id || (await sendingLevel(row.user_id)) > 1) return;
    await alone(async () => {
      if ((await postsThisMonth(row.user_id, row.id)).length >= FREE_POSTS_PER_MONTH) throw new PublishError(OVER_MONTH);
      cleared.add(row.id);
    });
  }

  /** Once the send has settled, the database shows whether it counts. */
  const postDone = (id) => void cleared.delete(id);

  /** Post now with the month's posts used is refused before anything is queued. */
  async function postNowAllowed(userId) {
    if ((await levels([userId])).get(userId) > 1) return;
    if ((await postsThisMonth(userId)).length >= FREE_POSTS_PER_MONTH) throw new PublishError(OVER_MONTH);
  }

  /**
   * Null when an upload may start, else `{ most, until }`. Nothing is taken here: an upload counts once
   * YouTube starts it (countUpload), so a try that fails before then costs nothing.
   */
  async function uploadWait(userId, platform) {
    let most;
    let recent;
    try {
      most = youtube[await sendingLevel(userId)];
      recent = await db.uploadsSince(userId, platform, new Date(now() - DAY_MS).toISOString(), most);
    } catch (error) {
      if (!(error instanceof PublishError) || error.retry) throw error;
      // A database without publisher_uploads: the upload goes uncounted.
      log.error("[publisher] couldn't count uploads", error.message);
      return null;
    }
    if (recent.length >= most) return { most, until: Date.parse(recent[0]?.at ?? "") + DAY_MS || now() + DAY_MS };
    return null;
  }

  async function countUpload(userId, platform) {
    await db.insert("publisher_uploads", [{ user_id: userId, platform, at: new Date(now()).toISOString() }]);
  }

  /** Plugs are on paid plans. A workspace's posts are its owner's, so they follow the owner's plan. */
  async function plugsAllowed(userId) {
    return (await sendingLevel(userId)) > 1;
  }

  /**
   * The plan's X posts and links, cut to X_TRIAL's during a trial, and for a send while the trial's first
   * charge is owed. A trial that can't be read is left out, as before trials.
   */
  async function xCaps(userId, sending = false) {
    const level = (await levels([userId])).get(userId);
    const caps = { level, posts: x.posts[level] ?? 0, links: x.links[level] ?? 0, trial: false };
    if (level <= 1) {
      if (!sending || !(await owed(userId))) return caps;
      return { level: 2, posts: Math.min(x.posts[2] ?? 0, X_TRIAL.posts), links: Math.min(x.links[2] ?? 0, X_TRIAL.links), trial: true };
    }
    const row = await db.selectOne("user_data", { id: userId }, "trial_until").catch((error) => {
      log.error(`publisher: trial for ${userId} not read:`, error?.message ?? error);
      return null;
    });
    if (!(Date.parse(row?.trial_until ?? "") > now())) return caps;
    return { level, posts: Math.min(caps.posts, X_TRIAL.posts), links: Math.min(caps.links, X_TRIAL.links), trial: true, until: row.trial_until };
  }

  /**
   * On Free, or past the plan's 30-day posts or links, the post fails. Past 50 today it waits (`until`).
   * A count that can't be read stops the post too, since X bills for it either way.
   */
  async function xAllowed(userId, link) {
    const { level, posts: most, links: mostLinks, trial } = await xCaps(userId, true);
    if (level <= 1 || !most) throw new PublishError("Posting to X needs a paid plan. Upgrade, then post it again.");
    const at = now();
    const since = new Date(at - MONTH_MS).toISOString();
    const month = await db.uploadsSince(userId, "x", since, most);
    if (month.length >= most && trial) {
      throw new PublishError(`The free trial posts to X up to ${most} times, and they're used, so this one wasn't sent. Your plan's full number starts when the trial ends: post it again then.`);
    }
    if (month.length >= most) {
      throw new PublishError(`Your plan posts to X up to ${most} times in 30 days, and they're used, so this one wasn't sent. More free up ${inDays(daysUntilFree(month, MONTH_MS, at))}: post it again then, or upgrade for more.`);
    }
    if (link) {
      if (!mostLinks) throw new PublishError("Your plan doesn't post links to X, so this one wasn't sent. Take the link out, then post it again.");
      const links = await db.uploadsSince(userId, "xlink", since, mostLinks);
      if (links.length >= mostLinks && trial) {
        throw new PublishError(`The free trial posts up to ${mostLinks} X posts with a link, and they're used, so this one wasn't sent. Take the link out and post it again, or post it once the trial ends.`);
      }
      if (links.length >= mostLinks) {
        throw new PublishError(
          `Your plan posts up to ${mostLinks} X posts with a link in 30 days, since X charges far more for those, and they're used, so this one wasn't sent. Take the link out and post it again, or post it ${inDays(daysUntilFree(links, MONTH_MS, at))}.`,
        );
      }
    }
    // All of the month's are here, oldest first, since there are fewer than the most read.
    const today = month.filter((row) => Date.parse(row.at) >= at - DAY_MS);
    if (today.length >= X_POSTS_PER_DAY) {
      throw new PublishError(`plan.video posts to X up to ${X_POSTS_PER_DAY} times a day, and today's are used. This one goes out on its own once one frees up.`, {
        retry: true,
        until: Date.parse(today[0].at) + DAY_MS,
      });
    }
  }

  async function countX(userId, link) {
    const at = new Date(now()).toISOString();
    await db.insert("publisher_uploads", [{ user_id: userId, platform: "x", at }, ...(link ? [{ user_id: userId, platform: "xlink", at }] : [])]);
  }

  /** What the owner has used of their plan's posts, X and YouTube limits, counted as xAllowed and uploadWait count. `freesAt` is when the oldest counted one stops counting. */
  async function usage(userId) {
    const { level, posts, links: mostLinks, trial, until } = await xCaps(userId);
    const at = now();
    const counted = async (platform, span, most) => {
      const rows = most ? await db.uploadsSince(userId, platform, new Date(at - span).toISOString(), most) : [];
      return { used: rows.length, most, freesAt: rows.length ? new Date(Date.parse(rows[0].at) + span).toISOString() : null, rows };
    };
    const [month, links, uploads] = await Promise.all([counted("x", MONTH_MS, posts), counted("xlink", MONTH_MS, mostLinks), counted("youtube", DAY_MS, youtube[level] ?? 0)]);
    const today = level > 1 && month.most ? month.rows.filter((row) => Date.parse(row.at) >= at - DAY_MS) : [];
    const plain = ({ rows: _rows, ...rest }) => rest;
    // When each counted one was due, so the dashboard can tell whether a post it schedules still fits.
    const sent = level > 1 ? [] : (await postsThisMonth(userId)).map((row) => row.due_at);
    return {
      level,
      trial,
      trialUntil: until ?? null,
      posts: level > 1 ? null : { used: sent.length, most: FREE_POSTS_PER_MONTH, freesAt: sent.length ? new Date(Date.parse(sent[0]) + MONTH_MS).toISOString() : null, sent },
      x: {
        posts: plain(month),
        links: plain(links),
        today: { used: today.length, most: level > 1 && month.most ? X_POSTS_PER_DAY : 0, freesAt: today.length ? new Date(Date.parse(today[0].at) + DAY_MS).toISOString() : null },
      },
      youtube: plain(uploads),
    };
  }

  /** YouTube's uploads stop counting after two days, X's after 31. */
  async function prune() {
    await db.pruneUploads(new Date(now() - 2 * DAY_MS).toISOString(), ["youtube"]);
    await db.pruneUploads(new Date(now() - MONTH_MS - DAY_MS).toISOString(), ["x", "xlink"]);
  }

  return { postAllowed, postDone, postNowAllowed, uploadWait, countUpload, xAllowed, countX, plugsAllowed, prune, usage };
}
