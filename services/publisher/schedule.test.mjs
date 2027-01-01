import assert from "node:assert/strict";
import test from "node:test";

import { UPLOAD_AHEAD_MS, dueAtOf, matchesRecurrence, momentOf, nextRunAfter, runsBetween } from "./schedule.mjs";

const at = (text) => Date.parse(text);

test("a post's time is read in its own zone", () => {
  assert.equal(momentOf("2026-10-12", "18:00", "Europe/Amsterdam"), at("2026-10-12T16:00:00Z"));
  assert.equal(momentOf("2026-12-12", "18:00", "Europe/Amsterdam"), at("2026-12-12T17:00:00Z"));
  assert.equal(momentOf("2026-10-12", "18:00", "America/New_York"), at("2026-10-12T22:00:00Z"));
});

test("a time skipped by the clocks going forward lands just after", () => {
  // 02:30 doesn't exist in Amsterdam on 29 March 2026.
  assert.equal(momentOf("2026-03-29", "02:30", "Europe/Amsterdam"), at("2026-03-29T01:30:00Z"));
});

test("a skipped time goes out just after the change, the same way on both sides of UTC", () => {
  const local = (time, zone) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(time);
  assert.equal(momentOf("2027-03-14", "02:30", "America/New_York"), at("2027-03-14T07:30:00Z"));
  assert.equal(local(momentOf("2027-03-14", "02:30", "America/New_York"), "America/New_York"), "14, 03:30");
  assert.equal(local(momentOf("2027-03-14", "02:00", "America/Los_Angeles"), "America/Los_Angeles"), "14, 03:00");
  assert.equal(local(momentOf("2027-03-14", "02:59", "America/Chicago"), "America/Chicago"), "14, 03:59");
  assert.equal(local(momentOf("2027-03-28", "02:30", "Europe/Amsterdam"), "Europe/Amsterdam"), "28, 03:30");
  assert.equal(local(momentOf("2026-10-04", "02:15", "Australia/Lord_Howe"), "Australia/Lord_Howe"), "04, 02:45");
});

test("a time on either side of a change, or one that comes twice, stays as it was", () => {
  // The hour clocks go back: America's goes out the first time, Europe's the second.
  assert.equal(momentOf("2026-11-01", "01:30", "America/New_York"), at("2026-11-01T05:30:00Z"));
  assert.equal(momentOf("2026-10-25", "02:30", "Europe/Amsterdam"), at("2026-10-25T01:30:00Z"));
  // Around the jump.
  assert.equal(momentOf("2027-03-14", "01:59", "America/New_York"), at("2027-03-14T06:59:00Z"));
  assert.equal(momentOf("2027-03-14", "03:00", "America/New_York"), at("2027-03-14T07:00:00Z"));
  assert.equal(momentOf("2027-03-28", "01:59", "Europe/Amsterdam"), at("2027-03-28T00:59:00Z"));
  assert.equal(momentOf("2027-03-28", "03:00", "Europe/Amsterdam"), at("2027-03-28T01:00:00Z"));
});

test("a one-off post is due once, inside the window only", () => {
  const post = { day: "2026-10-12", start: "18:00", timeZone: "Europe/Amsterdam", recurrence: null };
  assert.deepEqual(runsBetween(post, "UTC", at("2026-10-12T15:59:00Z"), at("2026-10-12T16:00:00Z")), [{ occurrence: "once", dueAt: at("2026-10-12T16:00:00Z") }]);
  assert.deepEqual(runsBetween(post, "UTC", at("2026-10-12T16:00:00Z"), at("2026-10-12T17:00:00Z")), []);
  assert.deepEqual(runsBetween(post, "UTC", at("2026-10-12T15:00:00Z"), at("2026-10-12T15:59:59Z")), []);
});

test("the account's zone is used when the post has none, and UTC when that's unknown", () => {
  const post = { day: "2026-10-12", start: "09:00", recurrence: null };
  assert.equal(dueAtOf(post, "Asia/Tokyo", "once"), at("2026-10-12T00:00:00Z"));
  assert.equal(dueAtOf(post, "Not/AZone", "once"), at("2026-10-12T09:00:00Z"));
});

test("all-day posts count from the start of their day", () => {
  const post = { day: "2026-10-12", start: "13:00", allDay: true, timeZone: "UTC" };
  assert.equal(dueAtOf(post, "UTC", "once"), at("2026-10-12T00:00:00Z"));
});

