/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { linkHref } from "./utils";

test("a post's link opens only as a web address: a script or data link written into it is shown, not followed", () => {
  expect(linkHref(" https://plan.video/blog ")).toBe("https://plan.video/blog");
  expect(linkHref("plan.video/pricing")).toBe("https://plan.video/pricing");
  for (const link of ["javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(document.cookie)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "//evil.test", "not a link"]) {
    expect(linkHref(link), link).toBeNull();
  }
});
