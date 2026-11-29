import { test } from "node:test";
import assert from "node:assert/strict";

import { joinSpans, minuteLines, readHeard, unheard } from "./find.mjs";
import { CHAT_LAG } from "./signals.mjs";

test("what was heard is checked, sorted and its spans joined", () => {
  const heard = readHeard(
    {
      words: [["later", 90, 90.4], ["  hello\n", 10, 10.5], ["bad", -1, 2], ["far", 9999, 10000], [5, 1, 2], "nope"],
      spans: [[60, 120], [0, 30], [29.8, 45], [100, 9999], ["x", 2]],
    },
    600,
  );
  assert.deepEqual(heard.words, [{ text: "hello", start: 10, end: 10.5 }, { text: "later", start: 90, end: 90.4 }]);
  assert.deepEqual(heard.spans, [[0, 45], [60, 600]]);
  assert.deepEqual(readHeard(null, 600), { words: [], spans: [] });
});

test("only the parts of a stretch no span covers are left to hear", () => {
  const spans = joinSpans([[100, 160], [200, 260]]);
  assert.deepEqual(unheard({ start: 80, end: 300 }, spans), [{ start: 80, end: 100 }, { start: 160, end: 200 }, { start: 260, end: 300 }]);
  assert.deepEqual(unheard({ start: 110, end: 150 }, spans), []);
  // A sliver at an edge isn't worth a transcription.
  assert.deepEqual(unheard({ start: 99, end: 161 }, spans), []);
  assert.deepEqual(unheard({ start: 0, end: 50 }, []), [{ start: 0, end: 50 }]);
});

test("each minute with something in it gets a line, with chat moved back by its lag", () => {
  const seconds = 600;
  const messages = [];
  for (let s = 0; s < seconds; s += 30) messages.push({ t: s + CHAT_LAG, text: "hi" });
  for (let i = 0; i < 30; i++) messages.push({ t: 185 + CHAT_LAG, text: "KEKW" });
  const loud = Array.from({ length: seconds }, () => -30);
  for (let s = 420; s < 424; s++) loud[s] = -10;
  const clips = [{ title: "he fell off", views: 40, start: 250, duration: 20 }];
  const lines = minuteLines({ seconds, messages, loud, clips }, { words: [{ text: "the", start: 61 }, { text: "dog", start: 62 }] });

  const line = (at) => lines.find((entry) => entry.startsWith(`[${at}]`)) ?? "";
  assert.match(line("3:00"), /chat 32 \(\d+\.\d× usual\): "KEKW ×30"/);
  assert.match(line("1:00"), /said: the dog$/);
  assert.match(line("4:00"), /viewers clipped: "he fell off"/);
  assert.match(line("7:00"), /loud \+20 dB/);
  assert.equal(lines.length, 10);
  assert.equal(minuteLines({ seconds: 300 }).length, 0);
});

test("a long transcript is cut per minute so the whole stream still fits", () => {
  const seconds = 6 * 3600;
  const words = [];
  for (let s = 0; s < seconds; s += 0.4) words.push({ text: "w", start: s });
  const lines = minuteLines({ seconds }, { words });
  assert.equal(lines.length, 360);
  const total = lines.reduce((sum, line) => sum + (line.match(/\bw\b/g)?.length ?? 0), 0);
  assert.ok(total <= 15_000 + 360 * 1, `${total} words`);
  assert.ok(lines.every((line) => line.endsWith("…")));
});
