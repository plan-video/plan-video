/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { addedClip, clipAtHit, clipFromMoment, clipMade, clipPostOptions, clipWords, heardOf, mergeHeard, readClock, searchHeard, trimmed, viewerClipStream, type ClipStream } from "./clip-studio";

import type { Heard, StreamMoment, StreamVideo } from "./stream-clips";

const video: StreamVideo = { id: "1", title: "Stream", seconds: 3600, channel: "tarik", login: "tarik", game: "VALORANT" };
const moment: StreamMoment = {
  start: 1010,
  end: 1035,
  score: 80,
  title: "No way",
  caption: "#valorant",
  reason: "A clutch.",
  window: { start: 1000, end: 1060 },
  words: [
    { text: "before", start: 1002, end: 1002.5 },
    { text: "no", start: 1010.2, end: 1010.5 },
    { text: "way!", start: 1011, end: 1011.6 },
    { text: "after", start: 1050, end: 1050.4 },
  ],
};

describe("clip studio", () => {
  it("lets a found clip grow past what was picked, to the stretch heard and a little more", () => {
    const clip = clipFromMoment(moment, video);
    expect(clip.range).toEqual({ start: 985, end: 1075 });
    expect(trimmed(clip, 900, 2000)).toEqual({ start: 985, end: 1075 });
    // Never shorter than a few seconds, whichever handle was dragged past the other.
    expect(trimmed(clip, 1020, 1019)).toEqual({ start: 1020, end: 1023 });
    expect(trimmed(clip, 1074, 1075)).toEqual({ start: 1072, end: 1075 });
  });

  it("opens a viewer's clip whole, read from its own file, with captions heard when it's made", () => {
    const stream = viewerClipStream(
      { id: "twclip:FunnyClip", source: "twitch", title: "", seconds: 37.4, views: 900, createdAt: null, game: "GTA", thumb: "https://static-cdn.jtvnw.net/t.jpg", channel: "LIRIK", login: "lirik" },
      "Clip",
    );
    expect(stream.video).toMatchObject({ id: "twclip:FunnyClip", seconds: 37.4, storyboard: null });
    const [clip] = stream.clips;
    expect([clip!.start, clip!.end, clip!.range]).toEqual([0, 37.4, { start: 0, end: 37.4 }]);
    expect([clip!.title, clip!.heard, clip!.thumb]).toEqual(["Clip", false, "https://static-cdn.jtvnw.net/t.jpg"]);
    // The file starts at the clip's start, so the project's trim does too.
    expect(clipPostOptions(clip!, 0).trims).toEqual([{ start: 0, duration: 37.4 }]);
  });

  it("captions only the words inside the clip, timed from its start", () => {
    const clip = { ...clipFromMoment(moment, video), start: 1001, end: 1012 };
    expect(clipWords(clip).map((word) => [word.text, word.start, word.end])).toEqual([
      ["before", 1, 1.5],
      ["no", 9.2, 9.5],
      ["way!", 10, 10.6],
    ]);
  });

  it("makes the project from the trim and the words heard, and leaves unheard clips to transcribe", () => {
    const clip = clipFromMoment(moment, video);
    const options = clipPostOptions(clip, 4.5);
    expect(options.trims).toEqual([{ start: 4.5, duration: 25 }]);
    expect(options.transcript?.flatMap((line) => line.words.map((word) => word.text))).toEqual(["no", "way!"]);
    expect(options.hook?.text).toBe("No way");
    expect(options.hook).toMatchObject({ look: "hook", motion: "pop" });
    expect(options.hook?.fill).toBeUndefined();
    const styled = clipPostOptions({ ...clip, hook: { ...clip.hook, look: "comic", color: "#FFE14D", motion: "words" } }, 0);
    expect(styled.hook).toMatchObject({ look: "comic", fill: "#FFE14D", motion: "words" });
    // A clip saved before hooks had styles, or with one that's gone, gets the gaming look.
    const old = clipPostOptions({ ...clip, hook: { ...clip.hook, look: "gone" as never, motion: "spin" as never } }, 0);
    expect(old.hook).toMatchObject({ look: "hook", motion: "pop" });
    expect(options.name).toBe("No way");

    expect(clipPostOptions({ ...clip, captions: { ...clip.captions, on: false } }, 0)).toMatchObject({ captions: null });
    expect(clipPostOptions({ ...clip, captions: { ...clip.captions, on: false } }, 0).transcript).toBeUndefined();

    const added = addedClip(2000, 30, video, "Mine");
    const made = clipPostOptions(added, 1);
    expect(made.captions?.preset).toBe("pop");
    expect(made.transcript).toBeUndefined();
  });

  it("only makes a new project when something the video shows changed", () => {
    const clip = clipFromMoment(moment, video);
    const same = { ...clip, score: 10, reason: "Other", caption: "new post text" };
    expect(clipMade(same)).toBe(clipMade(clip));
    expect(clipMade({ ...clip, end: 1030 })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, captions: { ...clip.captions, size: 100 } })).not.toBe(clipMade(clip));
  });

  it("finds what was said, whole phrases and an unfinished last word, whatever the accents", () => {
    const heard: Heard = {
      words: [["Okay,", 100, 100.3], ["that's", 100.4, 100.7], ["INSANE!", 100.8, 101.4], ["no", 300, 300.2], ["way", 300.3, 300.6], ["café", 400, 400.5], ["insanely", 500, 500.6]],
      spans: [[90, 130]],
    };
    expect(searchHeard(heard, "that's insane").map((hit) => [hit.start, hit.end, hit.match])).toEqual([[100.4, 101.4, "that's INSANE!"]]);
    expect(searchHeard(heard, "insa").map((hit) => hit.start)).toEqual([100.8, 500]);
    expect(searchHeard(heard, "CAFE").map((hit) => hit.match)).toEqual(["café"]);
    expect(searchHeard(heard, "way no")).toEqual([]);
    expect(searchHeard(heard, "  ?! ")).toEqual([]);
    const [hit] = searchHeard(heard, "no way");
    expect(hit).toMatchObject({ before: "Okay, that's INSANE!", after: "café insanely" });
    expect(searchHeard({ words: [["今日は", 5, 6], ["いい天気", 6, 7]], spans: [] }, "はいい").map((found) => found.start)).toEqual([5]);
  });

  it("makes a clip around something said, captioned from the transcript only where it was all heard", () => {
    const heard: Heard = { words: [["before", 95, 95.5], ["that's", 100.4, 100.7], ["insane", 100.8, 101.4], ["later", 140, 140.5]], spans: [[80, 140]] };
    const [hit] = searchHeard(heard, "insane");
    const clip = clipAtHit(hit!, video, heard);
    expect([clip.start, clip.end, clip.title]).toEqual([94.8, 114.8, "“insane”"]);
    expect(clip.heard).toBe(true);
    expect(clip.words.map((word) => word.text)).toEqual(["before", "that's", "insane"]);
    // Running past what was heard, the clip is transcribed when it's made instead.
    expect(clipAtHit({ ...hit!, start: 130, end: 131 }, video, heard).heard).toBe(false);
  });

  it("keeps what's been heard of a stream, and gathers it from found clips for older streams", () => {
    const stream: ClipStream = { video, clips: [clipFromMoment(moment, video), addedClip(10, 30, video, "x")], createdAt: 0, updatedAt: 0 };
    expect(heardOf(stream).words.map(([text]) => text)).toEqual(["before", "no", "way!", "after"]);
    const merged = mergeHeard({ words: [["a", 1, 2]], spans: [[0, 10], [30, 40]] }, { words: [["b", 12, 13], ["a", 1, 2]], spans: [[9, 20]] });
    expect(merged).toEqual({ words: [["a", 1, 2], ["b", 12, 13]], spans: [[0, 20], [30, 40]] });
  });

  it("reads times the way people type them", () => {
    expect(readClock("1:02:03")).toBe(3723);
    expect(readClock("62:03")).toBe(3723);
    expect(readClock("3723")).toBe(3723);
    expect(readClock("1h2m3s")).toBe(3723);
    expect(readClock("2m")).toBe(120);
    expect(readClock("soon")).toBeNull();
    expect(readClock("")).toBeNull();
  });
});
