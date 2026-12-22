import assert from "node:assert/strict";
import test from "node:test";

import { PublishError } from "./errors.mjs";
import { fakeDb } from "./fake-db.mjs";
import { FREE_POSTS_PER_MONTH, OVER_MONTH, createPlanLimits } from "./plans.mjs";
import { GRACE_MS, LATE, MOST_ACCOUNTS, MOST_LATE_RUNS, accountsFor, createWorker, nextUuid } from "./worker.mjs";

const T0 = Date.parse("2026-10-12T16:00:00Z");
const VIDEO = { key: "posts/u1/p1", size: 10, type: "video/mp4", kind: "video" };
const picture = (id) => ({ key: `posts/u1/${id}`, size: 10, type: "image/jpeg", kind: "image" });

function setup({ posts, rules, send, check, publish, file = VIDEO, sendFrom = 0, planRows, wait = async () => {} } = {}) {
  let clock = T0;
  const stored = new Map([["p1", file]]);
  const looked = [];
  const db = fakeDb({ posts, rules });
  const calls = [];
  const published = [];
  const network = (name) => ({
    needsFile: name !== "bluesky",
    async send(ctx) {
      const keys = ctx.files.map((item) => item.key);
      calls.push({ name, post: ctx.post.id, title: ctx.post.title, connection: ctx.delivery.connection_id, file: keys[0] ?? null, files: keys });
      return send ? send(name, ctx) : { state: "sent", publishId: `${name}-id` };
    },
    async check(ctx) {
      return check ? check(name, ctx) : { state: "sent", publishId: ctx.delivery.publish_id };
    },
  });
  // Like LinkedIn and X, which make the post only once check finds the file ready.
  const linkedin = {
    ...network("linkedin"),
    needsFile: false,
    async publish(ctx) {
      published.push(ctx.delivery.id);
      return publish ? publish(ctx) : { state: "sent", publishId: "linkedin-id" };
    },
  };
  const vault = { fresh: async () => ({ platform: "x", session: { accessToken: "a" } }) };
  const media = {
    async postFile(_userId, id) {
      looked.push(id);
      const found = stored.get(id);
      return found ? { ...found, id } : null;
    },
  };
  // The service as it starts; starting another on the same database is a restart.
  const start = () =>
    createWorker({
      db,
      vault,
      media,
      networks: { tiktok: network("tiktok"), youtube: network("youtube"), bluesky: network("bluesky"), linkedin },
      sendFrom,
      planRows,
      wait,
      now: () => clock,
      log: { error() {} },
    });
  return {
    db,
    worker: start(),
    restart: start,
    calls,
    published,
    looked,
    advance: (ms) => (clock += ms),
    setClock: (time) => (clock = time),
    setFile: (next, id = "p1") => stored.set(id, next),
  };
}

const scheduled = (post = {}) => ({
  user_id: "u1",
  workspace_id: "w1",
  time_zone: "UTC",
  connections: [
    { id: "tt1", platform: "tiktok" },
    { id: "yt1", platform: "youtube" },
  ],
  post: { id: "p1", day: "2026-10-12", start: "16:00", timeZone: "UTC", status: "scheduled", platforms: ["tiktok", "youtube"], title: "Hi", ...post },
});

test("a due post goes out once to each network, however many ticks run", async () => {
  const { db, worker, calls, advance } = setup({ posts: [scheduled()] });
  await worker.tick();
  advance(30_000);
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.state), ["sent", "sent"]);
});

test("two publishers looking at the same moment send a due post once", async () => {
  const { db, worker, restart, calls } = setup({ posts: [scheduled()] });
  await Promise.all([worker.tick(), restart().tick()]);
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.state), ["sent", "sent"]);
});

test("a delivery records the files it carried, its follow-ups' too", async () => {
  const entry = scheduled({ platforms: ["bluesky"], files: ["p1", "p1_a"], thread: [{ text: "More", files: ["p1_r", "other_x"] }] });
  entry.connections = [{ id: "bs1", platform: "bluesky" }];
  const { db, worker, setFile } = setup({ posts: [entry], file: picture("p1") });
  setFile(picture("p1_a"), "p1_a");
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.deepEqual(db.tables.post_deliveries[0].files, ["p1", "p1_a", "p1_r"]);
});

test("each workspace's posts go out from its own accounts", async () => {
  const theirs = { ...scheduled({ id: "p0", title: "Theirs", platforms: ["bluesky"] }), workspace_id: "w0", connections: [{ id: "bs0", platform: "bluesky" }] };
  const { worker, calls } = setup({ posts: [theirs, scheduled()] });
  await worker.tick();
  const byNetwork = Object.fromEntries(calls.map((call) => [call.name, call]));
  assert.equal(byNetwork.tiktok.title, "Hi");
  assert.equal(byNetwork.youtube.title, "Hi");
  assert.equal(byNetwork.bluesky.title, "Theirs");
  assert.equal(byNetwork.bluesky.connection, "bs0");
});

test("Post now in a workspace sends only a post of that workspace", async () => {
  const { worker, calls } = setup({ posts: [scheduled({ start: "18:00" })] });
  await assert.rejects(worker.request("u1", "p1", "w0"), /isn't saved yet/);
  await worker.tick();
  assert.equal(calls.length, 0);
});

test("a post that isn't due yet waits", async () => {
  const { db, worker, calls } = setup({ posts: [scheduled({ start: "16:30" })] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries.length, 0);
});

test("runs due before the publisher started aren't sent", async () => {
  const { worker, calls } = setup({ posts: [scheduled()], sendFrom: T0 + 1 });
  await worker.tick();
  assert.equal(calls.length, 0);
});

test("a run that came due over a day ago, while the publisher was down, fails with a reason instead of being dropped", async () => {
  const { db, worker, calls, setClock } = setup({ posts: [scheduled()], sendFrom: T0 - 60_000 });
  setClock(T0 + 3 * GRACE_MS);
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.deepEqual(
    db.tables.post_deliveries.map((row) => [row.platform, row.state, row.error, row.due_at]),
    [
      ["tiktok", "failed", LATE, new Date(T0).toISOString()],
      ["youtube", "failed", LATE, new Date(T0).toISOString()],
    ],
  );
  await worker.request("u1", "p1");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.state), ["sent", "sent"]);
});

test("a series' runs missed while the publisher was down fail, and the ones still in time go out", async () => {
  const series = scheduled({ day: "2026-10-12", start: "16:00", recurrence: "every:1:day", platforms: ["tiktok"] });
  const { db, worker, calls, setClock } = setup({ posts: [series], sendFrom: T0 - 60_000 });
  // Down from just before the first run until an hour after the fourth: only that one is less than a day old.
  setClock(T0 + 3 * GRACE_MS + 60 * 60_000);
  await worker.tick();
  const byDay = Object.fromEntries(db.tables.post_deliveries.map((row) => [row.occurrence, [row.state, row.error]]));
  assert.deepEqual(byDay, {
    "2026-10-12": ["failed", LATE],
    "2026-10-13": ["failed", LATE],
    "2026-10-14": ["failed", LATE],
    "2026-10-15": ["sent", null],
  });
  assert.equal(calls.length, 1);
});

test("a series naming thousands of accounts with weeks of missed runs plans in moments", async () => {
  const networks = ["tiktok", "youtube", "bluesky", "linkedin"];
  const connections = networks.flatMap((platform) => Array.from({ length: 5000 }, (_, i) => ({ id: `${platform}${i}`, platform })));
  const accounts = Object.fromEntries(networks.map((platform) => [platform, Array.from({ length: 5000 }, (_, i) => `gone${i}`)]));
  const series = { ...scheduled({ day: "2026-08-13", recurrence: "every:1:day", platforms: networks, accounts }), connections };
  const { db, worker } = setup({ posts: [series], sendFrom: Date.parse("2026-08-13T00:00:00Z") });
  const started = performance.now();
  await worker.tick();
  assert.ok(performance.now() - started < 3000, `planning took ${Math.round(performance.now() - started)} ms`);
  assert.equal(db.tables.post_deliveries.length, (MOST_LATE_RUNS + 1) * networks.length);
});

test("an Agency post can name more than a hundred accounts on one network", async () => {
  const many = Array.from({ length: 150 }, (_, i) => `tt${i}`);
  const connections = [...many.map((id) => ({ id, platform: "tiktok" })), { id: "yt1", platform: "youtube" }];
  const { worker, calls } = setup({ posts: [{ ...scheduled({ accounts: { tiktok: many, youtube: ["yt1"] } }), connections }] });
  await worker.tick();
  assert.equal(calls.length, 151);
});

