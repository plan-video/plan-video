import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { connectWithin, createAccountLimits } from "./accounts.mjs";
import { PublishError } from "./errors.mjs";
import { fakeDb } from "./fake-db.mjs";
import { OVER_MONTH, createPlanLimits, uploadsPerDay } from "./plans.mjs";
import { youtube as realYouTube } from "./networks/youtube.mjs";
import { createWorker } from "./worker.mjs";

/** One turn of the event loop, so the promises already settled run first. */
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const T0 = Date.parse("2026-10-12T16:00:00Z");
const HOUR = 60 * 60_000;
const VIDEO = { key: "posts/u1/v", size: 10, type: "video/mp4", kind: "video" };

const post = (id, hours, extra = {}) => {
  const at = new Date(T0 + hours * HOUR);
  return {
    user_id: "u1",
    workspace_id: "w1",
    time_zone: "UTC",
    connections: [
      { id: "tt1", platform: "tiktok" },
      { id: "yt1", platform: "youtube" },
    ],
    post: { id, day: at.toISOString().slice(0, 10), start: at.toISOString().slice(11, 16), timeZone: "UTC", status: "scheduled", platforms: ["tiktok"], ...extra },
  };
};

function setup({ posts = [], level = 1, youtube, networks, media, session = {} } = {}) {
  let clock = T0;
  const users = [{ id: "u1", access_level: level }];
  const db = fakeDb({ posts, users });
  const calls = [];
  const failing = new Map();
  const network = (name) => ({
    needsFile: true,
    async send(ctx) {
      calls.push({ name, post: ctx.post.id });
      if (failing.has(ctx.post.id)) throw failing.get(ctx.post.id)();
      // Like the real one, YouTube's upload address is kept as soon as it's given.
      if (name === "youtube" && !ctx.delivery.publish_id) await ctx.progress(`upload:https://www.googleapis.com/upload/youtube/v3/videos?upload_id=${ctx.post.id}`);
      return { state: "sent", publishId: `${name}-${ctx.post.id}` };
    },
  });
  const planLimits = createPlanLimits({ db, now: () => clock, log: { error() {} }, ...(youtube ? { youtube } : {}) });
  const worker = createWorker({
    db,
    vault: { fresh: async () => ({ session }) },
    media: media ?? { postFile: async (_user, id) => ({ ...VIDEO, id }) },
    networks: { tiktok: network("tiktok"), youtube: network("youtube"), ...networks },
    planLimits,
    now: () => clock,
    log: { error() {} },
  });
  return {
    db,
    worker,
    calls,
    failing,
    planLimits,
    users,
    setLevel: (next) => (users[0].access_level = next),
    advance: (ms) => (clock += ms),
    rowsOf: (id) => db.tables.post_deliveries.filter((row) => row.post_id === id),
  };
}

async function runUntil(context, hours) {
  await context.worker.tick();
  const steps = Math.ceil((hours * HOUR) / (5 * 60_000));
  for (let index = 0; index < steps; index++) {
    context.advance(5 * 60_000);
    await context.worker.tick();
  }
}

/** Sends the owner made earlier, due `hoursAgo` before now. */
function sentEarlier(context, count, hoursAgo, extra = {}) {
  for (let index = 0; index < count; index++) {
    const due = new Date(T0 - hoursAgo * HOUR).toISOString();
    context.db.tables.post_deliveries.push({ id: `old-${hoursAgo}-${index}`, user_id: "u1", workspace_id: "w1", post_id: `old${index}`, occurrence: "once", platform: "tiktok", connection_id: "tt1", state: "sent", publish_id: `old${index}`, due_at: due, ...extra });
  }
}

test("a Free owner's 11th post in 30 days doesn't go out, whichever account it's on", async () => {
  const posts = Array.from({ length: 11 }, (_, index) => post(`p${index}`, 1 + index * 0.1, { platforms: [index % 2 ? "youtube" : "tiktok"] }));
  const context = setup({ posts, youtube: { 1: 100 } });
  await runUntil(context, 3);
  assert.equal(context.calls.length, 10);
  const [last] = context.rowsOf("p10");
  assert.equal(last.state, "failed");
  assert.equal(last.error, OVER_MONTH);
});

