import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { byteRange, Played, sendPlayed } from "./played.mjs";

async function clipFile(bytes = Buffer.from("0123456789")) {
  const dir = await mkdtemp(join(tmpdir(), "played-test-"));
  const file = join(dir, "clip.mp4");
  await writeFile(file, bytes);
  return { dir, file, size: bytes.length };
}

/** A kept clip as `Played` sees it: removing its folder is the test's to watch. */
const named = (name, size = 10) => ({ dir: `/kept/${name}`, file: `/kept/${name}/clip.mp4`, size });

test("byte ranges as a player asks for them, within the file", () => {
  assert.deepEqual(byteRange("bytes=0-", 10), [0, 9]);
  assert.deepEqual(byteRange("bytes=2-5", 10), [2, 5]);
  assert.deepEqual(byteRange("bytes=8-99", 10), [8, 9]);
  assert.deepEqual(byteRange("bytes=-3", 10), [7, 9]);
  assert.deepEqual(byteRange("bytes=-30", 10), [0, 9]);
  assert.equal(byteRange(undefined, 10), null);
  assert.equal(byteRange("bytes=0-1,4-5", 10), null);
  assert.equal(byteRange("bytes=-", 10), null);
  assert.equal(byteRange("bytes=10-", 10), "unsatisfiable");
  assert.equal(byteRange("bytes=5-2", 10), "unsatisfiable");
  assert.equal(byteRange("bytes=-0", 10), "unsatisfiable");
});

test("a kept clip goes after minutes unread, and each read gives it the full time again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const removed = [];
  const played = new Played({ keepMs: 60_000, remove: (dir) => removed.push(dir) });
  const clip = named("a");
  const id = played.keep(clip.dir, clip.file, clip.size);
  t.mock.timers.tick(50_000);
  assert.ok(played.get(id));
  t.mock.timers.tick(50_000);
  assert.ok(played.get(id), "read 50 s ago");
  assert.deepEqual(removed, []);
  t.mock.timers.tick(60_000);
  assert.equal(played.get(id), null);
  assert.deepEqual(removed, [clip.dir]);
});

test("over the room, the clips read longest ago go first, never the one just kept", () => {
  const removed = [];
  const played = new Played({ mostBytes: 25, remove: (dir) => removed.push(dir) });
  const [a, b, c, big] = [named("a"), named("b"), named("c"), named("big", 40)];
  const idA = played.keep(a.dir, a.file, a.size);
  const idB = played.keep(b.dir, b.file, b.size);
  played.get(idA);
  const idC = played.keep(c.dir, c.file, c.size);
  assert.equal(played.get(idB), null);
  assert.ok(played.get(idA));
  assert.ok(played.get(idC));
  assert.deepEqual(removed, [b.dir]);
  const idBig = played.keep(big.dir, big.file, big.size);
  assert.ok(played.get(idBig));
  assert.equal(played.get(idA), null);
  assert.equal(played.get(idC), null);
  assert.deepEqual(removed, [b.dir, a.dir, c.dir]);
  assert.equal(played.get("not-an-id"), null);
});

test("for room, cuts made ahead and never read go before ones being watched", () => {
  const removed = [];
  const played = new Played({ mostBytes: 30, remove: (dir) => removed.push(dir) });
  const [watched, ahead, readAhead, next] = [named("watched"), named("ahead"), named("read-ahead"), named("next")];
  const idWatched = played.keep(watched.dir, watched.file, watched.size);
  const idAhead = played.keep(ahead.dir, ahead.file, ahead.size, { ahead: "u1" });
  const idRead = played.keep(readAhead.dir, readAhead.file, readAhead.size, { ahead: "u1" });
  played.get(idRead);
  const idNext = played.keep(next.dir, next.file, next.size, { ahead: "u2" });
  assert.deepEqual(removed, [ahead.dir]);
  assert.equal(played.get(idAhead), null);
  assert.ok(played.get(idWatched));
  assert.ok(played.get(idRead));
  assert.ok(played.get(idNext));
});

test("each person keeps only their newest few cuts made ahead, until one is read", () => {
  const removed = [];
  const played = new Played({ mostAhead: 2, remove: (dir) => removed.push(dir) });
  const [a, b, c, d] = [named("a"), named("b"), named("c"), named("d")];
  const idA = played.keep(a.dir, a.file, a.size, { ahead: "u1" });
  played.keep(b.dir, b.file, b.size, { ahead: "u1" });
  const other = named("other");
  played.keep(other.dir, other.file, other.size, { ahead: "u2" });
  played.keep(c.dir, c.file, c.size, { ahead: "u1" });
  assert.deepEqual(removed, [a.dir]);
  assert.equal(played.get(idA), null);
  const idD = played.keep(d.dir, d.file, d.size);
  played.get(idD);
  assert.deepEqual(removed, [a.dir], "a cut kept for playing isn't one made ahead");
});

test("a player reads the part it asks for, and learns the whole size", async (t) => {
  const clip = await clipFile();
  t.after(() => rm(clip.dir, { recursive: true, force: true }));
  const server = createServer((req, res) => void sendPlayed(req, res, clip));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/`;

  const part = await fetch(url, { headers: { Range: "bytes=3-6" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 3-6/10");
  assert.equal(await part.text(), "3456");

  const whole = await fetch(url);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("accept-ranges"), "bytes");
  assert.equal(await whole.text(), "0123456789");

  const past = await fetch(url, { headers: { Range: "bytes=10-" } });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get("content-range"), "bytes */10");
});
