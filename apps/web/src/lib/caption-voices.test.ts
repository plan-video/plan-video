/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

import { editWordText, removeWords, replaceWords } from "@/lib/caption-edit";

vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {}, ownerOf: (id: string) => id }));
vi.mock("@/lib/supabase", () => ({ supabase: null }));

const { fixedWord } = await import("@/lib/caption-words");
const { placeClipWords, segmentWords } = await import("@/lib/transcribe");
const { bringVoiceBack, listVoices, peopleByName, quietVoices, setVoicesAside, voiceLevels } = await import("@/lib/caption-voices");

import type { Transcript, TranscriptWord } from "@plan.video/assets";

const word = (text: string, start: number, speaker?: string, unsure?: boolean): TranscriptWord => ({
  text,
  start,
  end: start + 0.2,
  ...(speaker ? { speaker } : {}),
  ...(unsure ? { unsure } : {}),
});

describe("voices in a transcript", () => {
  const words = [word("Spike", 0, "0:a"), word("down", 0.25, "0:a"), word("nice", 0.5, "0:b"), word("one", 0.75, "0:a")];

  it("starts a new line where another voice speaks, even without a pause", () => {
    expect(segmentWords(words).map((segment) => segment.text)).toEqual(["Spike down", "nice", "one"]);
  });

  it("lists each voice once, in the order it's first heard, with all of its words", () => {
    expect(listVoices(segmentWords(words))).toEqual([
      { speaker: "0:a", positions: [0, 1, 3], words: 3, opening: "Spike down one", off: false },
      { speaker: "0:b", positions: [2], words: 1, opening: "nice", off: false },
    ]);
  });

  it("removing a voice leaves every other voice's words as they were", () => {
    const transcript = segmentWords(words);
    const [game] = listVoices(transcript);
    expect(removeWords(transcript, new Set(game!.positions))).toEqual([{ text: "nice", words: [words[2]] }]);
  });

  it("a word typed over another keeps its voice", () => {
    const transcript: Transcript = [{ text: "hash side", words: [word("hash", 0, "0:a", true), word("side", 0.25, "0:a")] }];
    const next = replaceWords(transcript, 0, 1, "Hookah");
    expect(next[0]!.words[0]).toMatchObject({ text: "Hookah", speaker: "0:a" });
    expect(next[0]!.words[0]!.unsure).toBeUndefined();
  });
});

describe("words to check", () => {
  const transcript: Transcript = [{ text: "hash side", words: [word("hash", 0, undefined, true), word("side", 0.25)] }];

  it("a fixed word is no longer one to check", () => {
    expect(editWordText(transcript, 0, 0, "Hookah")[0]!.words[0]!.unsure).toBeUndefined();
  });

  it("stays one to check while it says the same", () => {
    expect(editWordText(transcript, 0, 0, "hash")[0]!.words[0]!.unsure).toBe(true);
  });
});

describe("learning a fixed word", () => {
  it("learns the word that was typed, without the punctuation around it", () => {
    expect(fixedWord("hash", "Hookah,")).toBe("Hookah");
    expect(fixedWord("in those", "in the spice")).toBe("in the spice");
  });

  it("ignores a change of case or punctuation, and words too short to matter", () => {
    expect(fixedWord("smoking", "Smoking.")).toBeNull();
    expect(fixedWord("those", "it")).toBeNull();
    expect(fixedWord("those", "")).toBeNull();
  });
});

describe("placing a clip's words on the scene", () => {
  const clip = { origin: 10, rate: 1, trimStart: 1, trimEnd: 3 };
  const heard = (...words: TranscriptWord[]): Transcript => [{ text: "", words }];

  it("keeps a short word the recognizer timed in a blink, as it does \"I\" and \"to\"", () => {
    const placed = placeClipWords(heard(word("I'm", 1.5), { text: "to", start: 1.8, end: 1.8 }, { text: "a", start: 2, end: 2.04 }), clip, 0);
    expect(placed.map((w) => w.text)).toEqual(["I'm", "to", "a"]);
  });

  it("drops a sliver of a word the trim cuts, and words outside it", () => {
    const placed = placeClipWords(heard({ text: "cut", start: 0.5, end: 1.02 }, word("kept", 1.5), word("after", 3)), clip, 0);
    expect(placed.map((w) => w.text)).toEqual(["kept"]);
  });
});

