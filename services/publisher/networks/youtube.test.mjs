import assert from "node:assert/strict";
import test from "node:test";

import { PublishError } from "../errors.mjs";
import { youtube } from "./youtube.mjs";

const VIDEO = { id: "p1", key: "posts/u1/p1", size: 100, type: "video/mp4", kind: "video" };
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc";
const media = { bytes: async (_key, from, to) => Buffer.alloc(to - from + 1) };

async function upload(asked, kept) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    return new Response(JSON.stringify({ id: "vid1", status: { privacyStatus: kept, uploadStatus: "uploaded" } }), { status: 200 });
  };
  try {
    return await youtube.send({
      post: { id: "p1", title: "Hi", platforms: ["youtube"], youtube: { title: "Hi", privacy: asked } },
      session: { accessToken: "a" },
      files: [VIDEO],
      media,
      delivery: { user_id: "u1" },
      progress: async () => {},
    });
  } finally {
    globalThis.fetch = original;
  }
}

test("a video YouTube kept private, though it was meant to be public, says so", async () => {
  const result = await upload("public", "private");
  assert.equal(result.state, "sent");
  assert.equal(result.note, "private");
  assert.equal((await upload(undefined, "private")).note, "private");
  assert.equal((await upload("unlisted", "private")).note, "private");
});

test("a video that went out as asked has no note", async () => {
  assert.equal((await upload("public", "public")).note, undefined);
  assert.equal((await upload("private", "private")).note, undefined);
  assert.equal((await upload("unlisted", "unlisted")).note, undefined);
});

test("starting an upload is tried again when YouTube is busy, and not when it turns the video down", async (t) => {
  const starting = () => youtube.send({ post: { id: "p1", title: "Hi", platforms: ["youtube"], youtube: { title: "Hi", privacy: "public" } }, session: { accessToken: "a" }, files: [VIDEO], media, delivery: { user_id: "u1" }, progress: async () => {} });
  for (const status of [500, 503, 429]) {
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "Backend Error", errors: [{ reason: "backendError" }] } }, { status }), { times: 1 });
    await assert.rejects(starting(), (error) => error instanceof PublishError && error.retry === true, `after ${status}`);
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "Too long", errors: [{ reason: "invalidTitle" }] } }, { status: 400 }), { times: 1 });
  await assert.rejects(starting(), (error) => error instanceof PublishError && error.retry === false);
});

/** Runs one upload against a stand-in YouTube, keeping each request's url and body. */
async function sent(t, { post, delivery = { user_id: "u1" }, files = [VIDEO], thumbnail = 200, postFile } = {}) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const href = String(url);
    asked.push({ url: href, method: init.method, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    if (href.includes("/thumbnails/set")) return new Response("{}", { status: thumbnail });
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    return Response.json({ id: "vid1", status: { privacyStatus: asked[0]?.body?.status?.privacyStatus, uploadStatus: "uploaded" } });
  });
  const result = await youtube.send({
    post: { id: "p1", title: "Hi", platforms: ["youtube"], ...post },
    session: { accessToken: "a" },
    files,
    media: { ...media, postFile: postFile ?? (async (_user, id) => ({ id, key: `vods/u1/${id}`, size: 5, type: "image/jpeg", kind: "image" })) },
    delivery,
    progress: async () => {},
  });
  return { result, asked };
}

const inHours = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

test("a video uploading ahead goes up private, for YouTube to make public at its time, and isn't taken for a locked one", async (t) => {
  const { result, asked } = await sent(t, { post: { uploadAhead: true, youtube: { title: "Hi", privacy: "public" } }, delivery: { user_id: "u1", due_at: inHours(5) } });
  const status = asked[0].body.status;
  assert.equal(status.privacyStatus, "private");
  assert.ok(Math.abs(Date.parse(status.publishAt) - (Date.now() + 5 * 3_600_000)) < 60_000);
  assert.equal(result.note, undefined);
});

test("a video uploading ahead goes up as asked when it isn't public, or its time is too close", async (t) => {
  for (const [privacy, hours] of [["unlisted", 5], ["private", 5], ["public", 0.1], ["public", -1]]) {
    const { asked } = await sent(t, { post: { uploadAhead: true, youtube: { title: "Hi", privacy } }, delivery: { user_id: "u1", due_at: inHours(hours) } });
    assert.equal(asked[0].body.status.privacyStatus, privacy, `${privacy} in ${hours} h`);
    assert.equal(asked[0].body.status.publishAt, undefined, `${privacy} in ${hours} h`);
  }
});

