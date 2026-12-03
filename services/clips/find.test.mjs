import { test } from "node:test";
import assert from "node:assert/strict";

import { joinSpans, unheard } from "./find.mjs";

test("only the parts of a stretch no span covers are left to hear", () => {
  const spans = joinSpans([[100, 160], [200, 260]]);
  assert.deepEqual(unheard({ start: 80, end: 300 }, spans), [{ start: 80, end: 100 }, { start: 160, end: 200 }, { start: 260, end: 300 }]);
  assert.deepEqual(unheard({ start: 110, end: 150 }, spans), []);
  // A sliver at an edge isn't worth a transcription.
  assert.deepEqual(unheard({ start: 99, end: 161 }, spans), []);
  assert.deepEqual(unheard({ start: 0, end: 50 }, []), [{ start: 0, end: 50 }]);
});
