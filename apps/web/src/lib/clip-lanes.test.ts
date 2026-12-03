/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { clipLanes, laneItems } from "./clip-lanes";
import { clipFromMoment } from "./clip-studio";

import type { StreamMoment, StreamVideo } from "./stream-clips";

const video: StreamVideo = { id: "1", title: "Stream", seconds: 3600, channel: "tarik", login: "tarik", game: "VALORANT" };
const moment: StreamMoment = { start: 1000, end: 1030, score: 80, title: "No way", caption: "", reason: "", window: { start: 990, end: 1040 }, words: [] };
const chat = (id: string, at: number) => ({ id, text: id, at, x: null, y: null });

describe("clip lanes", () => {
  it("puts each thing where the post shows it, across cuts, and marks the ones it leaves out", () => {
    const clip = {
      ...clipFromMoment(moment, video),
      cuts: [[1002, 1005]] as [number, number][],
      hook: { ...clipFromMoment(moment, video).hook, on: true, text: "Watch this", seconds: 3 },
      visuals: [
        { id: "a", kind: "shake" as const, at: 1006, seconds: 1, strength: "medium" as const },
        { id: "cut", kind: "flash" as const, at: 1003, seconds: 0.5, strength: "medium" as const },
        { id: "late", kind: "flash" as const, at: 1035, seconds: 0.5, strength: "medium" as const },
      ],
    };
    const items = laneItems(clip, video);
    // Three seconds of hook play 1000–1002, then 1005–1006: it ends after the cut, not at it.
    expect(items.find((item) => item.kind === "hook")).toMatchObject({ start: 1000, end: 1006 });
    expect(items.filter((item) => item.kind === "visual").map(({ start, end, off }) => ({ start, end, off }))).toEqual([
      { start: 1006, end: 1007, off: undefined },
      { start: 1003, end: 1003.5, off: true },
      { start: 1035, end: 1035.5, off: true },
    ]);
  });

  it("ends a span that stops at a cut before the cut, not after it", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1002, 1005]] as [number, number][], chatLook: { seconds: 2 }, chats: [chat("hi", 1000)] };
    expect(laneItems(clip, video).find((item) => item.kind === "chat")).toMatchObject({ start: 1000, end: 1002 });
  });

  it("stacks blocks that overlap into rows, up to two, then shares the row that frees up first; empty lanes left out", () => {
    const found = clipFromMoment(moment, video);
    const clip = { ...found, hook: { ...found.hook, on: false }, chatLook: { seconds: 2 }, chats: [chat("a", 1000), chat("b", 1001), chat("c", 1001.5), chat("d", 1001.8), chat("e", 1003)] };
    const lanes = clipLanes(laneItems(clip, video), 2);
    expect(lanes.map((lane) => lane.id)).toEqual(["text"]);
    expect(lanes[0]!.rows.map((row) => row.map((item) => (item.kind === "chat" ? item.chat.id : item.kind)))).toEqual([["a", "c", "e"], ["b", "d"]]);
  });
});