test("a whole stream's recording, past 2 GB, goes up", async (t) => {
  const { result } = await sent(t, { post: { youtube: { title: "Hi" } }, files: [{ ...VIDEO, size: 30 * 1024 ** 3 }] });
  assert.equal(result.state, "sent");
});

test("the post's thumbnail goes up after its video; one YouTube turns down leaves the video posted, with a note", async (t) => {
  const post = { youtube: { title: "Hi", thumbnail: "p1_vodthumb" } };
  const set = await sent(t, { post });
  const call = set.asked.find((item) => item.url.includes("/thumbnails/set"));
  assert.ok(call.url.includes("videoId=vid1"));
  assert.equal(set.result.note, undefined);
  t.mock.restoreAll();
  const refused = await sent(t, { post, thumbnail: 403 });
  assert.equal(refused.result.state, "sent");
  assert.equal(refused.result.note, "thumbnail");
  t.mock.restoreAll();
  const gone = await sent(t, { post, postFile: async () => null });
  assert.equal(gone.result.note, "thumbnail");
});

/** A stand-in YouTube whose channel answers `longUploads` (or fails with `channelStatus`), keeping each request. */
function channelSays(t, longUploads, channelStatus = 200) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const href = String(url);
    asked.push({ url: href, method: init.method ?? "GET" });
    if (href.includes("/youtube/v3/channels")) {
      return Response.json(channelStatus === 200 ? { items: [{ status: { longUploadsStatus: longUploads } }] } : { error: { errors: [{ reason: "forbidden" }] } }, { status: channelStatus });
    }
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    return Response.json({ id: "vid1", status: { privacyStatus: "public", uploadStatus: "uploaded" } });
  });
  const send = (seconds) =>
    youtube.send({
      post: { id: "p1", title: "Hi", platforms: ["youtube"], youtube: { title: "Hi", privacy: "public" }, vod: { part: "a", stream: "1", seconds } },
      session: { accessToken: "a" },
      files: [VIDEO],
      media,
      delivery: { user_id: "u1" },
      progress: async () => {},
    });
  return { asked, send };
}

test("a part over 15 minutes to a channel YouTube won't let post long videos fails before any of it is sent", async (t) => {
  const { asked, send } = channelSays(t, "disallowed");
  await assert.rejects(send(15 * 60 + 1), (error) => error instanceof PublishError && error.retry === false && /15 minutes or less/.test(error.message));
  assert.equal(asked.filter((call) => call.method !== "GET").length, 0, "nothing uploaded");
});

// "eligible" can stay after the channel is verified in Studio; YouTube refuses the upload itself if it really isn't.
test("a long part goes up to a verified channel, one YouTube still calls eligible, or when YouTube won't say; a short one doesn't ask", async (t) => {
  for (const [status, code] of [["allowed", 200], ["eligible", 200], ["longUploadsUnspecified", 200], [undefined, 403]]) {
    const { send } = channelSays(t, status, code);
    assert.equal((await send(12 * 3600 - 60)).state, "sent", `${status} ${code}`);
    t.mock.restoreAll();
  }
  const { asked, send } = channelSays(t, "eligible");
  assert.equal((await send(15 * 60)).state, "sent");
  assert.ok(!asked.some((call) => call.url.includes("/channels")));
});

test("a long upload says how far it's got every 256 MB, carries on from where YouTube got to, and starting over clears it", async (t) => {
  const GB = 1024 ** 3;
  const said = [];
  const run = (delivery, size) =>
    youtube.send({
      post: { id: "p1", title: "Hi", platforms: ["youtube"], youtube: { title: "Hi" } },
      session: { accessToken: "a" },
      files: [{ ...VIDEO, size }],
      media,
      delivery: { user_id: "u1", ...delivery },
      progress: async () => {},
      uploaded: async (share) => void said.push(share),
    });
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    const range = init.headers?.["Content-Range"] ?? "";
    const piece = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    if (piece && Number(piece[2]) + 1 < Number(piece[3])) return new Response(null, { status: 308, headers: { range: `bytes=0-${piece[2]}` } });
    if (range.startsWith("bytes */")) return new Response(null, { status: 308, headers: { range: `bytes=0-${GB / 2 - 1}` } });
    return Response.json({ id: "vid1", status: { privacyStatus: "public", uploadStatus: "uploaded" } });
  });

  await run({}, GB);
  assert.deepEqual(said, [0.25, 0.5, 0.75]);

  said.length = 0;
  await run({ publish_id: `upload:${UPLOAD}` }, GB);
  assert.deepEqual(said, [0.5, 0.75]);

  said.length = 0;
  await run({ progress: 0.4 }, 100);
  assert.deepEqual(said, [0]);
});
