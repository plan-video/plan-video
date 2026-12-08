/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { gifLink } from "./gif-links";

const giphy = { url: "https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif" };

describe("a pasted GIF link", () => {
  it("finds a Giphy GIF's full file from its page, a sticker, an embed or any of its files", () => {
    for (const link of [
      "https://giphy.com/gifs/reaction-mood-3o7TKSjRrfIPjeiVyM",
      "giphy.com/gifs/3o7TKSjRrfIPjeiVyM",
      "https://giphy.com/stickers/cat-3o7TKSjRrfIPjeiVyM/",
      "https://giphy.com/embed/3o7TKSjRrfIPjeiVyM",
      "https://media4.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/3o7TKSjRrfIPjeiVyM/200w.webp?cid=abc",
      "https://i.giphy.com/3o7TKSjRrfIPjeiVyM.gif",
      "  https://i.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.webp ",
    ])
      expect(gifLink(link), link).toEqual(giphy);
  });

  it("asks for a Tenor page's file by its number, and takes Tenor's own files as they are", () => {
    expect(gifLink("https://tenor.com/view/cat-dance-vibe-gif-7523542997650649169")).toEqual({ tenor: "7523542997650649169" });
    expect(gifLink("tenor.com/de/view/katze-gif-7523542997650649169.gif")).toEqual({ tenor: "7523542997650649169" });
    expect(gifLink("https://media1.tenor.com/m/aGj-frNYMFEAAAAC/cat-cat-dance.gif")).toEqual({ url: "https://media1.tenor.com/m/aGj-frNYMFEAAAAC/cat-cat-dance.gif" });
  });

  it("takes any other web link as the file itself, and leaves words to the search", () => {
    expect(gifLink("https://example.com/meme.gif")).toEqual({ url: "https://example.com/meme.gif" });
    for (const text of ["fire", "", "skull emoji", "ftp://example.com/a.gif", "example.com/a.gif", "javascript:alert(1)"]) expect(gifLink(text), text).toBeNull();
  });
});