test("a repeating post runs on its cadence, minus skipped days and after its end", () => {
  const post = {
    day: "2026-10-05",
    start: "10:00",
    timeZone: "UTC",
    recurrence: "every:1:week",
    recurrenceExceptions: ["2026-10-12"],
    recurrenceEnd: "2026-10-26",
  };
  const runs = runsBetween(post, "UTC", at("2026-10-01T00:00:00Z"), at("2026-11-30T00:00:00Z"));
  assert.deepEqual(runs.map((run) => run.occurrence), ["2026-10-05", "2026-10-19", "2026-10-26"]);
  assert.equal(dueAtOf(post, "UTC", "2026-10-12"), null);
  assert.equal(dueAtOf(post, "UTC", "2026-10-19"), at("2026-10-19T10:00:00Z"));
  assert.equal(dueAtOf(post, "UTC", "once"), null);
});

test("weekday and monthly cadences", () => {
  assert.equal(matchesRecurrence("weekday", "2026-10-10", "2026-10-01"), false); // Saturday
  assert.equal(matchesRecurrence("weekday", "2026-10-12", "2026-10-01"), true);
  assert.equal(matchesRecurrence("every:1:month", "2026-02-28", "2026-01-31"), true);
  assert.equal(matchesRecurrence("every:2:day", "2026-10-03", "2026-10-01"), true);
  assert.equal(matchesRecurrence("every:2:day", "2026-10-02", "2026-10-01"), false);
  assert.equal(matchesRecurrence("friday", "2026-10-16", "2026-10-02"), true);
});

test("a series looked at from long before its first day starts counting there", () => {
  const post = { day: "2026-10-12", start: "09:00", timeZone: "UTC", recurrence: "every:1:day" };
  assert.deepEqual(
    runsBetween(post, "UTC", 0, at("2026-10-13T09:00:00Z")).map((run) => run.occurrence),
    ["2026-10-12", "2026-10-13"],
  );
});

