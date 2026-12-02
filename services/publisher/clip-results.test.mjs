import { test } from "node:test";
import assert from "node:assert/strict";

import { createClipResults, SETTLE_MS } from "./clip-results.mjs";
import { fakeDb } from "./fake-db.mjs";

const OWNER = "0f0f0f0f-0000-4000-8000-000000000001";
const T0 = Date.parse("2026-12-20T03:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const DAY = 24 * 60 * 60_000;

const clip = (id, values) => ({ user_id: OWNER, id, project_key: `p-${id}`, scheduled: true, measured_at: null, views: null, likes: null, comments: null, updated_at: iso(T0 - 10 * DAY), ...values });
const delivery = (post, platform, values) => ({ id: `${post}-${platform}`, user_id: OWNER, post_id: post, platform, connection_id: `${platform}1`, state: "sent", publish_id: `${platform}-id`, url: null, due_at: iso(T0 - SETTLE_MS - DAY), ...values });

function setup({ clips, posts, deliveries, numbers }) {
  const db = fakeDb();
  db.tables.clip_feedback = clips;
  db.tables.posts = posts.map(([id, project]) => ({ owner_id: OWNER, id, status: "posted", project }));
  db.tables.post_deliveries.push(...deliveries);
  const asked = [];
  const vault = { fresh: async (_user, connectionId) => ({ session: { accessToken: `t-${connectionId}` } }) };
  const results = createClipResults({
    db,
    vault,
    now: () => T0,
    log: { log() {}, error() {} },
    numbers: async (platform, session, row) => (asked.push([platform, session.accessToken, row.publish_id]), numbers(platform, row)),
  });
  const byId = (id) => db.tables.clip_feedback.find((row) => row.id === id);
  return { results, asked, byId };
}

test("a week after a clip's post went out, its numbers on every network are added up and kept; younger posts and failing networks wait", async () => {
  const { results, asked, byId } = setup({
    clips: [
      clip("a"),
      clip("young"),
      clip("flaky"),
      clip("x-only"),
      clip("never-sent"),
      clip("gave-up", { updated_at: iso(T0 - 61 * DAY) }),
      clip("done", { measured_at: iso(T0 - DAY), views: 5 }),
    ],
    posts: [["post-a", "p-a"], ["post-young", "p-young"], ["post-flaky", "p-flaky"], ["post-x", "p-x-only"], ["post-done", "p-done"]],
    deliveries: [
      delivery("post-a", "youtube"),
      delivery("post-a", "tiktok"),
      delivery("post-a", "instagram", { state: "failed" }),
      delivery("post-young", "youtube", { due_at: iso(T0 - DAY) }),
      delivery("post-flaky", "threads"),
      delivery("post-x", "x"),
      delivery("post-done", "youtube"),
    ],
    numbers: (platform) => {
      if (platform === "threads") throw new Error("Threads is down");
      return platform === "youtube" ? { views: 1000, likes: 50, comments: 4 } : { views: 300, likes: 20, comments: 1 };
    },
  });
  const counts = await results.run();
  assert.deepEqual(counts, { measured: 1, closed: 2, failed: 0 });
  assert.deepEqual(byId("a"), { ...byId("a"), views: 1300, likes: 70, comments: 5, measured_at: iso(T0) });
  assert.equal(byId("young").measured_at, null);
  assert.equal(byId("flaky").measured_at, null);
  assert.deepEqual([byId("x-only").views, byId("x-only").measured_at], [null, iso(T0)]);
  assert.equal(byId("never-sent").measured_at, null);
  assert.deepEqual([byId("gave-up").views, byId("gave-up").measured_at], [null, iso(T0)]);
  assert.equal(byId("done").views, 5);
  assert.deepEqual(asked.map(([platform]) => platform).sort(), ["threads", "tiktok", "youtube"]);
});