test("a post to two accounts counts twice, and a paid plan has no limit", async () => {
  const posts = () => Array.from({ length: 6 }, (_, index) => post(`p${index}`, 1 + index * 0.1, { platforms: ["tiktok", "youtube"] }));
  const free = setup({ posts: posts(), youtube: { 1: 100 } });
  await runUntil(free, 2);
  assert.equal(free.calls.length, 10);
  assert.deepEqual(free.rowsOf("p5").map((row) => row.error), [OVER_MONTH, OVER_MONTH]);

  const paid = setup({ posts: posts(), level: 2 });
  await runUntil(paid, 2);
  assert.equal(paid.calls.length, 12);
});

test("a send that fails uses none of the month, and one that went out 30 days ago no longer counts", async () => {
  const posts = Array.from({ length: 2 }, (_, index) => post(`p${index}`, 1 + index * 0.1));
  const context = setup({ posts });
  sentEarlier(context, 8, 24);
  sentEarlier(context, 5, 30 * 24 + 1);
  sentEarlier(context, 3, 48, { state: "failed", publish_id: null });
  context.failing.set("p0", () => new PublishError("TikTok turned it down."));
  await runUntil(context, 2);
  assert.equal(context.rowsOf("p0")[0].error, "TikTok turned it down.");
  assert.equal(context.rowsOf("p1")[0].state, "sent");
  assert.equal((await context.planLimits.usage("u1")).posts.used, 9);
});

test("two sends at once can't both take the month's last post", { timeout: 10_000 }, async () => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let sends = 0;
  const holding = { needsFile: false, send: async () => (sends++, await held, { state: "sent", publishId: `sent-${sends}` }) };
  const context = setup({ posts: [post("both", 0.1, { platforms: ["tiktok", "youtube"] })], youtube: { 1: 100 }, networks: { tiktok: holding, youtube: holding } });
  sentEarlier(context, 9, 24);
  // The first send stays at the network until both have been checked.
  const allowed = context.planLimits.postAllowed;
  let checks = 0;
  context.planLimits.postAllowed = async (row) => {
    try {
      return await allowed(row);
    } finally {
      if (++checks === 2) release();
    }
  };
  await runUntil(context, 0.2);
  assert.equal(sends, 1);
  assert.deepEqual(context.rowsOf("both").map((row) => row.state).sort(), ["failed", "sent"]);
});

test("Post now is refused once the month's posts are used, and goes again after an upgrade", async () => {
  const context = setup({ posts: [post("now", 5)] });
  sentEarlier(context, 10, 24);
  await assert.rejects(context.worker.request("u1", "now"), { message: OVER_MONTH });
  context.setLevel(2);
  await context.worker.request("u1", "now");
  await context.worker.tick();
  assert.deepEqual(context.calls.map((call) => call.post), ["now"]);
});

test("while a trial's first charge is owed, what was scheduled goes out as in the trial, for 15 days at most", async () => {
  const posts = [...Array.from({ length: 11 }, (_, index) => post(`p${index}`, 1 + index * 0.1)), ...Array.from({ length: 4 }, (_, index) => post(`v${index}`, 1 + index * 0.01, { platforms: ["youtube"] }))];
  const context = setup({ posts });
  context.users[0].trial_until = new Date(T0 - 24 * HOUR).toISOString();
  await runUntil(context, 3);
  assert.equal(context.calls.length, 15);
  assert.ok(posts.every((one) => context.rowsOf(one.post.id)[0].state === "sent"));
  assert.equal(await context.planLimits.plugsAllowed("u1"), true);
  // Post now is a new send, so it's held to Free.
  context.db.posts.push(post("now", 5));
  await assert.rejects(context.worker.request("u1", "now"), { message: OVER_MONTH });

  context.advance(15 * 24 * HOUR);
  context.db.posts.push(post("late", 15 * 24 + 4));
  await runUntil(context, 2);
  assert.equal(context.rowsOf("late")[0].error, OVER_MONTH);
  assert.equal(await context.planLimits.plugsAllowed("u1"), false);
});

