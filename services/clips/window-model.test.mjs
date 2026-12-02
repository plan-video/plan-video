import assert from "node:assert/strict";
import { test } from "node:test";

import { FEATURES, heatAlong, rankedWindows } from "./window-model.mjs";

test("windows are ranked by the hand score and the trees together, so either one alone can't bury a window", () => {
  const messages = [];
  for (let t = 100; t < 110; t += 0.25) messages.push({ t: t + 8, text: "LUL" });
  for (let t = 400; t < 460; t += 5) messages.push({ t: t + 8, text: "what is going on here" });
  const signals = { seconds: 600, messages, loud: [] };
  // One tree that likes windows late in the broadcast and nothing else.
  const late = FEATURES.indexOf("position");
  const model = { baseline: 0, trees: [[[late, 0.6, 1, 2, 0, 0, 1], [0, 0, 0, 0, -1, 1, 0], [0, 0, 0, 0, 1, 1, 0]]] };
  const ranked = rankedWindows(signals, model);
  const at = (start) => ranked.find((window) => window.start === start).score;
  assert.ok(at(60) > at(200), "the laughing at 100 s counts by the hand score alone");
  assert.ok(at(500) > at(200), "the trees alone lift a quiet window late in the broadcast");
  assert.ok(at(420) > at(60) && at(420) > at(500), "a window both like comes first");
});

test("a window's heat is the best ranked window over each five seconds of it", () => {
  const ranked = [{ start: 0, end: 60, score: 0.2 }, { start: 10, end: 70, score: 0.9 }, { start: 60, end: 120, score: 0.5 }];
  assert.deepEqual(heatAlong(ranked, { start: 0, end: 20 }), [0.2, 0.2, 0.9, 0.9]);
  assert.deepEqual(heatAlong(ranked, { start: 65, end: 80 }), [0.9, 0.5, 0.5]);
  assert.deepEqual(heatAlong(ranked, { start: 200, end: 210 }), [0, 0]);
});
