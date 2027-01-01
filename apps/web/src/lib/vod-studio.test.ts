import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));
vi.mock("@/lib/guest", () => ({ inGuestMode: () => false, askForAccount: () => {} }));

import { FINDING_SECONDS, LONGEST_PART, edgeWords, fillTemplate, fitsSettings, jsonbBytes, hearingLeft, momentsLeft, nextPart, nudgeEdge, goesUp, partOfMoment, publishParts, secondsOf, splitByLengths, splitStream, vodsOut, watchHearing, withCategory, withOthers } from "./vod-studio";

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

describe("splitByLengths", () => {
  it("cuts the lengths asked for in order, and the rest of the stream is the last video", () => {
    expect(splitByLengths(hours(5), 0, [hours(1), 1800, hours(2)])).toEqual([
      { start: 0, end: hours(1), label: "" },
      { start: hours(1), end: hours(1) + 1800, label: "" },
      { start: hours(1) + 1800, end: hours(3) + 1800, label: "" },
      { start: hours(3) + 1800, end: hours(5), label: "" },
    ]);
  });

  it("counts from where the waiting screen ends", () => {
    expect(splitByLengths(hours(3), 300, [hours(1)])).toEqual([
      { start: 300, end: hours(1) + 300, label: "" },
      { start: hours(1) + 300, end: hours(3), label: "" },
    ]);
  });

  it("stops at the stream's end, and folds a short last stretch into the video before it", () => {
    expect(splitByLengths(hours(2), 0, [hours(1), hours(3), hours(1)])).toEqual([
      { start: 0, end: hours(1), label: "" },
      { start: hours(1), end: hours(2), label: "" },
    ]);
    expect(splitByLengths(hours(2) + 300, 0, [hours(2)])).toEqual([{ start: 0, end: hours(2) + 300, label: "" }]);
  });

  it("keeps every video under YouTube's 12 hours", () => {
    const parts = splitByLengths(hours(30), 0, [hours(13)]);
    expect(parts.every((part) => part.end - part.start <= LONGEST_PART)).toBe(true);
    expect(parts.at(-1)!.end).toBe(hours(30));
    parts.slice(1).forEach((part, index) => expect(part.start).toBe(parts[index].end));
  });
});

