import assert from "node:assert/strict";
import { test } from "node:test";

import { auc, coverage, covers, viewerMoments } from "./bench-score.mjs";

test("viewers' clips of one moment join, and a run of neighbouring clips doesn't chain into one", () => {
  const moments = viewerMoments([
    { start: 100, duration: 30, views: 50, title: "ace" },
    { start: 110, duration: 30, views: 500, title: "ACE!!" },
    // Overlaps the 110–140 clip by 10 s of 30: a moment of its own.
    { start: 130, duration: 30, views: 20, title: "after" },
    { start: 900, duration: 20, views: 80, title: "fail" },
  ]);
  assert.deepEqual(
    moments.map(({ start, end, views, clips, title }) => [start, end, views, clips, title]),
    [
      [110, 140, 550, 2, "ACE!!"],
      [900, 920, 80, 1, "fail"],
      [130, 160, 20, 1, "after"],
    ],
  );
});

test("a window finds a moment by the middle of the clip", () => {
  const moment = { start: 100, end: 130 };
  assert.equal(covers({ start: 60, end: 116 }, moment), true);
  assert.equal(covers({ start: 116, end: 176 }, moment), false);
});

test("overlapping windows count the broadcast they cover once", () => {
  assert.equal(coverage([{ start: 0, end: 60 }, { start: 30, end: 90 }, { start: 200, end: 260 }], 1000), 0.15);
});

test("auc counts ties as half", () => {
  assert.equal(auc([80, 60], [60, 40]), 0.875);
  assert.equal(auc([80], []), null);
});
