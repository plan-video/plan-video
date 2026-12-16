import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";

import { createApi } from "./api.mjs";
import { PublishError } from "./errors.mjs";
import { fakeDb } from "./fake-db.mjs";
import { createX, hasLink } from "./networks/x.mjs";
import { OVER_MONTH, X_LINK_POSTS_BY_LEVEL, X_POSTS_BY_LEVEL, byLevel, createPlanLimits, refusedByPlan } from "./plans.mjs";
import { createWorker } from "./worker.mjs";

const T0 = Date.parse("2026-10-16T12:00:00Z");
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

function setup(level = 2) {
  let clock = T0;
  const users = [{ id: "u1", access_level: level }];
  const db = fakeDb({ users });
  const limits = createPlanLimits({ db, now: () => clock, log: { error() {} } });
  const made = (count, ago, link = false) => {
    const at = new Date(clock - ago).toISOString();
    for (let index = 0; index < count; index++) {
      db.tables.publisher_uploads.push({ user_id: "u1", platform: "x", at });
      if (link) db.tables.publisher_uploads.push({ user_id: "u1", platform: "xlink", at });
    }
  };
  return { db, limits, made, users, advance: (ms) => (clock += ms) };
}

const refusal = async (promise) => {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof PublishError);
    return error;
  }
  assert.fail("it was allowed");
};

test("links are found with or without https://, and file names aren't links", () => {
  for (const text of ["See https://plan.video", "www.example.com", "out now on plan.video!", "shop at example.co.uk/sale", "(example.com)", "Visit Plan.Video."]) {
    assert.equal(hasLink(text), true, text);
  }
  for (const text of ["Just words.", "Built with Next.js and Node.js", "read notes.md", "e.g. this", "U.S. news", "v1.2.3 is out", "3.14 is pi", "@someone.else", "#tag.here", "end.", "clip.mp4"]) {
    assert.equal(hasLink(text), false, text);
  }
});

test("Free can't post to X at all", async () => {
  const { limits } = setup(1);
  const error = await refusal(limits.xAllowed("u1", false));
  assert.equal(error.retry, false);
  assert.match(error.message, /paid plan/);
});

test("an owner without a plan row is on Free", async () => {
  const { limits, users } = setup();
  users.length = 0;
  await refusal(limits.xAllowed("u1", false));
});

test("Creator posts up to 150 times in 30 days, and the post fails past that", async () => {
  const { limits, made, advance } = setup(2);
  made(149, 20 * DAY);
  await limits.xAllowed("u1", false);
  made(1, 10 * DAY);
  const error = await refusal(limits.xAllowed("u1", false));
  assert.equal(error.retry, false);
  assert.equal(error.until, null);
  assert.match(error.message, /150 times in 30 days.*in 10 days/);
  advance(10 * DAY + HOUR);
  await limits.xAllowed("u1", false);
});

test("links have their own, much smaller limit", async () => {
  const { limits, made } = setup(2);
  made(9, 2 * DAY, true);
  await limits.xAllowed("u1", true);
  made(1, DAY, true);
  const error = await refusal(limits.xAllowed("u1", true));
  assert.equal(error.retry, false);
  assert.match(error.message, /10 X posts with a link in 30 days.*Take the link out.*in 28 days/);
  await limits.xAllowed("u1", false);
});

test("a free trial posts to X up to 25 times, 5 with links, whatever the plan, until it ends", async () => {
  const { limits, made, users, advance } = setup(4);
  users[0].trial_until = new Date(T0 + 2 * DAY).toISOString();
  made(4, HOUR, true);
  await limits.xAllowed("u1", true);
  made(1, HOUR, true);
  assert.match((await refusal(limits.xAllowed("u1", true))).message, /free trial posts up to 5 X posts with a link/);
  made(20, HOUR);
  const error = await refusal(limits.xAllowed("u1", false));
  assert.equal(error.retry, false);
  assert.match(error.message, /free trial posts to X up to 25 times/);
  assert.deepEqual((await limits.usage("u1")).x.posts.most, 25);
  assert.equal((await limits.usage("u1")).trialUntil, users[0].trial_until, "the composer needs to know when the full number starts");

  advance(2 * DAY + HOUR);
  await limits.xAllowed("u1", true);
  assert.deepEqual((await limits.usage("u1")).x.posts.most, 800);
  assert.equal((await limits.usage("u1")).trialUntil, null);
});

