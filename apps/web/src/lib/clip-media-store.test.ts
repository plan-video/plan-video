import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));

const { overflow } = await import("./clip-media-store");

const row = (key: string, bytes: number, usedAt: number) => ({ key, vod: "v", bytes, usedAt });

describe("overflow", () => {
  it("drops the least recently opened videos until the rest fit", () => {
    expect(overflow([row("new", 40, 3), row("old", 40, 1), row("mid", 40, 2)], 100)).toEqual(["old"]);
    expect(overflow([row("new", 40, 3), row("old", 40, 1), row("mid", 40, 2)], 50)).toEqual(["old", "mid"]);
  });

  it("keeps everything that fits", () => {
    expect(overflow([row("a", 50, 1), row("b", 50, 2)], 100)).toEqual([]);
  });
});
