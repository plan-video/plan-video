/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { captionShown, checkPost, clipPlatforms, nameFillsCaption, xLength, type PlatformId, type PostKind } from "./social";
import { fileTitle, postableExport } from "./social-media";

describe("checkPost's file sizes", () => {
  const MB = 1024 * 1024;
  const ALL: PlatformId[] = ["tiktok", "instagram", "youtube", "x", "facebook", "linkedin", "threads", "bluesky"];
  const sizeErrors = (bytes: number | undefined, kind: PostKind = "video", platforms = ALL) =>
    checkPost({
      kind,
      platforms,
      caption: () => "",
      title: () => "A title",
      media: () => ({ kind: "video", duration: 30, width: 1080, height: 1920, bytes }),
    })
      .filter((issue) => issue.level === "error")
      .map((issue) => `${issue.platform}: ${issue.message}`);

  it("refuses a video before it goes out where the network would refuse it for its size", () => {
    expect(sizeErrors(350 * MB)).toEqual(["tiktok: Videos can be up to 200 MB.", "instagram: Videos can be up to 300 MB.", "linkedin: Videos can be up to 200 MB.", "bluesky: Videos can be up to 100 MB."]);
    expect(sizeErrors(100 * MB)).toEqual([]);
    expect(sizeErrors(100 * MB + 1)).toEqual(["bluesky: Videos can be up to 100 MB."]);
    expect(sizeErrors(undefined), "a size that isn't known is left to the publisher").toEqual([]);
  });

  it("holds an Instagram story to its own 100 MB", () => {
    expect(sizeErrors(150 * MB, "story", ["instagram", "facebook"])).toEqual(["instagram: Story videos can be up to 100 MB."]);
  });
});

describe("postableExport", () => {
  it("takes H.264 + AAC in MP4 or MOV, with or without sound", () => {
    expect(postableExport({ format: "mp4", video: { codec: "avc" }, audio: { codec: "aac" } })).toBe(true);
    expect(postableExport({ format: "mov", video: { codec: "avc" }, audio: { codec: "aac" } })).toBe(true);
    expect(postableExport({ format: "mp4", video: { codec: "avc" }, audio: { enabled: false, codec: "opus" } })).toBe(true);
  });

  it("turns away what a network would refuse at send time", () => {
    expect(postableExport({ format: "webm", video: { codec: "vp9" }, audio: { codec: "opus" } })).toBe(false);
    expect(postableExport({ format: "ogg" })).toBe(false);
    expect(postableExport({ format: "wav" })).toBe(false);
    expect(postableExport({ format: "mp4", video: { codec: "av1" }, audio: { codec: "aac" } })).toBe(false);
    expect(postableExport({ format: "mp4", video: { codec: "hevc" }, audio: { codec: "aac" } })).toBe(false);
    expect(postableExport({ format: "mp4", video: { codec: "avc" }, audio: { codec: "opus" } })).toBe(false);
    expect(postableExport({ format: "mp4", video: { enabled: false }, audio: { codec: "aac" } })).toBe(false);
  });
});

describe("fileTitle", () => {
  it("turns a file name into words", () => {
    expect(fileTitle("My trip to Lisbon.mp4")).toBe("My trip to Lisbon");
    expect(fileTitle("best_clutch_ever.MOV")).toBe("best clutch ever");
    expect(fileTitle("how-to-edit-faster.mp4")).toBe("how to edit faster");
    expect(fileTitle("Q&A - part 2.mp4")).toBe("Q&A - part 2");
    expect(fileTitle("Video of my dog.mp4")).toBe("Video of my dog");
  });

  it("leaves out names a camera or app made up", () => {
    expect(fileTitle("IMG_4821.JPG")).toBe("");
    expect(fileTitle("VID_20261127_101500.mp4")).toBe("");
    expect(fileTitle("PXL_20261127_101500123.mp4")).toBe("");
    expect(fileTitle("Screenshot 2026-11-27 at 10.02.11.png")).toBe("");
    expect(fileTitle("Screen Recording 2026-11-27 at 10.02.11.mov")).toBe("");
    expect(fileTitle("20261127_101500.mp4")).toBe("");
    expect(fileTitle("3f2a9c1e-4b7d-4e2a-9f1c-0a1b2c3d4e5f.mp4")).toBe("");
    expect(fileTitle("IMG_4821 copy.jpg")).toBe("");
  });
});

describe("xLength", () => {
  it("counts as X does, so a post X would refuse is caught before it's sent", () => {
    expect(xLength("Hello, world")).toBe(12);
    expect(xLength("あ".repeat(141))).toBe(282);
    expect(xLength("新しい動画")).toBe(10);
    expect(xLength("Hi 👋 👍🏽 👨‍👩‍👧 🇳🇱")).toBe(14);
    expect(xLength("café")).toBe(4);
    expect(xLength("e.g. this")).toBe(9);
  });

  it("counts every link as 23, with or without https", () => {
    expect(xLength("Read https://plan.video/blog/a-very-long-path-that-goes-on-and-on-and-on")).toBe(28);
    expect(xLength("plan.video/news")).toBe(23);
    expect(xLength("a.co")).toBe(23);
    expect(xLength("@plan.video")).toBe(11);
  });
});

describe("clipPlatforms", () => {
  it("sends a clip to the short-video networks it has accounts on, and not to the feeds", () => {
    expect(clipPlatforms(["youtube", "x", "linkedin", "tiktok", "facebook", "threads", "bluesky"])).toEqual(["tiktok", "youtube"]);
    expect(clipPlatforms(["instagram"])).toEqual(["instagram"]);
  });

  it("keeps every connected network when none of them is a short-video one", () => {
    expect(clipPlatforms(["x", "facebook"])).toEqual(["x", "facebook"]);
    expect(clipPlatforms([])).toEqual([]);
  });
});

describe("a file's name on a new post", () => {
  /** What the network says once the video's name is filled in and only the YouTube title is rewritten. */
  const said = (id: PlatformId, platforms: PlatformId[]) => captionShown(id, nameFillsCaption(platforms) ? "NIS 1812" : "", platforms, "Notre clan");

  it("never stands in for the YouTube title on the other networks", () => {
    expect(said("tiktok", ["tiktok", "youtube"])).toBe("Notre clan");
    expect(said("instagram", ["youtube", "instagram", "pinterest"])).toBe("Notre clan");
  });

  it("fills the caption when no YouTube title can", () => {
    expect(said("tiktok", ["tiktok"])).toBe("NIS 1812");
    expect(said("tiktok", ["tiktok", "pinterest"])).toBe("NIS 1812");
    expect(nameFillsCaption([])).toBe(true);
    expect(nameFillsCaption(["pinterest"])).toBe(false);
  });
});