test("a post naming more accounts than any plan has fails on every network with a reason", async () => {
  const many = (count) => Array.from({ length: count }, (_, i) => `tt${i}`);
  const connections = [...many(MOST_ACCOUNTS).map((id) => ({ id, platform: "tiktok" })), { id: "yt1", platform: "youtube" }];
  const { db, worker, calls } = setup({ posts: [{ ...scheduled({ accounts: { tiktok: many(MOST_ACCOUNTS), youtube: ["yt1"] } }), connections }] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.deepEqual(db.tables.post_deliveries.map((row) => [row.platform, row.connection_id, row.state]), [["tiktok", "none", "failed"], ["youtube", "none", "failed"]]);
  assert.match(db.tables.post_deliveries[0].error, /names more than 1000 accounts/);

  const fine = setup({ posts: [{ ...scheduled({ accounts: { tiktok: many(MOST_ACCOUNTS - 1), youtube: ["yt1"] } }), connections }] });
  await fine.worker.tick();
  assert.equal(fine.calls.length, MOST_ACCOUNTS);
});

test("a series missed for months gets rows for its last month of runs", async () => {
  const series = scheduled({ day: "2026-06-01", recurrence: "every:1:day", platforms: ["tiktok"] });
  const { db, worker } = setup({ posts: [series], sendFrom: Date.parse("2026-05-01T00:00:00Z") });
  await worker.tick();
  const late = db.tables.post_deliveries.filter((row) => row.error === LATE).map((row) => row.occurrence).sort();
  assert.equal(late.length, MOST_LATE_RUNS);
  assert.equal(late.at(-1), "2026-10-11");
});

test("one person's flood of rows waits its turn and doesn't hold up anyone else's post", async () => {
  const bluesky = (user, id) => ({
    ...scheduled({ id, platforms: ["bluesky"], accounts: { bluesky: ["b1", "b2", "b3"] } }),
    user_id: user,
    connections: ["b1", "b2", "b3"].map((account) => ({ id: account, platform: "bluesky" })),
  });
  const { db, worker, advance } = setup({ posts: [bluesky("u1", "p1"), bluesky("u1", "p2"), bluesky("u1", "p3"), bluesky("u2", "q1")], planRows: 3 });
  await worker.tick();
  const planned = () => [...new Set(db.tables.post_deliveries.map((row) => `${row.user_id}/${row.post_id}`))].sort();
  assert.deepEqual(planned(), ["u1/p1", "u2/q1"]);
  for (let tick = 0; tick < 4; tick++) advance(60_000), await worker.tick();
  assert.deepEqual(planned(), ["u1/p1", "u1/p2", "u1/p3", "u2/q1"]);
  assert.equal(db.tables.post_deliveries.length, 12);
});

test("the row limit holds for a whole pass, and a flood past it leaves room for everyone else", async () => {
  const one = (user, id) => ({ ...scheduled({ id, platforms: ["bluesky"], accounts: { bluesky: ["b1"] } }), user_id: user, connections: [{ id: "b1", platform: "bluesky" }] });
  const flood = Array.from({ length: 450 }, (_, i) => one("u1", `p${String(i).padStart(3, "0")}`));
  const { db, worker, advance } = setup({ posts: [...flood, one("u2", "q1")], planRows: 30 });
  const count = (user) => db.tables.post_deliveries.filter((row) => row.user_id === user).length;
  await worker.tick();
  assert.equal(count("u1"), 30);
  assert.equal(count("u2"), 1);
  advance(60_000);
  await worker.tick();
  assert.equal(count("u1"), 60);
});

test("a run that went out stays sent once it's over a day old", async () => {
  const { db, worker, restart, calls, advance } = setup({ posts: [scheduled()], sendFrom: T0 - 60_000 });
  await worker.tick();
  advance(2 * GRACE_MS);
  await worker.tick();
  await restart().tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(db.tables.post_deliveries.map((row) => [row.state, row.error]), [["sent", null], ["sent", null]]);
});

test("runs due before the publisher started stay without a row, however old", async () => {
  const { db, worker, setClock } = setup({ posts: [scheduled()], sendFrom: T0 + 1 });
  setClock(T0 + 3 * GRACE_MS);
  await worker.tick();
  assert.equal(db.tables.post_deliveries.length, 0);
});

test("a network with no account connected fails with a reason, without sending", async () => {
  const post = scheduled({ platforms: ["tiktok", "bluesky"] });
  const { db, worker, calls } = setup({ posts: [post] });
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name), ["tiktok"]);
  const bluesky = db.tables.post_deliveries.find((row) => row.platform === "bluesky");
  assert.equal(bluesky.state, "failed");
  assert.match(bluesky.error, /Connect Bluesky/);
});

test("several accounts and none picked asks which", () => {
  const post = { platforms: ["tiktok"], accounts: {} };
  assert.deepEqual(accountsFor(post, "tiktok", [{ id: "a", platform: "tiktok" }, { id: "b", platform: "tiktok" }]), []);
  assert.deepEqual(accountsFor({ ...post, accounts: { tiktok: ["b"] } }, "tiktok", [{ id: "a", platform: "tiktok" }, { id: "b", platform: "tiktok" }]), ["b"]);
  assert.deepEqual(accountsFor({ ...post, accounts: { tiktok: "a" } }, "tiktok", [{ id: "a", platform: "tiktok" }]), ["a"]);
});

test("only a post that names no account goes out from the only one connected", () => {
  const left = [{ id: "b", platform: "tiktok" }];
  assert.deepEqual(accountsFor({ accounts: {} }, "tiktok", left), ["b"]);
  assert.deepEqual(accountsFor({ accounts: { tiktok: ["gone"] } }, "tiktok", left), []);
  assert.deepEqual(accountsFor({ accounts: { tiktok: "gone" } }, "tiktok", left), []);
  assert.deepEqual(accountsFor({ accounts: { tiktok: ["gone", "b"] } }, "tiktok", left), ["b"]);
});

test("a post whose account was removed fails instead of going out from the one left, until another is picked", async () => {
  const entry = scheduled({ accounts: { tiktok: ["gone"], youtube: ["yt1"] } });
  const { db, worker, calls, advance } = setup({ posts: [entry] });
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.connection), ["yt1"]);
  const tiktok = db.tables.post_deliveries.find((row) => row.platform === "tiktok");
  assert.equal(tiktok.state, "failed");
  assert.match(tiktok.error, /^Its TikTok account was removed\./);

  entry.post.accounts = { tiktok: ["tt1"], youtube: ["yt1"] };
  advance(30_000);
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.connection), ["yt1", "tt1"]);
});

test("a delivery waiting to try again doesn't go out from an account taken off the post, but still says when one was disconnected", async () => {
  let busy = true;
  const send = () => {
    if (busy) throw new PublishError("TikTok is busy.", { retry: true });
    return { state: "sent", publishId: "tiktok-id" };
  };
  const swapped = scheduled({ platforms: ["tiktok"], accounts: { tiktok: ["tt1"] } });
  swapped.connections = [...swapped.connections, { id: "tt2", platform: "tiktok" }];
  const first = setup({ posts: [swapped], send });
  await first.worker.tick();
  busy = false;
  swapped.post.accounts = { tiktok: ["tt2"] };
  first.advance(10 * 60_000);
  await first.worker.tick();
  assert.deepEqual(first.calls.slice(1).map((call) => call.connection), ["tt2"]);
  assert.deepEqual(first.db.tables.post_deliveries.map((row) => row.connection_id), ["tt2"]);

  busy = true;
  const dropped = scheduled({ platforms: ["tiktok"], accounts: { tiktok: ["tt1"] } });
  const second = setup({ posts: [dropped], send });
  await second.worker.tick();
  busy = false;
  dropped.connections = dropped.connections.filter((item) => item.id !== "tt1");
  second.advance(10 * 60_000);
  await second.worker.tick();
  assert.equal(second.db.tables.post_deliveries.length, 1);
});

test("a post isn't marked as posted while the account it was moved to hasn't been planned yet", async () => {
  let busy = true;
  const send = (name) => {
    if (name === "tiktok" && busy) throw new PublishError("TikTok is busy.", { retry: true });
    return { state: "sent", publishId: `${name}-id` };
  };
  const entry = scheduled({ accounts: { tiktok: ["tt1"], youtube: ["yt1"] } });
  entry.connections = [...entry.connections, { id: "tt2", platform: "tiktok" }];
  const { worker, calls, advance } = setup({ posts: [entry], send });
  await worker.tick();
  busy = false;
  entry.post.accounts = { tiktok: ["tt2"], youtube: ["yt1"] };
  advance(10 * 60_000);
  await worker.dispatch();
  assert.equal(entry.post.status, "scheduled");
  await worker.tick();
  assert.ok(calls.some((call) => call.connection === "tt2"));
  assert.equal(entry.post.status, "posted");
});

