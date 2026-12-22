// Posts live in account_state, which only browsers write; the publisher writes only its own rows.
// A post_deliveries row per network and account keeps a post from going out twice.
// A send whose outcome is unknown (answer or service cut off) is never retried on its own:
// it fails with a note to check the network. Making a post once its file is ready is claimed the same way.

import { connectWithin } from "./accounts.mjs";
import { PublishError, finalWords } from "./errors.mjs";
import { fileIdsOf } from "./media.mjs";
import { createMemoryGate, createPool } from "./pool.mjs";
import { createReplies, threadOf } from "./replies.mjs";
import { SETTLE_WAITS_MS, pause, withRetries } from "./retry.mjs";
import { dayAt, dueAtOf, nextRunAfter, plannedAt, runsBetween, zoneOrUtc } from "./schedule.mjs";

/** Runs that came due longer ago than this (publisher down) fail with LATE instead of sending. */
export const GRACE_MS = 24 * 60 * 60_000;
const LIMIT_SLACK_MS = 60 * 60_000;
export const LATE = "This post's time passed over a day ago while plan.video couldn't send it, so it didn't go out. Post it now, or give it a new time.";
export const AWAITING_APPROVAL = "This post is waiting for approval. Once it's approved it goes out at its time.";
export const NEEDS_APPROVAL = "Posts in this workspace need approval before they go out. Ask for approval instead.";
/** Billing's MAX_ACCOUNTS, so past every plan. Anyone can list made-up accounts in their own account state, so planning stops here. */
export const MOST_ACCOUNTS = 1000;
/** A post missed for longer (publisher down, or a series saved starting long ago) gets a row for its last month of runs. */
export const MOST_LATE_RUNS = 31;
/** One person's share of a planning pass; their other posts wait for the next one. */
export const PLAN_ROWS = 20_000;
/** Failed sends noted for one person in a pass, so a flood of them can't hold up anyone else's planning. */
const PLAN_NOTICES = 100;
/** Slack for a post saved as due "now" whose time was given a few moments after its minute. */
const TIMED_SLACK_MS = 5 * 60_000;
const BACKOFF_MS = [2 * 60_000, 10 * 60_000, 30 * 60_000];
const MAX_ATTEMPTS = BACKOFF_MS.length + 1;
const CHECK_EVERY_MS = 60_000;
/** An upload the network is still processing after this fails the post. */
const CHECK_LIMIT_MS = 2 * 60 * 60_000;
/** A send still marked as sending after this was cut off by a restart. */
const STALE_SEND_MS = 30 * 60_000;
const FILE_WAIT_MS = 30 * 60_000;
const PLUG_EVERY_MS = 6 * 60 * 60_000;
const PLUG_CHECKS = 3;
const LOOK = 50;
export const SENDS_AT_ONCE = 16;
export const PER_USER = 4;
/** Kept well inside the unit's 1 GB, with pictures on their way to and from services/photos beside the sends. */
export const MEMORY_BUDGET = 256 * 1024 * 1024;
/** Cap on a row's immediate restarts a second, so one stuck row can't spin. */
const STARTS_A_SECOND = 3;
const AHEAD_MS = 2 * 60_000;
const DUE_PAGE = 200;
const MAX_DUE_PAGES = 500;
const RETRY_LOOK_MS = 60_000;
/** Kept this long so devices away that long still learn of the delete. */
const DELETED_KEPT_MS = 90 * 24 * 60 * 60_000;

export function lookAgainIn(waited) {
  return waited < 15_000 ? 5_000 : waited < 45_000 ? 10_000 : waited < 2 * 60_000 ? 20_000 : CHECK_EVERY_MS;
}
/** Under PostgREST's cap of 1000 rows an answer, and small enough that a page of the largest posts (256 KB each) stays about 25 MB. */
export const PAGE = 100;
/** Bounds a pass (10 million rows) so no answer can keep it reading for ever. */
const MAX_PAGES = 100_000;

/** Ids post_deliveries accepts; posts with other ids are skipped, not sent. */
const ID = /^[A-Za-z0-9_-]{1,100}$/;

// Anyone can write their own account state, so malformed posts are skipped rather than read.
/** Asked for approval and not approved yet: it never goes out, not even by Post now. */
export const awaitingApproval = (post) => post?.approval?.state === "pending" || post?.approval?.state === "changes";

const isPost = (post) => typeof post?.id === "string" && ID.test(post.id) && (post.platforms === undefined || Array.isArray(post.platforms));

