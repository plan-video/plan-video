/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { clipKind, feedbackRows, noneTaken, type FeedbackRow } from "./clip-feedback";
import { addedClip, clipFromMoment, type ClipStream } from "./clip-studio";
import { MOST_CHANNELS, channelOfStream, isStreamChannel, loadStreamChannels, saveStreamChannel, setOwnStreamChannel, streamChannels } from "./stream-channels";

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

  it("asks why only when none of the found clips was taken, and sets the answer on all of them, the removed included", () => {
    const a = clipFromMoment(moment(100, 80), video);
    const b = clipFromMoment(moment(500, 60), video);
    const stream: ClipStream = { video, clips: [a, b, addedClip(900, 20, video, "mine")], createdAt: 0, updatedAt: 0 };
    expect(noneTaken(stream)).toBe(true);
    expect(noneTaken({ clips: [a, { ...b, downloaded: true }] })).toBe(false);
    expect(noneTaken({ clips: [a, { ...b, scheduled: true }] })).toBe(false);
    expect(noneTaken({ clips: [{ ...a, project: { key: "p1", made: "x" } }] })).toBe(false);
    expect(noneTaken({ clips: [addedClip(900, 20, video, "mine")] })).toBe(false);

    const first = feedbackRows(stream, new Map());
    expect(first.map((row) => row.why)).toEqual([null, null]);
    const known = new Map<string, FeedbackRow>(first.map((row) => [row.id, row]));
    const answered = feedbackRows({ ...stream, clips: [a], why: "cut" }, known);
    expect(answered.map((row) => [row.id, row.why, row.removed])).toEqual([[a.id, "cut", false], [b.id, "cut", true]]);
  });

  it("names a stream's channel as Clip Studio's channels hold it, and no YouTube channel known only by id", () => {
    expect(channelOfStream({ id: "123", login: "Tarik", channel: "tarik" })).toEqual({ source: "twitch", login: "tarik", name: "tarik", picture: null });
    expect(channelOfStream(video)).toMatchObject({ source: "kick", login: "some_one", name: "X" });
    expect(channelOfStream({ id: "yt:abc", login: "@SomeOne", channel: "Some One" })).toMatchObject({ source: "youtube", login: "@SomeOne" });
    expect(channelOfStream({ id: "yt:abc", login: "UCabc", channel: "Some One" })).toBeNull();
    expect(channelOfStream({ id: "123", login: " ", channel: "x" })).toBeNull();
  });

  it("keeps a channel the person said is theirs marked when it's saved again, lets it in past the limit, and can unmark it", () => {
    loadStreamChannels("own-channel");
    for (let n = 0; n < MOST_CHANNELS; n++) saveStreamChannel({ source: "twitch", login: `c${n}`, name: `c${n}`, picture: null });
    const channel = channelOfStream(video)!;
    expect(saveStreamChannel(channel)).toBeUndefined();
    expect(saveStreamChannel({ ...channel, own: true })).toMatchObject({ id: "kick:some_one", own: true });
    // Found again in a search, with its picture now: still theirs.
    saveStreamChannel({ ...channel, picture: "https://pictures.test/x.jpg" });
    const kept = () => streamChannels().find((entry) => entry.id === "kick:some_one");
    expect(kept()).toMatchObject({ own: true, picture: "https://pictures.test/x.jpg" });
    setOwnStreamChannel("kick:some_one", false);
    expect(kept()).toMatchObject({ own: false });
    expect(streamChannels()).toHaveLength(MOST_CHANNELS + 1);
    expect(isStreamChannel({ ...kept(), own: "yes" })).toBe(false);
  });

  it("sends nothing for a stream whose id it can't name", () => {
    expect(feedbackRows({ video: { ...video, id: "yt:bad id!" }, clips: [clipFromMoment(moment(1, 1), video)], createdAt: 0, updatedAt: 0 }, new Map())).toEqual([]);
  });
});