test("every plan limit's refusal is told apart from a network failing, for the admin page", async () => {
  const messages = [OVER_MONTH];
  const free = setup(1);
  messages.push((await refusal(free.limits.xAllowed("u1", false))).message);
  const trial = setup(2);
  trial.users[0].trial_until = new Date(T0 + DAY).toISOString();
  trial.made(5, HOUR, true);
  messages.push((await refusal(trial.limits.xAllowed("u1", true))).message);
  trial.made(20, HOUR);
  messages.push((await refusal(trial.limits.xAllowed("u1", false))).message);
  const paid = setup(2);
  paid.made(10, HOUR, true);
  messages.push((await refusal(paid.limits.xAllowed("u1", true))).message);
  paid.made(140, HOUR);
  messages.push((await refusal(paid.limits.xAllowed("u1", false))).message);
  assert.equal(new Set(messages).size, 6);
  for (const message of messages) assert.ok(refusedByPlan(message), message);

  for (const message of ["X couldn't process this file.", "X login expired. Connect the account again in Connections.", "The post was deleted before it went out.", null]) {
    assert.equal(refusedByPlan(message), false, String(message));
  }
});

test("while a trial's first charge is owed, X posts go out with the trial's 25 and 5, for 15 days at most", async () => {
  const { limits, made, users, advance } = setup(1);
  users[0].trial_until = new Date(T0 - DAY).toISOString();
  made(4, HOUR, true);
  await limits.xAllowed("u1", true);
  made(1, HOUR, true);
  assert.match((await refusal(limits.xAllowed("u1", true))).message, /5 X posts with a link/);
  made(20, HOUR);
  assert.match((await refusal(limits.xAllowed("u1", false))).message, /up to 25 times/);
  assert.equal((await limits.usage("u1")).level, 1);

  users[0].trial_until = new Date(T0 - 14 * DAY).toISOString();
  advance(DAY);
  assert.match((await refusal(limits.xAllowed("u1", false))).message, /paid plan/);
});

test("a trial that can't be read leaves the plan's X posts as they are", async () => {
  const { db, made } = setup(2);
  const limits = createPlanLimits({ db, now: () => T0, log: { error() {} } });
  db.selectOne = async () => {
    throw new Error("column user_data.trial_until does not exist");
  };
  made(30, HOUR);
  await limits.xAllowed("u1", false);
});

test("each plan gets more, and the numbers can be set in publisher.env", async () => {
  assert.deepEqual(X_POSTS_BY_LEVEL, { 1: 0, 2: 150, 3: 400, 4: 800 });
  assert.deepEqual(X_LINK_POSTS_BY_LEVEL, { 1: 0, 2: 10, 3: 25, 4: 40 });
  assert.deepEqual(byLevel("0,100", X_POSTS_BY_LEVEL), { 1: 0, 2: 100, 3: 400, 4: 800 });
  assert.deepEqual(byLevel(",,,5000", X_POSTS_BY_LEVEL), { 1: 0, 2: 150, 3: 400, 4: 1000 });

  const { db, made } = setup(3);
  const limits = createPlanLimits({ db, now: () => T0, log: { error() {} }, x: { posts: byLevel("0,150,2", X_POSTS_BY_LEVEL), links: X_LINK_POSTS_BY_LEVEL } });
  made(2, HOUR);
  await refusal(limits.xAllowed("u1", false));
});

test("a plan set to no links refuses any post with one", async () => {
  const { db } = setup(2);
  const limits = createPlanLimits({ db, now: () => T0, log: { error() {} }, x: { posts: X_POSTS_BY_LEVEL, links: { 1: 0, 2: 0, 3: 0, 4: 0 } } });
  assert.match((await refusal(limits.xAllowed("u1", true))).message, /doesn't post links/);
  await limits.xAllowed("u1", false);
});

test("past 50 today the post waits for one to free up, instead of failing", async () => {
  const { limits, made } = setup(4);
  made(49, 5 * HOUR);
  await limits.xAllowed("u1", false);
  made(1, HOUR);
  const error = await refusal(limits.xAllowed("u1", false));
  assert.equal(error.retry, true);
  assert.equal(error.until, T0 - 5 * HOUR + DAY);
});

test("a count that can't be read stops the post", async () => {
  const { db, limits } = setup(2);
  db.uploadsSince = async () => {
    throw new PublishError("The database didn't answer.", { retry: true });
  };
  assert.equal((await refusal(limits.xAllowed("u1", false))).retry, true);
});

test("X's counts are kept 31 days, YouTube's two", async () => {
  const { db, limits, made } = setup(2);
  made(1, 30 * DAY, true);
  made(1, 32 * DAY);
  db.tables.publisher_uploads.push({ user_id: "u1", platform: "youtube", at: new Date(T0 - 3 * DAY).toISOString() });
  await limits.prune();
  assert.deepEqual(db.tables.publisher_uploads.map((row) => row.platform).sort(), ["x", "xlink"]);
});

function realX(t, context) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    asked.push({ url: String(url), body: init.body });
    return Response.json({ data: { id: "1001" } });
  });
  return { x: createX({ limits: context.limits, log: { error() {} } }), asked };
}