test("an upload the network already started carries on though the month is used meanwhile", async () => {
  const context = setup();
  sentEarlier(context, 10, 24);
  const row = { id: "r1", user_id: "u1", state: "sending" };
  await context.planLimits.postAllowed({ ...row, publish_id: "upload:https://example.com/upload" });
  await assert.rejects(context.planLimits.postAllowed({ ...row, publish_id: null }), { message: OVER_MONTH });
});

test("usage tells a Free owner what's used of the month and when the oldest stops counting", async () => {
  const context = setup();
  sentEarlier(context, 2, 24);
  sentEarlier(context, 1, 30 * 24 + 1);
  const { posts } = await context.planLimits.usage("u1");
  assert.deepEqual(posts, { used: 2, most: 10, freesAt: new Date(T0 - 24 * HOUR + 30 * 24 * HOUR).toISOString(), sent: [new Date(T0 - 24 * HOUR).toISOString(), new Date(T0 - 24 * HOUR).toISOString()] });
  context.setLevel(2);
  assert.equal((await context.planLimits.usage("u1")).posts, null);
});

test("a Free owner's YouTube uploads wait once the day's share is used, then go", async () => {
  const posts = Array.from({ length: 4 }, (_, index) => post(`v${index}`, 0.1 + index * 0.01, { platforms: ["youtube"] }));
  const context = setup({ posts });
  await runUntil(context, 0.5);
  assert.equal(context.calls.length, 3);
  const [waiting] = context.rowsOf("v3");
  assert.equal(waiting.state, "queued");
  assert.equal(waiting.attempts, 0);
  assert.match(waiting.error, /up to 3 YouTube videos a day/);
  await runUntil(context, 24);
  assert.equal(context.rowsOf("v3")[0].state, "sent");
  assert.equal(context.calls.length, 4);
  assert.equal(context.db.tables.publisher_uploads.length, 4);
});

test("a YouTube upload waiting for the day's share, then moved later, drops the reason it waited", async () => {
  const posts = Array.from({ length: 4 }, (_, index) => post(`v${index}`, 0.1 + index * 0.01, { platforms: ["youtube"] }));
  const context = setup({ posts });
  await runUntil(context, 0.5);
  assert.match(context.rowsOf("v3")[0].error, /up to 3 YouTube videos a day/);
  const later = new Date(T0 + 48 * HOUR);
  Object.assign(posts[3].post, { day: later.toISOString().slice(0, 10), start: later.toISOString().slice(11, 16) });
  await runUntil(context, 25);
  const [moved] = context.rowsOf("v3");
  assert.equal(moved.state, "queued");
  assert.equal(moved.error, null);
  assert.equal(moved.due_at, later.toISOString());
  assert.equal(context.calls.length, 3);
});

test("a YouTube upload an earlier try started carries on without taking another", async () => {
  const context = setup({ posts: [post("v", 0.1, { platforms: ["youtube"] })] });
  const planLimits = { postAllowed: async () => undefined, postDone() {}, uploadWait: async () => assert.fail("checked again"), countUpload: async () => assert.fail("counted again") };
  const worker = createWorker({
    db: context.db,
    vault: { fresh: async () => ({ session: {} }) },
    media: { postFile: async (_user, id) => ({ ...VIDEO, id }) },
    networks: { youtube: { needsFile: true, send: async () => ({ state: "sent", publishId: "done" }) } },
    planLimits,
    now: () => T0 + HOUR,
    log: { error() {} },
  });
  await worker.plan();
  context.db.tables.post_deliveries[0].publish_id = "upload:https://upload.test/1";
  await worker.tick();
  assert.equal(context.db.tables.post_deliveries[0].state, "sent");
});

