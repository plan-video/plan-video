import { test } from "node:test";
import assert from "node:assert/strict";

import { wav } from "./audio.mjs";
import { quietSpeakers } from "./voices.mjs";

const RATE = 16000;

/** A tone at `db` below full scale over each [start, end) second, silence elsewhere. */
function speech(seconds, parts) {
  const samples = new Int16Array(seconds * RATE);
  for (const [start, end, db] of parts) {
    const amplitude = 32767 * Math.SQRT2 * 10 ** (db / 20);
    for (let i = start * RATE; i < end * RATE; i++) samples[i] = Math.round(amplitude * Math.sin((i / RATE) * 2 * Math.PI * 220));
  }
  return wav(samples, RATE);
}

test("voices well under the loudest talkative one are quiet: the game and teammates, not the streamer", () => {
  const audio = speech(10, [[0, 2, -12], [3, 4, -18], [5, 6, -14], [7, 7.5, -3]]);
  const words = [
    { text: "no", start: 0, end: 1, speaker: "streamer" },
    { text: "way", start: 1, end: 2, speaker: "streamer" },
    { text: "Spike", start: 3, end: 3.5, speaker: "game" },
    { text: "down", start: 3.5, end: 4, speaker: "game" },
    { text: "push", start: 5, end: 6, speaker: "duo" },
    // Louder, but one word against the streamer's many: it can't set the level.
    { text: "AH", start: 7, end: 7.5, speaker: "shout" },
    ...Array.from({ length: 6 }, (_, i) => ({ text: "go", start: i * 0.3, end: i * 0.3 + 0.2, speaker: "streamer" })),
  ];
  assert.deepEqual(quietSpeakers(words, audio), ["game"]);
});

test("one voice, words without a speaker or no audio leave nobody quiet", () => {
  const audio = speech(4, [[0, 1, -10], [2, 3, -30]]);
  assert.deepEqual(quietSpeakers([{ text: "hi", start: 0, end: 1, speaker: "a" }, { text: "yo", start: 2, end: 3, speaker: "a" }], audio), []);
  assert.deepEqual(quietSpeakers([{ text: "hi", start: 2, end: 3 }], audio), []);
  assert.deepEqual(quietSpeakers([{ text: "hi", start: 0, end: 1, speaker: "a" }, { text: "yo", start: 2, end: 3, speaker: "b" }], Buffer.alloc(0)), []);
});
