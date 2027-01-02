/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, test } from "vitest";

import { clipLength, keptPieces } from "@/lib/clip-cuts";
import { EVERY_PART, makeShort, planShort, shortTitle, titleStyle, talkerImages, tightened, undoShort, type ShortLooks, type ShortPace, type ShortPart, type ShortRead } from "@/lib/clip-short";
import { addedClip, clipKills, clipPictures, type ClipEdit, type ClipKill } from "@/lib/clip-studio";
import { DEFAULT_KILLFEED } from "@/lib/killfeed";

import type { StreamVideo } from "@/lib/stream-clips";
import type { OwnStyle } from "@/lib/text-styles";

/** 40 seconds at 100, saying a word a second at each of `said`. */
function clip(...said: number[]): ClipEdit {
  const made = addedClip(100, 40, { id: "1", seconds: 1000 } as StreamVideo, "Clip");
  return { ...made, heard: true, words: said.map((start) => ({ text: "word", start, end: start + 0.5 })) as ClipEdit["words"] };
}
const kill = (at: number): ClipKill => ({ ...DEFAULT_KILLFEED, at });
const read = (change: Partial<ShortRead> = {}): ShortRead => ({ kills: [], talks: [], camera: false, ...change });
const everySecond = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const picture = { blob: new Blob(["a"]), width: 200, height: 100, size: 100 };
const pictures = new Map([["Sova", picture], ["Sage", picture], ["Neon", picture]]);

describe("tightened", () => {
  test("cuts a round's long quiet, and keeps every word and kill with room around it", () => {
    const made = clip(...everySecond(102, 108), ...everySecond(125, 132));
    const kills = [kill(114), kill(131)];
    const next = { ...made, ...tightened(made, read({ kills })) };
    const pieces = keptPieces(next);
    expect(clipLength(next)).toBeLessThan(30);
    for (const word of made.words) expect(pieces.some(([from, to]) => from <= word.start && to >= word.end)).toBe(true);
    for (const { at } of kills) expect(pieces.some(([from, to]) => from <= at - 1.5 && to >= at + 1.5)).toBe(true);
    expect(next.end).toBeGreaterThanOrEqual(133.5);
  });

  test("a teammate talking isn't quiet, even where no words were caught", () => {
    const made = clip(...everySecond(101, 106), ...everySecond(118, 139));
    const kills = [kill(120)];
    expect(tightened(made, read({ kills })).cuts).toHaveLength(1);
    expect(tightened(made, read({ kills, talks: [{ agent: "Sova", start: 107, end: 116 }] })).cuts).toBeUndefined();
  });

  test("a streamer talking to the camera loses shorter pauses", () => {
    const made = clip(...everySecond(101, 110), ...everySecond(113, 139));
    expect(tightened(made, read({ camera: true })).cuts).toHaveLength(1);
  });

  test("a gentle cut leaves a pause that a strong one takes out", () => {
    const made = clip(...everySecond(101, 110), ...everySecond(113, 139));
    const cuts = (pace?: ShortPace) => tightened(made, read({ kills: [kill(120)] }), pace).cuts;
    expect([cuts("light"), cuts(), cuts("tight")?.length]).toEqual([undefined, undefined, 1]);
    const longer = clip(...everySecond(101, 108), ...everySecond(115, 139));
    expect(tightened(longer, read({ kills: [kill(120)] })).cuts).toHaveLength(1);
    expect(tightened(longer, read({ kills: [kill(120)] }), "light").cuts).toBeUndefined();
  });

  test("another game, and a clip nobody listened to, stay whole", () => {
    const made = clip(105, 130);
    expect(tightened(made, read())).toEqual({ start: 100, end: 140 });
    expect(tightened({ ...made, heard: false }, read({ kills: [kill(110)] }))).toEqual({ start: 100, end: 140 });
  });

  test("cuts made by hand stay, and a clip isn't cut down to nothing", () => {
    const made = { ...clip(...everySecond(101, 110), ...everySecond(125, 139)), cuts: [[103, 104]] as [number, number][] };
    expect(tightened(made, read({ kills: [kill(126)] })).cuts?.[0]).toEqual([103, 104]);
    expect(tightened(clip(110), read({ camera: true }))).toEqual({ start: 100, end: 140 });
  });
});