test("a YouTube upload that fails before YouTube starts it doesn't use up the day's uploads", async () => {
  const posts = [post("bad", 0.1, { platforms: ["youtube"] }), ...Array.from({ length: 3 }, (_, index) => post(`v${index}`, 2 + index * 0.01, { platforms: ["youtube"] }))];
  const context = setup({ posts });
  context.failing.set("bad", () => new PublishError("Couldn't reach YouTube. Trying again soon.", { retry: true }));
  await runUntil(context, 3);
  const [bad] = context.rowsOf("bad");
  assert.equal(bad.state, "failed");
  assert.equal(bad.attempts, 4);
  assert.equal(context.calls.filter((call) => call.post === "bad").length, 4);
  for (const id of ["v0", "v1", "v2"]) assert.equal(context.rowsOf(id)[0].state, "sent");
  assert.equal(context.db.tables.publisher_uploads.length, 3);
});

function realYouTubeSetup(t, posts, answer) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    asked.push({ url: String(url), method: init.method ?? "GET", range: init.headers?.["Content-Range"] });
    return answer(asked.at(-1), asked.length);
  });
  const context = setup({
    posts,
    networks: { youtube: realYouTube },
    media: { postFile: async (_user, id) => ({ ...VIDEO, id }), stream: async (_key, [start, end]) => ReadableStream.from([Buffer.alloc(end - start + 1)]) },
    session: { accessToken: "ya29.test" },
  });
  return { ...context, asked };
}

const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc";
const started = () => new Response(null, { status: 200, headers: { location: UPLOAD } });

test("YouTube out of reach on every try uses none of the day's uploads", async (t) => {
  const context = realYouTubeSetup(t, [post("v", 0.1, { platforms: ["youtube"], title: "Clip" })], async () => {
    throw new TypeError("fetch failed");
  });
  await runUntil(context, 2);
  const [row] = context.rowsOf("v");
  assert.equal(row.state, "failed");
  assert.equal(row.attempts, 4);
  assert.equal(context.asked.length, 4);
  assert.equal(context.db.tables.publisher_uploads.length, 0);
});

test("YouTube refusing to start the upload uses none of the day's uploads", async (t) => {
  const context = realYouTubeSetup(t, [post("v", 0.1, { platforms: ["youtube"], title: "Clip" })], async () =>
    Response.json({ error: { message: "The request cannot be completed because you have exceeded your quota." } }, { status: 403 }),
  );
  await runUntil(context, 1);
  assert.equal(context.rowsOf("v")[0].state, "failed");
  assert.equal(context.db.tables.publisher_uploads.length, 0);
});

test("an upload YouTube started counts once, though it takes another try to finish", async (t) => {
  const context = realYouTubeSetup(t, [post("v", 0.1, { platforms: ["youtube"], title: "Clip" })], async (request, count) => {
    if (count === 1) return started();
    if (count === 2) throw new TypeError("socket hang up");
    if (request.range === "bytes */10") return new Response(null, { status: 308 });
    if (request.method === "GET") return Response.json({ items: [{ status: { uploadStatus: "processed", privacyStatus: "public" } }] });
    return Response.json({ id: "vid1" }, { status: 200 });
  });
  await runUntil(context, 1);
  const [row] = context.rowsOf("v");
  assert.equal(row.state, "sent");
  assert.equal(row.attempts, 2);
  assert.equal(row.url, "https://www.youtube.com/watch?v=vid1");
  assert.equal(context.db.tables.publisher_uploads.length, 1);
});

test("a Free owner with the day's uploads used doesn't ask YouTube at all", async (t) => {
  const context = realYouTubeSetup(t, [post("v", 0.1, { platforms: ["youtube"], title: "Clip" })], async () => assert.fail("asked YouTube"));
  for (let index = 0; index < 3; index++) context.db.tables.publisher_uploads.push({ user_id: "u1", platform: "youtube", at: new Date(T0 - HOUR).toISOString() });
  await runUntil(context, 1);
  const [row] = context.rowsOf("v");
  assert.equal(row.state, "queued");
  assert.equal(row.attempts, 0);
  assert.equal(context.db.tables.publisher_uploads.length, 3);
});

