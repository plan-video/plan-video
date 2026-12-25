/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { findMatches, searchable } from "./match";

const ENTRIES = [
  { id: "opacity", ...searchable("Opacity", "transparent see through", "Appearance") },
  { id: "volume", ...searchable("Volume", "louder quieter sound", "Audio") },
  { id: "captions", ...searchable("Auto-caption the whole video", "subtitles", "Text & captions") },
  { id: "caption-styles", ...searchable("Caption styles", "", "Text & captions") },
  { id: "split", ...searchable("Split at playhead", "cut", "Edit") },
  { id: "circle", ...searchable("Circle", "cut out", "Shapes") },
  { id: "zoom-in", ...searchable("Zoom in", "", "Camera") },
  { id: "zoom-out", ...searchable("Zoom out", "", "Camera") },
  { id: "zoom", ...searchable("Zoom", "", "View") },
  { id: "remove", ...searchable("Entfernen Größe", "Remove", "") },
  { id: "japanese", ...searchable("字幕スタイル", "", "") },
];
const find = (query: string) => findMatches(ENTRIES, query).map((entry) => entry.id);

describe("editor search", () => {
  it("finds a setting by its name, a part of it, or another word for it", () => {
    expect(find("opacity")).toEqual(["opacity"]);
    expect(find("opac")).toEqual(["opacity"]);
    expect(find("LOUDER")).toEqual(["volume"]);
    expect(find("appearance")).toEqual(["opacity"]);
  });

  it("needs every word, and puts a name before other words for it", () => {
    expect(find("caption style")[0]).toBe("caption-styles");
    expect(find("volume captions")).toEqual([]);
    expect(find("zoom")[0]).toBe("zoom");
    expect(find("cut")).toEqual(["split", "circle"]);
  });

  it("reads a question without losing words that tell two results apart", () => {
    expect(find("how do i make it louder")).toEqual(["volume"]);
    expect(find("zoom in")[0]).toBe("zoom-in");
    expect(find("zoom out")[0]).toBe("zoom-out");
    expect(find("in")).toContain("zoom-in");
  });

  it("forgives a typo only when nothing matches as typed", () => {
    expect(find("opactiy")).toEqual(["opacity"]);
    expect(find("volme")).toEqual(["volume"]);
    expect(find("xyz")).toEqual([]);
  });

  it("ignores accents, and finds words in languages written without spaces", () => {
    expect(find("große")).toEqual(["remove"]);
    expect(find("字幕")).toEqual(["japanese"]);
    expect(find("スタイル")).toEqual(["japanese"]);
  });

  it("returns nothing for an empty search", () => {
    expect(find("  ")).toEqual([]);
    expect(find("&")).toEqual([]);
  });
});
