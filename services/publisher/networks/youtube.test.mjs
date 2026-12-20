import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { PublishError } from "../errors.mjs";
import { youtube } from "./youtube.mjs";

const VIDEO = { id: "p1", key: "posts/u1/p1", size: 100, type: "video/mp4", kind: "video" };
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc";
const MB = 1024 ** 2;
const GB = 1024 ** 3;
/** Storage that streams the asked bytes in 64 MB pieces, counted rather than filled. */
const media = {
  bytes: async (_key, from, to) => Buffer.alloc(to - from + 1),
  stream: async (_key, [from, to]) =>
    ReadableStream.from(
      (function* () {
        for (let at = from; at <= to; at += 64 * MB) yield { length: Math.min(64 * MB, to - at + 1) };
      })(),
    ),
};
const thumbnailFile = async (_user, id) => ({ id, key: `vods/u1/${id}`, size: 5, type: "image/jpeg", kind: "image" });
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Asks after vid1, which YouTube says has `status` (null: no such video), `minutes` after its upload finished. */
async function looked(t, status, { post = { youtube: { title: "Hi", privacy: "public" } }, minutes = 1, thumbnail = 200, postFile = thumbnailFile } = {}) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const href = String(url);
    asked.push(href);
    if (href.includes("/thumbnails/set")) return new Response("{}", { status: thumbnail });
    return Response.json({ items: status ? [{ status }] : [] });
  });
  const result = await youtube.check({
    post: { id: "p1", title: "Hi", platforms: ["youtube"], ...post },
    session: { accessToken: "a" },
    delivery: { user_id: "u1", publish_id: "vid1", updated_at: minutesAgo(minutes) },
    media: { ...media, postFile },
  });
  return { result, asked };
}

test("a finished upload stays processing until YouTube has taken the video in, then it's posted", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    return Response.json({ id: "vid1", status: { privacyStatus: "public", uploadStatus: "uploaded" } });
  });
  const result = await youtube.send({ post: { id: "p1", title: "Hi", youtube: { title: "Hi" } }, session: { accessToken: "a" }, files: [VIDEO], media, delivery: { user_id: "u1" }, progress: async () => {} });
  assert.deepEqual(result, { state: "processing", publishId: "vid1" });
  t.mock.restoreAll();
  assert.deepEqual((await looked(t, { uploadStatus: "uploaded", privacyStatus: "public" })).result, { state: "processing", publishId: "vid1" });
  t.mock.restoreAll();
  assert.deepEqual((await looked(t, { uploadStatus: "processed", privacyStatus: "public" })).result, { state: "sent", publishId: "vid1", url: "https://www.youtube.com/watch?v=vid1" });
});

test("a video YouTube turns down after its upload fails with YouTube's reason, without trying again or setting its thumbnail", async (t) => {
  const post = { youtube: { title: "Hi", thumbnail: "p1_vodthumb" } };
  for (const [status, reason] of [
    [{ uploadStatus: "rejected", rejectionReason: "length" }, /too long.*youtube\.com\/verify/],
    [{ uploadStatus: "failed", failureReason: "codec" }, /format/],
    [{ uploadStatus: "deleted" }, /didn't accept/],
  ]) {
    const asked = [];
    t.mock.method(globalThis, "fetch", async (url) => (asked.push(String(url)), Response.json({ items: [{ status }] })));
    const checking = youtube.check({ post: { id: "p1", ...post }, session: { accessToken: "a" }, delivery: { user_id: "u1", publish_id: "vid1", updated_at: minutesAgo(1) }, media: { ...media, postFile: thumbnailFile } });
    await assert.rejects(checking, (error) => error instanceof PublishError && error.retry === false && reason.test(error.message), status.uploadStatus);
    assert.ok(!asked.some((url) => url.includes("/thumbnails/set")), status.uploadStatus);
    t.mock.restoreAll();
  }
});

test("an earlier try's finished upload YouTube since turned down fails instead of going up again", async (t) => {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (_url, init = {}) => {
    asked.push(init.method ?? "GET");
    return Response.json({ items: [{ status: { uploadStatus: "rejected", rejectionReason: "length" } }] });
  });
  const sending = youtube.send({ post: { id: "p1", title: "Hi", youtube: { title: "Hi" } }, session: { accessToken: "a" }, files: [VIDEO], media, delivery: { user_id: "u1", publish_id: "vid1" }, progress: async () => {} });
  await assert.rejects(sending, (error) => error instanceof PublishError && /too long/.test(error.message));
  assert.deepEqual(asked, ["GET"]);
});

