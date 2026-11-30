import { test } from "node:test";
import assert from "node:assert/strict";

import { chatCommandsOf, clipWordsOf, findSaid, findTyped, markedWindows, MOST_MARKED, restOfStream } from "./said.mjs";

const said = (text, from = 0) => text.split(" ").map((word, i) => ({ text: word, start: from + i, end: from + i + 0.8 }));

test("a clip word is found however it's written, but only as whole words", () => {
  const words = [...said("okay that was insane", 100), ...said("Clip-THAT!", 104), ...said("eclipse that thing", 300)];
  // Scribe can write the two words as one with a hyphen, and capitals or punctuation don't matter.
  assert.deepEqual(findSaid(words, ["clip that"]), [{ phrase: "clip that", start: 104, end: 104.8 }]);
  assert.deepEqual(findSaid(said("Klíp thät now"), ["klip that"]).length, 1);
});

test("saying it again straight away asks for one clip, saying it later for another", () => {
  const words = [...said("clip that clip that", 50), ...said("clip that", 65), ...said("clip that", 200)];
  assert.deepEqual(findSaid(words, ["clip that"]).map((hit) => hit.start), [50, 200]);
});

test("languages written without spaces match however the words were split", () => {
  const words = [{ text: "今の", start: 10, end: 10.5 }, { text: "クリ", start: 10.5, end: 10.8 }, { text: "ップして", start: 10.8, end: 11.4 }];
  assert.deepEqual(findSaid(words, ["クリップ"]), [{ phrase: "クリップ", start: 10.5, end: 11.4 }]);
});

test("clip words are trimmed, kept to ten and never the same twice", () => {
  assert.deepEqual(clipWordsOf(["  clip   that ", "Clip that!", "", 4, "let's go"]), ["clip that", "let's go"]);
  assert.equal(clipWordsOf(Array.from({ length: 30 }, (_, i) => `word ${i}`)).length, 10);
  assert.deepEqual(clipWordsOf("clip that"), []);
});

test("a marked window holds what led up to the words, and close asks share one", () => {
  const windows = markedWindows([{ phrase: "clip that", start: 500, end: 501 }, { phrase: "clip that", start: 530, end: 531 }, { phrase: "clip that", start: 40, end: 41 }].sort((a, b) => a.start - b.start), 1000);
  assert.deepEqual(windows, [
    { start: 0, end: 61, said: [{ phrase: "clip that", at: 40 }] },
    { start: 425, end: 551, said: [{ phrase: "clip that", at: 75 }, { phrase: "clip that", at: 105 }] },
  ]);
  for (const window of windows) assert.ok(window.end - window.start <= 180);
});

test("!clip in chat is found on what chat saw, and a burst of them asks once", () => {
  const messages = [
    { t: 110, text: "!CLIP that ace" },
    { t: 108, text: "!clip" },
    { t: 300, text: "!clips" },
    { t: 320, text: "lol !clip" },
    { t: 508, text: "  !clip" },
  ];
  assert.deepEqual(findTyped(messages), [
    { phrase: "!clip", command: "!clip", start: 100, end: 100, by: "chat", count: 2 },
    { phrase: "!clip", command: "!clip", start: 500, end: 500, by: "chat", count: 1 },
  ]);
});

test("the streamer's own chat commands replace !clip, matched as the message's first word", () => {
  const messages = [{ t: 108, text: "!clip" }, { t: 208, text: "!CLIPTHIS insane" }, { t: 308, text: "!clipthisplease" }, { t: 408, text: "!ace" }];
  assert.deepEqual(findTyped(messages, ["!clipThis", "!ace"]).map((hit) => [hit.command, hit.start]), [["!clipThis", 200], ["!ace", 400]]);
});

test("chat commands are one word each, at most five, and !clip when there are none", () => {
  assert.deepEqual(chatCommandsOf([" !clipthis ", "!ClipThis", "clip that", "", 4, "!x".repeat(20)]), ["!clipthis"]);
  assert.equal(chatCommandsOf(Array.from({ length: 9 }, (_, i) => `!c${i}`)).length, 5);
  assert.deepEqual(chatCommandsOf([]), ["!clip"]);
  assert.deepEqual(chatCommandsOf("!clipthis"), ["!clip"]);
});

test("marked windows never overlap, even when asks keep coming", () => {
  const ask = (start) => ({ phrase: "clip that", start, end: start });
  const windows = markedWindows([100, 185, 200, 260].map(ask), 1000);
  assert.deepEqual(windows.map(({ start, end }) => [start, end]), [[25, 205], [205, 280]]);
  assert.deepEqual(windows[0].said.map((hit) => hit.at), [75, 160, 175]);
});

test("past the limit, the streamer's own asks and chat's busiest stay", () => {
  const chat = Array.from({ length: MOST_MARKED + 5 }, (_, i) => ({ phrase: "!clip", command: "!clip", start: 200 * (i + 1), end: 200 * (i + 1), by: "chat", count: i === 3 ? 1 : 2 }));
  const spoken = { phrase: "clip that", start: 100 * 401, end: 100 * 401 };
  const windows = markedWindows([...chat, spoken].sort((a, b) => a.start - b.start), 100_000);
  assert.equal(windows.length, MOST_MARKED);
  assert.ok(windows.some((window) => window.said.some((hit) => hit.phrase === "clip that")));
  assert.ok(!windows.some((window) => window.said.some((hit) => hit.at === 75 && window.start === 800 - 75)), "the quietest chat ask was dropped");
  assert.deepEqual(windows[0].said, [{ phrase: "!clip", at: 75, by: "chat", command: "!clip", count: 2 }]);
  assert.ok(windows.every((window, i) => i === 0 || window.start >= windows[i - 1].end));
});

test("the rest of the stream is heard in overlapping pieces that miss nothing and skip the muted parts", () => {
  // After the second window, 740 seconds are left: two pieces of 370, and the second is muted.
  const pieces = restOfStream(1500, [{ start: 700, end: 760 }, { start: 100, end: 160 }], { muted: (window) => window.start >= 1100 });
  const kept = new Uint8Array(1500);
  for (const piece of pieces) {
    assert.ok(piece.start <= piece.keep.start && piece.end >= piece.keep.end && piece.end - piece.start <= 604);
    for (let s = Math.ceil(piece.keep.start); s < piece.keep.end; s++) kept[s] += 1;
  }
  for (let s = 0; s < 1500; s++) {
    const expected = (s >= 100 && s < 160) || (s >= 700 && s < 760) || s >= 1130 ? 0 : 1;
    assert.equal(kept[s], expected, `second ${s}`);
  }
});