const send = (x, description) => x.send({ post: { description }, session: { accessToken: "a" }, files: [], media: {}, delivery: { user_id: "u1" } });

test("each post X makes is counted, and once more when it has a link", async (t) => {
  const context = setup(2);
  const { x, asked } = realX(t, context);
  assert.equal((await send(x, "Plain words")).state, "sent");
  assert.equal((await send(x, "New video at plan.video")).state, "sent");
  assert.equal(asked.length, 2);
  assert.deepEqual(context.db.tables.publisher_uploads.map((row) => row.platform), ["x", "x", "xlink"]);
});

test("a post over the limit never reaches X", async (t) => {
  const context = setup(2);
  context.made(10, DAY, true);
  const { x, asked } = realX(t, context);
  await refusal(send(x, "https://example.com"));
  assert.equal(asked.length, 0);
});

test("two posts at once can't both take the last one left", async (t) => {
  const context = setup(2);
  context.made(149, 2 * DAY);
  const { x, asked } = realX(t, context);
  const results = await Promise.allSettled([send(x, "One"), send(x, "Two")]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(asked.length, 1);
});

test("a post X may have made without saying so still counts", async (t) => {
  const context = setup(2);
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("fetch failed");
  });
  const x = createX({ limits: context.limits, log: { error() {} } });
  await refusal(send(x, "Words"));
  assert.equal(context.db.tables.publisher_uploads.length, 1);
});

test("the worker holds a post past today's limit until one frees up, without using a try", async () => {
  const at = new Date(T0 + 10 * 60_000);
  const posts = [
    {
      user_id: "u1",
      workspace_id: "w1",
      time_zone: "UTC",
      connections: [{ id: "x1", platform: "x" }],
      post: { id: "p", day: at.toISOString().slice(0, 10), start: at.toISOString().slice(11, 16), timeZone: "UTC", status: "scheduled", platforms: ["x"], description: "Hi" },
    },
  ];
  let clock = T0;
  const db = fakeDb({ posts, users: [{ id: "u1", access_level: 2 }] });
  const until = T0 + 5 * HOUR;
  const worker = createWorker({
    db,
    vault: { fresh: async () => ({ session: {} }) },
    media: { postFile: async () => null },
    networks: {
      x: {
        needsFile: false,
        async send() {
          throw new PublishError("Today's are used.", { retry: true, until });
        },
      },
    },
    now: () => clock,
    log: { error() {} },
  });
  await worker.tick();
  clock += 15 * 60_000;
  await worker.tick();
  const [row] = db.tables.post_deliveries.filter((item) => item.post_id === "p");
  assert.equal(row.state, "queued");
  assert.equal(row.attempts, 0);
  assert.equal(row.error, "Today's are used.");
  assert.equal(Date.parse(row.next_at), until);
});

test("who can reply and the community go out with the post, on every path it can be made", async (t) => {
  const tweets = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (String(url).endsWith("/initialize")) return Response.json({ data: { id: "55" } });
    if (String(url).endsWith("/finalize")) return Response.json({ data: { processing_info: { state: "pending" } } });
    if (String(url).includes("/append")) return Response.json({});
    tweets.push(JSON.parse(init.body));
    return Response.json({ data: { id: "202" } });
  });
  const x = createX({ limits: { xAllowed: async () => {}, countX: async () => {} } });
  const session = { accessToken: "a" };
  const delivery = { user_id: "u1", publish_id: "55" };
  const words = (settings) => x.send({ post: { description: "Hi", x: settings }, session, files: [], delivery });

  await words(undefined);
  await words({ replies: "everyone", community: "" });
  await words({ replies: "__proto__", community: "" });
  await words({ replies: "following", community: "" });
  await words({ replies: "mentioned", community: "" });
  await words({ replies: "everyone", community: "https://x.com/i/communities/1234567890" });
  await words({ replies: "following", community: "1234567890" });
  assert.deepEqual(tweets, [
    { text: "Hi" },
    { text: "Hi" },
    { text: "Hi" },
    { text: "Hi", reply_settings: "following" },
    { text: "Hi", reply_settings: "mentionedUsers" },
    { text: "Hi", community_id: "1234567890" },
    { text: "Hi", community_id: "1234567890" },
  ]);

  tweets.length = 0;
  await x.publish({ post: { description: "Video", x: { replies: "following", community: "" } }, session, delivery });
  assert.deepEqual(tweets, [{ text: "Video", media: { media_ids: ["55"] }, reply_settings: "following" }]);

  tweets.length = 0;
  await x.reply({ session, text: "More", root: "100", parent: "101", delivery });
  assert.deepEqual(tweets, [{ text: "More", reply: { in_reply_to_tweet_id: "101" } }]);
});

