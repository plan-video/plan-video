/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { USUAL_PARTS } from "@/lib/clip-short";
import { HOOK_LOOKS, HOOK_MOTIONS, findCaptionStyle } from "@/lib/clip-studio";
import { SHORT_STYLES, inStyle, styleOf } from "@/lib/short-styles";
import { isSoundFxId } from "@/lib/sound-fx";

const byId = (id: string) => SHORT_STYLES.find((style) => style.id === id)!;
const usual = { picks: {}, parts: USUAL_PARTS };

test("every style is made of things there are", () => {
  for (const { id, picks } of SHORT_STYLES) {
    if (picks.captions) expect(findCaptionStyle(picks.captions), id).toBeDefined();
    if (picks.title) expect(HOOK_LOOKS.map(({ look }) => look), id).toContain(picks.title);
    if (picks.titleMotion) expect(HOOK_MOTIONS.map((motion) => motion.id), id).toContain(picks.titleMotion);
    if (picks.killSound) expect(isSoundFxId(picks.killSound), id).toBe(true);
  }
});

test("each is known again once it's on, and no longer once something in it is changed", () => {
  for (const style of SHORT_STYLES) expect(styleOf(inStyle(style, usual))?.id).toBe(style.id);
  const neon = inStyle(byId("neon"), usual);
  expect(styleOf({ ...neon, picks: { ...neon.picks, words: 2 } })).toBeUndefined();
  expect(styleOf({ ...neon, parts: { ...neon.parts, title: false } })).toBeUndefined();
  // A control put back to none is as it was.
  expect(styleOf({ ...neon, picks: { ...neon.picks, killSound: "" } })?.id).toBe("neon");
});

test("a style takes over the whole look, and leaves the cuts, the layout and whose names are shown", () => {
  const now = { picks: { pace: "tight", killNames: "agents", tag: "name", killSound: "boom", grade: "noir" }, parts: { ...USUAL_PARTS, teammates: true, cuts: false, captions: false } };
  const movie = inStyle(byId("movie"), now);
  expect(movie.picks).toEqual({ ...byId("movie").picks, pace: "tight", killNames: "agents", tag: "name" });
  expect(movie.parts).toMatchObject({ teammates: true, cuts: false, captions: true, shake: false, zoom: false });
  expect(styleOf(movie)?.id).toBe("movie");
});

test("what a video has of its own doesn't count against the style", () => {
  const now = { picks: {}, parts: { ...USUAL_PARTS, opening: false } };
  expect(styleOf(now)).toBeUndefined();
  expect(styleOf(now, ["opening"])?.id).toBe("classic");
});
