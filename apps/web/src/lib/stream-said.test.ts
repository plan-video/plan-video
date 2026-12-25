/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import type { HeardWord } from "@/lib/stream-clips";

import { findSaid, indexSaid } from "./stream-said";

const said = (text: string, from = 0): HeardWord[] => text.split(" ").map((word, i) => [word, from + i, from + i + 0.5]);
const shown = (words: HeardWord[], typed: string) => findSaid(indexSaid(words), typed).matches.map((match) => [match.start, match.text.slice(match.from, match.to)]);

describe("findSaid", () => {
  it("finds the letters typed inside longer words, and marks only those", () => {
    expect(shown(said("He can Contest nothing, this is a test."), "test")).toEqual([[2, "test"], [7, "test"]]);
  });

  it("finds words said in a row through capitals and punctuation, with an unfinished last word", () => {
    expect(shown(said("Yo — it's OVER, chat! Its over"), "its over ch")).toEqual([[2, "it's OVER, ch"]]);
    expect(shown(said("over it"), "it over")).toEqual([]);
  });

  it("shows only what was said around the match, not minutes away", () => {
    const words = [...said("long ago"), ...said("we test this", 100), ...said("much later", 300)];
    expect(findSaid(indexSaid(words), "test").matches[0]!.text).toBe("we test this");
  });

  it("counts every match, past those it shows", () => {
    const { matches, total } = findSaid(indexSaid(said(Array(30).fill("gg").join(" "))), "gg", 10);
    expect([matches.length, total]).toEqual([10, 30]);
  });

  it("asks for two letters, in any script", () => {
    expect(shown(said("a b"), "a")).toEqual([]);
    expect(shown(said("это Тест, да"), "тест")).toEqual([[1, "Тест"]]);
  });
});
