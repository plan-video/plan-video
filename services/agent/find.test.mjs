import { test } from "node:test";
import assert from "node:assert/strict";

import { foundFor, locatePrompt, readClock, readLocate, stretchesFor } from "./find.mjs";
import { readRequest } from "./moments.mjs";

test("stretches are read from clock times, kept inside the stream and to a sane length", () => {
  const seconds = 3 * 3600;
  const stretches = stretchesFor(
    {
      stretches: [
        { start: "1:02:00", end: "1:03:00" },
        // Short ones grow around their middle, long ones shrink.
        { start: "10:00", end: "10:10" },
        { start: "2:00:00", end: "2:30:00" },
        { start: "nonsense", end: "1:00" },
        { start: "3:05", end: "3:00" },
      ],
    },
    { seconds },
  );
  assert.deepEqual(stretches, [
    { start: 3720, end: 3780 },
    { start: 575, end: 635 },
    { start: 8025, end: 8175 },
  ]);
  // At the edges, a stretch slides back inside.
  assert.deepEqual(stretchesFor({ stretches: [{ start: "0:00", end: "0:20" }, { start: "2:59:50", end: "3:10:00" }] }, { seconds }), [
    { start: 0, end: 60 },
    { start: seconds - 60, end: seconds },
  ]);
});

test("overlapping stretches join, and there are at most four", () => {
  const joined = stretchesFor({ stretches: [{ start: "5:00", end: "6:00" }, { start: "5:30", end: "6:30" }] }, { seconds: 3600 });
  assert.deepEqual(joined, [{ start: 300, end: 390 }]);
  const many = stretchesFor({ stretches: Array.from({ length: 8 }, (_, i) => ({ start: `${i * 5}:00`, end: `${i * 5 + 1}:00` })) }, { seconds: 3600 });
  assert.equal(many.length, 4);
});

test("readClock reads h:mm:ss and m:ss", () => {
  assert.equal(readClock("1:02:03"), 3723);
  assert.equal(readClock("2:03"), 123);
  assert.equal(readClock("12"), null);
});

test("the description goes in as material and an empty one is refused", () => {
  const request = readLocate({ query: "  when the  boss\nkilled me ", seconds: 600, lines: ["[0:00] chat 3", 7], stream: { title: "Elden Ring" } });
  assert.equal(request.query, "when the boss killed me");
  assert.deepEqual(request.lines, ["[0:00] chat 3"]);
  assert.match(locatePrompt(request), /<description>when the boss killed me<\/description>/);
  assert.throws(() => readLocate({ query: " ", seconds: 600 }), /Describe the moment/);
  assert.throws(() => readLocate({ query: "x", seconds: -1 }), /can't be read/);
});

test("found clips keep the model's order of match, not their Virality", () => {
  const words = Array.from({ length: 50 }, (_, i) => ({ text: "w", start: i, end: i + 0.5 }));
  const request = readRequest({ windows: [{ length: 60, words }, { length: 60, words }], count: 3 });
  const pick = (window, start, end, rating) => ({ window, start, end, hook: rating, payoff: rating, standalone: rating, buzz: rating, title: "t", caption: "", reason: "r" });
  const { moments } = foundFor({ moments: [pick(1, 10, 30, 3), pick(0, 5, 25, 9), pick(1, 12, 28, 10), pick(0, 40, 50, 5)] }, request);
  // The overlapping third pick is dropped; the best match stays first even though it rates lowest.
  assert.deepEqual(moments.map((moment) => [moment.window, moment.score]), [[1, 30], [0, 90], [0, 50]]);
});