describe("switching voices off and on", () => {
  // The mic at -20 dB, a duo partner at -22, the game's voice at -35, a teammate at -26.
  const levels = new Map([
    ["0:me", { level: -20, words: 40 }],
    ["0:duo", { level: -22, words: 30 }],
    ["0:game", { level: -35, words: 20 }],
    ["0:mate", { level: -26, words: 10 }],
  ]);

  it("leaves out voices well under the mic, and keeps one about as loud", () => {
    expect(quietVoices(levels)).toEqual(new Set(["0:game", "0:mate"]));
  });

  it("isn't set by a loud voice that hardly speaks", () => {
    expect(quietVoices(new Map([...levels, ["0:blast", { level: -6, words: 2 }]]))).toEqual(new Set(["0:game", "0:mate"]));
  });

  it("leaves everyone in when there's one voice, or none", () => {
    expect(quietVoices(new Map([["0:me", { level: -20, words: 40 }]]))).toEqual(new Set());
    expect(quietVoices(new Map())).toEqual(new Set());
  });

  it("measures a voice by its words' loudest moments", () => {
    const envelope = { step: 0.1, levels: Float32Array.from([-60, -20, -60, -40, -35, -60]) };
    const heard = segmentWords([word("loud", 0.1, "a"), word("soft", 0.3, "b"), { text: "x", start: 0.5, end: 0.5, speaker: "b" }]);
    expect(voiceLevels(heard, envelope)).toEqual(new Map([["a", { level: -20, words: 1 }], ["b", { level: -35, words: 2 }]]));
  });

  const words = [word("go", 0, "0:me"), word("spike", 0.25, "0:game"), word("down", 0.5, "0:game"), word("now", 1.5, "0:me")];

  it("an off voice keeps its words aside, out of the captions, and still lists them", () => {
    const { transcript, aside } = setVoicesAside(segmentWords(words), [], new Set(["0:game"]));
    expect(transcript.flatMap((segment) => segment.words.map((w) => w.text))).toEqual(["go", "now"]);
    expect(aside.map((w) => w.text)).toEqual(["spike", "down"]);
    expect(listVoices(transcript, aside)).toEqual([
      { speaker: "0:me", positions: [0, 1], words: 2, opening: "go now", off: false },
      { speaker: "0:game", positions: [], words: 2, opening: "spike down", off: true },
    ]);
  });

  it("switched back on, its words return in time order, and undoing that can't lose them", () => {
    const off = setVoicesAside(segmentWords(words), [], new Set(["0:game"]));
    const on = bringVoiceBack(off.transcript, off.aside, "0:game");
    expect(on.flatMap((segment) => segment.words.map((w) => w.text))).toEqual(["go", "spike", "down", "now"]);
    // Undo puts the captions back as they were; the aside still has the words.
    expect(listVoices(off.transcript, off.aside).find((voice) => voice.speaker === "0:game")?.off).toBe(true);
    // Back on twice adds nothing twice.
    expect(bringVoiceBack(on, off.aside, "0:game")).toBe(on);
  });

  it("switching off again keeps the words as edited, not as first heard", () => {
    const off = setVoicesAside(segmentWords(words), [], new Set(["0:game"]));
    const fixed = editWordText(bringVoiceBack(off.transcript, off.aside, "0:game"), 1, 0, "Spike");
    const again = setVoicesAside(fixed, off.aside, new Set(["0:game"]));
    expect(again.aside.map((w) => w.text)).toEqual(["Spike", "down"]);
  });

  it("counts voices given the same name as one person", () => {
    const [me, game] = listVoices(segmentWords(words));
    const again = { ...me!, speaker: "1:me" };
    expect(peopleByName([{ voice: me!, name: "Jake" }, { voice: game!, name: "Voice 2" }, { voice: again, name: "jake" }])).toEqual([
      { name: "Jake", voices: [me, again] },
      { name: "Voice 2", voices: [game] },
    ]);
  });
});