for (const kept of [true, false]) {
  test(`a send waiting to retry on a post edited past the account cap fails with why${kept ? "" : ", its account left out"}`, async () => {
    let busy = true;
    const send = (name) => {
      if (name === "tiktok" && busy) throw new PublishError("TikTok is busy.", { retry: true });
      return { state: "sent", publishId: `${name}-id` };
    };
    const entry = scheduled({ accounts: { tiktok: ["tt1"], youtube: ["yt1"] } });
    const { db, worker, calls, advance } = setup({ posts: [entry], send });
    await worker.tick();
    busy = false;
    const others = Array.from({ length: MOST_ACCOUNTS + (kept ? 0 : 1) }, (_, i) => `x${i}`);
    entry.post.accounts = { ...entry.post.accounts, tiktok: kept ? ["tt1", ...others] : others };
    advance(10 * 60_000);
    await worker.dispatch();
    await worker.pool.idle(() => null);
    const tiktok = db.tables.post_deliveries.filter((row) => row.platform === "tiktok");
    assert.deepEqual(tiktok.map((row) => [row.connection_id, row.state]), [["tt1", "failed"]]);
    assert.match(tiktok[0].error, /names more than 1000 accounts/);
    assert.equal(calls.filter((call) => call.name === "tiktok").length, 1);
    assert.equal(entry.post.status, "scheduled");
  });
}

test("a send that may work later is tried again with a wait, then fails for good", async () => {
  const { db, worker, calls, advance } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    send: () => {
      throw new PublishError("YouTube is down.", { retry: true });
    },
  });
  await worker.tick();
  let row = db.tables.post_deliveries[0];
  assert.equal(row.state, "queued");
  assert.equal(row.attempts, 1);
  assert.equal(row.next_at, new Date(T0 + 2 * 60_000).toISOString());
  for (const wait of [2, 10, 30]) {
    advance(wait * 60_000);
    await worker.tick();
  }
  row = db.tables.post_deliveries[0];
  assert.equal(calls.length, 4);
  assert.equal(row.state, "failed");
  assert.equal(row.error, "YouTube is down.");
});

test("a send that can't work fails at once", async () => {
  const { db, worker, calls } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    send: () => {
      throw new PublishError("Add a YouTube title to the post.");
    },
  });
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
});

test("a failed post moved later goes again at its new time", async () => {
  let fail = true;
  const entry = scheduled({ platforms: ["youtube"] });
  const { db, worker, calls, setClock } = setup({
    posts: [entry],
    send: () => {
      if (fail) throw new PublishError("Nope.");
      return { state: "sent", publishId: "v1" };
    },
  });
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  fail = false;
  entry.post.start = "18:00";
  setClock(Date.parse("2026-10-12T18:00:00Z"));
  await worker.tick();
  assert.equal(calls.length, 2);
  assert.equal(db.tables.post_deliveries.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post deleted, paused or taken off a network before its turn isn't sent", async () => {
  const entry = scheduled({ platforms: ["youtube"] });
  const { db, worker, calls } = setup({ posts: [entry] });
  await worker.plan();
  entry.post.paused = true;
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.match(db.tables.post_deliveries[0].error, /paused/);
});

test("a post waiting for approval never goes out, not even by Post now, until it's approved", async () => {
  const entry = scheduled({ platforms: ["youtube"], approval: { state: "pending" } });
  const { db, worker, calls } = setup({ posts: [entry] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries.length, 0);
  await assert.rejects(worker.request("u1", "p1"), /waiting for approval/);
  entry.post.approval = { state: "changes" };
  await assert.rejects(worker.request("u1", "p1"), /waiting for approval/);
  assert.equal(db.tables.post_deliveries.length, 0);
  entry.post.approval = { state: "approved" };
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name), ["youtube"]);
});

test("a post sent for approval after its run was planned isn't sent", async () => {
  const entry = scheduled({ platforms: ["youtube"] });
  const { db, worker, calls } = setup({ posts: [entry] });
  await worker.plan();
  entry.post.approval = { state: "pending" };
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.match(db.tables.post_deliveries[0].error, /approval/);
});

test("where members need approval, a member's Post now sends only a post an approver scheduled", async () => {
  const entry = scheduled({ platforms: ["youtube"], status: "draft" });
  const { worker, calls } = setup({ posts: [entry], rules: ["u1|w1"] });
  await assert.rejects(worker.request("u1", "p1", "w1", "member"), /need approval/);
  entry.post.status = "scheduled";
  await worker.request("u1", "p1", "w1", "member");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name), ["youtube"]);

  const other = scheduled({ platforms: ["youtube"], status: "draft" });
  const admin = setup({ posts: [other], rules: ["u1|w1"] });
  await admin.worker.request("u1", "p1", "w1", "admin");
  await admin.worker.tick();
  assert.deepEqual(admin.calls.map((call) => call.name), ["youtube"]);
});

test("an upload the network is still processing is checked until it's up, with the post's files at hand", async () => {
  let ready = false;
  let files;
  const { db, worker, advance } = setup({
    posts: [scheduled({ platforms: ["tiktok"] })],
    send: () => ({ state: "processing", publishId: "pub1" }),
    check: (_name, ctx) => ((files = ctx.media), ready ? { state: "sent", publishId: "pub1" } : { state: "processing", publishId: "pub1" }),
  });
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  ready = true;
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(db.tables.post_deliveries[0].publish_id, "pub1");
  assert.equal(typeof files?.postFile, "function", "YouTube sets the thumbnail as it checks");
});