test("a post's next run is the first one the schedule gives after the moment, for every kind of post", async () => {
  const { nextRunAfter } = await import("./schedule.mjs");
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const zones = ["Europe/Amsterdam", "America/New_York", "Asia/Kathmandu", "Australia/Lord_Howe", "UTC", "Pacific/Apia", "America/Sao_Paulo"];
  const cadences = [null, null, "weekday", "monday", "sunday", "every:1:day", "every:3:day", "every:1:week", "every:2:week", "every:1:month", "every:3:month", "every:12:month", "nonsense"];
  const day = (offset) => new Date(Date.UTC(2026, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
  for (let i = 0; i < 3000; i++) {
    const first = Math.floor(random() * 700);
    const post = {
      day: day(first),
      start: `${String(Math.floor(random() * 24)).padStart(2, "0")}:${pick(["00", "15", "30", "59"])}`,
      allDay: random() < 0.1,
      timeZone: random() < 0.9 ? pick(zones) : undefined,
      recurrence: pick(cadences),
      recurrenceExceptions: random() < 0.3 ? [day(first + 1), day(first + 7), day(first + 31)] : [],
      recurrenceEnd: random() < 0.3 ? day(first + Math.floor(random() * 400)) : random() < 0.05 ? ["not", "a", "day"] : null,
    };
    const after = Date.UTC(2026, 0, 1) + Math.floor(random() * 900) * 86_400_000 + Math.floor(random() * 86_400_000);
    // Compared over the next 400 days; past those, it may only give a later run or none.
    const window = after + 400 * 86_400_000;
    const [expected] = runsBetween(post, "Europe/Amsterdam", after, window);
    const next = nextRunAfter(post, "Europe/Amsterdam", after);
    const said = JSON.stringify({ post, after: new Date(after).toISOString(), next });
    if (expected) assert.equal(next, expected.dueAt, said);
    else assert.ok(next === null || next > window, said);
  }
});

test("a post in a year the database can't read back has no run, whatever its zone or cadence", async () => {
  const { nextRunAfter } = await import("./schedule.mjs");
  const after = at("2026-10-12T12:00:00Z");
  assert.equal(nextRunAfter({ day: "9999-12-31", start: "23:59", timeZone: "Etc/GMT+12", recurrence: null }, "UTC", after), null);
  assert.equal(nextRunAfter({ day: "9999-12-30", start: "09:00", recurrence: "every:1:day" }, "UTC", after), null);
  assert.equal(nextRunAfter({ day: "2026-10-01", start: "09:00", recurrence: "every:1:day", recurrenceEnd: "0999-12-31" }, "UTC", after), null, "an end long past is still an end");
  assert.equal(nextRunAfter({ day: "2026-10-01", start: "09:00", recurrence: "every:1:day", recurrenceEnd: "9999-12-31" }, "UTC", after), at("2026-10-13T09:00:00Z"));
});

test("a post's next run: none for a post with no time, one past, or a series that ended", async () => {
  const { nextRunAfter } = await import("./schedule.mjs");
  const after = at("2026-10-12T12:00:00Z");
  assert.equal(nextRunAfter({ day: "2026-10-12", start: "13:00", recurrence: null }, "UTC", after), at("2026-10-12T13:00:00Z"));
  assert.equal(nextRunAfter({ day: "2026-10-12", start: "12:00", recurrence: null }, "UTC", after), null, "a run at the moment itself is planned by now");
  assert.equal(nextRunAfter({ day: "2026-10-12", start: "nope", recurrence: null }, "UTC", after), null);
  assert.equal(nextRunAfter({ day: ["2026-10-12"], start: "13:00", recurrence: null }, "UTC", after), null);
  assert.equal(nextRunAfter({ day: "2026-10-01", start: "09:00", recurrence: "every:1:day", recurrenceEnd: "2026-10-11" }, "UTC", after), null);
  assert.equal(nextRunAfter({ day: "2026-10-01", start: "09:00", recurrence: "every:1:day", recurrenceEnd: "2026-10-13" }, "UTC", after), at("2026-10-13T09:00:00Z"));
  assert.equal(nextRunAfter({ day: "2026-10-01", start: "09:00", recurrence: "every:99:month" }, "UTC", after), at("2035-01-01T09:00:00Z"));
});

test("a YouTube video that uploads ahead is planned before its time, never before it was given that time", () => {
  const slot = at("2026-12-18T06:00:00Z");
  const post = { day: "2026-12-18", start: "06:00", timeZone: "UTC", platforms: ["youtube"], uploadAhead: true, sendFrom: "2026-12-17T12:00:00Z" };
  const plannedAt = slot - UPLOAD_AHEAD_MS;
  assert.deepEqual(runsBetween(post, "UTC", plannedAt - 1, plannedAt), [{ occurrence: "once", dueAt: slot }]);
  assert.deepEqual(runsBetween(post, "UTC", plannedAt, slot), []);
  assert.equal(nextRunAfter(post, "UTC", at("2026-12-17T12:00:00Z")), plannedAt);
  // YouTube can't hold an unlisted video back: it's there for anyone with the link as soon as it's up.
  assert.deepEqual(runsBetween({ ...post, youtube: { privacy: "unlisted" } }, "UTC", slot - 1, slot), [{ occurrence: "once", dueAt: slot }]);
  assert.deepEqual(runsBetween({ ...post, youtube: { privacy: "private" } }, "UTC", plannedAt - 1, plannedAt), [{ occurrence: "once", dueAt: slot }]);
  // Timed less than the lead before its slot: planned as soon as it was timed.
  const soon = { ...post, sendFrom: "2026-12-18T04:00:00Z" };
  assert.deepEqual(runsBetween(soon, "UTC", at("2026-12-18T03:59:59Z"), at("2026-12-18T04:00:00Z")), [{ occurrence: "once", dueAt: slot }]);
  assert.equal(nextRunAfter(soon, "UTC", at("2026-12-18T03:00:00Z")), at("2026-12-18T04:00:00Z"));
  // Timed after its slot had passed: like any post, only at its own time, which the window already left.
  const past = { ...post, sendFrom: "2026-12-18T07:00:00Z" };
  assert.equal(nextRunAfter(past, "UTC", at("2026-12-18T07:00:00Z")), null);
});

test("only a one-off post to YouTube alone uploads ahead", () => {
  const slot = at("2026-12-18T06:00:00Z");
  const post = { day: "2026-12-18", start: "06:00", timeZone: "UTC", platforms: ["youtube"], uploadAhead: true, sendFrom: "2026-12-17T12:00:00Z" };
  for (const other of [{ platforms: ["youtube", "tiktok"] }, { recurrence: "every:1:day" }, { uploadAhead: "yes" }, { uploadAhead: false }]) {
    const plain = { ...post, ...other };
    assert.equal(nextRunAfter(plain, "UTC", at("2026-12-17T12:00:00Z")), slot, JSON.stringify(other));
  }
});
