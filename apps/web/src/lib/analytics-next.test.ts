import { describe, expect, it } from "vitest";

import { nextSteps, usualRatio } from "@/lib/analytics-next";
import { tellsTimes } from "@/lib/posting-times";
import { DAY_MS, analyticsReport, dayKeyOf, dayOfKey, earlierSeries, setSyncedNumbers, startOfDayKey, type AnalyticsPost, type AnalyticsSource } from "@/lib/social-analytics";

const NOW = Date.parse("2026-12-24T12:00:00Z");

function post(id: string, views: number, daysAgo: number, platform: AnalyticsPost["platform"] = "youtube"): AnalyticsPost {
  return { id, title: id, platform, source: `${platform}:a`, postedAt: NOW - daysAgo * DAY_MS, views, likes: 0, comments: 0 };
}

const usual = [post("a", 100, 40), post("b", 100, 41), post("c", 90, 42), post("d", 110, 43)];
const slot = { day: 4, hour: 15, posts: 2, medianViews: 100, averageViews: 100, engagement: 0 };
const base = { posts: [], history: usual, older: [], views: 1000, slots: [], queued: () => false, planned: [["youtube"]], enoughPosts: 5, now: NOW };
const kinds = (input: Partial<Parameters<typeof nextSteps>[0]>) => nextSteps({ ...base, ...input }).map((step) => step.kind);

describe("a post against the usual", () => {
  it("is measured on its own account, once there's enough to compare", () => {
    expect(usualRatio(post("hit", 400, 10), usual, NOW)).toBe(4);
    expect(usualRatio(post("hit", 400, 10), usual.slice(1), NOW)).toBeUndefined();
    expect(usualRatio(post("hit", 400, 10, "tiktok"), usual, NOW)).toBeUndefined();
  });

  it("says nothing on an account whose posts draw almost no views", () => {
    const tiny = [post("a", 0, 40), post("b", 1, 41), post("c", 1, 42), post("d", 2, 43)];
    expect(usualRatio(post("hit", 7, 10), tiny, NOW)).toBeUndefined();
  });

  it("doesn't judge a post that only just went out", () => {
    expect(usualRatio(post("new", 10, 1), usual, NOW)).toBeUndefined();
    expect(usualRatio(post("new", 300, 1), usual, NOW)).toBe(3);
  });
});

describe("what to do next", () => {
  const five = [...usual, post("e", 100, 44)];

  it("says to post a hit again, but not one from this week", () => {
    expect(kinds({ history: five, posts: [post("hit", 400, 10)] })).toEqual(["again"]);
    expect(kinds({ history: five, posts: [post("hit", 400, 3)] })).toEqual([]);
  });

  it("offers a best time only when more than one post shows it and it isn't used yet", () => {
    expect(kinds({ history: five, slots: [slot] })).toEqual(["time"]);
    expect(kinds({ history: five, slots: [{ ...slot, posts: 1 }] })).toEqual([]);
    expect(kinds({ history: five, slots: [slot], queued: () => true })).toEqual([]);
  });

  it("names the older video when older ones brought most views", () => {
    const older = [{ post: post("old", 900, 300), views: 40 }];
    expect(nextSteps({ ...base, history: five, older, views: 58 })).toEqual([{ kind: "older", post: older[0]!.post, views: 40, total: 58 }]);
    expect(kinds({ history: five, older, views: 500 })).toEqual([]);
  });

  it("names what people search for, once it brings a real share of the views", () => {
    const search = { words: "icebox ace", views: 17 };
    expect(nextSteps({ ...base, history: five, search, views: 62 })).toEqual([{ kind: "search", ...search, total: 62 }]);
    expect(kinds({ history: five, search, views: 5000 })).toEqual([]);
    expect(kinds({ history: five, search: { ...search, views: 2 }, views: 4 })).toEqual([]);
  });

  it("points at a network left behind, unless something is planned there", () => {
    const history = [...five, post("t", 50, 12, "tiktok"), post("y", 100, 1)];
    expect(nextSteps({ ...base, history })).toEqual([{ kind: "quiet", platform: "tiktok", days: 12 }]);
    expect(kinds({ history, planned: [["tiktok"]] })).toEqual([]);
  });

  it("never lists more than three", () => {
    const history = [...five, post("t", 50, 12, "tiktok"), post("y", 100, 1)];
    expect(kinds({ history, posts: [post("hit", 400, 10)], slots: [slot], planned: [] })).toEqual(["again", "time", "plan"]);
  });
});

it("doesn't tell best times from a handful of views", () => {
  expect(tellsTimes(usual)).toBe(false);
  expect(tellsTimes([6, 1, 0, 0, 0].map((views, index) => post(String(index), views, index)))).toBe(false);
  expect(tellsTimes([...usual, post("e", 1, 1)])).toBe(true);
});

it("lines each day up with the same day of the period before", () => {
  const source: AnalyticsSource = { key: "youtube:line", platform: "youtube", account: "line" };
  const today = dayOfKey(dayKeyOf(NOW));
  const day = (views: number) => ({ views, likes: 0, comments: 0 });
  setSyncedNumbers(source.key, { days: new Map([[today - 3, day(3)], [today - 4, day(4)], [today - 5, day(5)], [today - 6, day(6)], [today, day(9)]]), posts: [] });
  const report = analyticsReport({ start: startOfDayKey(dayKeyOf(NOW - 2 * DAY_MS)), end: NOW }, "day", [source], NOW);
  expect(report.series[source.key]!.map((row) => row.views)).toEqual([0, 0, 9]);
  expect(earlierSeries(report.buckets, [source], NOW).map((row) => row.views)).toEqual([5, 4, 3]);
});
