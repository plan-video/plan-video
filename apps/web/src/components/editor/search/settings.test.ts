/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const INSPECTOR = join(import.meta.dirname, "../../sidebar-right/inspector");

/** What Properties shows that isn't a setting to look for, or that the search finds another way. */
const ELSEWHERE = new Set([
  // Found as the action that opens them, or by the name of the thing itself.
  "Framing", "Adjustment layer",
  // The canvas, a picked word, a marker and a picture tied to words: only there once that is picked.
  "Background", "Marker", "Goes with", "Picture", "Preview", "Shows for",
  // Only on a picture sequence.
  "Frame Rate",
  // In an effect, an easing or a fill, which are themselves found.
  "Amount", "Angle", "Solid", "Ease", "Bezier", "Spring", "Bounce", "Steps",
  // Export's, which it lists by their own names.
  "Format", "Video", "Codec", "Bitrate", "Frame rate", "Resolution", "Sample rate", "Quality",
]);

it("finds every section and row Properties has", () => {
  // Read, not imported: the list brings in the whole editor.
  const settings = readFileSync(join(import.meta.dirname, "settings.ts"), "utf8");
  const found = new Set([...settings.matchAll(/msg\("([^"]+)"\)/g)].map((match) => match[1]!));
  const sources = readdirSync(INSPECTOR, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
  const shown = sources.flatMap((file) =>
    [...readFileSync(join(INSPECTOR, file), "utf8").matchAll(/<(?:PanelSection|ControlRow)\s[^<]*?(?:title|label)=\{t\("([^"]+)"\)\}/g)].map((match) => match[1]!),
  );
  expect(shown.length).toBeGreaterThan(30);
  expect([...new Set(shown)].filter((label) => !found.has(label) && !ELSEWHERE.has(label))).toEqual([]);
});
