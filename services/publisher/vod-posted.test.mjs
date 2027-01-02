import assert from "node:assert/strict";
import test from "node:test";

import { MAX_TRIES } from "./once-emails.mjs";
import { WITHIN_MS, composeVodPosted, createVodPosted } from "./vod-posted.mjs";

const T0 = Date.parse("2027-01-02T18:00:00Z");

const video = (n, extra = {}) => ({ title: `Ranked | Part ${n}`, privacy: "public", seconds: 9262, url: `https://www.youtube.com/watch?v=v${n}`, note: null, ...extra });
const stream = (extra = {}) => ({ parts: ["p1", "p2"], user_id: "u1", email: "zoxi@example.com", channel_id: "c1", vod: "2956820085", channel: "Zoxi", title: "Ranked all day", account: "zoxivods", videos: [video(1), video(2)], attempts: 0, ...extra });

/** Like publisher_vod_posted_due: a stream is due until its videos are noted as sent. */
function setup({ due, outcome = () => "sent" }) {
  const noted = new Map();
  const asked = [];
  const db = {
    async rpc(name, args) {
      assert.equal(name, "publisher_vod_posted_due");
      asked.push(args);
      return due.filter((one) => !one.parts.some((id) => noted.get(id)?.sent_at)).map((one) => ({ ...one, attempts: noted.get(one.parts[0])?.attempts ?? 0 }));
    },
    async upsert(table, rows, conflict) {
      assert.equal(`${table}:${conflict}`, "vod_posted_emails:part_id");
      for (const row of rows) noted.set(row.part_id, row);
    },
  };
  const emails = [];
  const mailer = {
    async send(email) {
      emails.push(email);
      return outcome(email);
    },
  };
  const unsubscribe = { headers: (person, kind) => ({ "List-Unsubscribe": `<${person}:${kind}>` }) };
  return { noted, asked, emails, posted: createVodPosted({ db, mailer, unsubscribe, now: () => T0, log: { error() {} } }) };
}

test("a stream's videos come as one email, once, with their own unsubscribe", async () => {
  const { noted, asked, emails, posted } = setup({ due: [stream()] });
  assert.equal(await posted.send(), 1);
  assert.equal(asked[0].since, new Date(T0 - WITHIN_MS).toISOString());
  assert.deepEqual(emails[0].headers, { "List-Unsubscribe": "<u1:posted>" });
  assert.deepEqual([...noted.keys()], ["p1", "p2"]);
  assert.equal(noted.get("p2").sent_at, new Date(T0).toISOString());
  assert.equal(await posted.send(), 0);
});

test("one Resend can't take yet is tried again under the same short key, then let go", async () => {
  const parts = Array.from({ length: 50 }, () => "0b9e1c6e-7f5e-4a52-9a57-3f2f6f6b0c11");
  const { emails, posted } = setup({ due: [stream({ parts })], outcome: () => "retry" });
  for (let pass = 0; pass <= MAX_TRIES; pass++) await posted.send();
  assert.equal(emails.length, MAX_TRIES);
  assert.equal(new Set(emails.map((email) => email.key)).size, 1);
  assert.ok(emails[0].key.length <= 256);
});

test("several videos are listed with their links, and the button opens the stream in VOD Studio", () => {
  const email = composeVodPosted(stream({ title: "<b>Ranked</b>", videos: [video(1), video(2, { privacy: "unlisted", seconds: 3600 })] }));
  assert.equal(email.subject, "2 videos from “<b>Ranked</b>” are on YouTube");
  assert.match(email.text, /^VOD Studio put these videos from Zoxi's stream on @zoxivods\./);
  assert.match(email.text, /Ranked \| Part 1\n2 h 34 min · Public\nhttps:\/\/www\.youtube\.com\/watch\?v=v1\n/);
  assert.match(email.text, /\n1 h · Unlisted, only people with the link can see it\n/);
  assert.match(email.text, /Open VOD Studio: https:\/\/plan\.video\/dashboard\?dashboard=vods&channel=c1&stream=2956820085\n/);
  assert.doesNotMatch(email.html, /<b>Ranked/);
});

test("one video is named in the subject and opens on YouTube", () => {
  const email = composeVodPosted(stream({ parts: ["p1"], videos: [video(1)] }));
  assert.equal(email.subject, "“Ranked | Part 1” is on YouTube");
  assert.match(email.html, /href="https:\/\/www\.youtube\.com\/watch\?v=v1"[^>]*><span[^>]*><span[^>]*>Watch on YouTube/);
});

test("a video YouTube kept private says so, not that it's public", () => {
  const email = composeVodPosted(stream({ parts: ["p1"], videos: [video(1, { note: "private" })] }));
  assert.match(email.text, /\n2 h 34 min\nYouTube kept it private\. Change that in YouTube Studio\.\n/);
  assert.doesNotMatch(email.text, /Public/);
});
