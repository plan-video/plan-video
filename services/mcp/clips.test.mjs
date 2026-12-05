/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { findClips } from "./clips.mjs";

const VIDEO = { id: "2940471411", title: "GTA RP", channel: "LIRIK", login: "lirik", game: "GTA V", seconds: 3600.4 };
const LINK = "https://www.twitch.tv/videos/2940471411";

/** services/clips answering with these ndjson lines, then holding the stream open unless `end`. */
function clipsService(lines, { end = true, status = 200, error } = {}) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    if (status !== 200) return Response.json({ error }, { status });
    const body = new ReadableStream({
      start(controller) {
        for (const line of lines) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
        if (end) controller.close();
        init.signal.addEventListener("abort", () => controller.error(init.signal.reason), { once: true });
      },
    });
    return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
  };
  return { asked, fetch };
}

const options = (fetch) => ({ clipsUrl: "http://clips.test", token: "agent-token", forwardedFor: "198.51.100.7", fetch });

test("a finished scan gives the stream and its clips, best first, timed on the broadcast", async () => {
  const moment = { start: 3725.6, end: 3751.2, score: 87.6, title: "No way", caption: "he did NOT #gta", reason: "Chat lost it", words: [], window: { start: 3700, end: 3760 } };
  const service = clipsService([{ type: "video", video: VIDEO }, { type: "step", step: "picking" }, { type: "done", video: VIDEO, moments: [moment], heard: { words: [], spans: [] } }]);
  const outcome = await findClips({ link: LINK }, options(service.fetch));

  assert.equal(outcome.error, false);
  assert.deepEqual(JSON.parse(outcome.text), {
    status: "done",
    stream: { id: VIDEO.id, title: "GTA RP", channel: "LIRIK", source: "twitch", seconds: 3600, game: "GTA V" },
    clips: [{ title: "No way", at: "1:02:05", seconds: 25.6, virality: 88, caption: "he did NOT #gta", reason: "Chat lost it" }],
  });
  assert.equal(service.asked[0].url, "http://clips.test/api/clips/scan");
  assert.equal(service.asked[0].headers.Authorization, "Bearer agent-token");
  assert.equal(service.asked[0].headers["X-Forwarded-For"], "198.51.100.7");
  assert.deepEqual(service.asked[0].body, { link: LINK });
});

test("a scan still at work when the wait is over says so and where it is, and leaves the scan running", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const service = clipsService([{ type: "video", video: VIDEO }, { type: "step", step: "transcribing", done: 4, total: 30 }], { end: false });
  const pending = findClips({ link: LINK }, { ...options(service.fetch), waitMs: 50_000 });
  // Every line sent so far is read before the wait runs out.
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(50_000);
  const outcome = await pending;

  assert.equal(outcome.error, false);
  assert.deepEqual(JSON.parse(outcome.text), {
    status: "running",
    step: "Hearing what was said: 4 of 30 stretches",
    stream: { id: VIDEO.id, title: "GTA RP", channel: "LIRIK", source: "twitch", seconds: 3600, game: "GTA V" },
    clips: [],
  });
});

test("a scan refused or failed is an error in Clip Studio's own words", async () => {
  const spent = clipsService([], { status: 402, error: "You've found clips in this month's 30 streams. They come back on 2027-01-01." });
  assert.deepEqual(await findClips({ link: LINK }, options(spent.fetch)), { text: "You've found clips in this month's 30 streams. They come back on 2027-01-01.", error: true });

  const failed = clipsService([{ type: "video", video: VIDEO }, { type: "error", status: 422, error: "Nothing stood out in that broadcast." }]);
  assert.deepEqual(await findClips({ link: LINK }, options(failed.fetch)), { text: "Nothing stood out in that broadcast.", error: true });

  const asked = clipsService([]);
  assert.equal((await findClips({ link: "  " }, options(asked.fetch))).error, true);
  assert.equal(asked.asked.length, 0);
});
