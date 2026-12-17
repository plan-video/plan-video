import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

import { charactersIn, defaultDesign, designOf, gameOf, keptOn, peekOf, photoFor, standOutColor, turnOf } from "./vod-thumbnail";

const part = (id: string, channel: string, createdAt: string, start: number) => ({ id, channel_id: channel, stream: { createdAt }, start_s: start, created_at: createdAt });

describe("designOf", () => {
  it("starts a thumbnail saved as layers, before this design, again from the default", () => {
    expect(designOf({ layers: [{ id: "a", kind: "text", x: 0, y: 0, w: 10, h: 10 }] })).toEqual(defaultDesign());
    expect(designOf(undefined)).toEqual(defaultDesign());
  });

  it("keeps what a saved design chose and fills in what it lacks", () => {
    const design = designOf({ version: 2, big: "WIN", character: { game: "valorant", id: "a", art: "https://x/a.png" }, boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
    expect(design).toMatchObject({ big: "WIN", character: { game: "valorant", id: "a" }, line: defaultDesign().line, background: { at: 0.5 }, boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
  });

  it("keeps a League champion saved before other games, with where it was moved", () => {
    const design = designOf({ version: 2, champion: "Jhin", boxes: { champion: { x: 5, y: 6, w: 7, h: 8 } } });
    expect(design.character).toMatchObject({ game: "lol", id: "Jhin", art: expect.stringContaining("/Jhin_0.jpg") });
    expect(design.boxes).toEqual({ character: { x: 5, y: 6, w: 7, h: 8 } });
    expect(design).not.toHaveProperty("champion");
  });
});

describe("keptOn", () => {
  const box = { x: 0, y: 0, w: 400, h: 400 };
  it("pulls a piece dragged off any edge back until a quarter of it shows", () => {
    expect(keptOn({ ...box, x: 1500 }, { x: 1500, y: 100, w: 400, h: 400 })).toMatchObject({ x: 1180, y: 0 });
    expect(keptOn({ ...box, x: -900 }, { x: -900, y: 100, w: 400, h: 400 })).toMatchObject({ x: -300 });
    expect(keptOn({ ...box, y: 900 }, { x: 100, y: 900, w: 400, h: 400 })).toMatchObject({ y: 620 });
    expect(keptOn({ ...box, y: -700 }, { x: 100, y: -700, w: 400, h: 400 })).toMatchObject({ y: -300 });
  });

  it("moves the box by as much as the drawn piece needs, and leaves a piece that shows alone", () => {
    expect(keptOn({ x: 1400, y: 0, w: 600, h: 720 }, { x: 1500, y: 300, w: 200, h: 420 })).toMatchObject({ x: 1100 });
    expect(keptOn({ x: 1000, y: 400, w: 600, h: 600 }, { x: 1000, y: 400, w: 600, h: 600 })).toEqual({ x: 1000, y: 400, w: 600, h: 600 });
    expect(keptOn({ x: 1250, y: 0, w: 40, h: 40 }, { x: 1250, y: 0, w: 40, h: 40 })).toMatchObject({ x: 1240 });
  });
});

describe("photoFor", () => {
  it("takes the channel's photos in turn, so videos next to each other differ", () => {
    const design = defaultDesign();
    const photos = ["a", "b", "c"];
    expect([0, 1, 2, 3, 4].map((turn) => photoFor(design, { photos, turn }))).toEqual(["a", "b", "c", "a", "b"]);
    expect(photoFor({ ...design, photo: "c" }, { photos, turn: 0 })).toBe("c");
    expect(photoFor(design, { photos: [], turn: 3 })).toBeNull();
  });
});

describe("turnOf", () => {
  it("counts a video's place among its own channel's, by stream and then by where it starts", () => {
    const parts = [
      part("late-2", "c1", "2026-12-16T18:00:00Z", 7200),
      part("early", "c1", "2026-12-10T18:00:00Z", 0),
      part("other", "c2", "2026-12-01T18:00:00Z", 0),
      part("late-1", "c1", "2026-12-16T18:00:00Z", 0),
    ];
    expect(["early", "late-1", "late-2"].map((id) => turnOf({ id }, parts as never))).toEqual([0, 1, 2]);
    expect(turnOf({ id: "missing" }, parts as never)).toBe(0);
  });
});

describe("charactersIn", () => {
  const list = [
    { id: "Jhin", name: "Jhin" },
    { id: "Tristana", name: "Tristana" },
    { id: "KSante", name: "K'Sante" },
    { id: "Vi", name: "Vi" },
    { id: "MonkeyKing", name: "Wukong" },
  ];
  it("finds characters named in a title, as whole words", () => {
    expect(charactersIn("TRISTANA VS JHIN – victoire 5/7/9", list).map((one) => one.id)).toEqual(["Jhin", "Tristana"]);
    expect(charactersIn("k'sante top !discord", list).map((one) => one.id)).toEqual(["KSante"]);
    expect(charactersIn("victory review video", list)).toEqual([]);
  });
});

describe("gameOf", () => {
  it("knows the games with characters from a stream's category, and no other", () => {
    expect(["League of Legends", "VALORANT", "Deadlock", "Just Chatting"].map(gameOf)).toEqual(["lol", "valorant", "deadlock", null]);
  });
});

describe("peekOf", () => {
  const board = { images: ["s0", "s1"], width: 220, height: 124, cols: 5, rows: 4, interval: 10, count: 27 };
  it("finds the frame nearest a moment on the storyboard's sheets, and stays inside them", () => {
    expect(peekOf(board, 64)).toMatchObject({ sheet: "s0", col: 1, row: 1 });
    expect(peekOf(board, 214)).toMatchObject({ sheet: "s1", col: 1, row: 0 });
    expect(peekOf(board, 99_999)).toMatchObject({ sheet: "s1", col: 1, row: 1 });
    expect(peekOf(board, -5)).toMatchObject({ sheet: "s0", col: 0, row: 0 });
    expect(peekOf({ ...board, images: [] }, 30)).toBeNull();
  });
});

describe("standOutColor", () => {
  it("picks a swatch far round the wheel from the background, and yellow on grey", () => {
    expect(standOutColor([20, 60, 200])).toMatch(/#f97316|#facc15/);
    expect(standOutColor([200, 40, 40])).toMatch(/#06b6d4|#22c55e|#3b82f6/);
    expect(standOutColor([90, 90, 92])).toBe("#facc15");
  });
});
