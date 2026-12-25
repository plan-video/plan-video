import { describe, expect, it } from "vitest";

import { foundBy, sampleAudience, searchedFor, stayMarks, topSearch } from "@/lib/analytics-audience";
import { change, dayKeyOf, dayOfKey, DAY_MS, earlierBuckets, setSyncedNumbers, startOfDayKey, subscribersIn, youtubeNumbers, bucketsFor, type AnalyticsSource } from "@/lib/social-analytics";

const curve = (left: (at: number) => number) => Array.from({ length: 100 }, (_, index) => ({ at: (index + 1) / 100, left: left((index + 1) / 100) }));

describe("how people found videos", () => {
  it("adds up accounts and kinds that mean the same, with the unnamed rest last", () => {
    const rows = foundBy([
      { sources: [{ type: "NO_LINK_OTHER", views: 90 }, { type: "RELATED_VIDEO", views: 4 }, { type: "YT_SEARCH", views: 5 }], searches: [] },
      { sources: [{ type: "END_SCREEN", views: 3 }, { type: "SOMETHING_NEW", views: 1 }], searches: [] },
    ]);
    expect(rows).toEqual([{ id: "suggested", views: 7 }, { id: "search", views: 5 }, { id: "other", views: 91 }]);
  });

  it("skips a search for the channel itself when saying what to make", () => {
    const searches = searchedFor([{ sources: [], searches: [{ words: "Night Owl", views: 9 }, { words: "icebox ace", views: 3 }] }, { sources: [], searches: [{ words: "Icebox Ace", views: 4 }] }]);
    expect(searches).toEqual([{ words: "night owl", views: 9 }, { words: "icebox ace", views: 7 }]);
    expect(topSearch(searches, ["@night_owl"])).toEqual({ words: "icebox ace", views: 7 });
  });
});

describe("where people stop watching", () => {
  it("names who got past the opening, and where the next big drop begins", () => {
    const marks = stayMarks({ seconds: 50, curve: curve((at) => (at < 0.06 ? 1 - at * 3 : at < 0.6 ? 0.8 : 0.55)) });
    expect(marks.hook).toEqual({ at: 0.06, left: 0.8, seconds: 3 });
    expect(marks.drop!.at * 50).toBeCloseTo(28, 0);
    expect(marks.drop!.left).toBe(0.8);
  });

  it("names no drop in a steady fall, however fast, nor the one at the very end", () => {
    expect(stayMarks({ seconds: 50, curve: curve((at) => 1 - at * 0.6) }).drop).toBeUndefined();
    expect(stayMarks({ seconds: 50, curve: curve((at) => Math.exp(-at * 3)) }).drop).toBeUndefined();
    expect(stayMarks({ seconds: 50, curve: curve((at) => (at > 0.96 ? 0.2 : 0.8)) }).drop).toBeUndefined();
  });

  it("reads 30 seconds on a long video, and nothing without a curve", () => {
    expect(stayMarks({ seconds: 1200, curve: curve((at) => 1 - at / 2) }).hook).toMatchObject({ at: 0.03, seconds: 30 });
    expect(stayMarks({ seconds: 50, curve: [] })).toEqual({});
  });

  it("keeps guest mode's curves believable", () => {
    for (const id of ["a", "b", "c", "d"]) {
      const { curve: points } = sampleAudience({ id, title: id, platform: "youtube", source: "youtube:a", postedAt: 0, views: 100, likes: 0, comments: 0 });
      expect(points.every((point, index) => point.left > 0 && point.left <= (points[index - 1]?.left ?? 1))).toBe(true);
    }
  });
});

it("counts subscribers by day, less those who left, and says when a network doesn't tell", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const youtube: AnalyticsSource = { key: "youtube:subs", platform: "youtube", account: "subs" };
  const today = dayKeyOf(now);
  const key = (back: number) => new Date((dayOfKey(today) - back) * DAY_MS).toISOString().slice(0, 10);
  const row = (back: number, subscribers: number) => ({ date: key(back), views: 0, likes: 0, comments: 0, subscribers });
  setSyncedNumbers(youtube.key, youtubeNumbers({ days: [row(0, 2), row(1, -3), row(2, 1), row(3, 7)] }));
  const buckets = bucketsFor({ start: startOfDayKey(key(1)), end: now }, "day");
  expect(subscribersIn(buckets, [youtube], now)).toEqual([-3, 2]);
  expect(subscribersIn(earlierBuckets(buckets), [youtube], now)).toEqual([7, 1]);

  setSyncedNumbers(youtube.key, youtubeNumbers({ days: [{ date: today, views: 1, likes: 0, comments: 0 }] }));
  expect(subscribersIn(buckets, [youtube], now)).toBeNull();
});

it("gives no percentage for a handful, where one more would read as a leap", () => {
  expect(change(1, 0.4)).toBeUndefined();
  expect(change(5, 3)).toBeUndefined();
  expect(change(412, 3)).toBeUndefined();
  expect(change(62, 26)).toBeCloseTo(1.38);
  expect(change(2, 20)).toBeCloseTo(-0.9);
});
