/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { hideSwears } from "./swear-words";

describe("hideSwears", () => {
  it("keeps each swear word's first letter and the punctuation around it", () => {
    expect(hideSwears("What the fuck?")).toBe("What the f***?");
    expect(hideSwears("MOTHERFUCKER!")).toBe("M***********!");
    expect(hideSwears("that's bullshit, bro")).toBe("that's b*******, bro");
    expect(hideSwears("you dumbass.")).toBe("you d******.");
    expect(hideSwears("puta madre, scheiße")).toBe("p*** madre, s******");
  });

  it("leaves words that only hold one inside them", () => {
    const fine = "the class assassin passed Scunthorpe with a cocktail, said Dickens";
    expect(hideSwears(fine)).toBe(fine);
  });

  it("hides words in scripts without spaces and keeps the rest of the run", () => {
    expect(hideSwears("아씨발진짜")).toBe("아씨*진짜");
  });
});
