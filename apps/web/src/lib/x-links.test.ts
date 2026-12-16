import { describe, expect, it } from "vitest";
import { hasLink as publisherHasLink } from "../../../../services/publisher/networks/x.mjs";
import { MONTH_MS } from "./monthly-posts";
import { hasLink, xLinksUsedUntil } from "./x-links";

const NOW = Date.parse("2026-12-16T01:00:00Z");
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

const usage = (used: number, most: number, freesAt: number | null, trialUntil?: number) => ({
  trial: trialUntil !== undefined,
  trialUntil: trialUntil === undefined ? null : new Date(trialUntil).toISOString(),
  x: {
    posts: { used, most: 150, freesAt: null },
    links: { used, most, freesAt: freesAt === null ? null : new Date(freesAt).toISOString() },
    today: { used: 0, most: 50, freesAt: null },
  },
});

describe("X posts with a link", () => {
  it("are told apart as the publisher tells them", () => {
    const texts = [
      "Live now https://www.twitch.tv/someone",
      "come hang www.example.com",
      "kick.com/someone tonight",
      "edited in plan.video",
      "see index.js and notes.md",
      "no link here, just #splatoon3",
      "mail me@example.com",
      "",
    ];
    for (const text of texts) expect(hasLink(text), text).toBe(publisherHasLink(text));
  });

  it("are used up once the counted ones and those scheduled before this one reach the plan's number", () => {
    const freesAt = NOW + 27 * DAY;
    expect(xLinksUsedUntil(usage(9, 10, freesAt), NOW + HOUR, [])).toBeNull();
    expect(xLinksUsedUntil(usage(10, 10, freesAt), NOW + HOUR, [])).toBe(freesAt);
    expect(xLinksUsedUntil(usage(9, 10, freesAt), NOW + 2 * HOUR, [NOW + HOUR]), "one scheduled earlier takes the last").toBe(freesAt);
    expect(xLinksUsedUntil(usage(9, 10, freesAt), NOW + HOUR, [NOW + 2 * HOUR]), "one scheduled later doesn't").toBeNull();
    expect(xLinksUsedUntil(usage(10, 10, freesAt), freesAt + HOUR, []), "after one frees up, the publisher decides").toBeNull();
    expect(xLinksUsedUntil(usage(0, 2, null), NOW + 3 * HOUR, [NOW + HOUR, NOW + 2 * HOUR])).toBe(NOW + HOUR + MONTH_MS);
    expect(xLinksUsedUntil(usage(0, 0, null), NOW, []), "a plan without links is the publisher's to explain").toBeNull();
  });

  it("free up when a trial ends, since the plan's full number starts then", () => {
    const trialEnd = NOW + 2 * DAY;
    // As on 2026-12-16: a trial's 5 used, with more scheduled before and after it ends.
    expect(xLinksUsedUntil(usage(5, 5, NOW + 26 * DAY, trialEnd), NOW + DAY, [])).toBe(trialEnd);
    expect(xLinksUsedUntil(usage(5, 5, NOW + 26 * DAY, trialEnd), trialEnd + HOUR, [])).toBeNull();
    expect(xLinksUsedUntil({ ...usage(5, 5, NOW + 26 * DAY), trial: true }, NOW + DAY, []), "a trial whose end isn't known is left alone").toBeNull();
  });
});
