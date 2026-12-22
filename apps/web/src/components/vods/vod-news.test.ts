import { describe, expect, it } from "vitest";
import { newsOf, toldByAssistant, type NewsPart, type NewsStream } from "./vod-news";

const SINCE = "2026-12-20T10:00:00.123456+00:00";
const stream = (extra: Partial<NewsStream>): NewsStream => ({ channel_id: "c1", vod: "100", state: "ready", stream: { title: "Ranked" }, error: null, finished_at: "2026-12-20T10:05:00.5+00:00", ...extra });
const part = (extra: Partial<NewsPart>): NewsPart => ({ ...stream({ state: "done" }), label: "Part 1", post: { title: "Ranked · Part 1" }, ...extra });

describe("newsOf", () => {
  it("tells what finished since last time, oldest first, and nothing already told", () => {
    const { events, seen, busy } = newsOf(
      [stream({}), stream({ vod: "101", state: "failed", error: "Twitch took it down.", finished_at: "2026-12-20T10:01:00+00:00" }), stream({ vod: "99", finished_at: SINCE })],
      [part({ finished_at: "2026-12-20T10:09:00.987654+00:00" }), part({ state: "failed", post: null, label: "", error: "Couldn't cut.", finished_at: "2026-12-20T10:03:00+00:00" })],
      SINCE,
    );
    expect(events.map((event) => [event.kind, event.vod, event.title, event.error])).toEqual([
      ["unheard", "101", "Ranked", "Twitch took it down."],
      ["uncut", "100", "Ranked", "Couldn't cut."],
      ["heard", "100", "Ranked", null],
      ["cut", "100", "Ranked · Part 1", null],
    ]);
    // Kept as the server wrote it: rounded to milliseconds, the newest part would come back next time.
    expect(seen).toBe("2026-12-20T10:09:00.987654+00:00");
    expect(newsOf([], [part({ finished_at: seen })], seen).events).toEqual([]);
    expect(busy).toBe(false);
  });

  it("tells when the rest of a stream couldn't be heard, though its first moments are kept", () => {
    expect(newsOf([stream({ error: "Twitch didn't answer." })], [], SINCE).events).toMatchObject([{ kind: "unheard", error: "Twitch didn't answer." }]);
  });

  it("is busy while a stream is heard or a part is cut, and says nothing of them yet", () => {
    for (const [streams, parts] of [
      [[stream({ state: "finding", finished_at: null })], []],
      [[], [part({ state: "cutting", finished_at: null })]],
    ] as [NewsStream[], NewsPart[]][]) {
      const { events, seen, busy } = newsOf(streams, parts, SINCE);
      expect(events).toEqual([]);
      expect(seen).toBe(SINCE);
      expect(busy).toBe(true);
    }
  });

  it("leaves a stream the Assistant is hearing to the Assistant", () => {
    toldByAssistant("555");
    expect(newsOf([stream({ vod: "555" })], [], SINCE).events).toEqual([]);
  });
});
