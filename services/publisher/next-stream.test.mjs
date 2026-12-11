import assert from "node:assert/strict";
import test from "node:test";

import { createNextStreams, freshStream } from "./next-stream.mjs";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const hours = (n) => n * 60 * 60_000;
const at = (ms) => new Date(ms).toISOString();
const broadcast = (id, startedHoursAgo, lengthHours, extra = {}) => ({ id, title: `stream ${id}`, createdAt: at(NOW - hours(startedHoursAgo)), lengthSeconds: lengthHours * 3600, status: "RECORDED", ...extra });

/** Twitch's answer for the scanned broadcast: when it started, and its channel's latest broadcasts. */
function twitch(answers) {
  const asked = [];
  const fetchImpl = async (_url, { body }) => {
    const stream = JSON.parse(body).query.match(/video\(id: "(\d+)"\)/)[1];
    asked.push(stream);
    const answer = answers[stream];
    if (answer === "down") return new Response("", { status: 503 });
    return Response.json({ data: { video: answer ?? null } });
  };
  return { fetchImpl, asked };
}
const channel = (videos, scannedHoursAgo = 72) => ({ createdAt: at(NOW - hours(scannedHoursAgo)), owner: { login: "nightowlplays", displayName: "NightOwlPlays", videos: { edges: videos.map((node) => ({ node })) } } });

test("picks the newest broadcast that ended after the scan, not the scanned one, a live one or one that ended too long ago", () => {
  const person = { stream: "100", scanned_at: at(NOW - hours(48)) };
  const of = (videos) => freshStream({ scannedAt: at(NOW - hours(72)), videos }, person, NOW)?.id ?? null;
  assert.equal(of([broadcast("100", 72, 3), broadcast("101", 10, 4), broadcast("102", 5, 3)]), "102");
  assert.equal(of([broadcast("103", 1, 0.5, { status: "RECORDING" }), broadcast("101", 10, 4)]), "101");
  assert.equal(of([broadcast("101", 20, 4)]), null, "ended 16 hours ago");
  // A broadcast that started before they scanned (they picked an older one) isn't new to them.
  assert.equal(of([broadcast("101", 50, 40)]), null);
  assert.equal(of([broadcast("100", 72, 3)]), null);
});

test("emails a person whose channel just finished a stream, with that stream in the link, once", async () => {
  const sent = [];
  const noted = [];
  const person = { user_id: "u1", email: "sam@example.com", name: "Sam Rivera", stream: "100", scanned_at: at(NOW - hours(48)), attempts: 0 };
  let args;
  const db = {
    async rpc(name, given) {
      assert.equal(name, "publisher_next_streams_due");
      args = given;
      return [person];
    },
    async upsert(table, row) {
      noted.push({ table, row });
    },
  };
  const { fetchImpl } = twitch({ 100: channel([broadcast("102", 5, 3, { title: "ranked grind  until <diamond> & beyond" }), broadcast("100", 72, 3)]) });
  const mailer = { async send(email) { sent.push(email); return "sent"; } };
  await createNextStreams({ db, mailer, fetchImpl, publicUrl: "https://clips.example.com/", now: () => NOW, log: { error() {} } }).send();

  assert.equal(args.since, at(NOW - hours(30 * 24)));
  assert.equal(args.checked_before, at(NOW - 10 * 60_000));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, "next-stream-u1");
  assert.equal(sent[0].subject, "NightOwlPlays just finished a stream");
  const link = "https://clips.example.com/dashboard?dashboard=clips&link=https%3A%2F%2Fwww.twitch.tv%2Fvideos%2F102";
  assert.match(sent[0].text, /^Hi Sam,\n\nNightOwlPlays just finished streaming: "ranked grind until <diamond> & beyond"\./);
  assert.ok(sent[0].text.includes(`Clip this stream: ${link}\n`));
  assert.ok(sent[0].text.includes("Turn them off: https://clips.example.com/dashboard?dashboard=emails\n"));
  assert.ok(sent[0].html.includes(`href="${link.replaceAll("&", "&amp;")}"`));
  assert.ok(sent[0].html.includes("ranked grind until &lt;diamond&gt; &amp; beyond"));
  assert.ok(sent[0].html.includes('src="https://clips.example.com/email/next-stream/1/hero.jpg"'));
  assert.deepEqual(noted, [{ table: "next_stream_emails", row: { user_id: "u1", attempts: 1, sent_at: at(NOW) } }]);
});

test("notes the check and sends nothing when the channel hasn't streamed again, the broadcast is gone or Twitch is down", async () => {
  const people = ["1", "2", "3"].map((stream) => ({ user_id: `u${stream}`, email: `${stream}@example.com`, name: "", stream, scanned_at: at(NOW - hours(48)), attempts: 0 }));
  const noted = [];
  const errors = [];
  const db = { async rpc() { return people; }, async upsert(table, row) { noted.push(row); } };
  const { fetchImpl, asked } = twitch({ 1: channel([broadcast("1", 72, 3)]), 3: "down" });
  const mailer = { async send() { throw new Error("nothing should be sent"); } };
  await createNextStreams({ db, mailer, fetchImpl, now: () => NOW, log: { error: (line) => errors.push(line) } }).send();

  assert.deepEqual(asked, ["1", "2", "3"]);
  assert.deepEqual(noted, people.map((person) => ({ user_id: person.user_id, checked_at: at(NOW) })));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Twitch didn't answer for 1 next-stream check/);
});