describe("talkerImages", () => {
  const says = (...words: [number, string?][]) => ({ ...clip(), words: words.map(([start, speaker]) => ({ text: "word", start, end: start + 0.5, speaker })) as ClipEdit["words"] });
  const shown = (made: ClipEdit, ...talks: [string, number, number][]) => talkerImages(made, talks.map(([agent, start, end]) => ({ agent, start, end })), pictures).map((image) => [image.row, image.at, image.seconds]);

  test("names a teammate for as long as the captions show their words", () => {
    expect(shown(says([105], [106], [107], [115]), ["Sova", 104, 108], ["Sage", 110, 112])).toEqual([["Sova", 105, 2.8]]);
  });

  test("one at a time, handing over at the next one's first word", () => {
    expect(shown(says([105], [105.5], [106], [106.5]), ["Sova", 105, 106], ["Sage", 106, 107])).toEqual([["Sova", 105, 1], ["Sage", 106, 1.3]]);
  });

  test("you talking over a teammate aren't named as them", () => {
    const made = says([102, "you"], [103, "you"], [104, "them"], [105, "you"], [106, "them"], [110, "you"]);
    expect(shown(made, ["Sova", 103.8, 106.6])).toEqual([["Sova", 104, 0.8], ["Sova", 106, 0.8]]);
  });

  test("a word heard as going on for ages doesn't keep the tag up once they've stopped talking", () => {
    const made = { ...clip(), words: [{ text: "can", start: 102, end: 118 }] as ClipEdit["words"] };
    expect(shown(made, ["Sova", 109, 111])).toEqual([["Sova", 108.85, 2.6]]);
  });

  test("a voice switched off in the captions isn't named", () => {
    const made = says([104, "them"], [105, "them"]);
    made.captions.off = ["them"];
    expect(shown(made, ["Sova", 103, 107])).toEqual([]);
  });
});

test("a short goes back to the clip it was, and made again starts from there", () => {
  const made = clip(...everySecond(102, 108), ...everySecond(125, 132));
  made.captions.on = false;
  const before = structuredClone(made);
  const seen = read({ kills: [kill(127), kill(129)], talks: [{ agent: "Sova", start: 126, end: 128 }] });
  makeShort(made, seen, pictures);
  expect(clipPictures(made)).toHaveLength(1);
  expect(made).toMatchObject({ killfeed: { on: true }, captions: { on: true, shake: true }, hook: { on: true, text: "2 kills\nwith the Vandal", motion: "snap" } });
  const once = { start: made.start, end: made.end, cuts: made.cuts };
  makeShort(made, seen, pictures);
  expect(made).toMatchObject(once);
  expect(made.images).toHaveLength(1);
  expect(made.visuals).toHaveLength(1);
  expect(made.effects).toHaveLength(1);
  undoShort(made);
  expect(made).toEqual({ ...before, edited: true, images: [] });
});

test("captions set not to shake keep still, and go back to it", () => {
  const made = clip(...everySecond(102, 108));
  made.captions.shake = false;
  makeShort(made, read({}), pictures);
  expect(made.captions.shake).toBe(false);
  undoShort(made);
  expect(made.captions.shake).toBe(false);
});