test("uploads a day can be set per plan, with defaults for anything left out", () => {
  assert.deepEqual(uploadsPerDay("5,20"), { 1: 5, 2: 20, 3: 100, 4: 200 });
  assert.deepEqual(uploadsPerDay(undefined), { 1: 3, 2: 50, 3: 100, 4: 200 });
  assert.deepEqual(uploadsPerDay("x,,0"), { 1: 3, 2: 50, 3: 0, 4: 200 });
});

test("old uploads are pruned once they no longer count", async () => {
  const context = setup();
  context.db.tables.publisher_uploads.push({ user_id: "u1", platform: "youtube", at: new Date(T0 - 3 * 24 * HOUR).toISOString() });
  context.db.tables.publisher_uploads.push({ user_id: "u1", platform: "youtube", at: new Date(T0 - HOUR).toISOString() });
  await context.planLimits.prune();
  assert.equal(context.db.tables.publisher_uploads.length, 1);
});

const legacy = (connectionId) => ({ user_id: "u1", connection_id: connectionId, platform: "tiktok", session: { openId: "o", accessToken: "a", refreshToken: "r", expiresAt: 1 } });

function adopter(limit, found, kept = []) {
  const db = fakeDb();
  db.rpc = async () => found;
  const vault = {
    list: async () => kept.map((connectionId) => ({ connectionId, platform: "tiktok" })),
    put: async (_user, connectionId) => {
      if (!kept.includes(connectionId)) kept.push(connectionId);
    },
  };
  const worker = createWorker({ db, vault, media: {}, networks: {}, accountLimits: { limitFor: async () => limit } });
  return { worker, kept };
}

test("logins found in account state are kept only while the plan has room", async () => {
  const { worker, kept } = adopter(3, ["a", "b", "c", "d", "e"].map(legacy));
  assert.equal(await worker.adopt(), 3);
  assert.deepEqual(kept, ["a", "b", "c"]);
});

test("a login found for an account already connected is still kept when the plan is full", async () => {
  const { worker, kept } = adopter(1, [legacy("a")], ["a", "b"]);
  assert.equal(await worker.adopt(), 1);
  assert.deepEqual(kept, ["a", "b"]);
});

test("logins found in account state wait when the plan can't be read", async () => {
  const { worker, kept } = adopter(undefined, [legacy("a")]);
  assert.equal(await worker.adopt(), 0);
  assert.deepEqual(kept, []);
});

test("two connects at once can't both take the last place", async () => {
  const kept = [];
  const vault = {
    list: async () => kept.map((connectionId) => ({ connectionId })),
    put: async (connectionId) => {
      await nextTurn();
      kept.push(connectionId);
    },
  };
  const limits = createAccountLimits({ selectOne: async () => ({ access_level: 1 }) });
  kept.push("a", "b");
  const connect = (id) => connectWithin({ vault, limits, userId: "u1", connectionId: id }, () => vault.put(id));
  const answers = await Promise.all([connect("c"), connect("d")]);
  assert.deepEqual(answers.sort(), [3, null].sort());
  assert.equal(kept.length, 3);
  const broken = connectWithin({ vault, limits: undefined, userId: "u1", connectionId: "e" }, async () => {
    throw new Error("down");
  });
  await assert.rejects(broken);
  assert.equal(await connectWithin({ vault, limits: undefined, userId: "u1", connectionId: "e" }, async () => undefined), null);
});

// The dashboard knows a run held back by the plan by these words, to show them translated and offer Upgrade.
const DASHBOARD = new URL("../../apps/web/src/components/publish/publisher.ts", import.meta.url);
test("the dashboard has the over-the-limit message word for word", { skip: !existsSync(DASHBOARD) && "no web app here" }, () => {
  const [, text] = readFileSync(DASHBOARD, "utf8").match(/export const OVER_PLAN = msg\(\s*("(?:[^"\\]|\\.)*")/) ?? [];
  assert.equal(text && JSON.parse(text), OVER_MONTH);
});
