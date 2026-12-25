/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { readKlipyPage } from "./klipy";

const file = (name: string, side: number) => ({ url: `https://static.klipy.com/${name}`, width: side, height: side / 2 });
const page = (...data: unknown[]) => ({ result: true, data: { data, has_next: true } });

describe("readKlipyPage", () => {
  it("adds a GIF as its video, showing a still that moves when asked", () => {
    const entry = { slug: "hi", title: " Hi ", file: { hd: { gif: file("hd.gif", 498), mp4: file("hd.mp4", 498) }, sm: { jpg: file("sm.jpg", 220), webp: file("sm.webp", 220) } } };
    expect(readKlipyPage("gifs", page(entry))).toEqual({
      items: [{ kind: "gifs", slug: "hi", title: "Hi", width: 498, height: 249, still: "https://static.klipy.com/sm.jpg", moving: "https://static.klipy.com/sm.webp", file: "https://static.klipy.com/hd.mp4" }],
      more: true,
    });
  });

  it("adds a sticker as its GIF, which keeps the see-through parts, and a meme as a still", () => {
    const files = { hd: { gif: file("hd.gif", 200), webm: file("hd.webm", 200), png: file("hd.png", 200) }, sm: { png: file("sm.png", 90), webp: file("sm.webp", 90) } };
    expect(readKlipyPage("stickers", page({ slug: "s", file: files })).items[0]).toMatchObject({ title: "s", file: "https://static.klipy.com/hd.gif", moving: "https://static.klipy.com/sm.webp" });
    const [meme] = readKlipyPage("memes", page({ slug: "m", file: files })).items;
    expect(meme).toMatchObject({ file: "https://static.klipy.com/hd.png", still: "https://static.klipy.com/sm.png" });
    expect(meme).not.toHaveProperty("moving");
  });

  it("skips an entry without the files it needs, and refuses an answer that isn't a page", () => {
    expect(readKlipyPage("gifs", page({ slug: "ad", type: "ad" }, { slug: "x", file: { hd: { gif: file("a.gif", 9) } } })).items).toEqual([]);
    expect(() => readKlipyPage("gifs", { result: false })).toThrow();
  });
});
