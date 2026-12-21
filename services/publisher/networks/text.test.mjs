import assert from "node:assert/strict";
import test from "node:test";

import { captionOf, graphemes } from "./text.mjs";

test("a network's own words go out over the shared caption", () => {
  const post = { title: "launch-cut", description: "Shared words", captions: { x: "Words for X" } };
  assert.equal(captionOf(post, "x"), "Words for X");
  assert.equal(captionOf(post, "bluesky"), "Shared words");
});

test("blank own words give way to the shared caption", () => {
  assert.equal(captionOf({ title: "launch-cut", description: "Shared words", captions: { tiktok: "  " } }, "tiktok"), "Shared words");
});

test("a post with no caption goes out with none, never its title or file name", () => {
  assert.equal(captionOf({ title: "IMG_2041", description: null }, "tiktok"), "");
  assert.equal(captionOf({ title: "IMG_2041", description: "" }, "bluesky"), "");
  assert.equal(captionOf({ title: "IMG_2041", description: "", captions: {} }, "linkedin"), "");
});

test("with no caption, a post that also goes to YouTube says its YouTube title everywhere else", () => {
  const platforms = ["youtube", "tiktok", "instagram", "facebook", "threads", "x", "linkedin", "bluesky"];
  const post = { title: "notre-clan.mp4", description: "", platforms, youtube: { title: "Notre clan" } };
  for (const platform of platforms.slice(1)) assert.equal(captionOf(post, platform), "Notre clan", platform);
  assert.equal(captionOf(post, "youtube"), "", "YouTube's description stays empty, not a copy of its title");
  assert.equal(captionOf({ ...post, youtube: {} }, "x"), "notre-clan.mp4", "the title YouTube goes out with");
  assert.equal(captionOf({ ...post, description: "Shared words" }, "instagram"), "Shared words");
  assert.equal(captionOf({ ...post, captions: { facebook: "Facebook words" } }, "facebook"), "Facebook words");
  assert.equal(captionOf({ ...post, platforms: ["x", "bluesky"] }, "x"), "");
});

test("other networks get the title exactly as YouTube sends it, and odd data never stops a post", () => {
  const post = (extra) => ({ description: "", platforms: ["youtube", "bluesky"], ...extra });
  assert.equal(captionOf(post({ youtube: { title: "  Notre clan  " }, description: " \n " }), "bluesky"), "Notre clan");
  assert.equal(captionOf(post({ youtube: { title: "é".repeat(150) } }), "bluesky"), "é".repeat(100));
  assert.equal(captionOf(post({ youtube: { title: 42 }, title: "Clip" }), "bluesky"), "Clip");
  assert.equal(captionOf(post({ youtube: null, title: null }), "bluesky"), "");
  assert.equal(captionOf({ description: "", platforms: "youtube", youtube: { title: "Notre clan" } }, "bluesky"), "");
});

test("an emoji counts as one character, as Bluesky counts its limit", () => {
  assert.equal(graphemes("👍🏽👨‍👩‍👧é"), 3);
});
