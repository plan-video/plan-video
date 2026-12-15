import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { musicFromLink, parseMusicLink } from "./music.mjs";

test("music links are rebuilt from YouTube videos and SoundCloud tracks only", () => {
  const youtube = { site: "youtube", url: "https://www.youtube.com/watch?v=jNQXAC9IVRw" };
  assert.deepEqual(parseMusicLink("https://www.youtube.com/watch?v=jNQXAC9IVRw&list=RD123&t=40"), youtube);
  assert.deepEqual(parseMusicLink("youtu.be/jNQXAC9IVRw"), youtube);
  assert.deepEqual(parseMusicLink("https://music.youtube.com/watch?v=jNQXAC9IVRw"), youtube);
  assert.deepEqual(parseMusicLink("https://youtube.com/shorts/jNQXAC9IVRw"), youtube);
  assert.deepEqual(parseMusicLink("https://m.soundcloud.com/forss/flickermood?in=x/sets/y"), { site: "soundcloud", url: "https://soundcloud.com/forss/flickermood" });

  for (const refused of [
    "https://www.youtube.com/@somechannel",
    "https://soundcloud.com/forss",
    "https://soundcloud.com/forss/sets/album",
    "https://soundcloud.com/forss/likes",
    "https://soundcloud.com/forss/flickermood/comments",
    "https://soundcloud.com.evil.example/forss/flickermood",
    "http://169.254.169.254/latest/meta-data",
    "file:///etc/passwd",
    "https://example.com/song.mp3",
    "",
  ]) assert.equal(parseMusicLink(refused), null, refused);
});

async function fakeYtdlp(script) {
  const dir = await mkdtemp(join(tmpdir(), "fake-ytdlp-"));
  const path = join(dir, "yt-dlp");
  await writeFile(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
  return { path, done: () => rm(dir, { recursive: true, force: true }) };
}

test("a link yt-dlp filters out as too long is refused, not handed over empty", async (t) => {
  const fake = await fakeYtdlp("exit 0");
  t.after(fake.done);
  await assert.rejects(musicFromLink(parseMusicLink("youtu.be/jNQXAC9IVRw"), tmpdir(), { ytdlp: fake.path }), { status: 413 });
});

test("the title and path are read from the last two lines yt-dlp prints", async (t) => {
  const fake = await fakeYtdlp("echo '[info] noise'; echo 'Flickermood'; echo '/var/tmp/music-x/music.m4a'");
  t.after(fake.done);
  assert.deepEqual(await musicFromLink(parseMusicLink("soundcloud.com/forss/flickermood"), tmpdir(), { ytdlp: fake.path }), { title: "Flickermood", path: "/var/tmp/music-x/music.m4a" });
});

test("a SoundCloud failure is told as SoundCloud's, not YouTube's", async (t) => {
  const fake = await fakeYtdlp("echo 'ERROR: something broke' >&2; exit 1");
  t.after(fake.done);
  await assert.rejects(musicFromLink(parseMusicLink("soundcloud.com/forss/flickermood"), tmpdir(), { ytdlp: fake.path }), { status: 502, message: /SoundCloud/ });
});