/** Postgres orders uuids by their bytes, which is the order of their hex. Null past the last uuid or for non-uuids. */
export function nextUuid(id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id ?? "")) return null;
  const next = BigInt(`0x${id.replaceAll("-", "")}`) + 1n;
  if (next >> 128n) return null;
  const hex = next.toString(16).padStart(32, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const NAMES = { tiktok: "TikTok", youtube: "YouTube", bluesky: "Bluesky", linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", threads: "Threads" };

function namedOn(post, platform) {
  const raw = post.accounts?.[platform];
  return typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [];
}

function overCap(post) {
  let named = 0;
  for (const platform of new Set(post.platforms ?? [])) named += namedOn(post, platform).length;
  return named > MOST_ACCOUNTS;
}

// Only a post naming no account here falls back to the one connected; a post whose named
// accounts were all removed goes out from none, never from an account nobody picked.
export function accountsFor(post, platform, connections) {
  if (overCap(post)) return [];
  const list = [...new Set(connections.filter((item) => item.platform === platform && ID.test(item.id ?? "")).map((item) => item.id))];
  const chosen = new Set(namedOn(post, platform));
  if (chosen.size) return list.filter((id) => chosen.has(id));
  return list.length === 1 ? list : [];
}

function noAccount(post, platform, connections) {
  const name = NAMES[platform];
  if (overCap(post)) return `This post names more than ${MOST_ACCOUNTS} accounts. Pick fewer, then post it.`;
  if (!connections.some((item) => item.platform === platform)) return `Connect ${name} in Connections, then post it.`;
  if (namedOn(post, platform).length) return `Its ${name} account was removed. Pick which ${name} account it goes out from, then post it.`;
  return `Pick which ${name} account it goes out from, then post it.`;
}

/** When the browser last timed the post (`sendFrom`), less slack; 0 when it has none. */
export function timedFrom(post) {
  const at = Date.parse(post?.sendFrom ?? "");
  return Number.isFinite(at) ? at - TIMED_SLACK_MS : 0;
}

// accountLimits, planLimits and notices are optional: without them nothing is limited and
// failed sends show only in the dashboard.
export function createWorker({
  db,
  vault,
  media,
  networks,
  plugs,
  accountLimits,
  planLimits,
  notices,
  sendFrom = 0,
  sendsAtOnce = SENDS_AT_ONCE,
  perUser = PER_USER,
  memoryBudget = MEMORY_BUDGET,
  planRows = PLAN_ROWS,
  wait = pause,
  now = () => Date.now(),
  log = console,
}) {
  const iso = (time) => new Date(time).toISOString();
  const pool = createPool({ size: sendsAtOnce, perUser, onFree: () => void dispatch() });
  const memory = createMemoryGate(memoryBudget);
  const replies = createReplies({ db, vault, networks, media, notices, postIn, memory, wait, now, log });

  function rowsFor(userId, workspaceId, connections, post, runs, { requested = false, late = false } = {}) {
    if (!isPost(post) || typeof workspaceId !== "string" || !workspaceId || workspaceId.length > 100) return [];
    const rows = [];
    if (!runs.length) return rows;
    const platforms = [...new Set(post.platforms ?? [])].filter((platform) => networks[platform]);
    const chosen = new Map(platforms.map((platform) => [platform, accountsFor(post, platform, connections)]));
    for (const run of runs) {
      for (const platform of platforms) {
        const base = { user_id: userId, workspace_id: workspaceId, post_id: post.id, occurrence: run.occurrence, platform, due_at: iso(run.dueAt), requested };
        const accounts = chosen.get(platform);
        if (!accounts.length) {
          rows.push({ ...base, connection_id: "none", state: "failed", error: noAccount(post, platform, connections), next_at: iso(run.dueAt) });
          continue;
        }
        for (const connectionId of accounts) {
          if (late) {
            rows.push({ ...base, connection_id: connectionId, state: "failed", error: LATE, next_at: iso(run.dueAt) });
          } else rows.push({ ...base, connection_id: connectionId, state: "queued", next_at: iso(now()) });
        }
      }
    }
    return rows;
  }

  // Logs unreadable posts once a person a pass: anyone can save anything in their own account state.
  function skipList() {
    const people = new Map();
    return {
      add(userId, error) {
        if (!people.has(userId)) people.set(userId, error instanceof Error ? error.message : String(error));
      },
      report() {
        if (people.size) log.error("[publisher] skipped posts that can't be read", Object.fromEntries(people));
      },
    };
  }

  let nextDue = null;
  const firstSeen = new Map();

  // `sendFrom` is the saving device's clock; one running fast would put it after the post's own time
  // and the run would never be planned, so it's capped at when this publisher first saw it.
  function timedFor(item, at) {
    const timed = timedFrom(item.post);
    if (!timed) return timed;
    // The moment, not the text: anyone can save a post with megabytes in it.
    const key = `${item.user_id}|${item.workspace_id ?? ""}|${item.post.id}|${timed}`;
    const first = firstSeen.get(key) ?? at;
    firstSeen.set(key, first);
    return Math.min(timed, first - TIMED_SLACK_MS);
  }

  function forgetFirstSeen(at) {
    for (const [key, first] of firstSeen) if (at - first > GRACE_MS + TIMED_SLACK_MS) firstSeen.delete(key);
  }

  const keyOf = (row) => `${row.user_id}|${row.post_id}|${row.occurrence}|${row.platform}|${row.connection_id}`;

  // Falls back to the one-call function (max 1000 rows) on a database without the paged one.
  // When `after` can't give a row's key exactly (a numeric post id the db orders as text "1.0"),
  // the next page starts past that person's rows, so pages always move on.
  async function eachPage(paged, whole, after, visit) {
    let last = null;
    for (let from = {}, pages = 0; ; pages++) {
      if (pages >= MAX_PAGES) {
        log.error("[publisher] stopped reading pages: too many", paged);
        return;
      }
      let page;
      try {
        page = (await db.rpc(paged, { ...from, size: PAGE })) ?? [];
      } catch (error) {
        if (pages || !/PGRST202/.test(String(error?.message))) throw error;
        await visit((await db.rpc(whole)) ?? []);
        return;
      }
      await visit(page);
      if (page.length < PAGE) return;
      const end = page.at(-1);
      let next = after(end);
      if (!next || JSON.stringify(next) === last) {
        const user = nextUuid(end?.user_id);
        if (!user) return;
        log.error("[publisher] skipped the rest of an account's rows that can't be paged past", paged, end.user_id);
        next = { after_user: user };
      }
      last = JSON.stringify(next);
      from = next;
    }
  }

  // LinkedIn can keep a limit up for days and a wait never counts as a try, so past the grace it ends like any post that late.
  // An hour's slack, so a post due just before midnight and picked up just after still gets its one wait.
  const limitOutlasted = (error, dueAt) => error instanceof PublishError && !!error.until && !error.retry && Math.max(now(), error.until - LIMIT_SLACK_MS) - Date.parse(dueAt) > GRACE_MS;

  const sendable = (post) => post.status === "scheduled" && !post.paused && !awaitingApproval(post) && (post.platforms ?? []).some((platform) => networks[platform]);

  // A run due before its post was given its time (moved into the past, passed while paused) is sent
  // only by Post now. A run older than GRACE_MS without a row (publisher down) gets a failed row, so
  // it isn't dropped silently; each post is scanned for that once, from planned_through.
  async function plan() {
    const at = now();
    const from = Math.max(at - GRACE_MS, sendFrom);
    const looked = new Set();
    const spent = new Map();
    let made = 0;
    for (let pages = 0; pages < MAX_DUE_PAGES; pages++) {
      const due = (await db.rpc("publisher_due", { before: iso(at), size: DUE_PAGE })) ?? [];
      // A post changed while this pass ran is due again: it waits for the next pass rather than looping this one.
      const fresh = due.filter((row) => !looked.has(`${row.user_id}|${row.post_id}`));
      for (const row of fresh) looked.add(`${row.user_id}|${row.post_id}`);
      if (fresh.length) made += await planPosts(fresh, at, from, spent);
      if (due.length < DUE_PAGE || !fresh.length) break;
    }
    forgetFirstSeen(at);
    const soonest = Date.parse((await db.rpc("publisher_next_due")) ?? "");
    // Never sooner than a second from now, so a post that can't be kept as looked at can't make the passes spin.
    nextDue = Number.isFinite(soonest) && soonest <= at + AHEAD_MS ? Math.max(soonest, now() + 1_000) : null;
    return made;
  }

  // spent holds each owner's rows and notices so far this pass, so the limits hold across pages.
  async function planPosts(due, at, from, spent) {
    const skipped = skipList();
    const owners = new Map();
    for (const row of due) {
      const item = { user_id: row.user_id, workspace_id: row.workspace_id, time_zone: row.time_zone, connections: row.connections, post: row.post };
      const look = { user_id: row.user_id, post_id: row.post_id, version: row.version, next_run_at: null, planned_through: iso(at) };
      if (!owners.has(row.user_id)) owners.set(row.user_id, []);
      owners.get(row.user_id).push({ row, item, look });
    }

    const looks = [];
    let made = 0;
    for (const [userId, entries] of owners) {
      if (!spent.has(userId)) spent.set(userId, { rows: 0, notices: 0 });
      const used = spent.get(userId);
      const rows = [];
      const failing = new Map();
      for (const { row, item, look } of entries) {
        looks.push(look);
        // Past the limit a post is looked at again shortly, from where it was, so it leaves the due list to the others.
        if (used.rows + rows.length >= planRows) {
          Object.assign(look, { next_run_at: iso(at + RETRY_LOOK_MS), planned_through: row.planned_through ?? null });
          continue;
        }
        // Gives the sends a turn between posts.
        await new Promise((resolve) => setImmediate(resolve));
        if (!row.post || !isPost(row.post)) {
          if (row.post) skipped.add(row.user_id, new Error("unreadable post"));
          continue;
        }
        if (!sendable(row.post)) continue;
        try {
          const timed = timedFor(item, at);
          const planned = Date.parse(row.planned_through ?? "");
          const lateFrom = Math.max(Number.isFinite(planned) ? planned : sendFrom, sendFrom, timed);
          const late = runsBetween(item.post, item.time_zone, lateFrom, from).slice(-MOST_LATE_RUNS);
          const runs = runsBetween(item.post, item.time_zone, Math.max(from, timed), at);
          const next = nextRunAfter(item.post, item.time_zone, at);
          look.next_run_at = next === null ? null : iso(next);
          if (!runs.length && !late.length) continue;
          const made = [
            ...rowsFor(item.user_id, item.workspace_id, item.connections ?? [], item.post, late, { late: true }),
            ...rowsFor(item.user_id, item.workspace_id, item.connections ?? [], item.post, runs),
          ];
          for (const one of made) {
            if (one.state === "failed") failing.set(keyOf(one), item);
            rows.push(one);
          }
        } catch (error) {
          skipped.add(item.user_id, error);
          Object.assign(look, { next_run_at: iso(at + RETRY_LOOK_MS), planned_through: row.planned_through ?? null });
        }
      }
      if (!rows.length) continue;
      used.rows += rows.length;
      try {
        const inserted = await db.insertNew("post_deliveries", rows, "user_id,post_id,occurrence,platform,connection_id");
        made += inserted.length;
        for (const row of inserted) {
          const item = failing.get(keyOf(row));
          if (row.state !== "failed" || !item || used.notices >= PLAN_NOTICES) continue;
          used.notices += 1;
          await notices?.failed(row, { post: item.post, zone: zoneOrUtc(item.post.timeZone ?? item.time_zone), message: row.error });
        }
        await retryClashes(userId, rows, new Set(inserted.map(keyOf)));
      } catch (error) {
        log.error("[publisher] planning failed for one account", userId, error instanceof Error ? error.message : error);
        for (const { row, look } of entries) Object.assign(look, { next_run_at: iso(at + RETRY_LOOK_MS), planned_through: row.planned_through ?? null });
      }
    }
    skipped.report();
    await db.rpc("publisher_schedule", { items: looks });
    return made;
  }

  // Hourly: fixes any next look later than its next run (a lost write). Runs beside planning, and fixes a
  // look only over the version it read.
  // A post can be a quarter of a megabyte and anyone can save thousands, so only these small notes outlive a page.
  async function sweep() {
    const at = now();
    const skipped = skipList();
    const wrong = [];
    const after = (row) => {
      const id = row.post?.id;
      // The database orders by the id's text, which only a string (or no id) gives back exactly.
      if (id != null && typeof id !== "string") return null;
      return { after_user: row.user_id, after_workspace: row.workspace_id, after_post: id ?? "" };
    };
    await eachPage("publisher_posts_after", "publisher_posts", after, (found) => {
      for (const item of found) {
        if (!isPost(item?.post) || !sendable(item.post)) continue;
        try {
          const next = nextRunAfter(item.post, item.time_zone, at);
          const kept = Date.parse(item.next_run_at ?? "");
          if (next !== null && !(kept <= next)) wrong.push({ user_id: item.user_id, post_id: item.post.id, version: item.version, next_run_at: iso(at), planned_through: null });
        } catch (error) {
          skipped.add(item.user_id, error);
        }
      }
    });
    skipped.report();
    if (wrong.length) {
      log.error("[publisher] posts whose next look came after their next run, looked at again", wrong.length);
      await db.rpc("publisher_schedule", { items: wrong });
    }
    await db.rpc("publisher_prune_deleted", { before: iso(at - DELETED_KEPT_MS) });
    return wrong.length;
  }

  async function retryClashes(userId, rows, inserted) {
    const clashing = new Map(rows.filter((row) => row.state === "queued" && !inserted.has(keyOf(row))).map((row) => [keyOf(row), row]));
    if (!clashing.size) return;
    const ids = [...new Set([...clashing.values()].map((row) => row.post_id))];
    const before = await db.select("post_deliveries", { user_id: userId, state: ["failed", "queued"], post_id: ids }, "id,user_id,post_id,occurrence,platform,connection_id,due_at,attempts,state,next_at,requested");
    for (const existing of before) {
      const row = clashing.get(keyOf(existing));
      if (!row) continue;
      if (existing.state === "queued") {
        // Moved later, then back: it goes now instead of at the time it was waiting for. due_at sets this apart from a wait for a retry or a limit.
        const movedBack = !existing.requested && Date.parse(existing.due_at) > Date.parse(row.due_at) + 60_000 && Date.parse(existing.next_at) > Date.parse(row.next_at);
        if (movedBack) await db.update("post_deliveries", { id: existing.id, state: "queued", next_at: existing.next_at }, { due_at: row.due_at, next_at: row.next_at, updated_at: iso(now()) });
        continue;
      }
      const movedLater = row.occurrence === "once" && Date.parse(existing.due_at) < Date.parse(row.due_at) - 60_000;
      // Never reached the network (paused or moved to drafts, since undone), so it's safe to queue again.
      const neverTried = existing.attempts === 0;
      if (!movedLater && !neverTried) continue;
      await db.update("post_deliveries", { id: existing.id, state: "failed" }, {
        state: "queued",
        error: null,
        due_at: row.due_at,
        next_at: row.next_at,
        publish_id: null,
        url: null,
        attempts: 0,
        updated_at: iso(now()),
      });
    }
  }

  // A post of the same id in another workspace never goes out in its place.
  // A database whose publisher_post takes no workspace is asked without one.
  async function postIn(owner, post, workspace) {
    if (workspace === undefined) return (await db.rpc("publisher_post", { owner, post })) ?? [];
    try {
      return (await db.rpc("publisher_post", { owner, post, workspace })) ?? [];
    } catch (error) {
      if (!/PGRST202/.test(String(error?.message))) throw error;
      const found = (await db.rpc("publisher_post", { owner, post })) ?? [];
      return found.filter((row) => row.workspace_id === workspace);
    }
  }

  async function failedRun(userId, postId) {
    const rows = (await db.select("post_deliveries", { user_id: userId, post_id: postId }, "occurrence,state")).filter((row) => row.occurrence !== "once");
    const latest = rows.reduce((day, row) => (row.occurrence > day ? row.occurrence : day), "");
    return rows.some((row) => row.occurrence === latest && row.state === "failed") ? latest : null;
  }

  // A database without workspace rules has none.
  async function membersNeedApproval(owner, workspace) {
    try {
      return (await db.rpc("members_need_approval", { owner, workspace })) === true;
    } catch (error) {
      if (/PGRST202/.test(String(error?.message))) return false;
      throw error;
    }
  }

  // `workspace`, for a team member, is the one workspace of the owner's they may post from, and `role` theirs there.
  // A repeating post whose latest run failed sends that run again rather than using up today's.
  async function request(userId, postId, workspace, role) {
    const [found] = await postIn(userId, postId, workspace);
    if (!found?.post || (workspace !== undefined && found.workspace_id !== workspace)) throw new PublishError("This post isn't saved yet. Wait a moment and try again.");
    const post = found.post;
    if (post.status === "posted") throw new PublishError("This post has already gone out.");
    if (awaitingApproval(post)) throw new PublishError(AWAITING_APPROVAL);
    // Only a post an approver scheduled: a member can't schedule one where members need approval.
    if (role === "member" && post.status !== "scheduled" && (await membersNeedApproval(userId, found.workspace_id))) throw new PublishError(NEEDS_APPROVAL);
    const zone = zoneOrUtc(post.timeZone ?? found.time_zone);
    const occurrence = post.recurrence ? ((await failedRun(userId, postId)) ?? dayAt(now(), zone)) : "once";
    const rows = rowsFor(userId, found.workspace_id, found.connections ?? [], post, [{ occurrence, dueAt: now() }], { requested: true });
    if (!rows.length) throw new PublishError("None of this post's networks can publish from plan.video.");
    // Anything that goes out now counts against the Free plan's month, a failed post tried again too.
    const known = await db.select("post_deliveries", { user_id: userId, post_id: postId, occurrence }, "platform,connection_id,state");
    if (rows.some((row) => row.state === "queued" && !known.some((item) => item.platform === row.platform && item.connection_id === row.connection_id && item.state === "sent"))) await planLimits?.postNowAllowed(userId);
    await db.insertNew("post_deliveries", rows, "user_id,post_id,occurrence,platform,connection_id");
    // Anything that failed or is waiting goes now, with its tries counted afresh; anything sent stays sent.
    const existing = await db.select("post_deliveries", { user_id: userId, post_id: postId, occurrence }, "id,state,platform,connection_id");
    for (const row of existing) {
      const wanted = rows.find((item) => item.platform === row.platform && item.connection_id === row.connection_id && item.state === "queued");
      if (!wanted || (row.state !== "failed" && row.state !== "queued")) continue;
      await db.update("post_deliveries", { id: row.id, state: row.state }, {
        state: "queued",
        error: null,
        attempts: 0,
        next_at: iso(now()),
        due_at: wanted.due_at,
        requested: true,
        updated_at: iso(now()),
      });
    }
    return db.select("post_deliveries", { user_id: userId, post_id: postId, occurrence }, "*");
  }

  // Only an account still connected: one disconnected meanwhile fails, so someone hears to reconnect it.
  // Over the cap no account counts as picked, which isn't the same as this one being taken off: stillWanted fails it.
  const takenOff = (row, post, connections) =>
    !!post?.platforms?.includes(row.platform) &&
    !post.paused &&
    !overCap(post) &&
    connections.some((item) => item.id === row.connection_id && item.platform === row.platform) &&
    !accountsFor(post, row.platform, connections).includes(row.connection_id);

  // Removed, not failed: a failed row would keep the post from counting as posted once the new account has sent it.
  async function dropTakenOff(row, post, connections) {
    await db.delete("post_deliveries", { id: row.id });
    if (row.occurrence !== "once") return;
    // Not yet if the account it moved to has no row: planning hasn't got to it, and a posted post is never planned.
    const rows = await db.select("post_deliveries", { user_id: row.user_id, post_id: row.post_id, occurrence: "once", platform: row.platform }, "connection_id");
    if (accountsFor(post, row.platform, connections).every((id) => rows.some((other) => other.connection_id === id))) await markPosted(row);
  }

  function stillWanted(row, post, zone) {
    if (!post) return "The post was deleted before it went out.";
    if (post.paused) return "The post was paused before it went out.";
    if (awaitingApproval(post)) return "The post was sent for approval before it went out.";
    if (!post.platforms?.includes(row.platform)) return `${NAMES[row.platform]} was taken off the post before it went out.`;
    if (overCap(post)) return noAccount(post, row.platform, []);
    if (row.requested) return null;
    if (post.status !== "scheduled") return "The post was moved to drafts before it went out.";
    const dueAt = dueAtOf(post, zone, row.occurrence);
    if (dueAt === null) return "The post was moved before it went out.";
    return null;
  }

  // Repeating runs are keyed by their day in the post's zone, so saving it in another zone gives a run a
  // new day at the same moment. Rows never tried don't count, so a run stopped by a pause still goes.
  async function sameRun(row) {
    if (row.occurrence === "once" || row.requested) return null;
    const rows = await db.select(
      "post_deliveries",
      { user_id: row.user_id, post_id: row.post_id, platform: row.platform, connection_id: row.connection_id, due_at: row.due_at },
      "occurrence,state,attempts,publish_id,url,error",
    );
    return rows.find((other) => other.occurrence !== row.occurrence && other.attempts > 0) ?? null;
  }

  // Trying the same write again is safe: while this runs the row's lane is held, so nothing else takes it.
  const keep = (filter, values) => withRetries(() => db.update("post_deliveries", filter, values()), SETTLE_WAITS_MS, wait);

  async function settle(row, values) {
    return keep({ id: row.id }, () => ({ ...values, updated_at: iso(now()) }));
  }

  async function failed(row, error, about = {}) {
    const message = error instanceof PublishError ? error.message : "Something went wrong on plan.video's side. Trying again soon.";
    const retry = !(error instanceof PublishError) || error.retry;
    const upload = error.afresh ? { publish_id: null } : {};
    if (!(error instanceof PublishError)) log.error("[publisher] send failed", row.id, error);
    if (retry && row.attempts < MAX_ATTEMPTS) {
      await settle(row, { ...upload, state: "queued", error: message, next_at: iso(now() + BACKOFF_MS[row.attempts - 1]) });
    } else {
      const final = finalWords(message);
      await settle(row, { ...upload, state: "failed", error: final, next_at: iso(now()) });
      await notices?.failed(row, { ...about, message: final });
    }
  }

  /** Keeps how far a send got, such as an upload the network started, so a later try carries on from there. */
  const progress = (row) => async (publishId) => {
    await db.update("post_deliveries", { id: row.id }, { publish_id: publishId });
    row.publish_id = publishId;
  };

  /** How much of a long upload the network has, 0 to 1, for the dashboard. Never worth stopping the upload over. */
  const uploaded = (row) => async (share) => {
    const progress = Math.round(Math.min(1, Math.max(0, share)) * 1000) / 1000;
    await db.update("post_deliveries", { id: row.id }, { progress }).catch((error) => log.error("[publisher] couldn't keep upload progress", row.id, error instanceof Error ? error.message : error));
    row.progress = progress;
  };

  // Counts against the owner's daily YouTube uploads only once the network takes the upload. A count
  // that can't be kept is logged rather than stopping an upload YouTube already has.
  const counted = (row) => {
    const keep = progress(row);
    let first = true;
    return async (publishId) => {
      await keep(publishId);
      if (!first) return;
      first = false;
      await planLimits.countUpload(row.user_id, row.platform).catch((error) => log.error("[publisher] couldn't count an upload", row.id, error instanceof Error ? error.message : error));
    };
  };

  async function sendOne(row) {
    try {
      await sendClaimed(row);
    } finally {
      planLimits?.postDone(row.id);
    }
  }

  async function sendClaimed(row) {
    // Claimed by matching its state and time, so no other loop takes it too.
    const [claimed] = await db.update("post_deliveries", { id: row.id, state: row.state, next_at: row.next_at }, {
      state: "sending",
      attempts: row.attempts + 1,
      updated_at: iso(now()),
    });
    if (!claimed) return;
    let result;
    let post = null;
    let zone;
    try {
      const [found] = await postIn(row.user_id, row.post_id, row.workspace_id);
      post = found?.post ?? null;
      zone = zoneOrUtc(post?.timeZone ?? found?.time_zone);
      if (post && !row.requested) {
        // Moved later since the row was made: the row waits for the new time, without an earlier wait's reason.
        const dueAt = dueAtOf(post, zone, row.occurrence);
        if (dueAt !== null && plannedAt(post, dueAt) > now() + 60_000) {
          await settle(claimed, { state: "queued", attempts: row.attempts, error: null, due_at: iso(dueAt), next_at: iso(plannedAt(post, dueAt)) });
          return;
        }
      }
      if (takenOff(claimed, post, found?.connections ?? [])) return await dropTakenOff(claimed, post, found?.connections ?? []);
      const unwanted = stillWanted(claimed, post, zone);
      if (unwanted) {
        // Never reached the network, so undoing the pause or the move sends it after all.
        await settle(claimed, { state: "failed", error: unwanted, attempts: row.attempts });
        return;
      }
      const twin = await sameRun(claimed);
      if (twin) {
        // It went out, or is going, as another day's run: this row waits for that one and says the same.
        const done = twin.state === "sent" || twin.state === "failed";
        await settle(
          claimed,
          done
            ? { state: twin.state, publish_id: twin.publish_id, url: twin.url, error: twin.error, plug_checks: PLUG_CHECKS }
            : { state: "queued", attempts: row.attempts, next_at: iso(now() + CHECK_EVERY_MS) },
        );
        return;
      }
      const network = networks[row.platform];
      const login = await vault.fresh(row.user_id, row.connection_id);
      // The files it goes out with here, in order. One saved before posts listed them has its one file, if any, under its own id.
      const ids = fileIdsOf(post, row.platform);
      const files = (await Promise.all((ids ?? [row.post_id]).map((id) => media.postFile(row.user_id, id)))).filter(Boolean);
      // A post made from a project goes with the project's video. Saved without it, as when the export failed, it isn't sent as words alone.
      if (post.projectId && (ids ? !ids.length : !files.length) && !claimed.publish_id) {
        throw new PublishError("The project's video didn't export, so the post has no video. Open it, retry the export or attach a video, then post it again.");
      }
      // Every file the post lists goes with it, never the words without them. TikTok and YouTube
      // need their video from an older post too, unless an earlier try already got it to them.
      const missing = ids ? files.length < ids.length : network.needsFile && !files.length;
      if (missing && !(network.needsFile && claimed.publish_id)) {
        if (now() - Date.parse(claimed.due_at) >= FILE_WAIT_MS) {
          throw new PublishError("The post's media never reached plan.video's storage. Open plan.video in the browser it was made in, then post it again.");
        }
        // Not a try, since the files are on their way: it looks again soon, and goes once the upload lands.
        await settle(claimed, {
          state: "queued",
          attempts: row.attempts,
          error: "The post's media is still uploading to plan.video. Trying again soon.",
          next_at: iso(now() + lookAgainIn(now() - Date.parse(claimed.due_at))),
        });
        return;
      }
      await planLimits?.postAllowed(claimed);
      // A new upload needs one of the owner's for the day left; one an earlier try started already has its own.
      const counts = row.platform === "youtube" && !claimed.publish_id && planLimits;
      if (counts) {
        const wait = await planLimits.uploadWait(row.user_id, row.platform);
        if (wait) {
          await settle(claimed, {
            state: "queued",
            attempts: row.attempts,
            error: `Your plan uploads up to ${wait.most} YouTube videos a day for now, and today's are used. This one goes out on its own once one frees up.`,
            next_at: iso(Math.max(wait.until, now() + CHECK_EVERY_MS)),
          });
          return;
        }
      }
      const release = await memory.hold(network.holds?.(files) ?? 0);
      try {
        result = await network.send({ post, session: login.session, files, media, delivery: claimed, progress: counts ? counted(claimed) : progress(claimed), uploaded: uploaded(claimed) });
      } finally {
        release();
      }
    } catch (error) {
      // A limit on the plan that frees up later, like X's posts a day: it waits for then, and that wasn't a try.
      if (limitOutlasted(error, row.due_at)) {
        await failed({ ...claimed, attempts: MAX_ATTEMPTS }, new PublishError(LATE), { post, zone });
        return;
      }
      if (error instanceof PublishError && error.until) {
        await settle(claimed, { state: "queued", attempts: row.attempts, error: error.message, next_at: iso(Math.max(error.until, now() + CHECK_EVERY_MS)) });
        return;
      }
      await failed(claimed, error, { post, zone });
      return;
    }
    // The network has it now. If keeping that fails, the row stays as sending and
    // is later marked to be checked, rather than sent again.
    await record(claimed, result, post, zone).catch((error) => log.error("[publisher] couldn't keep a finished send", claimed.id, error));
  }

  // Storage lets only these into the larger room for what went out.
  const carriedFiles = (post, platform) => [...new Set([...(fileIdsOf(post, platform) ?? []), ...threadOf(post).flatMap((reply) => reply.files)])];

  async function record(row, result, post, zone) {
    if (result.state === "processing") {
      await settle(row, { state: "processing", publish_id: result.publishId, error: null, next_at: iso(now() + lookAgainIn(0)) });
      return;
    }
    const plugged = plugs?.platforms.includes(row.platform);
    const [sent] = await settle(row, {
      state: "sent",
      files: carriedFiles(post, row.platform),
      publish_id: result.publishId ?? row.publish_id,
      url: result.url ?? null,
      error: result.note ?? null,
      next_at: iso(now() + (plugged ? PLUG_EVERY_MS : 0)),
      plug_checks: plugged ? 0 : PLUG_CHECKS,
    });
    if (sent) {
      await replies.start(sent, post, zone);
      if (sent.occurrence === "once") await markPosted(sent);
    }
  }

  // Best effort: the browser still marks it posted when it sees the sends.
  async function markPosted(row) {
    try {
      const runs = await db.select("post_deliveries", { user_id: row.user_id, post_id: row.post_id, occurrence: "once" }, "state");
      if (runs.length && runs.every((run) => run.state === "sent")) await db.rpc("publisher_mark_posted", { owner: row.user_id, post: row.post_id });
    } catch (error) {
      log.error("[publisher] couldn't mark a post as posted", row.post_id, error instanceof Error ? error.message : error);
    }
  }

  async function checkOne(row) {
    const network = networks[row.platform];
    let waited = now() - Date.parse(row.updated_at);
    let claimed = null;
    let result;
    let post = null;
    let zone;
    try {
      // A processing row with a reason is back from a limit's wait, which doesn't count against the looks.
      // updated_at can't be set ahead to the wait's end: the dashboard's copy follows the newest.
      if (row.error) {
        waited = 0;
        const [woken] = await db.update("post_deliveries", { id: row.id, state: "processing", next_at: row.next_at }, { error: null, updated_at: iso(now()) });
        if (!woken) return;
        row = woken;
      }
      const [found] = await postIn(row.user_id, row.post_id, row.workspace_id);
      post = found?.post ?? null;
      zone = zoneOrUtc(post?.timeZone ?? found?.time_zone);
      // Where the post is made only once the network has the file, a post stopped meanwhile isn't made.
      if (network.publish) {
        // Moved later: it starts afresh then, like a send, since an upload may not last that long. Nothing was made yet.
        const dueAt = post && !row.requested ? dueAtOf(post, zone, row.occurrence) : null;
        if (dueAt !== null && plannedAt(post, dueAt) > now() + 60_000) {
          await keep({ id: row.id, state: "processing" }, () => ({ state: "queued", attempts: 0, publish_id: null, error: null, due_at: iso(dueAt), next_at: iso(plannedAt(post, dueAt)), updated_at: iso(now()) }));
          return;
        }
        if (takenOff(row, post, found?.connections ?? [])) return await dropTakenOff(row, post, found?.connections ?? []);
        const unwanted = stillWanted(row, post, zone);
        if (unwanted) {
          await settle(row, { state: "failed", error: unwanted });
          return;
        }
      }
      const login = await vault.fresh(row.user_id, row.connection_id);
      result = await network.check({ post, session: login.session, delivery: row, media });
      if (result.state === "processing") {
        // Only the next look moves: updated_at stays when processing started.
        await db.update("post_deliveries", { id: row.id }, { next_at: iso(now() + lookAgainIn(waited)) });
        return;
      }
      if (result.state === "ready") {
        // Claimed before the post is made, like a send: if anything is cut off, the row is left sending
        // and later marked to be checked, instead of the next look making it again.
        [claimed] = await db.update("post_deliveries", { id: row.id, state: "processing", next_at: row.next_at }, { state: "sending" });
        if (!claimed) return;
        result = await network.publish({ post, session: login.session, delivery: claimed });
      }
    } catch (error) {
      // A limit that frees up later, with the file already at the network: it waits for then. X's asks to try again, since its upload expires.
      if (limitOutlasted(error, row.due_at)) {
        await failed({ ...row, attempts: MAX_ATTEMPTS }, new PublishError(LATE), { post, zone });
        return;
      }
      if (error instanceof PublishError && error.until && !error.retry) {
        await keep({ id: row.id, state: claimed ? "sending" : "processing" }, () => ({ state: "processing", error: error.message, next_at: iso(Math.max(error.until, now() + CHECK_EVERY_MS)), updated_at: iso(now()) }));
        return;
      }
      // Looking again can't bring dropped files back, so it's a send's try that failed, with the ones left still to come.
      if (error instanceof PublishError && error.afresh) {
        await failed(row, error, { post, zone });
        return;
      }
      // Nothing was made: publish says to try again only when the network turned the post down.
      // Before the claim nothing can have been, so any failure to ask looks again. Once claimed, a plain error may be a cut-off publish.
      const again = error instanceof PublishError ? error.retry : !claimed;
      if (again && waited < CHECK_LIMIT_MS) {
        await keep({ id: row.id, state: claimed ? "sending" : "processing" }, () => ({ state: "processing", next_at: iso(now() + lookAgainIn(waited)) }));
        return;
      }
      await failed({ ...row, attempts: MAX_ATTEMPTS }, error, { post, zone });
      return;
    }
    // The network has it now. If keeping that fails, a post just made stays as
    // sending, like a send, and anything else is looked at again.
    await record(row, result, post, zone).catch((error) => log.error("[publisher] couldn't keep a finished send", row.id, error));
  }

  async function plugOne(row) {
    // Claimed by matching its check and time, like a send, so two publishers never act on one check.
    const [claimed] = await db.update("post_deliveries", { id: row.id, plug_checks: row.plug_checks, next_at: row.next_at }, { next_at: iso(now() + 15 * 60_000) });
    if (!claimed) return;
    const finish = (values) => db.update("post_deliveries", { id: row.id }, values);
    // updated_at stays when the post went out, since checks don't touch it, so checks keep to their hours.
    const sentAt = Date.parse(row.updated_at);
    // A late check stands in for the ones whose times have passed too, so X isn't read again straight away.
    const checked = () => {
      const checks = Math.min(PLUG_CHECKS, Math.max(row.plug_checks + 1, Math.floor((now() - sentAt) / PLUG_EVERY_MS)));
      return finish({ plug_checks: checks, next_at: iso(sentAt + (checks + 1) * PLUG_EVERY_MS) });
    };
    try {
      const settings = (await db.rpc("publisher_plugs", { owner: row.user_id, workspace: row.workspace_id })) ?? [];
      const wanted = plugs.forAccount(settings, row.connection_id, row.platform, sentAt).filter((plug) => !row.plugs_done.includes(plug.kind));
      if (!wanted.length || (planLimits && !(await planLimits.plugsAllowed(row.user_id)))) return finish({ plug_checks: PLUG_CHECKS });
      let done = [...row.plugs_done];
      const keep = (kinds) => {
        done = kinds;
        return finish({ plugs_done: kinds });
      };
      await plugs.run(row, wanted, (await vault.fresh(row.user_id, row.connection_id)).session, {
        done: (...kinds) => keep([...done, ...kinds.filter((kind) => !done.includes(kind))]),
        undo: (kind) => keep(done.filter((item) => item !== kind)),
      });
      await checked();
    } catch (error) {
      // Tried again until the next check is due, since every look at X is billed.
      const again = Math.max(now() + 15 * 60_000, error instanceof PublishError ? (error.until ?? 0) : 0);
      if (error instanceof PublishError && error.retry && again < sentAt + (row.plug_checks + 2) * PLUG_EVERY_MS) return finish({ next_at: iso(again) });
      log.error("[publisher] plug failed", row.id, error instanceof Error ? error.message : error);
      await checked();
    }
  }

  // Logins left in account_state from before they moved to the server, so those posts still go out.
  // Anyone can write their own account_state, so a "Sign in with Bluesky" login, which only names an
  // account, is never taken from there. A new account is taken only while the plan has room for it.
  async function adopt() {
    let kept = 0;
    const after = (row) => ({ after_user: row.user_id, after_workspace: row.workspace_id, after_connection: row.connection_id });
    await eachPage("publisher_legacy_logins_after", "publisher_legacy_logins", after, async (found) => {
      for (const row of found) {
        if (!ID.test(row.connection_id ?? "") || row.session?.oauth) continue;
        try {
          const save = () => vault.put(row.user_id, row.connection_id, row.platform, row.session, { replace: false });
          // Strict: a limit that can't be read waits for the next look.
          const turnedAway = await connectWithin({ vault, limits: accountLimits, userId: row.user_id, connectionId: row.connection_id, strict: true }, save);
          if (turnedAway === null) kept++;
        } catch {
          // Not a login the server can use: the browser hands it over, or the account connects again.
        }
      }
    });
    return kept;
  }

  async function cutOff(row) {
    if (!notices) return;
    const [found] = await postIn(row.user_id, row.post_id, row.workspace_id).catch(() => []);
    await notices.failed(row, { post: found?.post, zone: zoneOrUtc(found?.post?.timeZone ?? found?.time_zone), message: row.error });
  }

  const sources = [
    { table: "post_deliveries", due: (at, skip) => db.due(["queued", "processing"], at, LOOK, skip), run: (row) => (row.state === "queued" ? sendOne(row) : checkOne(row)) },
    { table: "post_replies", due: (_at, skip) => replies.due(LOOK, skip), run: (row) => replies.sendOne(row) },
    ...(plugs ? [{ table: "plugs", due: (at, skip) => db.plugsDue(PLUG_CHECKS, at, LOOK, skip), run: (row) => plugOne(row) }] : []),
  ];
  const started = new Map();
  let stopped = false;

  function start(source, row) {
    const key = `${source.table}|${row.id}`;
    const recent = started.get(key);
    if (recent && now() - recent.at < 1_000 && recent.count >= STARTS_A_SECOND) return false;
    const taken = pool.take(source.table, row, async () => {
      try {
        await source.run(row);
      } catch (error) {
        log.error(`[publisher] ${source.table === "post_replies" ? "sending a follow-up" : source.table === "plugs" ? "a plug" : "sending"} failed`, row.id, error instanceof Error ? error.message : error);
      }
    });
    if (taken) started.set(key, recent && now() - recent.at < 1_000 ? { at: recent.at, count: recent.count + 1 } : { at: now(), count: 1 });
    return taken;
  }

  async function fill() {
    const at = iso(now());
    for (const [key, recent] of started) if (now() - recent.at >= 1_000) started.delete(key);
    for (const source of sources) {
      for (let round = 0; round < sendsAtOnce && pool.free > 0 && !stopped; round++) {
        let rows;
        try {
          rows = await source.due(at, pool.busy());
        } catch (error) {
          log.error(`[publisher] couldn't look for due ${source.table}`, error instanceof Error ? error.message : error);
          break;
        }
        let count = 0;
        for (const row of rows ?? []) {
          if (!pool.free || stopped) break;
          if (start(source, row)) count++;
        }
        if (!count) break;
      }
    }
  }

  let filling = null;
  let refill = false;

  // Never two fills at once: one asked for during another runs again after it, so a lane freed
  // meanwhile is filled. The last look and letting go happen in one step, so no ask falls between.
  function dispatch() {
    if (filling) {
      refill = true;
      return filling;
    }
    filling = (async () => {
      await null;
      try {
        do {
          refill = false;
          await fill();
        } while (refill && !stopped);
      } finally {
        filling = null;
      }
    })();
    return filling;
  }

  let passing = null;
  let passAgain = false;

  async function passOnce() {
    const planned = await plan().then(
      () => true,
      (error) => {
        log.error("[publisher] planning failed", error);
        return false;
      },
    );
    const at = iso(now());
    // Sends cut off by a restart: an upload that can carry on does; anything else may have gone out. The ones going here aren't.
    const cut = await db.abandonStale(iso(now() - STALE_SEND_MS), at, pool.goingIn("post_deliveries")).catch((error) => log.error("[publisher] couldn't settle cut-off sends", error));
    for (const row of cut ?? []) await cutOff(row);
    await replies.housekeep(pool.goingIn("post_replies")).catch((error) => log.error("[publisher] couldn't settle cut-off follow-ups", error instanceof Error ? error.message : error));
    await vault.saveRenewed?.();
    return planned;
  }

  // Passes don't overlap: one asked for during another runs once it ends. True only when it planned,
  // so health turns red when planning keeps failing.
  function pass() {
    if (passing) {
      passAgain = true;
      return passing;
    }
    passing = (async () => {
      await null;
      try {
        let planned;
        do {
          passAgain = false;
          planned = await passOnce();
          void dispatch();
        } while (passAgain && !stopped);
        return planned;
      } finally {
        passing = null;
      }
    })();
    return passing;
  }

  const idle = () => pool.idle(() => filling ?? passing);

  // For tests; the service runs pass and dispatch on their own timers.
  async function tick() {
    const planned = await pass();
    await dispatch();
    await idle();
    return planned;
  }

  async function stop(ms) {
    stopped = true;
    let timer;
    await Promise.race([idle(), new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
    clearTimeout(timer);
    // Passes have stopped, and a renewed login not yet saved is lost with this process.
    await vault.saveRenewed?.().catch((error) => log.error("[publisher] couldn't save a renewed login on the way out", error));
    return !pool.going;
  }

  return { tick, pass, dispatch, stop, nextRun: () => nextDue, plan, sweep, request, adopt, pool, memory };
}
