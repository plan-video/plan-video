import { test } from "node:test";
import assert from "node:assert/strict";

import { CHAT_LAG, chatSummary, pickWindows, reactions, usual, wholeSentences, windowScores, withReaction } from "./signals.mjs";

const quietLoud = (seconds) => Array.from({ length: seconds }, (_, s) => -30 + (s % 7) * 0.1);

test("a burst of laughing and clip calls outranks an equally busy chat that's just talking", () => {
  const seconds = 3600;
  const messages = [];
  for (let s = 0; s < seconds; s += 6) messages.push({ t: s, text: "hi" });
  for (let i = 0; i < 80; i++) messages.push({ t: 1200 + CHAT_LAG + (i % 10), text: i % 8 ? "KEKW" : "clip it" });
  for (let i = 0; i < 80; i++) messages.push({ t: 2500 + CHAT_LAG + (i % 10), text: "honestly I think the second half of this season was way better than the first one" });
  const loud = quietLoud(seconds);

  const windows = pickWindows(windowScores({ seconds, messages, loud }), { seconds, count: 2 });
  const around = (at) => windows.findIndex((window) => window.start <= at && at < window.end);
  assert.equal(around(1200), 0, JSON.stringify(windows));
  assert.equal(around(2500), 1, JSON.stringify(windows));
});

test("in a chat that never stops, a stretch of shocked chat outranks one just as busy saying the usual", () => {
  const seconds = 3600;
  const messages = [];
  for (let s = 0; s < seconds; s++) for (let i = 0; i < 4; i++) messages.push({ t: s, text: "hey you" });
  for (let i = 0; i < 80; i++) messages.push({ t: 1200 + CHAT_LAG + (i % 10), text: ["gg chat", "ok sure", "hey you"][i % 3] });
  for (let i = 0; i < 80; i++) messages.push({ t: 2500 + CHAT_LAG + (i % 10), text: ["XDDDDDD", "HUH WTF", "WHAT???"][i % 3] });

  const windows = pickWindows(windowScores({ seconds, messages, loud: quietLoud(seconds) }), { seconds, count: 2 });
  const around = (at) => windows.findIndex((window) => window.start <= at && at < window.end);
  assert.equal(around(2500), 0, JSON.stringify(windows));
});

test("viewers' most watched clips come first, and mostly muted windows are skipped", () => {
  const seconds = 3600;
  const clips = [{ start: 600, duration: 30, views: 5000, title: "how" }, { start: 2000, duration: 30, views: 9000, title: "muted" }, { start: 3000, duration: 20, views: 10, title: "meh" }];
  const muted = (window) => window.start < 2030 && window.end > 2000;
  const messages = Array.from({ length: 600 }, (_, i) => ({ t: i * 6, text: i % 50 ? "hi" : "LUL" }));
  const windows = pickWindows(windowScores({ seconds, messages, loud: quietLoud(seconds) }), { seconds, count: 3, clips, muted });
  assert.ok(windows[0].start <= 600 && windows[0].end >= 630, JSON.stringify(windows));
  assert.ok(!windows.some(muted));
  assert.equal(windows.length, 3);
  assert.ok(windows.every((a, i) => windows.every((b, j) => i === j || a.end <= b.start || b.end <= a.start)));
});

test("chat is summed by what people typed most, timed back by the chat's lag", () => {
  const messages = [
    ...Array.from({ length: 5 }, () => ({ t: 100 + CHAT_LAG, text: "KEKW" })),
    { t: 101 + CHAT_LAG, text: "kekw" },
    { t: 102 + CHAT_LAG, text: "what was that" },
    { t: 100, text: "too early" },
  ];
  assert.deepEqual(chatSummary(messages, 95, 155), { total: 7, lines: ["KEKW ×6", "what was that"] });
});

test("a window's reactions are placed inside it, chat moved back by its lag, against the stream's usual", () => {
  const seconds = 1000;
  const messages = [];
  for (let s = 0; s < seconds; s += 10) messages.push({ t: s, text: "hi" });
  // 40 messages over 5 s, read with chat's lag, so they belong 30 s into the window at 400.
  for (let i = 0; i < 40; i++) messages.push({ t: 430 + CHAT_LAG + (i % 5), text: "KEKW" });
  const loud = Array.from({ length: seconds }, () => -30);
  for (let s = 445; s < 448; s++) loud[s] = -18;
  const clips = [{ start: 380, duration: 40, views: 900, title: "no way" }, { start: 600, duration: 20, views: 5, title: "elsewhere" }];
  const signals = { seconds, messages, loud, clips };

  const found = reactions({ start: 400, end: 460 }, signals, usual(signals));
  assert.ok(found.chatPeak.at >= 21 && found.chatPeak.at <= 30, JSON.stringify(found.chatPeak));
  // The stream's usual is 1.4 messages per 10 s; the burst plus the steady chat is 41.
  assert.ok(found.chatPeak.pace > 25 && found.chatPeak.pace < 35, JSON.stringify(found.chatPeak));
  assert.deepEqual(found.loudPeak, { at: 46, db: 12 });
  assert.deepEqual(found.clips, [{ title: "no way", views: 900, start: 0, end: 20 }]);

  const calm = reactions({ start: 800, end: 860 }, signals, usual(signals));
  assert.equal(calm.loudPeak, null);
  assert.deepEqual(calm.clips, []);
});