describe("with parts left out", () => {
  const without = (...off: ShortPart[]) => {
    const made = clip(...everySecond(102, 108), ...everySecond(125, 132));
    const before = structuredClone(made);
    makeShort(made, read({ kills: [kill(127), kill(129)], talks: [{ agent: "Sova", start: 126, end: 128 }] }), pictures, undefined, { ...EVERY_PART, ...Object.fromEntries(off.map((part) => [part, false])) });
    const has = { cuts: !!made.cuts || made.start !== before.start, captions: made.captions.on, shake: !!made.captions.shake, title: made.hook.on, opening: !!made.visuals, kills: !!made.killfeed?.on, zoom: !!made.killfeed?.glow, teammates: !!made.images?.length };
    undoShort(made);
    expect(made).toMatchObject({ start: before.start, end: before.end, captions: before.captions, hook: before.hook });
    return Object.entries(has).flatMap(([part, on]) => (on ? [] : [part]));
  };

  test("each goes alone, with what can't be there without it", () => {
    expect(without()).toEqual([]);
    for (const part of ["cuts", "shake", "title", "opening", "zoom", "teammates"] as const) expect(without(part)).toEqual([part]);
    expect(without("captions")).toEqual(["captions", "shake", "teammates"]);
    expect(without("kills")).toEqual(["kills", "zoom"]);
  });
});

describe("planShort", () => {
  const words = (...at: number[]) => clip(...at).words;

  test("cuts the video's ends and its long quiet, and times what goes on it for after the cuts", () => {
    const { made, cuts } = planShort(60, words(...everySecond(10, 20), ...everySecond(35, 45)), read({ kills: [kill(37)], talks: [{ agent: "Sova", start: 36, end: 39 }] }), pictures);
    expect(cuts).toHaveLength(3);
    expect(cuts[0]![0]).toBe(0);
    expect(cuts[2]![1]).toBe(60);
    const removed = cuts.slice(0, 2).reduce((sum, [from, to]) => sum + to - from, 0);
    expect(clipKills(made)[0]!.start).toBeCloseTo(37 - removed, 1);
    expect(clipPictures(made)[0]!.start).toBeCloseTo(36 - removed, 1);
  });

  test("leaves a video alone where nothing was heard", () => {
    expect(planShort(60, [], read({ kills: [kill(37)] }), pictures).cuts).toEqual([]);
  });
});

describe("shortTitle", () => {
  const five = ["Jett", "Sage", "Sova", "Omen", "Raze"];
  const kills = (at: number[], change: (i: number) => Partial<ClipKill> = () => ({})) => at.map((time, i): ClipKill => ({ ...kill(time), victim: { name: five[i % 5]!, agent: five[i % 5]! }, ...change(i) }));
  const said = (list: ClipKill[]) => shortTitle(list)?.text;
  const mixed = (i: number) => ({ weapon: i ? "weapons/Vandal.png" : "weapons/Sheriff.png" });

  test("calls it an ace only for five different players in one round", () => {
    expect(said(kills([1, 10, 20, 40, 60]))).toBe("Ace\nwith the Vandal");
    expect(said(kills([1, 3, 5, 7, 9]))).toBe("Ace\nin 8 seconds");
    expect(said(kills([1, 10, 20, 40, 90]))).toBe("5 kills\nwith the Vandal");
    expect(said(kills([1, 10, 20, 40, 60], () => ({ victim: { name: "Jett", agent: "Jett" } })))).toBe("5 kills\nwith the Vandal");
  });

  test("says no more than the kills show", () => {
    expect(said(kills([1, 20, 30], mixed))).toBe("3 kills\nin one round");
    expect(said(kills([1, 20, 90], mixed))).toBe("3 kills");
    expect(said(kills([1, 20, 30], () => ({ weapon: "abilities/Turret.png" })))).toBe("3 kills\nin one round");
    expect(said(kills([1, 2], mixed))).toBeUndefined();
    expect(said(kills([1]))).toBeUndefined();
    expect(said(kills([1, 2, 3], (i) => ({ enemyKill: i > 0 })))).toBeUndefined();
  });
});

