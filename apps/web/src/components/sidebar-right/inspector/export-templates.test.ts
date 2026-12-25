/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Mp4OutputFormat, MovOutputFormat, OggOutputFormat, WebMOutputFormat } from "mediabunny";
import { expect, it } from "vitest";

import { codecsFor, fitCodecs, VIDEO_FORMAT_OPTIONS } from "./export-templates";

const FILES = { mp4: new Mp4OutputFormat(), mov: new MovOutputFormat(), webm: new WebMOutputFormat(), ogg: new OggOutputFormat() };

it("only offers codecs the file type can hold", () => {
  for (const format of VIDEO_FORMAT_OPTIONS) {
    const file = FILES[format as keyof typeof FILES];
    expect(file.getSupportedAudioCodecs()).toEqual(expect.arrayContaining(codecsFor(format).audio));
    if (format !== "ogg") expect(file.getSupportedVideoCodecs()).toEqual(expect.arrayContaining(codecsFor(format).video));
  }
});

it("swaps a codec the file type can't hold, and keeps one it can", () => {
  const made = fitCodecs({ format: "webm", video: { codec: "avc", fps: 60 }, audio: { codec: "aac" } });
  expect([made.video, made.audio]).toEqual([{ codec: "vp9", fps: 60 }, { codec: "opus" }]);
  expect(fitCodecs({ format: "webm", video: { codec: "av1" } }).video).toEqual({ codec: "av1" });
  expect(fitCodecs({ format: "mov", video: { codec: "hevc" }, audio: { codec: "aac" } }).video).toEqual({ codec: "hevc" });
});