test("a video still processing after 90 minutes is taken as posted, and one YouTube has no record of fails after 10, as when it was deleted there", async (t) => {
  assert.equal((await looked(t, { uploadStatus: "uploaded", privacyStatus: "public" }, { minutes: 91 })).result.state, "sent");
  t.mock.restoreAll();
  assert.equal((await looked(t, { uploadStatus: "uploaded", privacyStatus: "public" }, { minutes: 11 })).result.state, "processing");
  t.mock.restoreAll();
  assert.equal((await looked(t, null, { minutes: 1 })).result.state, "processing");
  t.mock.restoreAll();
  await assert.rejects(looked(t, null, { minutes: 11 }), (error) => error instanceof PublishError && error.retry === false);
});

test("a video YouTube kept private, though it was meant to be public, says so; one that went out as asked has no note", async (t) => {
  const note = async (asked, kept, extra = {}) => {
    const { result } = await looked(t, { uploadStatus: "processed", privacyStatus: kept }, { post: { youtube: { title: "Hi", privacy: asked }, ...extra } });
    t.mock.restoreAll();
    return result.note;
  };
  assert.equal(await note("public", "private"), "private");
  assert.equal(await note(undefined, "private"), "private");
  assert.equal(await note("unlisted", "private"), "private");
  assert.equal(await note("public", "public"), undefined);
  assert.equal(await note("private", "private"), undefined);
  assert.equal(await note("unlisted", "unlisted"), undefined);
  // Private until its time on purpose.
  assert.equal(await note("public", "private", { uploadAhead: true }), undefined);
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
async function sent(t, { post, delivery = { user_id: "u1" }, files = [VIDEO] } = {}) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const href = String(url);
    asked.push({ url: href, method: init.method, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    return Response.json({ id: "vid1", status: { privacyStatus: asked[0]?.body?.status?.privacyStatus, uploadStatus: "uploaded" } });
  });
  const result = await youtube.send({ post: { id: "p1", title: "Hi", platforms: ["youtube"], ...post }, session: { accessToken: "a" }, files, media, delivery, progress: async () => {} });
  return { result, asked };
}

const inHours = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

test("a video uploading ahead goes up private, for YouTube to make public at its time", async (t) => {
  const { asked } = await sent(t, { post: { uploadAhead: true, youtube: { title: "Hi", privacy: "public" } }, delivery: { user_id: "u1", due_at: inHours(5) } });
  const status = asked[0].body.status;
  assert.equal(status.privacyStatus, "private");
  assert.ok(Math.abs(Date.parse(status.publishAt) - (Date.now() + 5 * 3_600_000)) < 60_000);
});

test("a video uploading ahead goes up as asked when it isn't public, or its time is too close", async (t) => {
  for (const [privacy, hours] of [["unlisted", 5], ["private", 5], ["public", 0.1], ["public", -1]]) {
    const { asked } = await sent(t, { post: { uploadAhead: true, youtube: { title: "Hi", privacy } }, delivery: { user_id: "u1", due_at: inHours(hours) } });
    assert.equal(asked[0].body.status.privacyStatus, privacy, `${privacy} in ${hours} h`);
    assert.equal(asked[0].body.status.publishAt, undefined, `${privacy} in ${hours} h`);
  }
});

test("a whole stream's recording, past 2 GB, goes up in one request, streamed from storage", async (t) => {
  const { result, asked } = await sent(t, { post: { youtube: { title: "Hi" } }, files: [{ ...VIDEO, size: 30 * GB }] });
  assert.equal(result.state, "processing");
  const puts = asked.filter((call) => call.method === "PUT");
  assert.equal(puts.length, 1);
  assert.ok(puts[0].body instanceof ReadableStream);
});

test("the bytes of an upload aren't kept in memory once sent", async (t) => {
  const size = 256 * MB;
  const server = createServer((request, response) => {
    if (request.headers["content-range"]?.startsWith("bytes */")) return response.writeHead(308).end();
    request.resume().on("end", () => response.writeHead(200, { "Content-Type": "application/json" }).end('{"id":"vid1"}'));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const before = process.memoryUsage().arrayBuffers;
  let most = 0;
  const fresh = {
    stream: async (_key, [from, to]) =>
      ReadableStream.from(
        (function* () {
          for (let at = from; at <= to; at += MB) {
            most = Math.max(most, process.memoryUsage().arrayBuffers - before);
            yield Buffer.alloc(Math.min(MB, to - at + 1));
          }
        })(),
      ),
  };
  const result = await youtube.send({
    post: { youtube: { title: "Hi" } },
    session: { accessToken: "a" },
    files: [{ ...VIDEO, size }],
    media: fresh,
    delivery: { user_id: "u1", publish_id: `upload:http://127.0.0.1:${server.address().port}/upload` },
    progress: async () => {},
  });
  assert.deepEqual(result, { state: "processing", publishId: "vid1" });
  assert.ok(most < 64 * MB, `held ${Math.round(most / MB)} MB of a ${size / MB} MB upload`);
});

test("the post's thumbnail goes up once YouTube has the video; one YouTube turns down leaves the video posted, with a note", async (t) => {
  const post = { youtube: { title: "Hi", thumbnail: "p1_vodthumb" } };
  const processed = { uploadStatus: "processed", privacyStatus: "public" };
  const set = await looked(t, processed, { post });
  assert.ok(set.asked.find((url) => url.includes("/thumbnails/set")).includes("videoId=vid1"));
  assert.equal(set.result.note, undefined);
  t.mock.restoreAll();
  const refused = await looked(t, processed, { post, thumbnail: 403 });
  assert.equal(refused.result.state, "sent");
  assert.equal(refused.result.note, "thumbnail");
  t.mock.restoreAll();
  assert.equal((await looked(t, processed, { post, postFile: async () => null })).result.note, "thumbnail");
  t.mock.restoreAll();
  const waiting = await looked(t, { uploadStatus: "uploaded" }, { post });
  assert.ok(!waiting.asked.some((url) => url.includes("/thumbnails/set")), "not before YouTube has the video");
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
    assert.equal((await send(12 * 3600 - 60)).state, "processing", `${status} ${code}`);
    t.mock.restoreAll();
  }
  const { asked, send } = channelSays(t, "eligible");
  assert.equal((await send(15 * 60)).state, "processing");
  assert.ok(!asked.some((call) => call.url.includes("/channels")));
});

test("a long upload says how far it's got every 256 MB, carries on from where YouTube got to, and starting over clears it", async (t) => {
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
    if (init.headers?.["Content-Range"]?.startsWith("bytes */")) return new Response(null, { status: 308, headers: { range: `bytes=0-${GB / 2 - 1}` } });
    for await (const _piece of init.body);
    return Response.json({ id: "vid1", status: { privacyStatus: "public", uploadStatus: "uploaded" } });
  });

  await run({}, GB);
  assert.deepEqual(said, [0.25, 0.5, 0.75, 1]);

  said.length = 0;
  await run({ publish_id: `upload:${UPLOAD}` }, GB);
  assert.deepEqual(said, [0.5, 0.75, 1]);

  said.length = 0;
  await run({ progress: 0.4 }, 100);
  assert.deepEqual(said, [0]);
});

