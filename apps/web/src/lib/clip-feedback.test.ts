/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { clipKind, feedbackRows, type FeedbackRow } from "./clip-feedback";
import { addedClip, clipFromMoment, type ClipStream } from "./clip-studio";

import type { StreamMoment, StreamVideo } from "./stream-clips";

const video: StreamVideo = { id: "kick:abc-1", title: "Stream", seconds: 3600, channel: "X", login: "Some_One", game: "IRL" };
const moment = (start: number, score: number): StreamMoment => ({ start, end: start + 20, score, title: "t", caption: "", reason: "", window: { start, end: start + 60 }, words: [] });

describe("clip feedback", () => {
  it("sends found clips in the finder's order, then what the person did, and marks the ones they removed", () => {
    const a = clipFromMoment(moment(100, 80), video);
    const b = clipFromMoment(moment(500, 60), video);
    const stream: ClipStream = { video, clips: [a, addedClip(900, 20, video, "mine"), b], createdAt: 0, updatedAt: 0 };
    const first = feedbackRows(stream, new Map());
    expect(first.map((row) => [row.source, row.video, row.channel, row.rank, row.score])).toEqual([["kick", "abc-1", "some_one", 0, 80], ["kick", "abc-1", "some_one", 1, 60]]);
    expect(first[0]).toMatchObject({ kind: "picked", own: false, watched: 0 });

    const known = new Map<string, FeedbackRow>(first.map((row) => [row.id, row]));
    const trimmedA = { ...a, start: 104, project: { key: "p1", made: "x" }, scheduled: true, watched: 12.34 };
    const later = feedbackRows({ ...stream, clips: [trimmedA, clipFromMoment(moment(2000, 90), video)] }, known, true);
    const byId = new Map(later.map((row) => [row.id, row]));
    expect(byId.get(a.id)).toMatchObject({ found_start: 100, clip_start: 104, rank: 0, made: true, scheduled: true, project_key: "p1", removed: false, watched: 12.3, own: true });
    expect(byId.get(b.id)).toMatchObject({ removed: true, rank: 1 });
    expect(later.find((row) => !known.has(row.id))?.rank).toBe(2);
  });

  it("names why the finder picked a clip, what was asked for first", () => {
    const base = moment(100, 70);
    const kinds = [
      { ...base, typed: 3, command: "!clip", said: "clip that", kills: 3 },
      { ...base, said: "clip that", kills: 3 },
      { ...base, kills: 3, parts: { viewers: [20, 25] } },
      { ...base, parts: { viewers: [20, 25], chat: [10, 20] } },
      { ...base, parts: { viewers: [0, 25], chat: [10, 20] } },
    ] satisfies StreamMoment[];
    expect(kinds.map((each) => clipKind(clipFromMoment(each, video)))).toEqual(["command", "said", "kills", "viewers", "picked"]);
  });

  it("sends nothing for a stream whose id it can't name", () => {
    expect(feedbackRows({ video: { ...video, id: "yt:bad id!" }, clips: [clipFromMoment(moment(1, 1), video)], createdAt: 0, updatedAt: 0 }, new Map())).toEqual([]);
  });
});
