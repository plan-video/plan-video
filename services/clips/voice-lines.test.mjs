import { test } from "node:test";
import assert from "node:assert/strict";

import { withoutVoiceLines } from "./voice-lines.mjs";

/** Words from "text|start" pairs, each 0.3 s long. */
const said = (...pairs) => pairs.map((pair) => {
  const [text, start] = pair.split("|");
  return { text, start: +start, end: +start + 0.3 };
});
const texts = (words) => words.map((word) => word.text).join(" ");

test("ultimate lines and spike calls said on their own are left out, however they're written", () => {
  const words = said("Get|1", "out|1.3", "of|1.6", "my|1.9", "way!|2.2", "Nowhere|4", "to|4.3", "run.|4.6", "Spike|6", "down,|6.3", "A.|6.6", "oh|9", "my|9.3", "god|9.6");
  assert.equal(texts(withoutVoiceLines(words)), "oh my god");
  assert.equal(texts(withoutVoiceLines(said("JOKE'S|1", "OVER|1.3", "YOU'RE|1.6", "DEAD|1.9", "no|3"))), "no");
  assert.equal(texts(withoutVoiceLines(said("Last|1", "player|1.3", "standing.|1.6", "One|3", "enemy|3.3", "remaining.|3.6", "Clutch!|6"))), "Clutch!");
});

test("the same words inside the streamer's sentence stay", () => {
  const words = said("he|1", "had|1.3", "nowhere|1.6", "to|1.9", "run|2.2", "lol|2.5");
  assert.deepEqual(withoutVoiceLines(words), words);
  const longer = said("Get|1", "out|1.3", "of|1.6", "my|1.9", "way|2.2", "man|2.5");
  assert.deepEqual(withoutVoiceLines(longer), longer);
});