test("a post a network's limit stops once its file is up waits for the limit, then goes out once", async () => {
  const until = T0 + 20 * 60 * 60_000;
  let limited = true;
  const { db, worker, advance, published } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => ({ state: "ready" }),
    publish: () => {
      if (limited) throw new PublishError("Limited for today.", { until });
      return { state: "sent", publishId: "linkedin-id" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "processing");
  assert.equal(row.error, "Limited for today.");
  assert.equal(Date.parse(row.next_at), until);
  advance(60_000);
  await worker.tick();
  assert.equal(published.length, 1);

  limited = false;
  advance(until - T0);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(db.tables.post_deliveries[0].error, null);
  assert.equal(published.length, 2);
});

test("after a limit's wait a busy check looks again, and its wait doesn't use up the check limit", async () => {
  const until = T0 + 20 * 60 * 60_000;
  let limited = true;
  let busy = false;
  const { db, worker, advance, setClock, published } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => {
      if (busy) throw new PublishError("LinkedIn is busy.", { retry: true });
      return { state: "ready" };
    },
    publish: () => {
      if (limited) throw new PublishError("Limited for today.", { until });
      return { state: "sent", publishId: "linkedin-id" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  const [waiting] = db.tables.post_deliveries;
  assert.equal(waiting.updated_at, new Date(T0 + 60_000).toISOString(), "the dashboard's copy follows updated_at, so it moves, but never past now");

  busy = true;
  limited = false;
  setClock(until);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  assert.equal(db.tables.post_deliveries[0].error, null);
  assert.equal(published.length, 1);

  busy = false;
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(published.length, 2);
});

test("a check still busy two hours after a limit's wait gives up", async () => {
  const until = T0 + 20 * 60 * 60_000;
  let busy = false;
  const { db, worker, advance, setClock } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => {
      if (busy) throw new PublishError("LinkedIn is busy.", { retry: true });
      return { state: "ready" };
    },
    publish: () => {
      throw new PublishError("Limited for today.", { until });
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  busy = true;
  setClock(until);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  advance(2 * 60 * 60_000 + 1);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "failed");
});

test("a post moved later while its file waits isn't made early: it goes again at its new time, once", async () => {
  const until = T0 + 20 * 60 * 60_000;
  let limited = true;
  const posts = [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }];
  const uploads = [];
  const { db, worker, advance, setClock, published } = setup({
    posts,
    send: () => (uploads.push(1), { state: "processing", publishId: "image:a" }),
    check: () => ({ state: "ready" }),
    publish: () => {
      if (limited) throw new PublishError("Limited for today.", { until });
      return { state: "sent", publishId: "linkedin-id" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(published.length, 1);

  posts[0].post.day = "2026-10-19";
  limited = false;
  setClock(until);
  await worker.tick();
  assert.equal(published.length, 1, "not made at the old wait's end");
  const newTime = Date.parse("2026-10-19T16:00:00Z");
  const [held] = db.tables.post_deliveries;
  assert.equal(held.state, "queued");
  assert.equal(held.publish_id, null, "a network's upload may be gone by then, so it starts afresh");
  assert.equal(Date.parse(held.next_at), newTime);
  assert.equal(Date.parse(held.due_at), newTime);

  setClock(newTime);
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(uploads.length, 2);
  assert.equal(published.length, 2);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  advance(60_000);
  await worker.tick();
  assert.equal(published.length, 2);
});

test("a network that already has a post keeps checking on it when it's moved later, and Post now isn't held to its time", async () => {
  const posts = [scheduled({ platforms: ["tiktok"] })];
  const { db, worker, advance } = setup({
    posts,
    send: () => ({ state: "processing", publishId: "tt" }),
    check: () => ({ state: "processing", publishId: "tt" }),
  });
  await worker.tick();
  posts[0].post.day = "2026-10-19";
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  assert.equal(db.tables.post_deliveries[0].publish_id, "tt");

  const later = [{ ...scheduled({ platforms: ["linkedin"], day: "2026-10-19" }), connections: [{ id: "li1", platform: "linkedin" }] }];
  const now = setup({ posts: later, send: () => ({ state: "processing", publishId: "image:a" }), check: () => ({ state: "ready" }) });
  await now.worker.request("u1", "p1");
  await now.worker.dispatch();
  await now.worker.pool.idle();
  now.advance(60_000);
  await now.worker.tick();
  assert.equal(now.published.length, 1);
  assert.equal(now.db.tables.post_deliveries[0].state, "sent");
});

test("a network blip on a status check, before anything is claimed, looks again until the check limit", async () => {
  let blip = true;
  const { db, worker, advance, published } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => {
      if (blip) throw new TypeError("fetch failed");
      return { state: "ready" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  assert.equal(published.length, 0);

  blip = false;
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(published.length, 1);
});

test("a post whose files the network gives up on is sent from the start after a send's waits, then goes out once", async () => {
  let broken = true;
  const { db, worker, calls, published, advance } = setup({
    posts: [onLinkedIn()],
    ...uploaded,
    check: () => {
      if (broken) throw new PublishError("The network gave up on the files.", { retry: true, afresh: true });
      return { state: "ready" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "queued");
  assert.equal(row.attempts, 1);
  assert.equal(row.publish_id, null);
  assert.equal(Date.parse(row.next_at), T0 + 3 * 60_000);
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 1);

  broken = false;
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 2);
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(published.length, 1);
  advance(60 * 60_000);
  await worker.tick();
  assert.equal(calls.length, 2);
  assert.equal(published.length, 1);
});

test("a post whose files the network gives up on every time fails after a send's tries", async () => {
  const { db, worker, calls, published, advance } = setup({
    posts: [onLinkedIn()],
    ...uploaded,
    check: () => {
      throw new PublishError("The network gave up on the files.", { retry: true, afresh: true });
    },
  });
  for (let minute = 0; minute < 90; minute++) {
    await worker.tick();
    advance(60_000);
  }
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.equal(row.error, "The network gave up on the files.");
  assert.equal(calls.length, 4);
  assert.equal(published.length, 0);
});

test("a status check that keeps failing gives up at the limit, without saying it'll try again", async () => {
  const { db, worker, advance } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => {
      throw new TypeError("fetch failed");
    },
  });
  await worker.tick();
  advance(2 * 60 * 60_000 + 1);
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.doesNotMatch(row.error, /Trying again/);
});

test("a plain error once a post is claimed isn't looked at again: a cut-off publish must not double", async () => {
  const { db, worker, advance, published } = setup({
    posts: [{ ...scheduled({ platforms: ["linkedin"] }), connections: [{ id: "li1", platform: "linkedin" }] }],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => ({ state: "ready" }),
    publish: () => {
      throw new TypeError("socket hang up");
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  advance(60 * 60_000);
  await worker.tick();
  assert.equal(published.length, 1);
});

test("a database blip right after the claim leaves a post free to go on its next try, not as one that may have gone out", async () => {
  let down = false;
  let blips = 1;
  const waits = [];
  const { db, worker, calls, advance } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    wait: async (ms) => {
      waits.push(ms);
      if (waits.length === 2) down = false;
    },
  });
  await worker.pass();
  const { rpc, update } = db;
  db.rpc = async function (name, args) {
    if (down && name === "publisher_post") throw new PublishError("The database didn't answer.", { retry: true });
    return rpc.call(this, name, args);
  };
  db.update = async function (table, filter, values) {
    if (down && values.state !== "sending") throw new PublishError("The database didn't answer.", { retry: true });
    const rows = await update.call(this, table, filter, values);
    if (values.state === "sending" && blips-- > 0) down = true;
    return rows;
  };
  await worker.dispatch();
  await worker.pool.idle();
  assert.equal(calls.length, 0);
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "queued");
  assert.match(row.error, /didn't answer/);
  assert.ok(waits.slice(0, 2).every((ms) => ms > 0));

  advance(31 * 60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(calls.length, 1);
});

test("a row that still can't be kept after about a minute is left, without trying for ever", async () => {
  const waits = [];
  const { db, worker } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    wait: async (ms) => waits.push(ms),
  });
  await worker.pass();
  const { update } = db;
  db.update = async function (table, filter, values) {
    if (values.state !== "sending") throw new PublishError("The database didn't answer.", { retry: true });
    return update.call(this, table, filter, values);
  };
  await worker.dispatch();
  await worker.pool.idle();
  assert.equal(db.tables.post_deliveries[0].state, "sending");
  const total = waits.reduce((sum, ms) => sum + ms, 0);
  assert.ok(total >= 45_000 && total <= 90_000, `${total} ms`);
});

test("a refusal of the row by the database isn't tried again", async () => {
  const waits = [];
  const { db, worker } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    wait: async (ms) => waits.push(ms),
  });
  await worker.pass();
  const { update } = db;
  db.update = async function (table, filter, values) {
    if (values.state !== "sending") throw new PublishError("The database refused PATCH post_deliveries: no.");
    return update.call(this, table, filter, values);
  };
  await worker.dispatch();
  await worker.pool.idle();
  assert.deepEqual(waits, []);
});

test("a post moved later and then earlier goes at its earlier time, not the one it was waiting for", async () => {
  const posts = [scheduled({ platforms: ["bluesky"] })];
  posts[0].connections = [{ id: "bs1", platform: "bluesky" }];
  let fail = true;
  const { db, worker, advance, setClock, calls } = setup({
    posts,
    send: () => {
      if (fail) throw new PublishError("Busy.", { retry: true });
      return { state: "sent", publishId: "bs" };
    },
  });
  await worker.tick();
  fail = false;
  Object.assign(posts[0].post, { day: "2026-10-13", start: "09:00" });
  advance(3 * 60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].next_at, "2026-10-13T09:00:00.000Z");

  Object.assign(posts[0].post, { day: "2026-10-12", start: "18:00" });
  setClock(Date.parse("2026-10-12T18:00:30Z"));
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(db.tables.post_deliveries[0].due_at, "2026-10-12T18:00:00.000Z");
  assert.equal(calls.length, 2);
});

test("a post moved earlier but not due yet keeps waiting until its new time", async () => {
  const posts = [scheduled({ platforms: ["bluesky"] })];
  posts[0].connections = [{ id: "bs1", platform: "bluesky" }];
  let fail = true;
  const { db, worker, advance, calls } = setup({
    posts,
    send: () => {
      if (fail) throw new PublishError("Busy.", { retry: true });
      return { state: "sent", publishId: "bs" };
    },
  });
  await worker.tick();
  fail = false;
  Object.assign(posts[0].post, { day: "2026-10-13", start: "09:00" });
  advance(3 * 60_000);
  await worker.tick();
  Object.assign(posts[0].post, { day: "2026-10-13", start: "06:00" });
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "queued");
});

test("editing a post waiting for its retry doesn't cut the wait short", async () => {
  const posts = [scheduled({ platforms: ["bluesky"] })];
  posts[0].connections = [{ id: "bs1", platform: "bluesky" }];
  const { db, worker, advance, calls } = setup({
    posts,
    send: () => {
      throw new PublishError("Busy.", { retry: true });
    },
  });
  await worker.tick();
  const { next_at: waiting } = db.tables.post_deliveries[0];
  posts[0].post.title = "A new title";
  advance(30_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].next_at, waiting);
  assert.equal(calls.length, 1);
});

test("a video still uploading to storage is waited for", async () => {
  const { db, worker } = setup({ posts: [scheduled({ platforms: ["youtube"] })], file: null });
  await worker.tick();
  const row = db.tables.post_deliveries[0];
  assert.equal(row.state, "queued");
  assert.match(row.error, /still uploading/);
});

const toBluesky = (post = {}) => ({ ...scheduled({ platforms: ["bluesky"], ...post }), connections: [{ id: "bs1", platform: "bluesky" }] });

test("a post saved with a file waits for it, rather than going out as words alone", async () => {
  const { db, worker, calls, advance, setFile } = setup({ posts: [toBluesky({ files: ["p1"] })], file: null });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 0);
  const row = db.tables.post_deliveries[0];
  assert.equal(row.state, "queued");
  assert.equal(row.attempts, 0);
  assert.match(row.error, /media is still uploading/);
  setFile(VIDEO);
  await worker.request("u1", "p1");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.file), [VIDEO.key]);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post whose file never reaches storage fails, rather than going out as words alone", async () => {
  const { db, worker, calls, advance } = setup({ posts: [toBluesky({ files: ["p1"] })], file: null });
  await worker.tick();
  advance(30 * 60_000);
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  assert.match(db.tables.post_deliveries[0].error, /media never reached/);
});

