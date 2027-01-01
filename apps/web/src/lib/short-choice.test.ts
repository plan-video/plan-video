/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { beforeEach, expect, test, vi } from "vitest";

import { EVERY_PART } from "@/lib/clip-short";
import { chosenParts, lastParts, lastStyles, ownStyle, rememberOwnStyle, rememberParts, rememberStyles } from "@/lib/short-choice";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
});

test("starts with everything, then with the last choice, which says nothing of parts it wasn't about", () => {
  expect(lastParts()).toEqual(EVERY_PART);
  rememberParts({ ...EVERY_PART, kills: false, cuts: false }, ["kills", "cuts"]);
  rememberParts({ ...EVERY_PART, cuts: true }, ["cuts", "captions"]);
  expect(lastParts()).toEqual({ ...EVERY_PART, kills: false });
});

test("goes with what was asked about, and never with what can't be done", () => {
  const shown = { ...EVERY_PART, title: false, kills: false };
  expect(chosenParts(shown, ["kills", "captions"], ["captions"])).toEqual({ ...EVERY_PART, kills: false, captions: false });
});

test("keeps what was picked, and nothing it can't read", () => {
  rememberStyles({ captions: "editor:hook/pop", words: 2, killSound: "" });
  expect(lastStyles()).toEqual({ captions: "editor:hook/pop", words: 2, killSound: "" });
  rememberStyles({});
  expect(lastStyles()).toEqual({});
  localStorage.setItem("plan.video.auto-edit.styles", '{"captions":3,"title":null,"words":"2"}');
  expect(lastStyles()).toEqual({});
});

test("a style someone made is kept as they made it", () => {
  expect(ownStyle()).toBeNull();
  const own = { picks: { title: "yellow", words: 1 }, parts: { ...EVERY_PART, zoom: false } };
  rememberOwnStyle(own);
  rememberStyles({ title: "comic" });
  expect(ownStyle()).toEqual(own);
  localStorage.setItem("plan.video.auto-edit.own", '{"picks":{"title":4},"off":"zoom"}');
  expect(ownStyle()).toEqual({ picks: {}, parts: EVERY_PART });
});
