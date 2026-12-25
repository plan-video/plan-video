/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { expect, test } from "vitest";

import { calmTitle } from "./calm-title";

test("shouted words are calmed, and names, handles and short capitals are left alone", () => {
  const calm = {
    "ILLEGAL aim, and chat clipped it": "Illegal aim, and chat clipped it",
    "Chat went NUTS for this": "Chat went nuts for this",
    "SPEECHLESS: hiroaims did this": "Speechless: hiroaims did this",
    "WHY AM I LIKE THIS": "Why am I like this",
    "TH @HIROAIMS | BEST TEAM IN THE WORLD": "TH @HIROAIMS | Best team in the world",
    "I DON'T KNOW": "I don't know",
  };
  for (const [title, expected] of Object.entries(calm)) expect(calmTitle(title)).toBe(expected);
  for (const same of ["3K", "ACE on VCT", "I'm fine", "GG", "xQc plays", "過去のクリップ", "AK47 USP"]) expect(calmTitle(same)).toBe(same);
});
