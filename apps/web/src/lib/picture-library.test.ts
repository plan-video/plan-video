/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from "vitest";

import { GAME_SHELVES, PICTURE_SHELVES, searchShelf, shelfFor } from "./picture-library";

const shelf = (id: string) => PICTURE_SHELVES.find((entry) => entry.id === id)!;

describe("picture library", () => {
  it("opens on the stream's game, whatever the platform calls it, and on reactions otherwise", () => {
    expect(shelfFor("VALORANT").id).toBe("valorant");
    expect(shelfFor(" Deadlock ").id).toBe("deadlock");
    expect(shelfFor("League of Legends").id).toBe("league");
    expect(shelfFor("Overwatch 2").id).toBe("overwatch");
    expect(shelfFor("Tom Clancy's Rainbow Six Siege X").id).toBe("siege");
    expect(shelfFor("Just Chatting").id).toBe("reactions");
    expect(shelfFor(null).id).toBe("reactions");
  });

  it("finds characters by any part of their name, as the game spells it", () => {
    expect(searchShelf(shelf("valorant").pictures, "kay").map((picture) => picture.name)).toEqual(["KAY/O"]);
    expect(searchShelf(shelf("deadlock").pictures, "KRILL").map((picture) => picture.name)).toEqual(["Mo & Krill"]);
    expect(searchShelf(shelf("deadlock").pictures, "  ")).toHaveLength(shelf("deadlock").pictures.length);
  });

  it("finds characters typed without the marks in their name", () => {
    const found = (id: string, search: string) => searchShelf(shelf(id).pictures, search).map((picture) => picture.name);
    expect(found("league", "kaisa")).toEqual(["Kai'Sa"]);
    expect(found("league", "Kai'Sa")).toEqual(["Kai'Sa"]);
    expect(found("overwatch", "dva")).toEqual(["D.Va"]);
    expect(found("overwatch", "soldier: 76")).toEqual(["Soldier: 76"]);
    expect(found("siege", "nokk")).toEqual(["Nøkk"]);
  });

  it("has characters for every game, each its own picture", () => {
    for (const game of GAME_SHELVES) expect(game.pictures.length, game.label).toBeGreaterThan(20);
    const ids = GAME_SHELVES.flatMap((game) => game.pictures.map((picture) => picture.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(shelf("league").pictures.filter((picture) => !picture.thumb)).toEqual([]);
  });

  it("names each reaction by its emoji, so it reads aloud in any language", () => {
    for (const picture of shelf("reactions").pictures) expect(picture.name).toMatch(/\p{Extended_Pictographic}|💯/u);
  });

  it("finds reactions by their English words or the emoji itself", () => {
    const found = (search: string) => searchShelf(shelf("reactions").pictures, search).map((picture) => picture.emoji);
    expect(found("crying")).toContain("😂");
    expect(found("🐐")).toEqual(["🐐"]);
    expect(found("art")).not.toContain("❤️");
  });

  it("keeps every reaction in a group, each emoji once", () => {
    const pictures = shelf("reactions").pictures;
    expect(pictures.every((picture) => picture.group)).toBe(true);
    expect(new Set(pictures.map((picture) => picture.emoji)).size).toBe(pictures.length);
  });

  it("loads each reaction as Apple draws it, under the name Apple's files go by", () => {
    const url = (emoji: string) => shelf("reactions").pictures.find((picture) => picture.emoji === emoji)!.url;
    expect(url("🔥")).toMatch(/\/img-apple-160\/1f525\.png$/);
    expect(url("❤️")).toMatch(/\/2764-fe0f\.png$/);
    expect(url("😶‍🌫️")).toMatch(/\/1f636-200d-1f32b-fe0f\.png$/);
  });

  it("puts the reactions clips reach for most first", () => {
    expect(shelf("reactions").pictures.slice(0, 3).map((picture) => picture.emoji)).toEqual(["🔥", "💀", "😂"]);
  });
});