test("a community X wouldn't recognise fails the post instead of sending it to the timeline", async (t) => {
  const asked = t.mock.method(globalThis, "fetch", async () => Response.json({ data: { id: "1" } }));
  const x = createX({ limits: { xAllowed: async () => {}, countX: async () => {} } });
  const post = { description: "Hi", x: { replies: "everyone", community: "x.com/somewhere" } };
  const file = { kind: "video", size: 1, type: "video/mp4", key: "k" };
  const delivery = { user_id: "u1", publish_id: "55" };
  await assert.rejects(x.send({ post, session: { accessToken: "a" }, files: [], delivery }), /community/);
  await assert.rejects(x.send({ post, session: { accessToken: "a" }, files: [file], delivery }), /community/);
  await assert.rejects(x.publish({ post, session: { accessToken: "a" }, delivery }), /community/);
  for (const community of ["https://x.com/i/communities/12345oops", "https://x.com/i/communities/12345/extra", "https://netflix.com/i/communities/12345", "x.com/i/communities/12345 and more"]) {
    await assert.rejects(x.send({ post: { description: "Hi", x: { replies: "everyone", community } }, session: { accessToken: "a" }, files: [], delivery }), /community/, community);
  }
  assert.equal(asked.mock.callCount(), 0);
});

test("usage counts what xAllowed counts, and says when the oldest frees up", async () => {
  const { db, limits, made } = setup(2);
  made(3, 29 * DAY, true);
  made(2, 2 * HOUR);
  made(1, 31 * DAY);
  db.tables.publisher_uploads.push({ user_id: "u1", platform: "youtube", at: new Date(T0 - HOUR).toISOString() }, { user_id: "u1", platform: "youtube", at: new Date(T0 - 25 * HOUR).toISOString() });

  const usage = await limits.usage("u1");
  assert.equal(usage.level, 2);
  assert.deepEqual(usage.x.posts, { used: 5, most: X_POSTS_BY_LEVEL[2], freesAt: new Date(T0 + DAY).toISOString() });
  assert.deepEqual(usage.x.links, { used: 3, most: X_LINK_POSTS_BY_LEVEL[2], freesAt: new Date(T0 + DAY).toISOString() });
  assert.deepEqual(usage.x.today, { used: 2, most: 50, freesAt: new Date(T0 + 22 * HOUR).toISOString() });
  assert.deepEqual(usage.youtube, { used: 1, most: 50, freesAt: new Date(T0 + 23 * HOUR).toISOString() });
});

test("usage on Free has no X to count, and the day's YouTube share", async () => {
  const { limits, users } = setup(1);
  users.length = 0;
  const usage = await limits.usage("u1");
  assert.equal(usage.level, 1);
  assert.deepEqual(usage.x.posts, { used: 0, most: 0, freesAt: null });
  assert.deepEqual(usage.x.today, { used: 0, most: 0, freesAt: null });
  assert.deepEqual(usage.youtube, { used: 0, most: 3, freesAt: null });
});

test("the usage route answers only about the person signed in, whoever the body names", async () => {
  const { db, limits, made, users } = setup(2);
  users.push({ id: "u2", access_level: 4 });
  made(4, HOUR);
  const api = createApi({ env: {}, vault: {}, worker: {}, kick: () => undefined, users: {
      from: async (req) => ({ id: req.headers.authorization.slice(7) }),
      agent: async (req) => (req.headers.authorization.startsWith("Bearer agent:") ? { user: { id: req.headers.authorization.slice(13) } } : null),
    },
    limits: {},
    planLimits: limits,
    db,
  });
  const ask = async (person, body) => {
    const req = Object.assign(new Readable({ read() {} }), { method: "POST", headers: { authorization: `Bearer ${person}` } });
    req.push(JSON.stringify(body));
    req.push(null);
    let text = "";
    await api(req, { writeHead() {}, end: (out) => (text = out) }, "/api/publisher/usage");
    return JSON.parse(text);
  };
  const own = await ask("u1", {});
  assert.equal(own.x.posts.used, 4);
  const other = await ask("u2", { userId: "u1", team: { owner: "u1", workspace: "default" } });
  assert.equal(other.level, 4);
  assert.equal(other.x.posts.used, 0);
  // An agent asks for the person it speaks for, so it can tell whether a post still fits the plan.
  assert.equal((await ask("agent:u2", {})).level, 4);
});