test("a post with no file goes out as words alone where the network takes them", async () => {
  const { db, worker, calls } = setup({ posts: [toBluesky()], file: null });
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.file), [null]);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post saved with no files goes out as words alone, without looking in storage", async () => {
  const { db, worker, calls, looked } = setup({ posts: [toBluesky({ files: [] })] });
  await worker.tick();
  assert.deepEqual(looked, []);
  assert.deepEqual(calls.map((call) => call.files), [[]]);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post made from a project fails without the project's video, rather than going out as words alone", async () => {
  const { db, worker, calls, looked } = setup({ posts: [toBluesky({ projectId: "proj1", files: [] })] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.deepEqual(looked, []);
  const row = db.tables.post_deliveries[0];
  assert.equal(row.state, "failed");
  assert.match(row.error, /project's video didn't export/);
});

test("a post made from a project from before posts listed their files fails when none is under its id", async () => {
  const { db, worker, calls } = setup({ posts: [toBluesky({ projectId: "proj1" })], file: null });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  assert.match(db.tables.post_deliveries[0].error, /project's video didn't export/);
});

test("a post made from a project waits for its video while it uploads, then goes with it", async () => {
  const { db, worker, calls, setFile } = setup({ posts: [toBluesky({ projectId: "proj1", files: ["p1"] })], file: null });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries[0].state, "queued");
  setFile(VIDEO);
  await worker.request("u1", "p1");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.files), [[VIDEO.key]]);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post from before posts listed their files goes out with the one under its id", async () => {
  const { worker, calls, looked } = setup({ posts: [toBluesky()] });
  await worker.tick();
  assert.deepEqual(looked, ["p1"]);
  assert.deepEqual(calls.map((call) => call.files), [[VIDEO.key]]);
});

test("a post with several pictures goes out with every one, in order", async () => {
  const { db, worker, calls, setFile } = setup({ posts: [toBluesky({ files: ["p1_3", "p1", "p1_2"] })], file: picture("p1") });
  setFile(picture("p1_2"), "p1_2");
  setFile(picture("p1_3"), "p1_3");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.files), [["posts/u1/p1_3", "posts/u1/p1", "posts/u1/p1_2"]]);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post with several pictures waits for the last one to reach storage", async () => {
  const { db, worker, calls, advance, setFile } = setup({ posts: [toBluesky({ files: ["p1", "p1_2"] })], file: picture("p1") });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.match(db.tables.post_deliveries[0].error, /media is still uploading/);
  setFile(picture("p1_2"), "p1_2");
  advance(60_000);
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.files), [["posts/u1/p1", "posts/u1/p1_2"]]);
});

test("a network with files of its own goes out with those, and the rest with the post's", async () => {
  const entry = {
    ...scheduled({ platforms: ["tiktok", "bluesky"], files: ["p1"], ownFiles: { bluesky: ["p1_2"] } }),
    connections: [
      { id: "tt1", platform: "tiktok" },
      { id: "bs1", platform: "bluesky" },
    ],
  };
  const { worker, calls, setFile } = setup({ posts: [entry] });
  setFile(picture("p1_2"), "p1_2");
  await worker.tick();
  const sent = Object.fromEntries(calls.map((call) => [call.name, call.files]));
  assert.deepEqual(sent, { tiktok: [VIDEO.key], bluesky: ["posts/u1/p1_2"] });
});

test("Post now sends at once, and the scheduled time later doesn't send it again", async () => {
  const entry = scheduled({ start: "20:00", platforms: ["youtube"] });
  const { db, worker, calls, setClock } = setup({ posts: [entry] });
  await worker.request("u1", "p1");
  await worker.tick();
  assert.equal(calls.length, 1);
  setClock(Date.parse("2026-10-12T20:00:00Z"));
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries.length, 1);
});

test("Post now sends a failed network again, and leaves a sent one", async () => {
  let fail = true;
  const { db, worker, calls } = setup({
    posts: [scheduled()],
    send: (name) => {
      if (name === "tiktok" && fail) throw new PublishError("TikTok said no.");
      return { state: "sent", publishId: `${name}-id` };
    },
  });
  await worker.tick();
  fail = false;
  await worker.request("u1", "p1");
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "tiktok", "youtube"]);
  assert.ok(db.tables.post_deliveries.every((row) => row.state === "sent"));
});

test("a repeating post goes out on each run", async () => {
  const entry = scheduled({ day: "2026-10-12", recurrence: "every:1:day", platforms: ["youtube"] });
  const { db, worker, calls, setClock } = setup({ posts: [entry] });
  await worker.tick();
  setClock(T0 + 24 * 60 * 60_000);
  await worker.tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.occurrence), ["2026-10-12", "2026-10-13"]);
});

test("Retry on a repeating post sends the run that failed, and today's still goes out at its time", async () => {
  let fail = true;
  const entry = scheduled({ recurrence: "every:1:day" });
  const { db, worker, calls, setClock } = setup({
    posts: [entry],
    send: (name) => {
      if (name === "tiktok" && fail) throw new PublishError("TikTok said no.");
      return { state: "sent", publishId: `${name}-id` };
    },
  });
  await worker.tick();
  fail = false;
  setClock(Date.parse("2026-10-13T10:00:00Z"));
  await worker.request("u1", "p1");
  await worker.tick();
  const runs = () => db.tables.post_deliveries.map((row) => [row.occurrence, row.platform, row.state]);
  assert.deepEqual(runs(), [
    ["2026-10-12", "tiktok", "sent"],
    ["2026-10-12", "youtube", "sent"],
  ]);
  setClock(Date.parse("2026-10-13T16:00:00Z"));
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name), ["tiktok", "youtube", "tiktok", "tiktok", "youtube"]);
  assert.ok(db.tables.post_deliveries.filter((row) => row.occurrence === "2026-10-13").every((row) => !row.requested && row.state === "sent"));
});

test("Post now on a repeating post whose last run went out sends today's run", async () => {
  const entry = scheduled({ recurrence: "every:1:day", platforms: ["youtube"] });
  const { db, worker, setClock } = setup({ posts: [entry] });
  await worker.tick();
  setClock(Date.parse("2026-10-13T10:00:00Z"));
  await worker.request("u1", "p1");
  await worker.tick();
  assert.deepEqual(db.tables.post_deliveries.map((row) => [row.occurrence, row.state]), [
    ["2026-10-12", "sent"],
    ["2026-10-13", "sent"],
  ]);
});

test("a send the network took, whose keeping failed, is never sent again", async () => {
  const { db, worker, calls, advance } = setup({ posts: [scheduled({ platforms: ["youtube"] })] });
  await worker.plan();
  const update = db.update.bind(db);
  let updates = 0;
  db.update = async (...args) => {
    if (++updates >= 2) throw new Error("connection lost");
    return update(...args);
  };
  await worker.tick();
  db.update = update;
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "sending");
  advance(31 * 60_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  assert.match(db.tables.post_deliveries[0].error, /may have gone out/);
});

