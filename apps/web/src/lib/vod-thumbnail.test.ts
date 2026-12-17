import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

import { championsIn, defaultDesign, designOf, photoFor, standOutColor, turnOf } from "./vod-thumbnail";

const part = (id: string, channel: string, createdAt: string, start: number) => ({ id, channel_id: channel, stream: { createdAt }, start_s: start, created_at: createdAt });

describe("designOf", () => {
  it("starts a thumbnail saved as layers, before this design, again from the default", () => {
    expect(designOf({ layers: [{ id: "a", kind: "text", x: 0, y: 0, w: 10, h: 10 }] })).toEqual(defaultDesign());
    expect(designOf(undefined)).toEqual(defaultDesign());
  });

  it("keeps what a saved design chose and fills in what it lacks", () => {
    const design = designOf({ version: 2, big: "WIN", champion: "Jhin", boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
    expect(design).toMatchObject({ big: "WIN", champion: "Jhin", line: defaultDesign().line, background: { at: 0.5 }, boxes: { words: { x: 1, y: 2, w: 3, h: 4 } } });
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

describe("championsIn", () => {
  const list = [
    { id: "Jhin", name: "Jhin" },
    { id: "Tristana", name: "Tristana" },
    { id: "KSante", name: "K'Sante" },
    { id: "Vi", name: "Vi" },
    { id: "MonkeyKing", name: "Wukong" },
  ];
  it("finds champions named in a title, as whole words", () => {
    expect(championsIn("TRISTANA VS JHIN – victoire 5/7/9", list).map((one) => one.id)).toEqual(["Jhin", "Tristana"]);
    expect(championsIn("k'sante top !discord", list).map((one) => one.id)).toEqual(["KSante"]);
    expect(championsIn("victory review video", list)).toEqual([]);
  });
});

describe("standOutColor", () => {
  it("picks a swatch far round the wheel from the background, and yellow on grey", () => {
    expect(standOutColor([20, 60, 200])).toMatch(/#f97316|#facc15/);
    expect(standOutColor([200, 40, 40])).toMatch(/#06b6d4|#22c55e|#3b82f6/);
    expect(standOutColor([90, 90, 92])).toBe("#facc15");
  });
});