describe("the opening", () => {
  const style = { on: true, seconds: 2, size: 70, y: null, look: "comic", motion: "pop" } as const;
  const opened = (at: number[], change: Partial<ClipEdit> = {}, look?: Parameters<typeof makeShort>[3]) => {
    const made = { ...clip(), ...change };
    makeShort(made, read({ kills: at.map(kill) }), pictures, look);
    return made;
  };

  test("a title that's wanted is written whatever new clips start with, in the look picked for it", () => {
    const own = { font: "Anton", weight: 400 } as unknown as OwnStyle;
    const off = { on: false, seconds: 2, size: 70, y: null, look: "comic", motion: "pop", own, font: "Lobster" } as const;
    expect(titleStyle(off)).toEqual({ ...off, on: true });
    expect(titleStyle(off, { look: "yellow" })).toEqual({ on: true, seconds: 2, size: 70, y: null, look: "yellow", motion: "pop" });
    expect(titleStyle(undefined, { own })).toMatchObject({ on: true, motion: "snap", own });
    // A motion or size alone leaves the person's own style on.
    expect(titleStyle(off, { motion: "fade", size: 90 })).toEqual({ ...off, on: true, motion: "fade", size: 90 });
  });

  test("a typed title goes in as it is, its last line in the colour", () => {
    const typed = (text: string, color?: string, at = [110, 112, 114]) => {
      const made = clip();
      makeShort(made, read({ kills: at.map(kill) }), pictures, style, EVERY_PART, { title: { text, color } });
      return made.hook;
    };
    expect(typed(" watch this \n\nlast shot", "#FF0000")).toMatchObject({ on: true, text: "watch this\nlast shot", accent: { text: "last shot", color: "#FF0000" } });
    expect(typed("one line").accent).toBeUndefined();
    expect(typed("one line", "#FF0000").accent).toEqual({ text: "one line", color: "#FF0000" });
    // No kills to write one from.
    expect(typed("mine", undefined, [])).toMatchObject({ on: true, text: "mine" });
    expect(typed("  ").text).toContain("3 kills");
  });

  test("the streamers' look has two colours, any other only the highlight", () => {
    const colored = (look: Parameters<typeof makeShort>[3], text?: string) => {
      const made = clip();
      makeShort(made, read({ kills: [110, 112].map(kill) }), pictures, look, EVERY_PART, { title: { text } });
      return [made.hook.lead?.text, made.hook.accent?.text];
    };
    expect(colored(undefined)).toEqual(["2 kills", "Vandal"]);
    expect(colored(style)).toEqual([undefined, "2 kills"]);
    expect(colored(undefined, "POV: they need\na new player")).toEqual(["POV:", "a new player"]);
    expect(colored(undefined, "it is 3:45\nand we play")).toEqual([undefined, "and we play"]);
  });

  test("the kills are done as picked", () => {
    const feed = (kills: ShortLooks["kills"], parts = EVERY_PART) => {
      const made = clip();
      makeShort(made, read({ kills: [kill(110)] }), pictures, style, parts, { kills });
      return made.killfeed;
    };
    expect(feed({ hit: "flash", size: 1.2, names: "agents", motion: "fade" })).toMatchObject({ on: true, flash: true, glow: false, size: 1.2, names: "agents", animation: "fade" });
    expect(feed({ hit: "glow" })).toMatchObject({ flash: false, glow: true, zoom: false });
    expect(feed({ hit: "zoom" }, { ...EVERY_PART, zoom: false })).toMatchObject({ flash: false, glow: false });
  });

  test("keeps a title the clip has, and wears the person's own style when it writes one", () => {
    const own = { ...clip().hook, on: true, text: "Mine" };
    const made = opened([110, 112], { hook: own });
    expect(made.hook).toEqual(own);
    expect(made.visuals).toHaveLength(1);
    expect(opened([110, 112], {}, style).hook).toMatchObject({ look: "comic", motion: "pop", size: 70 });
    expect(opened([110, 112], {}, { ...style, on: false }).hook.on).toBe(false);
  });

  test("leaves a kill at the very start alone, and an effect that's there", () => {
    expect(opened([100.8, 112]).hook.on).toBe(false);
    expect(opened([100.2, 112]).visuals).toBeUndefined();
    const shake = { id: "a", kind: "shake", at: 100.1, seconds: 1, strength: "medium" } as const;
    const made = opened([110, 112], { visuals: [shake] });
    expect(made.visuals).toEqual([shake]);
    undoShort(made);
    expect(made.visuals).toEqual([shake]);
  });
});
