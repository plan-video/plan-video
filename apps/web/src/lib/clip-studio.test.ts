/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";
// The browser build: the server one Node resolves to keeps no proxies, and the clip is saved by cloning what they hold.
// @ts-expect-error -- the same module as solid-js/store, without a declaration file of its own
import * as browserStore from "solid-js/store/dist/store.js";

import { FREE_PICTURE_SECONDS, HOOK_LOOKS, addFreePicture, bringTrackBack, captionTracksOf, putTrackHeard, setTrackAside, imageStyle, pictureLength, type MovingPicture, addedClip, captionImages, clipPictures, captionedWords, clipTranscript, clipOfViewer, clipFromMoment, clipKills, clipMade, clipPostOptions, clipVoices, musicFade, musicSeconds, placeCaptionWords, clipTimeline, restoreTimeline, setLinePictures, clipWords, foundAgain, heardOf, inMore, joinedPostOptions, madeStill, mergeHeard, readClock, retrimmed, trimmed, viewerClipStream, withHeard, type ClipStream } from "./clip-studio";

import { getTextLook } from "@plan.video/runtime";

import { DEFAULT_KILLFEED } from "./killfeed";
import { clipLength, toClipTime } from "./clip-cuts";
import { PICTURE_STYLE, bakedImagesKey } from "./clip-pictures";
import { LAYOUT_HEIGHT, LAYOUT_WIDTH } from "./stream-layouts";
import { chatLookOf, chatMotion, chatPlaces, chatStack, chatStackSpans, clipChats } from "./clip-chat-messages";
import { clipEffects, effectPlays, nextEffectAt } from "./clip-sound-effects";
import { clipVisuals } from "./clip-visual-effects";
import { addText, clipTexts } from "./clip-texts";
import { soundFx } from "./sound-fx";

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
  it("keeps every title style apart from the others in what the Hook tab reads back", () => {
    const read = HOOK_LOOKS.map(({ look }) => {
      const { font, weight, italic, textCase, fill, box, leading, strokes = [], shadows = [] } = getTextLook(look)!;
      expect(typeof fill).toBe("string");
      return JSON.stringify([font, weight, italic, textCase, fill, box, leading, [...strokes, ...shadows].map((edge) => edge.color)]);
    });
    expect(new Set(read).size).toBe(HOOK_LOOKS.length);
  });

  it("lets a found clip grow past what was picked, to the stretch heard and a little more", () => {
    const clip = clipFromMoment(moment, video);
    expect(clip.range).toEqual({ start: 985, end: 1075 });
    expect(trimmed(clip, 900, 2000)).toEqual({ start: 985, end: 1075 });
    // Never shorter than a few seconds, whichever handle was dragged past the other.
    expect(trimmed(clip, 1020, 1019)).toEqual({ start: 1020, end: 1023 });
    expect(trimmed(clip, 1074, 1075)).toEqual({ start: 1072, end: 1075 });
    expect(clip.heard).toBe(true);
    // Found without listening: captioned only when asked.
    expect(clipFromMoment({ ...moment, words: [], heard: false }, video).heard).toBe(false);
    // A weaker pick stays under More moments until it's put to use.
    const weaker = clipFromMoment({ ...moment, more: true }, video);
    expect([clip, weaker].map(inMore)).toEqual([false, true]);
    expect([{ edited: true as const }, { scheduled: true }, { downloaded: true }, { project: { key: "k", made: "m" } }].map((used) => inMore({ ...weaker, ...used }))).toEqual([false, false, false, false]);
  });

  it("opens a viewer's clip whole, read from its own file, with captions heard when it's made", () => {
    const made = { id: "twclip:FunnyClip", source: "twitch", title: "", seconds: 37.4, views: 900, createdAt: null, game: "GTA", thumb: "https://static-cdn.jtvnw.net/t.jpg", channel: "LIRIK", login: "lirik" } as const;
    const stream = viewerClipStream(made, "Clip");
    expect(stream.video).toMatchObject({ id: "twclip:FunnyClip", seconds: 37.4, storyboard: null });
    const [clip] = stream.clips;
    expect([clip!.start, clip!.end, clip!.range]).toEqual([0, 37.4, { start: 0, end: 37.4 }]);
    expect([clip!.title, clip!.heard, clip!.thumb]).toEqual(["Clip", false, "https://static-cdn.jtvnw.net/t.jpg"]);
    // The file starts at the clip's start, so the project's trim does too.
    expect(clipPostOptions(clip!, 0).trims).toEqual([{ start: 0, duration: 37.4 }]);
    expect(clip!.hook.on).toBe(false);
    const named = viewerClipStream({ ...made, id: "twclip:Named", title: "he did NOT see that" }, "Clip");
    expect(named.clips[0]!.hook).toMatchObject({ on: true, text: "he did NOT see that" });
  });

  it("hooks a viewer's clip of a stream with its title, unless Twitch named it after the broadcast", () => {
    const stream: ClipStream = { video: { ...video, title: "ranked grind !discord" }, clips: [], createdAt: 0, updatedAt: 0 };
    const viewer = { id: "Clip1", title: "no way he hit that", start: 1000, duration: 30, views: 50, by: "fan", createdAt: null, thumb: null };
    expect(clipOfViewer(viewer, stream, "Clip").hook).toMatchObject({ on: true, text: "no way he hit that" });
    expect(clipOfViewer({ ...viewer, title: " ranked grind !discord" }, stream, "Clip").hook.on).toBe(false);
  });

  it("trims a clip past what it was fetched with, keeping its words as corrected", () => {
    const found = clipFromMoment(structuredClone(moment), video);
    found.words[2]!.text = "WAY";
    const texts = (clip: { words: { text: string }[] }) => clip.words.map((word) => word.text);
    const heard: Heard = { words: [["way!", 1011, 1011.6], ["earlier", 960, 960.5], ["later", 1200, 1200.5]], spans: [[940, 990], [1000, 1060]] };

    const inside = retrimmed(found, 1005, 1050, heard, 3600);
    expect([inside.start, inside.end, inside.range, inside.heard, texts(inside)]).toEqual([1005, 1050, found.range, true, ["before", "no", "WAY", "after"]]);

    const longer = retrimmed(found, 950, 1035, heard, 3600);
    expect(longer.range.start).toBeLessThanOrEqual(950);
    expect(longer.range.end - longer.range.start).toBeLessThanOrEqual(120);
    expect([longer.heard, texts(longer)]).toEqual([true, ["earlier", "before", "no", "WAY"]]);
    // Nobody has listened before 940 yet.
    expect(retrimmed(found, 930, 1035, heard, 3600).heard).toBe(false);

    const added = withHeard(addedClip(1010, 20, video, "Mine"), heard);
    expect([added.heard, retrimmed(added, 1010, 1064, heard, 3600).heard]).toEqual([true, false]);
    // Heard since it was added.
    const unheard = addedClip(945, 20, video, "Mine");
    expect([unheard.heard, retrimmed(unheard, 945, 966, heard, 3600).heard, texts(retrimmed(unheard, 945, 966, heard, 3600))]).toEqual([false, true, ["earlier"]]);
  });

  it("captions only the words inside the clip, timed from its start", () => {
    const clip = { ...clipFromMoment(moment, video), start: 1001, end: 1012 };
    expect(clipWords(clip).map((word) => [word.text, word.start, word.end])).toEqual([
      ["before", 1, 1.5],
      ["no", 9.2, 9.5],
      ["way!", 10, 10.6],
    ]);
  });

  it("joins clips one after another, each framed its own way and its words after the one before", () => {
    const first = { ...clipFromMoment(moment, video), layout: "split", crops: { facecam: { x: 0, y: 0, width: 0.2, height: 0.2 } } };
    const second = { ...first, id: "second", layout: "blurred", crops: {}, cuts: [[1010.6, 1010.9]] as [number, number][] };
    const joined = joinedPostOptions([{ clip: first, offset: 4.5 }, { clip: second, offset: 1 }]);
    expect(joined.trims).toEqual([
      [{ start: 4.5, duration: 25, layoutId: "split", framed: { crops: first.crops } }],
      [{ start: 1, duration: 0.6, layoutId: "blurred", framed: { crops: {} } }, { start: 1.9, duration: 24.1, layoutId: "blurred", framed: { crops: {} } }],
    ]);
    expect(joined.transcript?.flatMap((line) => line.words.map((word) => [word.text, word.start]))).toEqual([["no", 0.2], ["way!", 1], ["no", 25.2], ["way!", 25.7]]);
    // Heard for one only, the captions are left to listen to the whole video.
    expect(joinedPostOptions([{ clip: first, offset: 0 }, { clip: { ...second, heard: false }, offset: 0 }]).transcript).toBeUndefined();
  });

  it("keeps a clip's project through a new title, not through a new trim", () => {
    const clip = clipFromMoment(moment, video);
    const made = { ...clip, project: { key: "p", made: clipMade(clip), title: clip.title } };
    expect(madeStill({ ...made, title: "Another name" })).toBe(true);
    expect(madeStill({ ...made, start: made.start + 1 })).toBe(false);
    expect(madeStill(clip)).toBe(false);
  });

  it("makes the project from the trim and the words heard, and leaves unheard clips to transcribe", () => {
    const clip = clipFromMoment(moment, video);
    const options = clipPostOptions(clip, 4.5);
    expect(options.trims).toEqual([{ start: 4.5, duration: 25 }]);
    expect(options.transcript?.flatMap((line) => line.words.map((word) => word.text))).toEqual(["no", "way!"]);
    expect(options.hook?.text).toBe("No way");
    expect(options.hook).toMatchObject({ look: "italic", motion: "pop", sounds: true });
    expect(options.hook?.fill).toBeUndefined();
    const styled = clipPostOptions({ ...clip, hook: { ...clip.hook, look: "comic", color: "#FFE14D", motion: "words" } }, 0);
    expect(styled.hook).toMatchObject({ look: "comic", fill: "#FFE14D", motion: "words" });
    expect(clipPostOptions({ ...clip, hook: { ...clip.hook, volume: 0.3 } }, 0).hook).toMatchObject({ sounds: true, volume: 0.3 });
    // A clip saved before hooks had styles, or with one that's gone, gets the gaming look.
    const old = clipPostOptions({ ...clip, hook: { ...clip.hook, look: "gone" as never, motion: "spin" as never } }, 0);
    expect(old.hook).toMatchObject({ look: "hook", motion: "pop" });
    expect(options.name).toBe("No way");

    expect(clipPostOptions({ ...clip, captions: { ...clip.captions, on: false } }, 0)).toMatchObject({ captions: null });
    expect(clipPostOptions({ ...clip, captions: { ...clip.captions, on: false } }, 0).transcript).toBeUndefined();

    const added = addedClip(2000, 30, video, "Mine");
    const made = clipPostOptions(added, 1);
    expect(made.captions?.preset).toBe("spotlight");
    expect(made.transcript).toBeUndefined();

    // A cut plays the file in pieces, and the words after it move up by its length.
    const cut = clipPostOptions({ ...clip, cuts: [[1010.6, 1010.9]] }, 4.5);
    expect(cut.trims).toEqual([[{ start: 4.5, duration: 0.6 }, { start: 5.4, duration: 24.1 }]]);
    expect(cut.transcript?.flatMap((line) => line.words.map((word) => [word.text, word.start]))).toEqual([["no", 0.2], ["way!", 0.7]]);
    expect(clipMade({ ...clip, cuts: [[1010.6, 1010.9]] })).not.toBe(clipMade(clip));

    // A part in a layout of its own plays as a piece of its own, and makes a new project.
    const parted = { ...clip, layoutParts: [{ start: 1015, end: 1020, layout: clip.layout === "fullscreen" ? "split" : "fullscreen" }] };
    expect(clipPostOptions(parted, 4.5).trims).toEqual([[{ start: 4.5, duration: 5 }, { start: 9.5, duration: 5, layoutId: parted.layoutParts[0]!.layout }, { start: 14.5, duration: 15 }]]);
    expect(clipMade(parted)).not.toBe(clipMade(clip));

    // A grade goes to the project only when it changes the picture, and a new one makes a new project.
    expect(clipPostOptions(clip, 0).grade).toBeUndefined();
    expect(clipPostOptions({ ...clip, grade: { lookAmount: 40 } }, 0).grade).toBeUndefined();
    const graded = { ...clip, grade: { look: "warm", lookAmount: 60, contrast: 10 } };
    expect(clipPostOptions(graded, 0).grade).toEqual({ look: "warm", lookAmount: 60, contrast: 10 });
    expect(clipMade(graded)).not.toBe(clipMade(clip));
    expect(clipMade({ ...graded, grade: { ...graded.grade, contrast: 20 } })).not.toBe(clipMade(graded));

    // A cam dragged in the preview goes there in the project too, and makes a new one.
    const moved = { ...clip, camSpots: { facecam: { x: 0.7, y: 0.6 } } };
    expect(clipPostOptions(moved, 0).camSpots).toEqual(moved.camSpots);
    expect(clipMade(moved)).not.toBe(clipMade(clip));
  });

  it("moves one caption on its own, handing it to the editor as a caption layer of its own, and back", () => {
    const clip = clipFromMoment(moment, video);
    placeCaptionWords(clip, 0.2, 0.2, 0.3);
    expect(clip.words.map((word) => word.y)).toEqual([undefined, 0.3, undefined, undefined]);
    const moved = clipPostOptions(clip, 0);
    expect(moved.transcript?.flatMap((line) => line.words)).toEqual([{ text: "way!", start: 1, end: 1.6 }]);
    expect(moved.movedCaptions).toEqual([{ y: 0.3, transcript: [{ text: "no", words: [{ text: "no", start: 0.2, end: 0.5 }] }] }]);
    placeCaptionWords(clip, 0.2, 0.2, undefined);
    expect(clip.words.some((word) => "y" in word)).toBe(false);
    expect(clipPostOptions(clip, 0).movedCaptions).toEqual([]);
  });

  it("undoes moves, stretches and deletes on the lanes, not just the trim", () => {
    const clip = clipFromMoment(moment, video);
    clip.chats = [{ id: "c", text: "W", at: 1012, x: null, y: null }];
    clip.visuals = [{ id: "v", kind: "shake", at: 1015, seconds: 1, strength: "medium" }];
    clip.effects = [{ id: "s", at: 1020, volume: 0.8, sound: "pop", seconds: 0.4 }];
    const before = clipTimeline(clip);

    clip.chats[0]!.at = 1018;
    clip.visuals[0]!.seconds = 3;
    delete clip.effects;
    clip.hook.seconds = 5;
    clip.splits = [1020];
    clip.layoutParts = [{ start: 1020, end: 1025, layout: "fullscreen" }];
    expect(before.chats[0]!.at).toBe(1012);

    restoreTimeline(clip, before);
    expect(clipTimeline(clip)).toEqual(before);
    expect(clip.splits).toBeUndefined();
    expect(clip.layoutParts).toBeUndefined();
    clip.chats![0]!.at = 1030;
    expect(before.chats[0]!.at).toBe(1012);
  });

  it("starts with quiet voices out of the captions, and hands them to the editor switched off", () => {
    const voiced: StreamMoment = {
      ...moment,
      words: [
        { text: "no", start: 1010.2, end: 1010.5, speaker: "1000.0" },
        { text: "Spike", start: 1011, end: 1011.4, speaker: "1000.1" },
        { text: "planted", start: 1011.4, end: 1011.9, speaker: "1000.1", unsure: true },
        { text: "way!", start: 1012, end: 1012.6, speaker: "1000.0" },
        { text: "outside", start: 1050, end: 1050.4, speaker: "1000.2" },
      ],
      quiet: ["1000.1"],
    };
    const clip = clipFromMoment(voiced, video);
    expect(clipWords(clip).map((word) => word.text)).toEqual(["no", "way!"]);
    // Only voices heard inside the clip are listed, in the order they first speak.
    expect(clipVoices(clip)).toEqual([
      { speaker: "1000.0", words: 2, opening: "no way!", off: false },
      { speaker: "1000.1", words: 2, opening: "Spike planted", off: true },
    ]);
    const options = clipPostOptions(clip, 0);
    expect(options.transcript?.flatMap((line) => line.words.map((word) => word.text))).toEqual(["no", "way!"]);
    expect(options.aside).toEqual([
      { text: "Spike", start: 1, end: 1.4, speaker: "1000.1" },
      { text: "planted", start: 1.4, end: 1.9, speaker: "1000.1", unsure: true },
    ]);
    const on = { ...clip, captions: { ...clip.captions, off: [] } };
    expect(clipWords(on).map((word) => word.text)).toEqual(["no", "Spike", "planted", "way!"]);
    expect(clipMade(on)).not.toBe(clipMade(clip));
    const clean = { ...on, words: on.words.map((word) => (word.text === "way!" ? { ...word, text: "fuck!" } : word)), captions: { ...on.captions, clean: true } };
    expect(clipPostOptions(clean, 0).transcript?.flatMap((line) => line.words.map((word) => word.text))).toEqual(["no", "Spike", "planted", "f***!"]);
    expect(clipMade(clean)).not.toBe(clipMade({ ...clean, captions: on.captions }));
  });

  it("keeps who said what through a stream's saved words", () => {
    const heard: Heard = { words: [["hey", 100, 100.3, "90.0"], ["Spike", 101, 101.4, "90.1", 1], ["later", 300, 300.4]], spans: [[90, 180]], quiet: ["90.1"] };
    const clip = withHeard(addedClip(94, 20, video, "x"), heard);
    expect(clip.words).toEqual([{ text: "hey", start: 100, end: 100.3, speaker: "90.0" }, { text: "Spike", start: 101, end: 101.4, speaker: "90.1", unsure: true }]);
    expect(clip.captions.off).toEqual(["90.1"]);
    expect(mergeHeard(heard, { words: [["new", 400, 400.2, "390.3"]], spans: [[390, 420]], quiet: ["390.3"] }).quiet).toEqual(["90.1", "390.3"]);
    const stream: ClipStream = { video, clips: [clip], createdAt: 0, updatedAt: 0 };
    expect(heardOf(stream).words).toEqual([["hey", 100, 100.3, "90.0"], ["Spike", 101, 101.4, "90.1", 1]]);
  });

  it("finding clips again finds afresh the found clips not used yet, of the kind and stretch looked in", () => {
    const made = { ...clipFromMoment(moment, video), id: "made", project: { key: "p", made: "x" } };
    const unused = { ...clipFromMoment({ ...moment, start: 1500, end: 1520 }, video), id: "unused" };
    const highlight = { ...clipFromMoment({ ...moment, start: 1600, end: 1620, kills: 3 }, video), id: "highlight" };
    const outside = { ...clipFromMoment({ ...moment, start: 3000, end: 3020 }, video), id: "outside" };
    const added = { ...addedClip(1700, 20, video, "Mine"), id: "added" };
    const same = { ...clipFromMoment({ ...moment, start: 1015, end: 1040 }, video), id: "same" };
    const fresh = { ...clipFromMoment({ ...moment, start: 2000, end: 2020 }, video), id: "fresh" };
    const before = [made, unused, highlight, outside, added];
    expect(foundAgain(before, [same, fresh], { find: "viral", range: { from: 0, to: 2500 } }).map((clip) => clip.id)).toEqual(["fresh", "made", "highlight", "outside", "added"]);
    expect(foundAgain(before, [], { find: "highlights" }).map((clip) => clip.id)).toEqual(["made", "unused", "outside", "added"]);
    expect(foundAgain(before, [], {}).map((clip) => clip.id)).toEqual(["made", "added"]);
    expect(foundAgain([], [fresh], {}).map((clip) => clip.id)).toEqual(["fresh"]);
    const hidden = { ...unused, id: "hidden", hidden: true as const };
    expect(foundAgain([hidden], [{ ...unused, id: "again" }], {}).map((clip) => clip.id)).toEqual(["hidden"]);
    const edited = { ...unused, id: "edited", edited: true as const };
    expect(foundAgain([edited], [{ ...unused, id: "again" }], {}).map((clip) => clip.id)).toEqual(["edited"]);
  });

  it("only makes a new project when something the video shows changed", () => {
    const clip = clipFromMoment(moment, video);
    const same = { ...clip, score: 10, reason: "Other", caption: "new post text" };
    expect(clipMade(same)).toBe(clipMade(clip));
    expect(clipMade({ ...clip, end: 1030 })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, captions: { ...clip.captions, size: 100 } })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, sound: 1 })).toBe(clipMade(clip));
    expect(clipMade({ ...clip, sound: 0.4 })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, reduceNoise: true })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, evenLoudness: true })).not.toBe(clipMade({ ...clip, reduceNoise: true }));
    // Muted, there's nothing to clean.
    expect(clipMade({ ...clip, sound: 0, reduceNoise: true })).toBe(clipMade({ ...clip, sound: 0 }));
    // Hearing other tracks of an upload changes the post's sound; its first track alone is how it always played.
    expect(clipMade({ ...clip, soundTracks: [1] })).toBe(clipMade(clip));
    expect(clipMade({ ...clip, soundTracks: [1, 3] })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, soundTracks: [2] })).not.toBe(clipMade({ ...clip, soundTracks: [1, 3] }));
    const music ={ file: "song", name: "Song", seconds: 90, from: 0, volume: 0.3, fadeIn: 0, fadeOut: 1 };
    expect(clipMade({ ...clip, music })).not.toBe(clipMade(clip));
    expect(clipMade({ ...clip, music: { ...music, from: 30 } })).not.toBe(clipMade({ ...clip, music }));
    expect(clipMade({ ...clip, music: { ...music, fadeIn: 2 } })).not.toBe(clipMade({ ...clip, music }));
    expect(clipMade({ ...clip, music: { ...music, at: 4 } })).not.toBe(clipMade({ ...clip, music }));
    expect(clipPostOptions({ ...clip, sound: 0.4 }, 0).sound).toBe(0.4);
    expect(clipPostOptions(clip, 0).sound).toBeUndefined();
  });

  it("fades the music in and out for as long as asked inside the stretch it plays, and stops it where the file runs out", () => {
    const music = { file: "song", name: "Song", seconds: 100, from: 90, volume: 0.3, fadeIn: 1, fadeOut: 2 };
    expect(musicSeconds(music, 30)).toBe(10);
    expect(musicSeconds({ ...music, from: 0 }, 30)).toBe(30);
    // Music moved later in the clip plays only until the clip ends.
    expect(musicSeconds({ ...music, from: 0, at: 25 }, 30)).toBe(5);
    expect(musicSeconds({ ...music, at: 25 }, 30)).toBe(5);
    expect(musicSeconds({ ...music, at: 30 }, 30)).toBe(0);
    // Shortened on the timeline, it stops there; never longer than the file or the post allow.
    expect(musicSeconds({ ...music, from: 0, length: 6 }, 30)).toBe(6);
    expect(musicSeconds({ ...music, length: 20 }, 30)).toBe(10);
    expect(musicSeconds({ ...music, from: 0, at: 25, length: 8 }, 30)).toBe(5);
    expect(musicFade(music, 0, 30)).toBe(0);
    expect(musicFade(music, 0.5, 30)).toBeCloseTo(0.5);
    expect(musicFade(music, 5, 30)).toBe(1);
    expect(musicFade(music, 9, 30)).toBeCloseTo(0.5);
    expect(musicFade(music, 10, 30)).toBe(0);
    expect(musicFade({ ...music, fadeIn: 0, fadeOut: 0 }, 0, 30)).toBe(1);
    expect(musicFade({ ...music, fadeIn: 0, fadeOut: 0 }, 9.99, 30)).toBe(1);
    // Fades longer than the music share it in proportion, so it still gets loud once.
    const short = { ...music, from: 96, fadeIn: 3, fadeOut: 5 };
    expect(musicFade(short, 1.5, 30)).toBe(1);
    expect(musicFade(short, 0.75, 30)).toBeCloseTo(0.5);
    expect(musicFade(short, 3.25, 30)).toBeCloseTo(0.3);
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

  it("shows the kills inside the clip on its own clock, each until the game would drop it or the clip ends", () => {
    const clip = clipFromMoment(moment, video);
    const kill = (at: number) => ({ ...DEFAULT_KILLFEED, at });
    clip.killfeed = { on: true, looked: true, kills: [kill(1033), kill(1012), kill(1005), kill(1035)] };
    expect(clipKills(clip).map(({ start, end }) => [start, end])).toEqual([
      [2, 7],
      [23, 25],
    ]);
    const before = clipMade(clip);
    clip.killfeed.shine = true;
    expect(clipMade(clip)).not.toBe(before);
    expect(clipPostOptions(clip, 0).visuals).toBeUndefined();
    clip.killfeed.flash = true;
    expect(clipPostOptions(clip, 0).visuals).toEqual([
      { kind: "killFlash", strength: "medium", start: 2, end: 2.27 },
      { kind: "killFlash", strength: "medium", start: 23, end: 23.27 },
    ]);
    clip.killfeed.kills[0]!.enemyKill = true;
    expect(clipPostOptions(clip, 0).visuals!.map(({ start }) => start)).toEqual([2]);
    clip.killfeed.flash = false;
    clip.killfeed.glow = true;
    const hits = () => clipPostOptions(clip, 0).visuals!.map(({ kind, strength, start, end }) => [kind, strength, start, end]);
    expect(hits()).toEqual([["killGlow", "medium", 2, 2.5]]);
    // A kill landing while the picture is still lit by the last one doesn't light it twice over, and the third starts over.
    clip.killfeed.kills.push(kill(1012.1), kill(1013.2), kill(1014.4));
    expect(hits()).toEqual([["killZoomIn", "medium", 2, 3.2], ["killZoomOut", "medium", 3.2, 3.7], ["killGlow", "strong", 4.4, 4.9]]);
    // Too long a wait to stay zoomed in, and a zoom of your own is never zoomed again.
    clip.killfeed.kills.splice(-2, 2, kill(1014.6));
    expect(hits()).toEqual([["killGlow", "medium", 2, 2.5], ["killGlow", "strong", 4.6, 5.1]]);
    clip.killfeed.kills.splice(-1, 1, kill(1013.2));
    clip.visuals = [{ id: "own", kind: "zoomIn", at: 1012.5, seconds: 1, strength: "medium" }];
    expect(hits().map(([kind]) => kind)).toEqual(["killGlow", "zoomIn", "killGlow"]);
    clip.visuals = [];
    clip.killfeed.kills.splice(-2);
    clip.killfeed.names = "agents";
    clip.killfeed.kills[0]!.killer.name = "tarik";
    expect(clipKills(clip).map(({ kill }) => kill.killer.name)).toEqual([DEFAULT_KILLFEED.killer.agent, DEFAULT_KILLFEED.killer.agent]);
    expect(clip.killfeed.kills[0]!.killer.name).toBe("tarik");
    clip.killfeed.on = false;
    expect(clipKills(clip)).toEqual([]);
    expect(clipMade(clip)).not.toBe(before);
  });
  it("plays a voiceover from where it was put and captions its words there, and keeps a hook's voice silent once its words change", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1015, 1020]] as [number, number][] };
    const words = [
      { text: "watch", start: 0, end: 0.4 },
      { text: "this", start: 0.5, end: 0.9 },
      { text: "cut", start: 2.5, end: 3 },
    ];
    // Put down after the cut: 1022 on the broadcast is 7 s into the clip. It runs 2 s, so "cut" is left out.
    clip.effects = [{ id: "v", at: 1022, volume: 1, seconds: 2, file: "voice-1", name: "watch this cut", voice: { voice: "TX3LPaxmHKxFdv7VOQHJ", text: "watch this cut", words } }];
    expect(clipEffects(clip).map(({ effect, start, end }) => [effect.id, start, end])).toEqual([["v", 7, 9]]);
    expect(captionedWords(clip).map((word) => [word.text, word.start, word.end])).toEqual([
      ["no", 0.2, 0.5],
      ["way!", 1, 1.6],
      ["watch", 7, 7.4],
      ["this", 7.5, 7.9],
    ]);
    expect(clipTranscript(clip).flatMap((segment) => segment.words.map((word) => word.text))).toEqual(["no", "way!", "watch", "this"]);

    clip.hook.voice = { voice: "TX3LPaxmHKxFdv7VOQHJ", file: "voice-2", text: "No way", seconds: 1.2 };
    expect(clipEffects(clip).map(({ effect, start, end }) => [effect.id, start, end])).toEqual([["hook-voice", 0, 1.2], ["v", 7, 9]]);
    // The hook's words aren't captioned twice.
    expect(captionedWords(clip).map((word) => word.text)).toEqual(["no", "way!", "watch", "this"]);
    clip.hook.text = "No way he hit that";
    expect(clipEffects(clip).map(({ effect }) => effect.id)).toEqual(["v"]);
  });
  it("adds a sound after the ones already starting at the playhead, across a cut, and never past the clip's end", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1020, 1022]] as [number, number][] };
    const effect = (id: string, at: number, seconds: number) => ({ id, at, seconds, volume: 0.8, file: "own", name: "own" });
    clip.effects = [effect("a", 1012, 0.5), effect("b", 1012.5, 0.5), effect("edge", 1019.8, 0.5), effect("last", clip.end - 0.05, 1)];
    expect(nextEffectAt(clip, 1012)).toBe(1013);
    expect(nextEffectAt(clip, 1019.8)).toBe(1022.3);
    expect(nextEffectAt(clip, 1016)).toBe(1016);
    expect(nextEffectAt(clip, 900)).toBe(clip.start);
    expect(nextEffectAt(clip, clip.end)).toBe(clip.end - 0.05);
    // A voice at the playhead doesn't move a sound.
    clip.effects = [{ id: "v", at: 1016, volume: 1, seconds: 2, file: "voice-1", name: "hi", recorded: true }];
    expect(nextEffectAt(clip, 1016)).toBe(1016);
  });
  it("plays sound effects and shows chat messages on the clip's own clock, never from a cut or outside the trim", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1020, 1022]] as [number, number][] };
    const effect = (id: string, at: number, seconds: number) => ({ id, at, seconds, volume: 0.8, file: "own", name: "own" });
    clip.effects = [effect("late", 1030, 0.5), effect("cut", 1021, 0.5), effect("early", 1005, 0.5), effect("start", 1012, 0.5), effect("long", 1034, 4), { ...effect("muted", 1013, 1), volume: 0 }];
    expect(clipEffects(clip).map(({ effect, start, end }) => [effect.id, start, end])).toEqual([
      ["start", 2, 2.5],
      ["late", 18, 18.5],
      ["long", 22, 23],
    ]);
    // Trimmed on the timeline: it plays from `from` into the sound, for `length`, never past the sound's end.
    const dropped = clip.effects;
    clip.effects = [{ ...effect("trimmed", 1012, 3), from: 1, length: 1.5 }, { ...effect("tail", 1030, 3), from: 2.5, length: 2 }];
    expect(clipEffects(clip).map(({ effect, start, end }) => [effect.id, start, end])).toEqual([
      ["trimmed", 2, 3.5],
      ["tail", 18, 18.5],
    ]);
    clip.effects = dropped;

    const chat = (id: string, at: number) => ({ id, text: "omg", at, x: null, y: null });
    clip.chats = [chat("b", 1023), chat("a", 1011), chat("cut", 1020.5), { ...chat("empty", 1015), text: " " }, chat("before", 1009)];
    expect(clipChats(clip).map(({ chat, start, end }) => [chat.id, start, end])).toEqual([
      ["a", 1, 3.5],
      ["b", 11, 13.5],
    ]);
    // Messages come in silent unless a sound is picked; then each one shown plays it, beside the clip's own effects.
    expect(clipEffects(clip).map(({ effect }) => effect.id)).toEqual(["start", "late", "long"]);
    clip.chatLook = { sound: "pop" };
    const pop = soundFx("pop").seconds;
    expect(clipEffects(clip).map(({ effect, start, end }) => [effect.id, start, end])).toEqual([
      ["chat-a", 1, expect.closeTo(1 + pop, 5)],
      ["start", 2, 2.5],
      ["chat-b", 11, expect.closeTo(11 + pop, 5)],
      ["late", 18, 18.5],
      ["long", 22, 23],
    ]);
    clip.chatLook = { sound: null };
    expect(clipEffects(clip).map(({ effect }) => effect.id)).toEqual(["start", "late", "long"]);

    // One saved with the app's older, shorter sound plays the whole of the one it has now, and a sound since dropped plays its stand-in.
    const saved = { id: "saved", at: 1012, volume: 1, seconds: 0.14 };
    expect(effectPlays({ ...saved, sound: "whoosh" })).toBe(soundFx("whoosh").seconds);
    expect(effectPlays({ ...saved, sound: "whoosh", length: 0.1 })).toBe(0.1);
    expect(effectPlays({ ...saved, sound: "chime" })).toBe(soundFx("ding").seconds);
    expect(chatLookOf({ chatLook: { sound: "bubble" } }).sound).toBe("pop");

    // Messages slide in and hold still unless another way is picked; a saved value this version doesn't know falls back.
    expect(chatMotion(chatLookOf(clip))).toEqual({ in: "slideRight", out: "fade", loop: "none" });
    expect(chatMotion(chatLookOf({ chatLook: { comeIn: "bounce", loop: "shake" } }))).toEqual({ in: "bounce", out: "pop", loop: "shake" });
    expect(chatMotion(chatLookOf({ chatLook: { comeIn: "none" } }))).toEqual({ in: "none", out: "none", loop: "none" });
    expect(chatMotion(chatLookOf({ chatLook: { comeIn: "zoom" as never, loop: "spin" as never } }))).toEqual({ in: "slideRight", out: "fade", loop: "none" });
    // One coming in while another is still up goes under it, by its height; a dragged one stays put.
    const placed = (id: string, start: number, end: number, height: number, x: number | null = null, y: number | null = null) => ({ chat: { ...chat(id, 0), x, y }, start, end, height });
    expect(chatPlaces([placed("a", 1, 3.5, 160), placed("dragged", 1.5, 4, 160, 0.2, 0.8), placed("b", 2, 4.5, 260), placed("c", 3, 5, 160), placed("d", 5, 7, 160)])).toEqual([
      { x: 0.5, y: 0.302, end: 3.5 },
      { x: 0.2, y: 0.8, end: 4 },
      { x: 0.5, y: 0.419, end: 4.5 },
      { x: 0.5, y: 0.537, end: 5 },
      { x: 0.5, y: 0.302, end: 7 },
    ]);
    // A busy chat that would run past the bottom clears what's up and starts again at the top; a dragged one stays.
    expect(chatPlaces([placed("a", 1, 3.5, 260), placed("dragged", 1.1, 3.5, 160, 0.2, 0.8), placed("b", 1.2, 3.7, 260), placed("c", 1.4, 3.9, 260), placed("d", 1.6, 4.1, 260), placed("e", 1.8, 4.3, 260)])).toEqual([
      { x: 0.5, y: 0.328, end: 1.6 },
      { x: 0.2, y: 0.8, end: 3.5 },
      { x: 0.5, y: 0.471, end: 1.6 },
      { x: 0.5, y: 0.615, end: 1.6 },
      { x: 0.5, y: 0.328, end: 4.1 },
      { x: 0.5, y: 0.471, end: 4.3 },
    ]);

    // A chat box: the newest on its bottom (1344 px), a new one fading in from below as it pushes the rest up, never jumping.
    const box = { box: { x: 0.06, y: 0.7 } };
    const a = { start: 1, end: 7, height: 100 };
    const b = { start: 2, end: 8, height: 120 };
    expect(chatStack([a, b], 1.5, box)).toEqual([{ index: 0, top: 1244, opacity: 1 }]);
    expect(chatStack([a, b], 2, box)).toEqual([{ index: 0, top: 1244, opacity: 1 }]);
    expect(chatStack([a, b], 3, box)).toEqual([
      { index: 0, top: 1114, opacity: 1 },
      { index: 1, top: 1224, opacity: 1 },
    ]);
    expect(chatStack([a, b], 7.9, box)).toEqual([{ index: 1, top: 1224, opacity: 0.4 }]);
    // Pushed past the box's top, a message fades away and then isn't drawn.
    const tall = [1, 2, 3, 4].map((start) => ({ start, end: 20, height: 300 }));
    expect(chatStack(tall, 5, box).map(({ index, top }) => [index, top])).toEqual([
      [2, 734],
      [3, 1044],
    ]);
    // Still between arrivals and fades, moving through them, and nothing while no message is up.
    expect(chatStackSpans([a, b, { start: 20, end: 22, height: 100 }])).toEqual([
      { start: 1, end: 1.22, moving: true },
      { start: 1.22, end: 2, moving: false },
      { start: 2, end: 2.22, moving: true },
      { start: 2.22, end: 6.75, moving: false },
      { start: 6.75, end: 7, moving: true },
      { start: 7, end: 7.75, moving: false },
      { start: 7.75, end: 8, moving: true },
      { start: 20, end: 20.22, moving: true },
      { start: 20.22, end: 21.75, moving: false },
      { start: 21.75, end: 22, moving: true },
    ]);

    const before = clipMade(clip);
    clip.chatLook = { seconds: 4 };
    expect(clipChats(clip)[0]!.end).toBe(5);
    expect(clipMade(clip)).not.toBe(before);
    expect(clipMade({ ...clip, effects: clip.effects.slice(1) })).not.toBe(clipMade(clip));
  });

  it("puts zooms and shakes on the clip's own clock, never from a cut or outside the trim, and into its project", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1020, 1022]] as [number, number][] };
    const effect = (id: string, at: number, seconds: number) => ({ id, kind: "shake" as const, at, seconds, strength: "strong" as const });
    clip.visuals = [effect("late", 1030, 0.5), effect("cut", 1021, 0.5), effect("early", 1005, 0.5), effect("start", 1012, 1.5), effect("long", 1034, 4), effect("over cut", 1019, 2)];
    expect(clipVisuals(clip).map(({ start, end }) => [start, end])).toEqual([
      [2, 3.5],
      [9, 11],
      [18, 18.5],
      [22, 23],
    ]);
    expect(clipPostOptions(clip, 0).visuals).toEqual(clipVisuals(clip));
    const before = clipMade(clip);
    clip.visuals[0]!.strength = "subtle";
    expect(clipMade(clip)).not.toBe(before);
    expect(clipPostOptions({ ...clip, visuals: [] }, 0).visuals).toBeUndefined();
  });

  it("shows each caption line's picture for as long as the line is up, never for a cut or missing line", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1020, 1022]] as [number, number][] };
    const word = (text: string, start: number, end: number) => ({ text, start, end });
    clip.words = [word("no", 1010.2, 1010.5), word("way!", 1010.7, 1011.6), word("he's", 1011.7, 1012), word("one.", 1012.1, 1012.5), word("cut", 1020.5, 1021), word("go", 1023, 1023.4), word("go", 1023.5, 1023.9)];
    const image = (id: string, at: number) => ({ id, blob: new Blob(), width: 100, height: 100, on: "captions" as const, at });
    clip.images = [image("go", 1023), image("no way", 1010.2), image("old one", 1011.9), image("one", 1011.7), image("cut", 1020.5), image("before", 1000)];
    const shown = () => captionImages(clip).map(({ image, start, end }) => [image.id, start, end]);
    expect(shown()).toEqual([
      // Up until the next line starts, or a breath after its last word.
      ["no way", 0.2, 1.7],
      // A line holds a few pictures, in the order they were put on it.
      ["old one", 1.7, 2.8],
      ["one", 1.7, 2.8],
      // 1023 sits 1 s after the 2 s cut: 13 s into the broadcast clip, 11 s into the post.
      ["go", 11, 12.2],
    ]);
    expect(clipMade(clip)).not.toBe(clipMade({ ...clip, images: clip.images.slice(1) }));
    clip.captions.on = false;
    expect(shown()).toEqual([]);
  });

  it("lines up a caption line's pictures side by side, leaving ones put somewhere where they were", () => {
    const clip = clipFromMoment(moment, video);
    clip.words = [{ text: "nice.", start: 1010, end: 1010.5 }];
    const image = (id: string, style?: { x: number; y: number }) => ({ id, blob: new Blob(), width: 100, height: 100, on: "captions" as const, at: 1010, style: { ...PICTURE_STYLE, size: 200, ...style } });
    clip.images = [image("a"), image("moved", { x: 0.2, y: 0.3 }), image("b")];
    const xs = () => Object.fromEntries(captionImages(clip).map(({ image, x }) => [image.id, x]));
    const row = xs();
    expect(row.moved).toBeUndefined();
    expect(row.a! * LAYOUT_WIDTH + 100).toBeLessThan(row.b! * LAYOUT_WIDTH - 100);
    expect((row.a! + row.b!) / 2).toBeCloseTo(0.5);
    clip.images = [image("a")];
    expect(xs().a).toBeUndefined();
  });

  it("shows a picture put anywhere from its moment for its length, moved by cuts, never from a cut or outside the trim", () => {
    const clip = { ...clipFromMoment(moment, video), cuts: [[1020, 1022]] as [number, number][] };
    clip.captions.on = false;
    const free = (id: string, at: number, seconds: number) => ({ id, blob: new Blob(), width: 100, height: 100, on: "free" as const, at, seconds, style: { ...PICTURE_STYLE, x: 0.5, y: 0.4 } });
    clip.images = [free("start", 1010, 2), free("after cut", 1023, 1.5), free("in cut", 1021, 2), free("before", 1000, 2), free("past the end", clip.end - 1, 4)];
    expect(clipPictures(clip).map(({ image, start, end }) => [image.id, start, end])).toEqual([
      ["start", 0, 2],
      ["after cut", 11, 12.5],
      ["past the end", clipLength(clip) - 1, clipLength(clip)],
    ]);
    const before = clipMade(clip);
    clip.images[0]!.seconds = 3;
    expect(clipMade(clip)).not.toBe(before);
  });

  it("plays a video put anywhere once, for its own length, and a GIF over again for as long as it's up", () => {
    const clip = clipFromMoment(moment, video);
    clip.captions.on = false;
    const picked = (moving: MovingPicture) => ({ blob: new Blob(), width: 100, height: 100, moving });
    const short = addFreePicture(clip, picked({ seconds: 1.25, video: "file-1", sound: true }), 1010);
    const long = addFreePicture(clip, picked({ seconds: 40, video: "file-2" }), 1010);
    const gif = addFreePicture(clip, picked({ seconds: 0.8 }), 1010);
    // A video comes up for all of itself, a quick GIF for a still's time.
    expect([short.seconds, long.seconds, gif.seconds]).toEqual([1.2, 40, FREE_PICTURE_SECONDS]);
    expect(pictureLength(short).most).toBe(1.2);
    gif.seconds = 6;
    short.seconds = 5;
    expect(clipPictures(clip).map(({ image, start, end }) => [image.id, start, end])).toEqual([
      [short.id, 0, 1.25],
      [long.id, 0, clipLength(clip)],
      [gif.id, 0, 6],
    ]);
    // Moving ones aren't drawn in a look.
    clip.images!.forEach((image) => (image.style = { ...image.style!, look: "sticker" }));
    expect(imageStyle(gif).look).toBe("plain");
  });

  it("adds a picture where it's put, under one already showing there", () => {
    const clip = clipFromMoment(moment, video);
    const picked = { blob: new Blob(), width: 64, height: 64 };
    const first = addFreePicture(clip, picked, 1012);
    const second = addFreePicture(clip, picked, 1012.5);
    expect([first.on, first.at, first.seconds]).toEqual(["free", 1012, FREE_PICTURE_SECONDS]);
    const tall = PICTURE_STYLE.size / LAYOUT_HEIGHT;
    expect(Math.abs(second.style!.y! - first.style!.y!)).toBeGreaterThanOrEqual(tall);
    expect(second.style!.y! + tall / 2).toBeLessThanOrEqual(1);
    expect(clip.images).toHaveLength(2);
  });

  it("shows text where it's placed on the post's clock, reads it aloud only in the voice made for its words, and leaves out ones in a cut", () => {
    const clip = clipFromMoment(moment, video);
    clip.cuts = [[1015, 1018]];
    const first = addText(clip, 1012, "a");
    const second = addText(clip, 1013, "b", { ...first, look: "neon", size: 90 });
    const cut = addText(clip, 1016, "c");
    for (const text of [first, second, cut]) text.text = "gg";
    first.voice = { voice: "v", file: "voice-1", text: "gg", seconds: 1.5 };
    // One showing already pushes the next down, and the last one's look carries over.
    expect(second.y).toBeGreaterThan(first.y);
    expect([second.look, second.size]).toEqual(["neon", 90]);
    expect(clipTexts(clip).map(({ text, start, end }) => [text.id, start, end])).toEqual([
      ["a", 1012 - clip.start, 1012 - clip.start + 3],
      ["b", 1013 - clip.start, 1013 - clip.start + 3],
    ]);
    const voices = () => clipEffects(clip).filter(({ effect }) => effect.id.startsWith("text-voice:"));
    expect(voices().map(({ effect, start }) => [effect.id, start])).toEqual([["text-voice:a", 1012 - clip.start]]);
    first.text = "gg wp";
    expect(voices()).toEqual([]);
    expect(clipPostOptions(clip, 0).texts?.map((text) => text.text)).toEqual(["gg wp", "gg"]);
  });

  it("reads each caption line aloud from where it starts, after the one before has finished, and only in a voice made for its words", () => {
    const clip = clipFromMoment(moment, video);
    const word = (text: string, start: number, end: number) => ({ text, start, end });
    clip.words = [word("one.", 1010, 1010.5), word("two.", 1011, 1011.5), word("three.", 1014, 1014.5)];
    clip.captions.voice = {
      voice: "v",
      made: [
        { text: "one.", file: "f1", seconds: 1.4 },
        { text: "two.", file: "f2", seconds: 1 },
        { text: "three.", file: "f3", seconds: 1 },
      ],
    };
    const voices = () => clipEffects(clip).filter(({ effect }) => effect.id.startsWith("caption-voice:")).map(({ start }) => start);
    const at = (broadcast: number) => Math.round((broadcast - clip.start) * 1000) / 1000;
    // "two." waits for "one." to finish; "three." starts on time.
    expect(voices()).toEqual([at(1010), at(1011.4), at(1014)]);
    clip.words[1] = word("too.", 1011, 1011.5);
    expect(voices()).toEqual([at(1010), at(1014)]);
    clip.captions.on = false;
    expect(voices()).toEqual([]);
  });

  it("draws a free picture again when its size or look changes", () => {
    const free = { id: "a", on: "free", style: { ...PICTURE_STYLE, x: 0.5, y: 0.4 } };
    const key = bakedImagesKey([free]);
    expect(bakedImagesKey([{ ...free, style: { ...free.style, size: 600 } }])).not.toBe(key);
    expect(bakedImagesKey([{ ...free, style: { ...free.style, look: "circle" as const } }])).not.toBe(key);
    expect(bakedImagesKey([{ ...free, style: { ...free.style, y: 0.7 } }])).toBe(key);
  });

  it("puts one picture on many caption lines at once beside theirs, keeping a few a line, and takes them off again", () => {
    const clip = clipFromMoment(moment, video);
    const word = (text: string, start: number, end: number) => ({ text, start, end });
    clip.words = [word("one.", 1010, 1010.5), word("two.", 1011, 1011.5), word("three.", 1012, 1012.5)];
    const image = (id: string, at: number, on: "captions" | "hook" = "captions") => ({ id, blob: new Blob(), width: 100, height: 100, on, at });
    clip.images = [image("old two", 1011), image("three", 1012), image("hook", 0, "hook")];
    clip.pictureStyle = { look: "circle", size: 200, x: null, y: null, animation: "pop" };
    const agent = { blob: new Blob(["agent"]), width: 64, height: 64 };
    setLinePictures(clip, [1010, 1011.2], agent);
    const shown = () => captionImages(clip).map(({ image }) => [image.width, image.at]);
    expect(shown()).toEqual([
      [64, 1010],
      [100, 1011],
      [64, 1011],
      [100, 1012],
    ]);
    setLinePictures(clip, [1011], agent);
    setLinePictures(clip, [1011], agent);
    expect(shown().filter(([, at]) => at === 1011)).toEqual([
      [64, 1011],
      [64, 1011],
      [64, 1011],
    ]);
    expect(clip.images.filter((entry) => entry.on === "captions" && entry.width === 64).every((entry) => entry.style?.look === "circle" && entry.blob === agent.blob)).toBe(true);
    expect(new Set(clip.images.map((entry) => entry.id)).size).toBe(clip.images.length);
    setLinePictures(clip, [1010, 1012], null);
    expect(shown()).toEqual([
      [64, 1011],
      [64, 1011],
      [64, 1011],
    ]);
    expect(clip.images.some((entry) => entry.on === "hook")).toBe(true);
  });

  it("puts a picture only on the line picked when the line before ends as it starts", () => {
    const clip = clipFromMoment(moment, video);
    const word = (text: string, start: number, end: number) => ({ text, start, end });
    clip.words = [word("one.", 1010, 1010.5), word("two.", 1010.5, 1011), word("three.", 1011, 1011.5)];
    setLinePictures(clip, [1010.5], { blob: new Blob(), width: 64, height: 64 });
    expect(clip.images!.map((image) => image.at)).toEqual([1010.5]);
    expect(captionImages(clip).map(({ start }) => start)).toEqual([toClipTime(clip, 1010.5)]);
  });

  it("hears another audio track's voices apart from the first's, without the words both heard", () => {
    const clip = clipFromMoment(moment, video);
    const said = (text: string, start: number) => ({ text, start, end: start + 0.3, speaker: "speaker_0" });
    clip.words = [said("Nice", 1010), said("shot", 1010.4)];
    // Saved before several tracks could be picked.
    clip.captions.track = 2;
    putTrackHeard(clip, { words: [said("nice!", 1010.1), said("thanks", 1011)], quiet: ["speaker_1"] }, 3);
    expect(captionTracksOf(clip)).toEqual([2, 3]);
    expect(clip.captions).not.toHaveProperty("track");
    expect(clip.words.map(({ text, speaker, track }) => [text, speaker, track])).toEqual([
      ["Nice", "speaker_0", undefined],
      ["shot", "speaker_0", undefined],
      ["thanks", "t3:speaker_0", 3],
    ]);
    expect(clip.captions.off).toEqual(["t3:speaker_1"]);
  });

  it("turns a track off and back on without hearing it again, with its fixes, and keeps one on", () => {
    const clip = clipFromMoment(moment, video);
    const said = (text: string, start: number) => ({ text, start, end: start + 0.3, speaker: "speaker_0" });
    clip.words = [said("Nice", 1010)];
    clip.captions.tracks = [2];
    clip.captions.off = ["speaker_1"];
    putTrackHeard(clip, { words: [said("thanks", 1011)], quiet: [] }, 3);
    clip.words[1] = { ...clip.words[1]!, text: "thx" };

    setTrackAside(clip, 3);
    expect([captionTracksOf(clip), clip.words.map((word) => word.text)]).toEqual([[2], ["Nice"]]);
    setTrackAside(clip, 2);
    expect(captionTracksOf(clip)).toEqual([2]);

    expect(bringTrackBack(clip, 3)).toBe(true);
    expect([captionTracksOf(clip), clip.words.map((word) => word.text)]).toEqual([[2, 3], ["Nice", "thx"]]);
    // The first track's words carry no track: they go with it, and come back as its own.
    setTrackAside(clip, 2);
    expect([captionTracksOf(clip), clip.words.map((word) => word.text), clip.captions.off]).toEqual([[3], ["thx"], undefined]);
    expect(bringTrackBack(clip, 2)).toBe(true);
    expect(clip.words.map(({ text, track }) => [text, track])).toEqual([["Nice", 2], ["thx", 3]]);
    expect(clip.captions.off).toEqual(["speaker_1"]);
    expect(bringTrackBack(clip, 5)).toBe(false);
  });

  it("keeps a track that's off as plain data in the editor's store, so the clip still saves", () => {
    const { createStore, produce, unwrap } = browserStore as typeof import("solid-js/store");
    const [state, set] = createStore({ clip: clipFromMoment(moment, video) });
    set("clip", produce((clip) => {
      clip.captions.tracks = [1];
      putTrackHeard(clip, { words: [{ text: "mic", start: 1010, end: 1010.3 }], quiet: [] }, 2);
    }));
    set("clip", produce((clip) => setTrackAside(clip, 1)));
    expect(() => structuredClone(unwrap(state))).not.toThrow();
  });
});