test("a blip keeping a send the network took doesn't leave it reading as one that may have gone out", async () => {
  const { db, worker, calls } = setup({ posts: [scheduled({ platforms: ["youtube"] })] });
  await worker.plan();
  const update = db.update.bind(db);
  let updates = 0;
  db.update = async (...args) => {
    if (++updates === 2) throw new Error("connection lost");
    return update(...args);
  };
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

// LinkedIn with a file: uploaded on send, made into a post once LinkedIn has it ready.
const onLinkedIn = (post = {}) => ({ ...scheduled({ platforms: ["linkedin"], ...post }), connections: [{ id: "li1", platform: "linkedin" }] });
const uploaded = { send: () => ({ state: "processing", publishId: "video:asset1" }), check: () => ({ state: "ready" }) };

test("a post made once the network has the file, whose keeping failed, is never made again", async () => {
  const { db, worker, published, advance } = setup({ posts: [onLinkedIn()], ...uploaded });
  await worker.tick();
  const update = db.update.bind(db);
  db.update = async (table, filter, values) => {
    if (values.state === "sent") throw new Error("connection lost");
    return update(table, filter, values);
  };
  advance(60_000);
  await worker.tick();
  db.update = update;
  assert.equal(db.tables.post_deliveries[0].state, "sending");
  for (const wait of [1, 31]) {
    advance(wait * 60_000);
    await worker.tick();
  }
  assert.equal(published.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  assert.match(db.tables.post_deliveries[0].error, /may have gone out/);
});

test("a restart while the network makes the post doesn't make it again", async () => {
  let reached;
  const making = new Promise((resolve) => (reached = resolve));
  let first = true;
  const { db, worker, restart, published, advance } = setup({
    posts: [onLinkedIn()],
    ...uploaded,
    // The service stops while the network makes the post the first time, so that answer never comes.
    publish: () => {
      if (!first) return { state: "sent", publishId: "again" };
      first = false;
      reached();
      return new Promise(() => {});
    },
  });
  await worker.tick();
  advance(60_000);
  void worker.tick();
  await making;
  const after = restart();
  for (const wait of [1, 31]) {
    advance(wait * 60_000);
    await after.tick();
  }
  assert.equal(published.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  assert.match(db.tables.post_deliveries[0].error, /may have gone out/);
});

test("a post the network turns down for now is made at a later look", async () => {
  let limited = true;
  const { db, worker, published, advance } = setup({
    posts: [onLinkedIn()],
    ...uploaded,
    publish: () => {
      if (limited) throw new PublishError("Limiting posts for now.", { retry: true });
      return { state: "sent", publishId: "post1" };
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  limited = false;
  advance(60_000);
  await worker.tick();
  assert.equal(published.length, 2);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post paused while the network works on its file isn't made", async () => {
  const entry = onLinkedIn();
  const { db, worker, published, advance } = setup({ posts: [entry], ...uploaded });
  await worker.tick();
  entry.post.paused = true;
  advance(60_000);
  await worker.tick();
  assert.equal(published.length, 0);
  assert.match(db.tables.post_deliveries[0].error, /paused/);
});

test("one account's broken post doesn't stop anyone else's", async () => {
  const broken = scheduled({ id: "bad id with spaces" });
  const fine = { ...scheduled(), user_id: "u2" };
  const { db, worker, calls } = setup({ posts: [broken, fine] });
  await worker.tick();
  assert.equal(calls.length, 2);
  assert.ok(db.tables.post_deliveries.every((row) => row.user_id === "u2"));
});

test("a post paused before its turn goes out once it's unpaused", async () => {
  const entry = scheduled({ platforms: ["youtube"] });
  const { db, worker, calls, advance } = setup({ posts: [entry] });
  await worker.plan();
  entry.post.paused = true;
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  entry.post.paused = false;
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("Post now after every try is used up gets its tries back", async () => {
  let fail = true;
  const { db, worker, calls, advance } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    send: () => {
      if (fail) throw new PublishError("Down.", { retry: true });
      return { state: "sent", publishId: "v" };
    },
  });
  await worker.tick();
  for (const wait of [2, 10, 30]) {
    advance(wait * 60_000);
    await worker.tick();
  }
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  await worker.request("u1", "p1");
  assert.equal(db.tables.post_deliveries[0].attempts, 0);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "queued");
  fail = false;
  advance(2 * 60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "sent");
  assert.equal(calls.length, 6);
});

test("a repeating post moved later the same day waits for its new time", async () => {
  const entry = scheduled({ recurrence: "every:1:day", platforms: ["youtube"] });
  const { db, worker, calls, setClock } = setup({ posts: [entry] });
  await worker.plan();
  entry.post.start = "18:00";
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries[0].next_at, "2026-10-12T18:00:00.000Z");
  setClock(Date.parse("2026-10-12T18:00:00Z"));
  await worker.tick();
  assert.equal(calls.length, 1);
});

/** Every day at 23:00 in New York, which is 05:00 the next day in Amsterdam. Its first run is due at NIGHT. */
const nightly = () => scheduled({ day: "2026-10-12", start: "23:00", timeZone: "America/New_York", recurrence: "every:1:day", platforms: ["youtube"] });
const NIGHT = Date.parse("2026-10-13T03:00:00Z");
/** The same post saved by a browser in Amsterdam: the run due at NIGHT becomes the 13th's. */
const savedInAmsterdam = { day: "2026-10-13", start: "05:00", timeZone: "Europe/Amsterdam" };

test("a repeating post saved in another zone after a run doesn't send that run again", async () => {
  const entry = nightly();
  const { db, worker, calls, setClock, advance } = setup({ posts: [entry] });
  setClock(NIGHT);
  await worker.tick();
  Object.assign(entry.post, savedInAmsterdam);
  advance(30_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(db.tables.post_deliveries.map((row) => [row.occurrence, row.state, row.publish_id]), [
    ["2026-10-12", "sent", "youtube-id"],
    ["2026-10-13", "sent", "youtube-id"],
  ]);
});

test("a run still processing when its post is saved in another zone is waited for, not sent again", async () => {
  let ready = false;
  const entry = nightly();
  const { db, worker, calls, setClock, advance } = setup({
    posts: [entry],
    send: () => ({ state: "processing", publishId: "pub1" }),
    check: () => (ready ? { state: "sent", publishId: "pub1" } : { state: "processing", publishId: "pub1" }),
  });
  setClock(NIGHT);
  await worker.tick();
  Object.assign(entry.post, savedInAmsterdam);
  advance(30_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[1].state, "queued");
  ready = true;
  advance(60_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.state), ["sent", "sent"]);
});

test("a run stopped before its try still goes out after its post is saved in another zone", async () => {
  const entry = nightly();
  const { db, worker, calls, setClock, advance } = setup({ posts: [entry] });
  setClock(NIGHT);
  await worker.plan();
  entry.post.paused = true;
  await worker.tick();
  Object.assign(entry.post, savedInAmsterdam, { paused: false });
  advance(30_000);
  await worker.tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(db.tables.post_deliveries.map((row) => row.state), ["failed", "sent"]);
});

test("a Bluesky sign-in found in account state is never taken as a login", async () => {
  const db = fakeDb();
  const kept = [];
  db.rpc = async () => [
    { user_id: "u1", connection_id: "evil", platform: "bluesky", session: { oauth: true, did: "did:plc:victim", refreshJwt: "x" } },
    { user_id: "u1", connection_id: "c2", platform: "tiktok", session: { openId: "o", accessToken: "a", refreshToken: "r", expiresAt: 1 } },
  ];
  const worker = createWorker({ db, vault: { put: async (...args) => kept.push(args) }, media: {}, networks: {} });
  assert.equal(await worker.adopt(), 1);
  assert.deepEqual(kept.map((args) => args[1]), ["c2"]);
});

test("a post moved to a time that had already passed isn't sent on its own", async () => {
  const { db, worker, calls } = setup({ posts: [scheduled({ start: "10:00", sendFrom: new Date(T0 - 60_000).toISOString() })] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries.length, 0);
});

test("a post saved as due now goes out, though it was saved a little after the minute it names", async () => {
  const { worker, calls, advance } = setup({ posts: [scheduled({ sendFrom: new Date(T0 + 30_000).toISOString() })] });
  advance(40_000);
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
});

test("a series resumed after a run came due skips that run and sends the next", async () => {
  const series = scheduled({ day: "2026-10-11", start: "10:00", recurrence: "every:1:day", sendFrom: "2026-10-12T15:00:00Z" });
  const { worker, calls, setClock } = setup({ posts: [series] });
  await worker.tick();
  assert.equal(calls.length, 0);
  setClock(Date.parse("2026-10-13T10:00:30Z"));
  await worker.tick();
  assert.deepEqual([...new Set(calls.map((call) => call.name))].sort(), ["tiktok", "youtube"]);
});

test("a post saved before it kept when it was timed still goes out late, within a day", async () => {
  const { worker, calls } = setup({ posts: [scheduled({ start: "10:00" })] });
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
});

test("every post due a look is planned in one pass, a page at a time, however many there are", async () => {
  const posts = Array.from({ length: 1201 }, (_, index) => ({ ...scheduled({ id: `p${index}`, platforms: ["bluesky"] }), connections: [{ id: "bs1", platform: "bluesky" }] }));
  const { db, worker } = setup({ posts });
  const asked = [];
  const rpc = db.rpc.bind(db);
  db.rpc = async (name, args) => {
    const rows = await rpc(name, args);
    if (name === "publisher_due") asked.push(rows.length);
    return rows;
  };
  await worker.plan();
  assert.deepEqual(asked, [200, 200, 200, 200, 200, 200, 1]);
  assert.equal(new Set(db.tables.post_deliveries.map((row) => row.post_id)).size, 1201);
});

test("the hourly look reads every scheduled post, past the database's 1000 rows an answer", async () => {
  const posts = Array.from({ length: 1201 }, (_, index) => ({ ...scheduled({ id: `p${index}`, platforms: ["bluesky"] }), connections: [{ id: "bs1", platform: "bluesky" }] }));
  const { db, worker } = setup({ posts });
  const asked = [];
  const rpc = db.rpc.bind(db);
  db.rpc = async (name, args) => {
    const rows = await rpc(name, args);
    if (name === "publisher_posts_after") asked.push(rows.length);
    // Like PostgREST, which answers at most 1000 rows.
    return name === "publisher_posts" ? rows.slice(0, 1000) : rows;
  };
  await worker.sweep();
  assert.deepEqual(asked, [...Array(12).fill(100), 1]);
});

test("the hourly look reads a database from before the paged functions in one call", async () => {
  const { db, worker } = setup({ posts: [scheduled()] });
  db.withoutPages = true;
  const asked = [];
  const rpc = db.rpc.bind(db);
  db.rpc = async (name, args) => (asked.push(name), rpc(name, args));
  await worker.sweep();
  assert.ok(asked.includes("publisher_posts"));
});

test("logins in account state are read a page at a time", async () => {
  const db = fakeDb();
  const asked = [];
  const logins = Array.from({ length: 150 }, (_, index) => ({ user_id: "u1", workspace_id: "w1", connection_id: `c${String(index).padStart(3, "0")}`, platform: "tiktok", session: { accessToken: "a" } }));
  db.rpc = async (name, args) => {
    asked.push({ name, after: args?.after_connection ?? null });
    return logins.filter((row) => row.connection_id > (args.after_connection ?? "")).slice(0, args.size);
  };
  const kept = [];
  const worker = createWorker({ db, vault: { put: async (...args) => kept.push(args[1]) }, media: {}, networks: {} });
  assert.equal(await worker.adopt(), 150);
  assert.deepEqual(asked, [
    { name: "publisher_legacy_logins_after", after: null },
    { name: "publisher_legacy_logins_after", after: "c099" },
  ]);
});

test("a restart in the middle of a TikTok upload that kept its id asks TikTok again rather than failing", async () => {
  let reached;
  const uploading = new Promise((resolve) => (reached = resolve));
  let first = true;
  const { db, worker, restart, calls, advance } = setup({
    posts: [scheduled({ platforms: ["tiktok"] })],
    // The upload keeps its id, then the service stops before it finishes.
    send: async (_name, ctx) => {
      if (!first) return { state: "processing", publishId: ctx.delivery.publish_id };
      first = false;
      await ctx.progress("v_pub_1");
      reached();
      return new Promise(() => {});
    },
  });
  void worker.tick();
  await uploading;
  const after = restart();
  advance(31 * 60_000);
  await after.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(calls.length, 2);
  assert.equal(row.publish_id, "v_pub_1");
  assert.equal(row.state, "processing");
});

test("a long upload keeps how far it's got on its row, and one it can't keep doesn't stop the upload", async () => {
  let row;
  const { db, worker } = setup({
    posts: [scheduled({ platforms: ["youtube"] })],
    send: async (_name, ctx) => {
      await ctx.uploaded(0.42);
      row = { ...db.tables.post_deliveries[0] };
      db.failNextUpdate = true;
      await ctx.uploaded(0.84);
      return { state: "sent", publishId: "youtube-id" };
    },
  });
  await worker.tick();
  assert.equal(row.progress, 0.42);
  assert.equal(db.tables.post_deliveries[0].state, "sent");
});

test("a post saved on a device whose clock runs an hour fast still goes out at its time", async () => {
  // Saved at 16:00 for 16:30, by a device that thought it was 17:00.
  const post = scheduled({ start: "16:30", sendFrom: new Date(T0 + 60 * 60_000).toISOString() });
  const { db, worker, calls, advance } = setup({ posts: [post] });
  await worker.tick();
  assert.equal(calls.length, 0);
  for (let minute = 0; minute < 30; minute++) {
    advance(60_000);
    await worker.tick();
  }
  assert.deepEqual(calls.map((call) => call.name).sort(), ["tiktok", "youtube"]);
  assert.ok(db.tables.post_deliveries.every((row) => row.state === "sent"));
});

test("a fast device clock doesn't let a post moved into the past go out on its own", async () => {
  // Moved at 16:00 to 15:00, by a device that thought it was 16:10.
  const { db, worker, calls } = setup({ posts: [scheduled({ start: "15:00", sendFrom: new Date(T0 + 10 * 60_000).toISOString() })] });
  await worker.tick();
  assert.equal(calls.length, 0);
  assert.equal(db.tables.post_deliveries.length, 0);
});

function planned(posts) {
  const db = fakeDb({ posts });
  const sent = [];
  const errors = [];
  const bluesky = { needsFile: false, async send(ctx) { sent.push(`${ctx.delivery.user_id}/${ctx.post.id}`); return { state: "sent", publishId: "at://x" }; } };
  const worker = createWorker({
    db,
    vault: { fresh: async () => ({ platform: "bluesky", session: {} }) },
    media: { postFile: async () => null },
    networks: { bluesky, threads: bluesky },
    planLimits: createPlanLimits({ db, now: () => T0, log: { error() {} } }),
    now: () => T0,
    log: { error: (...args) => errors.push(args) },
  });
  return { db, worker, sent, errors };
}

const onBluesky = (user, post) => ({
  user_id: user,
  workspace_id: "w1",
  time_zone: "UTC",
  connections: [{ id: "bs1", platform: "bluesky" }],
  post: { id: "p1", day: "2026-10-12", start: "16:00", timeZone: "UTC", status: "scheduled", platforms: ["bluesky"], ...post },
});

const SOMEONE = "11111111-1111-4111-8111-111111111111";
const EVERYONE_ELSE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function postedNow(user, level, times, age, post) {
  const { db, worker, sent } = planned([onBluesky(user, { id: "fresh", ...post })]);
  db.tables.user_data.push({ id: user, access_level: level });
  for (let index = 0; index < times; index++) {
    db.tables.post_deliveries.push({ id: `old-${index}`, user_id: user, workspace_id: "w1", post_id: `old-${index}`, occurrence: "once", platform: "bluesky", connection_id: "bs1", state: "sent", attempts: 1, requested: true, due_at: new Date(T0 - age).toISOString(), next_at: new Date(T0 - age).toISOString(), created_at: new Date(T0 - age).toISOString() });
  }
  return { db, worker, sent };
}

test("Post now stops at the Free plan's posts a month, leaving the post unsent", async () => {
  const { db, worker } = postedNow(SOMEONE, 1, FREE_POSTS_PER_MONTH, 60_000);
  await assert.rejects(worker.request(SOMEONE, "fresh"), { message: OVER_MONTH });
  assert.equal(db.tables.post_deliveries.filter((row) => row.post_id === "fresh").length, 0);
});

test("Post now still sends just under the limit, on a paid plan, and once 30 days have passed", async () => {
  for (const [level, times, age] of [[1, FREE_POSTS_PER_MONTH - 1, 60_000], [2, FREE_POSTS_PER_MONTH, 60_000], [1, FREE_POSTS_PER_MONTH, 31 * 24 * 60 * 60_000]]) {
    const { worker, sent } = postedNow(SOMEONE, level, times, age);
    await worker.request(SOMEONE, "fresh");
    await worker.tick();
    assert.ok(sent.includes(`${SOMEONE}/fresh`), JSON.stringify({ level, times, age }));
  }
});

test("trying a failed post again is held to the month too", async () => {
  const { db, worker, sent } = postedNow(SOMEONE, 1, FREE_POSTS_PER_MONTH, 60_000);
  db.tables.post_deliveries.push({ id: "failed", user_id: SOMEONE, workspace_id: "w1", post_id: "fresh", occurrence: "once", platform: "bluesky", connection_id: "bs1", state: "failed", error: "busy", attempts: 5, requested: false, due_at: new Date(T0 - 60_000).toISOString(), next_at: new Date(T0 - 60_000).toISOString(), created_at: new Date(T0 - 60_000).toISOString() });
  await assert.rejects(worker.request(SOMEONE, "fresh"), { message: OVER_MONTH });
  await worker.tick();
  assert.deepEqual(sent, []);
});

test("failed sends don't use up the month", async () => {
  const { db, worker, sent } = postedNow(SOMEONE, 1, FREE_POSTS_PER_MONTH, 60_000);
  for (const row of db.tables.post_deliveries) row.state = "failed";
  await worker.request(SOMEONE, "fresh");
  await worker.tick();
  assert.deepEqual(sent, [`${SOMEONE}/fresh`]);
});

test("one account's post that can't be read holds up nobody else's", async () => {
  for (const odd of [{ day: ["2026-10-27"] }, { start: ["08:00"] }, { platforms: { bluesky: true } }, { id: 7 }, { recurrence: "every:1:day", day: { y: 2026 } }]) {
    const { worker, sent, errors } = planned([onBluesky(SOMEONE, { id: "odd", ...odd }), onBluesky(EVERYONE_ELSE, { id: "fine" })]);
    await worker.tick();
    assert.deepEqual(sent, [`${EVERYONE_ELSE}/fine`], JSON.stringify(odd));
    assert.ok(errors.every(([message]) => !String(message).includes("planning failed")), JSON.stringify(odd));
  }
});

test("a page that ends on a post id saved as a number moves past that account instead of reading it again", async () => {
  // 500 posts whose id was saved as the number 1.0: the database orders them by the text "1.0", but they arrive as 1.
  const odd = Array.from({ length: 500 }, () => onBluesky(SOMEONE, { id: 1 }));
  const fine = onBluesky(EVERYONE_ELSE, { id: "fine" });
  const { db, worker, sent } = planned([...odd, fine]);
  const keyOf = (item) => [item.user_id, item.workspace_id, typeof item.post.id === "number" ? "1.0" : item.post.id].join("\u0000");
  let asked = 0;
  const rpc = db.rpc.bind(db);
  db.rpc = async (name, args) => {
    if (name !== "publisher_posts_after") return rpc(name, args);
    if (++asked > 10) throw new Error("still paging");
    // Like Postgres: the number comes back as its text, "1", which sorts before "1.0".
    const after = [args.after_user ?? "", args.after_workspace ?? "", args.after_post == null ? "" : String(args.after_post)].join("\u0000");
    return [...odd, fine].filter((item) => keyOf(item) > after).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1)).slice(0, args.size).map((item) => structuredClone(item));
  };
  await worker.sweep();
  assert.equal(asked, 2);
  asked = 0;
  await worker.tick();
  assert.ok(sent.includes(`${EVERYONE_ELSE}/fine`));
});

test("the uuid after one is the next in the order Postgres sorts them", () => {
  assert.equal(nextUuid("11111111-1111-4111-8111-111111111111"), "11111111-1111-4111-8111-111111111112");
  assert.equal(nextUuid("0000000f-ffff-ffff-ffff-ffffffffffff"), "00000010-0000-0000-0000-000000000000");
  assert.equal(nextUuid("ffffffff-ffff-ffff-ffff-ffffffffffff"), null);
  assert.equal(nextUuid("u1"), null);
});

test("a limit that lasts for days ends in a failed post with an email, not a wait without end", async () => {
  const { db, worker, advance } = setup({
    posts: [onLinkedIn()],
    send: () => {
      throw new PublishError("Limited for today.", { until: T0 + 60_000 });
    },
  });
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "queued");
  advance(GRACE_MS + 60_000);
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.equal(row.error, LATE);
});

test("a limit that would wait past the post's day fails then, rather than sending it two days late", async () => {
  const { db, worker } = setup({
    posts: [onLinkedIn()],
    send: () => {
      throw new PublishError("Limited for today.", { until: T0 + GRACE_MS + 2 * 60 * 60_000 });
    },
  });
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.equal(row.error, LATE);
});

test("a post due just before midnight still gets its wait when it's picked up just after", async () => {
  const { db, worker } = setup({
    posts: [onLinkedIn()],
    send: () => {
      throw new PublishError("Limited for today.", { until: T0 + GRACE_MS + 60_000 });
    },
  });
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "queued");
});

test("a limit met at the publish step after the post's day has gone by fails too", async () => {
  const { db, worker, advance } = setup({
    posts: [onLinkedIn()],
    send: () => ({ state: "processing", publishId: "image:a" }),
    check: () => ({ state: "ready" }),
    publish: () => {
      throw new PublishError("Limited for today.", { until: T0 + 2 * 60_000 });
    },
  });
  await worker.tick();
  advance(60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "processing");
  advance(GRACE_MS);
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.equal(row.error, LATE);
});

test("Post now on a post that failed long ago waits out a limit, instead of calling it too late", async () => {
  const { db, worker, advance } = setup({
    posts: [onLinkedIn()],
    send: () => {
      throw new PublishError("Limited for today.", { until: T0 + 60_000 });
    },
  });
  await worker.tick();
  advance(GRACE_MS + 60_000);
  await worker.tick();
  assert.equal(db.tables.post_deliveries[0].state, "failed");
  advance(2 * GRACE_MS);
  await worker.request("u1", "p1");
  await worker.tick();
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "queued");
  assert.equal(row.error, "Limited for today.");
});

test("a failed post's words don't promise another go, however the network worded it", async () => {
  const { db, worker, advance } = setup({
    posts: [onLinkedIn()],
    send: () => {
      throw new PublishError("The upload stopped. Carrying on soon.", { retry: true });
    },
  });
  for (let i = 0; i < 12; i++) {
    await worker.tick();
    advance(6 * 60 * 60_000);
    if (db.tables.post_deliveries[0]?.state === "failed") break;
  }
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "failed");
  assert.equal(row.error, "The upload stopped.");
});

