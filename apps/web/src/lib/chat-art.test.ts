/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { twitchReadable } from "./chat-art";

describe("twitchReadable", () => {
  it("leaves colours that already read and fixes faint ones the way Twitch does", () => {
    const seen: [string, "dark" | "light", string][] = [
      ["#FF0000", "dark", "#FF0000"],
      ["#FF0000", "light", "#DC0000"],
      ["#0000FF", "dark", "#8B58FF"],
      ["#8A2BE2", "dark", "#B454FF"],
      ["#B22222", "dark", "#DB4A3F"],
      ["#008000", "dark", "#319A24"],
      ["#2E8B57", "light", "#1D7D4B"],
      ["#DAA520", "light", "#926700"],
      ["#FF69B4", "light", "#C93485"],
      ["#00FF7F", "light", "#007B00"],
      ["#101010", "dark", "#7A7A7A"],
    ];
    for (const [picked, theme, shown] of seen) expect(twitchReadable(picked, theme), `${picked} ${theme}`).toBe(shown);
  });
});
