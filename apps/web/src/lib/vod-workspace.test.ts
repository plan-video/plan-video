/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { LONGEST_PART } from "./vod-rules";
import type { TwitchBroadcast, VodPart, VodStream } from "./vod-studio";
import { autoPublishNote, categoriesOf, countParts, labelLines, placedEdge, splitsAt, streamRows, videoAt } from "./vod-workspace";

const listed = (id: string, live = false) => ({ id, title: `Stream ${id}`, seconds: 3600, createdAt: null, live }) as TwitchBroadcast;
const part = (vod: string, state: VodPart["state"] = "suggested") => ({ id: `${vod}-${state}`, vod, state, stream: { title: `Kept ${vod}` } }) as VodPart;
const heard = (vod: string) => ({ id: `h-${vod}`, vod, stream: { title: `Heard ${vod}` } }) as VodStream;

describe("streamRows", () => {
  it("keeps a stream that's gone from Twitch while it has videos or moments, newest first", () => {
    const rows = streamRows([listed("300", true), listed("100")], [part("200"), part("200", "done"), part("100")], [heard("50")]);
    expect(rows.map((row) => [row.vod, row.facts.title, row.live])).toEqual([
      ["300", "Stream 300", true],
      ["200", "Kept 200", false],
      ["100", "Stream 100", false],
      ["50", "Heard 50", false],
    ]);
  });

  it("drops a gone stream whose videos were all dismissed", () => {
    expect(streamRows([], [part("200", "dismissed")], [])).toEqual([]);
  });

  it("orders ids too long for a number", () => {
    expect(streamRows([listed("9007199254740993"), listed("9007199254740994")], [], []).map((row) => row.vod)).toEqual(["9007199254740994", "9007199254740993"]);
  });
});

it("counts a video that failed as one still to publish, and one Auto-publish sends as on its way", () => {
  const parts = [part("1"), part("1", "failed"), part("1", "waiting"), part("1", "cutting"), part("1", "done"), part("1", "dismissed"), part("2"), { ...part("1"), auto: true }];
  expect(countParts("1", parts)).toEqual({ ready: 2, going: 3, sent: 1, dismissed: 1 });
});

it("lists a streamer's categories most streamed first, and keeps a left-out one they've stopped streaming", () => {
  const streams = [{ games: [{ name: "Chess", art: null }] }, {}, { games: [{ name: "Minecraft", art: "m" }, { name: "Chess", art: "c" }] }];
  expect(categoriesOf(streams, ["Chess", "Fortnite"])).toEqual([
    { name: "Chess", art: "c" },
    { name: "Minecraft", art: "m" },
    { name: "Fortnite", art: null },
  ]);
});

describe("splitting", () => {
  const whole = { id: "whole", start: 0, end: 9000 };
  const best = { id: "best", start: 1000, end: 2000 };
  it("is of the open video when the playhead is in it, or else the shortest there", () => {
    expect(videoAt([whole, best], "whole", 1500)?.id).toBe("whole");
    expect(videoAt([whole, best], undefined, 1500)?.id).toBe("best");
    expect(videoAt([whole, best], "best", 3000)?.id).toBe("whole");
    expect(videoAt([best], "best", 3000)).toBeUndefined();
  });
  it("leaves both halves at least a minute", () => {
    expect([1059, 1060, 1940, 1941].map((at) => splitsAt(best, at))).toEqual([false, true, true, false]);
  });
});

describe("placedEdge", () => {
  const range = { start: 1000, end: 2000 };
  it("moves one end and leaves the other", () => {
    expect(placedEdge(range, "start", 1200, 9000)).toEqual({ start: 1200, end: 2000 });
    expect(placedEdge(range, "end", 1500, 9000)).toEqual({ start: 1000, end: 1500 });
  });
  it("takes the other end along when put past it", () => {
    expect(placedEdge(range, "start", 5000, 9000)).toEqual({ start: 5000, end: 6000 });
    expect(placedEdge(range, "end", 500, 9000)).toEqual({ start: 0, end: 500 });
  });
  it("stays inside the stream, never under a minute", () => {
    expect(placedEdge(range, "start", 99_999, 9000)).toEqual({ start: 8940, end: 9000 });
    expect(placedEdge(range, "end", 0, 9000)).toEqual({ start: 0, end: 60 });
    expect(placedEdge(range, "end", 99_999, 9000.7)).toEqual({ start: 1000, end: 9000 });
  });
  it("stays within the longest video YouTube takes", () => {
    const long = 20 * 3600;
    expect(placedEdge({ start: 40_000, end: 60_000 }, "start", 0, long)).toEqual({ start: 0, end: LONGEST_PART });
    expect(placedEdge({ start: 0, end: 20_000 }, "end", long, long)).toEqual({ start: long - LONGEST_PART, end: long });
  });
});

it("puts labels that would run into each other on lines of their own, and leaves out what doesn't fit", () => {
  const moments = [{ id: "c", start: 30 }, { id: "a", start: 0 }, { id: "b", start: 10 }, { id: "d", start: 100 }];
  expect(labelLines(moments, 50, 2).map(({ id, line }) => [id, line])).toEqual([["a", 0], ["b", 1], ["d", 0]]);
});

describe("autoPublishNote", () => {
  const channel = { id: "c1", settings: {} };
  const made = (id: string, state: VodPart["state"], more: Partial<VodPart>) => ({ id, channel_id: "c1", vod: id, state, auto: false, error: null, created_at: "2026-12-28T10:00:00Z", queued_at: null, stream: {}, ...more }) as VodPart;
  const sent = made("s", "done", { auto: true, queued_at: "2026-12-28T12:00:00Z" });
  const failed = (at: string) => made("f", "suggested", { error: "You've sent your free stream.", created_at: at });

  it("says first what stops it, then a newer failure, then what waits, then what went last", () => {
    expect(autoPublishNote({ id: "c1", settings: { split: "manual" } }, [failed("2026-12-29T00:00:00Z")], false).kind).toBe("manual");
    expect(autoPublishNote(channel, [], false).kind).toBe("account");
    expect(autoPublishNote(channel, [sent, failed("2026-12-29T00:00:00Z")], true)).toMatchObject({ kind: "failed", part: { id: "f" } });
    expect(autoPublishNote(channel, [sent, failed("2026-12-27T00:00:00Z")], true)).toMatchObject({ kind: "sent", part: { id: "s" } });
    expect(autoPublishNote(channel, [sent, made("w1", "suggested", { auto: true }), made("w2", "suggested", { auto: true })], true)).toEqual({ kind: "waiting", count: 2 });
    expect(autoPublishNote(channel, [made("h", "done", {}), { ...sent, channel_id: "c2" }], true).kind).toBe("next");
  });
});