test("stopping saves a renewed login that couldn't be saved earlier, and survives a failure to", async () => {
  let saved = 0;
  const stopWith = (vault) => createWorker({ db: fakeDb(), vault, networks: {}, media: {}, log: { error() {}, warn() {}, info() {} } }).stop(10);
  assert.equal(await stopWith({ saveRenewed: async () => saved++ }), true);
  assert.equal(saved, 1);
  assert.equal(await stopWith({ saveRenewed: async () => { throw new Error("database down"); } }), true);
});

test("a YouTube video that uploads ahead goes out hours before its time, once, and keeps its time as when it's due", async () => {
  // Due at 22:00; timed at 12:00, so its upload starts six hours early, at 16:00 (T0).
  const posts = [{ ...scheduled({ platforms: ["youtube"], start: "22:00", uploadAhead: true, sendFrom: "2026-10-12T12:00:00Z" }), connections: [{ id: "yt1", platform: "youtube" }] }];
  const { db, worker, advance, calls } = setup({ posts });
  advance(-60_000);
  await worker.tick();
  assert.equal(calls.length, 0, "not before its lead");
  advance(60_000);
  await worker.tick();
  advance(30_000);
  await worker.tick();
  assert.deepEqual(calls.map((call) => call.name), ["youtube"]);
  const [row] = db.tables.post_deliveries;
  assert.equal(row.state, "sent");
  assert.equal(row.due_at, "2026-10-12T22:00:00.000Z");
});

test("a video that uploads ahead, moved later before its upload began, waits for its new lead", async () => {
  const posts = [{ ...scheduled({ platforms: ["youtube"], start: "22:00", uploadAhead: true, sendFrom: "2026-10-12T12:00:00Z" }), connections: [{ id: "yt1", platform: "youtube" }] }];
  let busy = true;
  const { db, worker, advance, calls } = setup({
    posts,
    send: () => {
      if (busy) throw new PublishError("Busy.", { retry: true });
      return { state: "sent", publishId: "yt" };
    },
  });
  await worker.tick();
  assert.equal(calls.length, 1);
  posts[0].post.day = "2026-10-13";
  busy = false;
  advance(5 * 60_000);
  await worker.tick();
  assert.equal(calls.length, 1, "held for the new lead");
  const [held] = db.tables.post_deliveries;
  assert.equal(held.due_at, "2026-10-13T22:00:00.000Z");
  assert.equal(held.next_at, "2026-10-13T16:00:00.000Z");
});
