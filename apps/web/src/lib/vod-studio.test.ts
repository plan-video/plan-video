import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

import { LONGEST_PART, fillTemplate, freeSlots, secondsOf, splitStream } from "./vod-studio";

const hours = (count: number) => count * 3600;

describe("splitStream", () => {
  it("keeps every video under YouTube's 12 hours and covers the whole stream", () => {
    for (const split of ["whole", "hours", "category"] as const) {
      const parts = splitStream(hours(30) + 17, [{ start: 0, end: hours(30) + 17, game: "Just Chatting", art: null }], split, 12);
      expect(parts.every((part) => part.end - part.start <= LONGEST_PART)).toBe(true);
      expect(parts[0].start).toBe(0);
      expect(parts.at(-1)!.end).toBe(hours(30) + 17);
      parts.slice(1).forEach((part, index) => expect(part.start).toBe(parts[index].end));
    }
  });

  it("folds a short last stretch into the video before it", () => {
    expect(splitStream(hours(6) + 300, [], "hours", 3)).toEqual([
      { start: 0, end: hours(3), label: "" },
      { start: hours(3), end: hours(6) + 300, label: "" },
    ]);
  });

  it("gives each category its own video and folds in brief detours", () => {
    const chapters = [
      { start: 0, end: hours(1), game: "Just Chatting", art: null },
      { start: hours(1), end: hours(1) + 120, game: "Minecraft", art: null },
      { start: hours(1) + 120, end: hours(4), game: "Just Chatting", art: null },
      { start: hours(4), end: hours(7), game: "VALORANT", art: null },
    ];
    expect(splitStream(hours(7), chapters, "category", 2)).toEqual([
      { start: 0, end: hours(4), label: "Just Chatting" },
      { start: hours(4), end: hours(7), label: "VALORANT" },
    ]);
  });
});

describe("fillTemplate", () => {
  it("drops the separator a missing part would leave behind", () => {
    expect(fillTemplate("{title} | {part}", { title: "Ranked grind", game: "", date: "", part: "", channel: "" })).toBe("Ranked grind");
    expect(fillTemplate("{part} – {title}", { title: "Ranked grind", game: "", date: "", part: "Part 2", channel: "" })).toBe("Part 2 – Ranked grind");
  });
});

describe("secondsOf", () => {
  it("reads typed times and refuses what isn't one", () => {
    expect(secondsOf("1:02:03")).toBe(3723);
    expect(secondsOf("62:03")).toBe(3723);
    expect(secondsOf("90")).toBe(90);
    expect(secondsOf("1:2:3:4")).toBeNull();
    expect(secondsOf("ten")).toBeNull();
    expect(secondsOf("")).toBeNull();
  });
});

describe("freeSlots", () => {
  it("skips taken and too-soon times, in the person's zone", () => {
    const now = Date.parse("2026-12-17T17:50:00Z");
    const taken = [Date.parse("2026-12-18T18:00:00Z")];
    const slots = freeSlots(["18:00"], taken, "UTC", now);
    expect(slots.map((slot) => slot.day)).toEqual(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
  });

  it("gives each date once across the night clocks go back", () => {
    const now = Date.parse("2026-10-24T22:30:00Z"); // 00:30 in Berlin, the day before summer time ends
    const days = freeSlots(["23:30"], [], "Europe/Berlin", now).map((slot) => slot.day);
    expect(days).toEqual(["2026-10-25", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31"]);
  });
});