/** A stand-in upload: each PUT of bytes is answered by `answer`, and asking how far it got says `has` bytes. */
function uploading(t, { answer, has }) {
  const ranges = [];
  t.mock.method(globalThis, "fetch", async (_url, init = {}) => {
    if (init.method === "POST") return new Response("{}", { status: 200, headers: { location: UPLOAD } });
    const range = init.headers["Content-Range"];
    if (range.startsWith("bytes */")) return new Response(null, { status: 308, headers: has ? { range: `bytes=0-${has - 1}` } : {} });
    ranges.push([range, init.headers["Content-Length"]]);
    return answer(ranges.length, init);
  });
  const send = () => youtube.send({ post: { id: "p1", title: "Hi", youtube: { title: "Hi" } }, session: { accessToken: "a" }, files: [VIDEO], media, delivery: { user_id: "u1" }, progress: async () => {} });
  return { ranges, send };
}

test("an upload cut off partway carries on from what YouTube has, and stops to try later once it gets no further", async (t) => {
  const done = Response.json({ id: "vid1", status: { uploadStatus: "uploaded" } });
  const cut = uploading(t, { answer: (put) => (put === 1 ? new Response(null, { status: 503 }) : done), has: 50 });
  assert.equal((await cut.send()).state, "processing");
  assert.deepEqual(cut.ranges, [["bytes 0-99/100", "100"], ["bytes 50-99/100", "50"]]);
  t.mock.restoreAll();

  const stuck = uploading(t, { answer: () => Promise.reject(new TypeError("fetch failed")), has: 50 });
  await assert.rejects(stuck.send(), (error) => error instanceof PublishError && error.retry === true);
  assert.equal(stuck.ranges.length, 2);
  t.mock.restoreAll();

  const refused = uploading(t, { answer: () => Response.json({ error: { message: "Bad request", errors: [{ reason: "badContent" }] } }, { status: 400 }), has: 0 });
  await assert.rejects(refused.send(), (error) => error instanceof PublishError && error.retry === false);
  assert.equal(refused.ranges.length, 1);
});

test("an upload that moves nothing for two minutes is cut, to carry on later", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let started;
  const putting = new Promise((resolve) => (started = resolve));
  const { send } = uploading(t, {
    answer: (_put, init) => {
      started();
      return new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    },
    has: 0,
  });
  const sending = send();
  await putting;
  t.mock.timers.tick(2 * 60_000);
  await assert.rejects(sending, (error) => error instanceof PublishError && error.retry === true);
});
