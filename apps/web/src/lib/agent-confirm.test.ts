/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { needsConfirm } from "./agent-confirm";

test("the Assistant asks before anything that will go out on its own, however far ahead, and not for drafts", () => {
  for (const tool of ["schedule_post", "copy_post", "update_post"] as const) {
    expect(needsConfirm({ tool, scheduled: true }), tool).toBe(true);
    expect(needsConfirm({ tool, scheduled: false }), tool).toBe(false);
  }
  expect(needsConfirm({ tool: "publish_post" })).toBe(true);
  expect(needsConfirm({ tool: "delete_post" })).toBe(true);
});
