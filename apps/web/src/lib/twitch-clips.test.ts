/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test, vi } from "vitest";

vi.mock("@/lib/stream-clips", () => ({}));

const { twitchLogin } = await import("./twitch-clips");

test("a streamer is read from a name, a display name or any of their Twitch links", () => {
  for (const typed of ["shroud", " @Shroud ", "https://www.twitch.tv/shroud", "twitch.tv/Shroud/clip/SomeSlug-abc?range=7d", "m.twitch.tv/shroud#top"]) expect(twitchLogin(typed)).toBe("shroud");
  expect(twitchLogin("Kai Cenat")).toBe("kaicenat");
  for (const typed of ["", "a", "https://kick.com/shroud", "https://clips.twitch.tv/SomeSlug", "名前"]) expect(twitchLogin(typed)).toBeNull();
});