test("a clip that stops short of chat's loudest reaction is stretched to take it in, inside its window and keeping its start", () => {
  const window = { start: 1000, end: 1060 };
  const messages = [];
  for (let s = 900; s < 1200; s += 4) messages.push({ t: s, text: "hi" });
  // Chat erupts at 1040 on the stream, which it types CHAT_LAG seconds later.
  for (let i = 0; i < 30; i++) messages.push({ t: 1040 + CHAT_LAG + (i % 4), text: "OMEGALUL" });
  assert.deepEqual(withReaction({ start: 1005, end: 1020 }, window, messages), { start: 1005, end: 1045 });
  assert.deepEqual(withReaction({ start: 1035, end: 1048 }, window, messages), { start: 1025, end: 1048 });
  assert.deepEqual(withReaction({ start: 1050, end: 1058 }, window, messages), { start: 1025, end: 1058 });
  // Chat erupted over something well apart from the cut: two moments aren't glued into one clip.
  assert.deepEqual(withReaction({ start: 1000, end: 1015 }, window, messages), { start: 1000, end: 1015 });
  assert.deepEqual(withReaction({ start: 1052, end: 1060 }, window, messages), { start: 1052, end: 1060 });
  // Viewers already clipped it: their cut is the one to keep.
  assert.deepEqual(withReaction({ start: 1005, end: 1020 }, window, messages, [{ start: 1000, duration: 25, views: 40 }]), { start: 1005, end: 1020 });
  assert.deepEqual(withReaction({ start: 1005, end: 1020 }, window, messages, [{ start: 1030, duration: 25, views: 40 }]), { start: 1005, end: 1045 });
  // No reaction to speak of: the clip stays as it was.
  const calm = messages.filter((message) => message.text === "hi");
  assert.deepEqual(withReaction({ start: 1005, end: 1020 }, window, calm), { start: 1005, end: 1020 });
});

test("a clip's edges move to where sentences start and end, so nobody is cut off mid-sentence", () => {
  // Words a third of a second apart, each line a sentence, a second's silence between lines.
  const said = (line, at) => line.split(" ").map((text, i) => ({ text, start: at + i / 3, end: at + i / 3 + 0.25 }));
  const words = [...said("Okay we push A now.", 100), ...said("Wait he is behind the box watch this one.", 103), ...said("No way that just happened.", 108)];
  const heard = { from: 99, until: 112 };
  // Ends on "watch": runs on to "one." with a little room after it.
  assert.deepEqual(wholeSentences({ start: 103, end: 105.2 }, words, heard), { start: 103, end: 106.52 });
  // Starts on "he": goes back to "Wait", where the sentence began.
  assert.deepEqual(wholeSentences({ start: 103.33, end: 109.6 }, words, heard), { start: 102.8, end: 109.6 });
  // Already whole sentences: left alone.
  assert.deepEqual(wholeSentences({ start: 102.8, end: 109.6 }, words, heard), { start: 102.8, end: 109.6 });
  // The sentence runs on past what can be reached: the end steps back to the last full stop.
  const rambling = [...said("Okay we push A now.", 100), ...said(Array(30).fill("and").join(" "), 102)];
  assert.deepEqual(wholeSentences({ start: 93, end: 105.2 }, rambling, { from: 90, until: 120, reach: 4 }), { start: 93, end: 102 });
  // Speech heard up to the edge may go on past it, so the last word heard doesn't count as a sentence's end.
  const cut = said("and then he just walks right into", 100);
  assert.deepEqual(wholeSentences({ start: 100, end: 101.4 }, cut, { from: 99, until: 102.1 }), { start: 100, end: 101.4 });
  // Two voices at once: a word starting before the last one ends doesn't hold the end back.
  const overlap = [...said("He is one", 100), { text: "shot.", start: 100.9, end: 101.3 }, { text: "Go", start: 101.2, end: 101.4 }, ...said("go.", 103)];
  assert.ok(wholeSentences({ start: 100, end: 100.8 }, overlap, heard).end >= 101.3);
});