describe("nextPart", () => {
  const chapters = [
    { start: 0, end: hours(1), game: "Just Chatting", art: null },
    { start: hours(1), end: hours(3), game: "Grand Theft Auto V", art: null },
    { start: hours(3), end: hours(5), game: "Grand Theft Auto V", art: null },
    { start: hours(5), end: hours(7), game: "Just Chatting", art: null },
  ];

  it("runs from after the waiting screen to where the category changes", () => {
    expect(nextPart(hours(7), chapters, [], 300)).toEqual({ start: 300, end: hours(1) });
  });

  it("starts where the parts already made end, and runs through chapters of the same game", () => {
    expect(nextPart(hours(7), chapters, [{ start: 300, end: hours(1) }], 300)).toEqual({ start: hours(1), end: hours(5) });
    expect(nextPart(hours(7), chapters, [{ start: hours(1), end: hours(5) }, { start: 300, end: hours(1) }], 300)).toEqual({ start: hours(5), end: hours(7) });
  });

  it("fills a gap between the parts once they reach the end", () => {
    expect(nextPart(hours(7), [], [{ start: hours(2), end: hours(7) }], null)).toEqual({ start: 0, end: hours(2) });
    expect(nextPart(hours(7), [], [{ start: hours(4), end: hours(7) }, { start: 0, end: hours(3) }], null, hours(5))).toEqual({ start: hours(3), end: hours(4) });
  });

  it("takes the hour from the playhead when the parts cover the whole stream, never the whole again", () => {
    const whole = [{ start: 0, end: hours(7) }];
    expect(nextPart(hours(7), [], whole, null, hours(3))).toEqual({ start: hours(3), end: hours(4) });
    expect(nextPart(hours(7), [], whole, null, hours(7))).toEqual({ start: hours(7) - 60, end: hours(7) });
    expect(nextPart(hours(7), chapters, whole, null, hours(4.5))).toEqual({ start: hours(4.5), end: hours(5) });
  });

  it("stays under YouTube's 12 hours", () => {
    expect(nextPart(hours(30), [], [], null)).toEqual({ start: 0, end: LONGEST_PART });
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

describe("hearingLeft", () => {
  const stream = (id: string, state: "waiting" | "hearing" | "finding" | "ready", seconds: number, heard_s: number, created_at: string) => ({ id, state, seconds, heard_s, created_at });

  it("counts the streams heard before a waiting one, since one stream is heard at a time", () => {
    const mine = stream("c", "waiting", 600, 0, "2026-12-18T12:00:00Z");
    const others = [mine, stream("a", "hearing", 1200, 600, "2026-12-17T22:00:00Z"), stream("b", "waiting", 600, 0, "2026-12-17T23:00:00Z"), stream("d", "waiting", 6000, 0, "2026-12-18T13:00:00Z"), stream("e", "ready", 6000, 6000, "2026-12-17T21:00:00Z")];
    expect(hearingLeft(mine, 1, others)).toBe(600 + FINDING_SECONDS + (600 + FINDING_SECONDS) + (600 + FINDING_SECONDS));
    expect(hearingLeft(others[1], 1, others)).toBe(600 + FINDING_SECONDS);
  });
});

describe("momentsLeft", () => {
  it("leaves out moments already made into a video of the same stream, and other streams' moments", () => {
    const stream = { id: "s1", channel_id: "c1", vod: "42" };
    const moment = (id: string, stream_id: string, start_s: number, end_s: number) => ({ id, stream_id, start_s, end_s, title: id });
    const moments = [moment("a", "s1", 100, 700), moment("b", "s1", 900, 1500), moment("c", "s2", 100, 700), moment("d", "s1", 50, 60)];
    const parts = [
      { channel_id: "c1", vod: "42", start_s: 100, end_s: 700, label: "" },
      { channel_id: "c1", vod: "43", start_s: 900, end_s: 1500, label: "b" },
      { channel_id: "c2", vod: "42", start_s: 50, end_s: 60, label: "d" },
    ];
    expect(momentsLeft(stream, moments, parts).map((one) => one.id)).toEqual(["d", "b"]);
    expect(momentsLeft(stream, [...moments, { ...moment("g", "s1", 2000, 3800), kind: "game" as const }], parts).map((one) => one.id)).toEqual(["d", "b"]);
  });

  it("counts a moment cut longer or shorter under its name as made, but not a part that only overlaps it", () => {
    const stream = { id: "s1", channel_id: "c1", vod: "42" };
    const moments = [
      { id: "a", stream_id: "s1", start_s: 1000, end_s: 1600, title: "The 1v5" },
      { id: "b", stream_id: "s1", start_s: 5000, end_s: 5600, title: "The coaching" },
    ];
    const whole = { channel_id: "c1", vod: "42", start_s: 0, end_s: 36000, label: "" };
    const longer = { channel_id: "c1", vod: "42", start_s: 900, end_s: 2400, label: "The 1v5" };
    expect(momentsLeft(stream, moments, [whole]).map((one) => one.id)).toEqual(["a", "b"]);
    expect(momentsLeft(stream, moments, [whole, longer]).map((one) => one.id)).toEqual(["b"]);
    expect(partOfMoment(moments[0], [whole, longer])).toBe(longer);
    expect(partOfMoment(moments[1], [whole, longer])).toBeUndefined();
  });
});

describe("watchHearing", () => {
  it("times the pace from the first step it sees, not from when the page opened", () => {
    const watch = watchHearing();
    expect(watch(600, 0)).toBeNull();
    expect(watch(600, 5_000)).toBeNull();
    expect(watch(1200, 20_000)).toBeNull();
    expect(watch(1200, 30_000)).toBeNull();
    expect(watch(2400, 70_000)).toBeCloseTo(50 / 1200);
  });
});

describe("vodsOut", () => {
  const now = new Date("2026-12-20T12:00:00Z");

  it("offers Free a plan, and a paid plan the next one up once the month resets", () => {
    expect(vodsOut(1, 1, null, now)).toEqual({ code: "vods_free_spent", allowance: 1 });
    expect(vodsOut(30, 2, null, now)).toEqual({ code: "vods_month_spent", allowance: 30, resets: "2027-01-01T00:00:00.000Z" });
  });

  it("asks a trial to start its plan, and treats a trial that ended as the plan", () => {
    expect(vodsOut(5, 2, "2026-12-24T12:00:00Z", now)).toEqual({ code: "vods_trial_spent", allowance: 5, until: "2026-12-24T12:00:00Z" });
    expect(vodsOut(30, 2, "2026-12-19T12:00:00Z", now).code).toBe("vods_month_spent");
  });
});

describe("a part's start and end on words", () => {
  // "okay chat listen" from 100 s, then quiet, then "see you tomorrow" from 200 s.
  const words = [
    { text: "anyway", start: 98.2, end: 98.9 },
    { text: "Okay", start: 100.3, end: 100.6 },
    { text: "chat,", start: 100.7, end: 101.1 },
    { text: "listen.", start: 101.4, end: 101.9 },
    { text: "see", start: 200.1, end: 200.3 },
    { text: "you", start: 200.4, end: 200.6 },
    { text: "tomorrow!", start: 200.7, end: 201.3 },
  ];
  const texts = (found: ReturnType<typeof edgeWords>) => [found.before.map((word) => word.text), found.edge?.text ?? null, found.after.map((word) => word.text)];

  it("shows the first word a part starts on, and the last it ends on, with the words around them", () => {
    expect(texts(edgeWords(words, "start", 100, 1, 2))).toEqual([["anyway"], "Okay", ["chat,", "listen."]]);
    expect(texts(edgeWords(words, "end", 202, 2, 1))).toEqual([["see", "you"], "tomorrow!", []]);
    expect(edgeWords(words, "start", 150).edge, "nobody talks within ten seconds").toBeNull();
  });

  it("moves an edge one word on or back, to a whole second it isn't on yet", () => {
    expect(nudgeEdge(words, "start", 100, 1)).toBe(101);
    expect(nudgeEdge(words, "start", 101, 1), "the next word said in a later second").toBe(200);
    expect(nudgeEdge(words, "start", 100, -1)).toBe(98);
    expect(nudgeEdge(words, "end", 202, -1), "ends once the word before is said").toBe(201);
    expect(nudgeEdge(words, "end", 201, 1)).toBe(202);
    expect(nudgeEdge(words, "end", 202, 1)).toBeNull();
    expect(nudgeEdge(words, "start", 98, -1)).toBeNull();
  });
});

describe("jsonbBytes", () => {
  it("counts a channel's settings as Postgres prints them, which the 64 KB check reads", () => {
    const settings = { title: "{title} — é", templates: [{ id: "x", opacity: 0.761, hidden: false, missing: [] }], none: null };
    // Checked against Postgres 14: octet_length(settings::jsonb::text).
    const printed = '{"none": null, "title": "{title} — é", "templates": [{"id": "x", "hidden": false, "missing": [], "opacity": 0.761}]}';
    expect(jsonbBytes(settings)).toBe(new TextEncoder().encode(printed).length);
  });

  it("refuses settings past the room the check leaves", () => {
    expect(fitsSettings({ title: "x".repeat(60_000) })).toBe(true);
    expect(fitsSettings({ title: "x".repeat(64_000) })).toBe(false);
  });
});

describe("Auto-publish's rules", () => {
  const VARIETY = [
    { start: 0, end: 15_084, game: "League of Legends" },
    { start: 15_084, end: 16_776, game: "Peel the Earth" },
    { start: 16_776, end: 40_932, game: "League of Legends" },
    { start: 40_932, end: 42_984, game: "Learn to Fly" },
    { start: 42_984, end: 48_060, game: "Just Chatting" },
  ];
  const parts = (auto: Parameters<typeof goesUp>[0], split: "whole" | "category" | "manual" = "whole") => publishParts(48_060, VARIETY, { split, hours: 3, auto }).map(({ start, end, out }) => [start, end, !!out]);

  it("makes the same videos as services/clips/vods.mjs", () => {
    expect(parts({ others: false, except: ["League of Legends"] })).toEqual([[0, 15_084, false], [15_084, 16_776, true], [16_776, 40_932, false], [40_932, 42_984, true], [42_984, 48_060, true]]);
    expect(parts({ except: ["Just Chatting"] })).toEqual([[0, 42_984, false], [42_984, 48_060, true]]);
    expect(parts({ except: ["Chess"] })).toEqual([[0, 24_030, false], [24_030, 48_060, false]]);
    expect(parts({ shortest: 900 }).every(([, , out]) => out)).toBe(true);
    expect(parts({ except: ["Just Chatting"] }, "manual")).toEqual([[0, 24_030, false], [24_030, 48_060, false]]);
  });

  it("keeps each category as it was when the others are turned on or off", () => {
    const known = ["League of Legends", "Just Chatting", "Chess"];
    const without = withCategory(undefined, "Just Chatting", false);
    expect(known.map((game) => goesUp(without, game))).toEqual([true, false, true]);
    const only = withOthers(without, known, false);
    expect([...known, "Something new"].map((game) => goesUp(only, game))).toEqual([true, false, true, false]);
    expect(withOthers(only, known, true).except).toEqual(["Just Chatting"]);
    expect(withCategory(without, "Just Chatting", true).except).toEqual([]);
  });
});
