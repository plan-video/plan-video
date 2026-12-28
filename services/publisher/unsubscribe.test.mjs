import assert from "node:assert/strict";
import test from "node:test";

import { createMailer } from "./notices.mjs";
import { createTrialThanks } from "./trial-thanks.mjs";
import { createUnsubscribe } from "./unsubscribe.mjs";

const KEY = Buffer.alloc(32, 7).toString("base64");
const ADA = "0b6f3c1e-8f2a-4d6b-9c1e-2a3b4c5d6e7f";

function setup({ upsert } = {}) {
  const saved = [];
  const db = { async upsert(table, row, conflict) { if (upsert) return upsert(); saved.push({ table, row, conflict }); } };
  return { saved, unsubscribe: createUnsubscribe({ db, key: KEY, publicUrl: "https://plan.test/", log: { error() {} } }) };
}

async function hit(unsubscribe, method, url) {
  const res = { status: 0, headers: {}, body: "", writeHead(status, headers = {}) { this.status = status; this.headers = headers; }, end(body = "") { this.body = body; } };
  await unsubscribe.handle({ method, url, resume() {} }, res);
  return res;
}

const pathOf = (link) => link.slice("https://plan.test".length);

test("a mail app's one-click POST turns off only that kind of email, for only that person", async () => {
  const { saved, unsubscribe } = setup();
  const res = await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "clips")));
  assert.equal(res.status, 200);
  assert.deepEqual(saved, [{ table: "user_data", row: { id: ADA, clips_ready_email: "never" }, conflict: "id" }]);
  await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "posts")));
  await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "notes")));
  await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "vods")));
  await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "updates")));
  assert.deepEqual(saved.slice(1).map((entry) => entry.row), [
    { id: ADA, post_alerts_enabled: false },
    { id: ADA, founder_notes_enabled: false },
    { id: ADA, vod_review_enabled: false },
    { id: ADA, product_updates_enabled: false },
  ]);
});

test("opening the link turns nothing off, because link checkers open every link: it goes to the settings", async () => {
  const { saved, unsubscribe } = setup();
  const res = await hit(unsubscribe, "GET", pathOf(unsubscribe.link(ADA, "posts")));
  assert.equal(res.status, 303);
  assert.equal(res.headers.Location, "https://plan.test/dashboard?dashboard=emails");
  assert.deepEqual(saved, []);
});

test("a link that wasn't signed here, or was changed to another person or kind, turns nothing off", async () => {
  const { saved, unsubscribe } = setup();
  const link = pathOf(unsubscribe.link(ADA, "clips"));
  const other = "1b6f3c1e-8f2a-4d6b-9c1e-2a3b4c5d6e7f";
  for (const url of [link.replace(ADA, other), link.replace("k=clips", "k=posts"), link.replace(/s=[^&]+/, "s=AAAAAAAAAAAAAAAAAAAAAA"), link.replace(/&s=[^&]+/, ""), "/api/publisher/unsubscribe"]) {
    assert.equal((await hit(unsubscribe, "POST", url)).status, 400);
  }
  const elsewhere = createUnsubscribe({ db: {}, key: Buffer.alloc(32, 8).toString("base64"), publicUrl: "https://plan.test" });
  assert.equal((await hit(unsubscribe, "POST", pathOf(elsewhere.link(ADA, "clips")))).status, 400);
  assert.deepEqual(saved, []);
});

test("a save that fails says so, so the mail app can try again", async () => {
  const { unsubscribe } = setup({ upsert: () => Promise.reject(new Error("down")) });
  assert.equal((await hit(unsubscribe, "POST", pathOf(unsubscribe.link(ADA, "notes")))).status, 503);
});

test("each email carries its person's one-click link in the headers Resend sends", async () => {
  const { unsubscribe } = setup();
  const bodies = [];
  const fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true }; };
  const mailer = createMailer({ apiKey: "re_test", from: "plan.video <hello@plan.test>", fetch });
  const db = { async rpc() { return [{ user_id: ADA, email: "ada@example.com", name: "Ada", attempts: 0 }]; }, async upsert() {} };
  await createTrialThanks({ db, mailer, unsubscribe, publicUrl: "https://plan.test" }).send();
  assert.deepEqual(bodies[0].headers, {
    "List-Unsubscribe": `<${unsubscribe.link(ADA, "notes")}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
  await mailer.send({ to: "ada@example.com", subject: "s", text: "t", key: "k" });
  assert.equal("headers" in bodies[1], false);
});
