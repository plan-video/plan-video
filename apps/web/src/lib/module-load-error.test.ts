/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, test } from "vitest";

import { isModuleLoadError } from "./module-load-error";

describe("a page whose code didn't load reloads once", () => {
  test.each([
    "Failed to fetch dynamically imported module: https://plan.video/assets/calendar-view-CQs98zu1.js",
    // Chunks of two builds met in one tab, or a chunk arrived cut short.
    "The requested module './store-C3eut7vp.js' does not provide an export named 's'",
    "import not found: s",
    "Importing binding name 's' is not found.",
  ])("%s", (message) => expect(isModuleLoadError(new SyntaxError(message))).toBe(true));

  test("a bug in the page itself is shown", () => {
    expect(isModuleLoadError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
  });
});
