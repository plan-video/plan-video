import { describe, expect, it } from "vitest";

import { fillWords, inTwo, popularIn, seedOf, shortTitle } from "./vod-thumb-bold";

const facts = (title: string, channel = "novaaims", game = "VALORANT") => ({ title, game, channel, date: "", part: "" });

describe("shortTitle", () => {
  it("takes a stream title's own phrase, and leaves out names, commands and adverts", () => {
    expect(shortTitle(facts("🏆 TH @novaaims | CHRISTMAS STREAM | duo with @pixel213 🏆 SUB = NO ADS"))).toBe("CHRISTMAS STREAM");
    expect(shortTitle(facts("💟IM SO DONE 💟 FRIES DA GRIND 💟 DAY 14", "mapleplays"))).toBe("IM SO DONE");
    expect(shortTitle(facts("NVA | MC vs counterfeit - VCT Swiss Stage | shopnva.com | !bracket !inzone", "NVA"))).toBe("MC vs counterfeit");
    expect(shortTitle(facts("[M 480 START] D2 -> CHALLENGER IN 16 DAYS [DAY 6]", "Rook"))).toBe("CHALLENGER IN 16 DAYS");
    expect(shortTitle(facts("WE FINALLY WON! !discord"))).toBe("WE FINALLY WON!");
  });

  it("falls back to the game, then to the title itself", () => {
    expect(shortTitle(facts("we are going to play until the sun comes up again tomorrow"))).toBe("VALORANT");
    expect(shortTitle(facts("novaaims"))).toBe("VALORANT");
    expect(shortTitle(facts("Stream", "novaaims", ""))).toBe("Stream");
  });
});

describe("fillWords", () => {
  it("fills {short} beside the names every template knows", () => {
    expect(fillWords("{short} · {channel}", facts("GOOD MORNING | !merch"))).toBe("GOOD MORNING · novaaims");
  });
});

describe("inTwo", () => {
  it("breaks words into two lines of about the same length, and never leaves a lone short one on top", () => {
    expect([inTwo("CHRISTMAS STREAM"), inTwo("IM SO DONE"), inTwo("CHALLENGER IN 16 DAYS"), inTwo("LEAGUE OF LEGENDS"), inTwo("VALORANT")]).toEqual([
      ["CHRISTMAS", "STREAM"],
      ["IM SO", "DONE"],
      ["CHALLENGER", "IN 16 DAYS"],
      ["LEAGUE OF", "LEGENDS"],
      ["VALORANT"],
    ]);
  });
});

describe("popularIn", () => {
  const list = ["Astra", "Clove", "Jett", "Omen"].map((name) => ({ id: name.toLowerCase(), name }));

  it("takes a character named in the title before a popular one", () => {
    expect(popularIn("valorant", "ASTRA ONLY", list, 3)?.name).toBe("Astra");
  });

  it("gives a video the same popular character every time, and others to other videos", () => {
    const names = Array.from({ length: 30 }, (_, n) => popularIn("valorant", "", list, seedOf(`stream ${n}`))!.name);
    expect(names).toEqual(Array.from({ length: 30 }, (_, n) => popularIn("valorant", "", list, seedOf(`stream ${n}`))!.name));
    expect(new Set(names)).toEqual(new Set(["Clove", "Jett", "Omen"]));
  });
});
