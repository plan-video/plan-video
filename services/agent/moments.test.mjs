import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";

import { answerFor, contentFor, handleMoments, promptFor, readRequest, rewriteHooks, viralityOf } from "./moments.mjs";
import { json, Refused } from "./handler.mjs";

const words = (...list) => list.map(([text, start, end]) => ({ text, start, end }));

const marks = (all) => ({ hook: all, payoff: all, standalone: all, buzz: all });

const window0 = {
  length: 60,
  words: words(["okay", 2.1, 2.4], ["watch", 2.5, 2.9], ["this", 3.0, 3.3], ["no", 30.2, 30.5], ["way!", 30.6, 31.4]),
  chat: ["KEKW ×20"],
  chatTotal: 80,
  clips: [{ title: "crash", views: 1500 }],
};

test("picks snap to word edges and stay inside their window", () => {
  const request = readRequest({ windows: [window0], count: 5 });
  const { moments } = answerFor({ moments: [{ window: 0, start: 1.8, end: 31.0, ...marks(9), title: "He did not", caption: "", reason: "" }] }, request);
  // A breath before the first word, and a moment after the payoff for the reaction.
  assert.deepEqual(moments.map(({ start, end }) => [start, end]), [[1.9, 32]]);

  const outside = answerFor({ moments: [{ window: 3, start: 0, end: 20, ...marks(10), title: "x", caption: "", reason: "" }] }, request);
  assert.deepEqual(outside.moments, []);

  const late = answerFor({ moments: [{ window: 0, start: 55, end: 200, ...marks(6), title: "x", caption: "", reason: "" }] }, request);
  assert.deepEqual(late.moments.map(({ start, end }) => [start, end]), [[52, 60]]);
});

test("overlapping picks in one window keep the better one, the count holds, and a weak payoff never fills it", () => {
  const request = readRequest({ windows: [window0, window0], count: 2 });
  const pick = (window, start, end, mark) => ({ window, start, end, ...marks(mark), title: `t${mark}`, caption: "", reason: "" });
  const { moments } = answerFor({ moments: [pick(0, 0, 30, 4), pick(0, 10, 40, 8), pick(1, 0, 20, 6), pick(1, 30, 50, 1)] }, request);
  assert.deepEqual(moments.map((moment) => moment.title), ["t8", "t6"]);
  // Room for four, but only two have something to pay off.
  const roomy = readRequest({ windows: [window0, window0], count: 4 });
  assert.deepEqual(answerFor({ moments: [pick(0, 0, 30, 5), pick(0, 31, 60, 8), pick(1, 0, 20, 6), pick(1, 30, 50, 1)] }, roomy).moments.map((moment) => moment.title), ["t8", "t6"]);
  // One point less will do where chat reacted its hardest: here the window's last 30 s.
  const heat = [...Array(6).fill(0.5), ...Array(6).fill(0.97)];
  const ranting = readRequest({ windows: [{ ...window0, clips: [], heat }], count: 4 });
  assert.deepEqual(answerFor({ moments: [pick(0, 2, 20, 5), pick(0, 35, 55, 5)] }, ranting).moments.map((moment) => Math.round(moment.start)), [35]);
});

test("a moment the streamer marked is kept over better ones when the count is full", () => {
  const marked = { ...window0, said: [{ phrase: "clip that", at: 31.5 }, { phrase: "x", at: 900 }] };
  const request = readRequest({ windows: [window0, marked], count: 1 });
  assert.deepEqual(request.windows[1].said, [{ phrase: "clip that", at: 31.5 }]);
  assert.match(promptFor(request), /Marked: the streamer said "clip that" at \[31\.5\]/);
  const typed = readRequest({ windows: [{ ...window0, said: [{ phrase: "!clip ace", at: 20, by: "chat", count: 3 }] }] });
  assert.deepEqual(typed.windows[0].said, [{ phrase: "!clip ace", at: 20, by: "chat", count: 3 }]);
  assert.match(promptFor(typed), /Marked: chat typed "!clip ace" at \[20\.0\], 3 times/);
  const pick = (window, start, end, mark) => ({ window, start, end, ...marks(mark), title: `t${mark}`, caption: "", reason: "" });
  const { moments } = answerFor({ moments: [pick(0, 0, 30, 9), pick(1, 0, 30, 3), pick(1, 31, 50, 2)] }, request);
  assert.deepEqual(moments.map((moment) => [moment.window, moment.title]), [[1, "t3"]]);
});

test("a multi-kill read off the killfeed is named in the prompt and its window keeps a pick when the count is full", () => {
  const request = readRequest({ windows: [window0, { ...window0, kills: [12.4, 15, 19.25, 400] }], count: 1 });
  assert.deepEqual(request.windows[1].kills, [12.4, 15, 19.25]);
  assert.match(promptFor(request), /got 3 kills in a row here, at \[12\.4\], \[15\.0\], \[19\.3\]/);
  const pick = (window, mark, start = 5, end = 30) => ({ window, start, end, ...marks(mark), title: `t${mark}`, caption: "", reason: "" });
  // The multi-kill comes on top of the count, so the other clips keep their place.
  const kept = answerFor({ moments: [pick(0, 9), pick(1, 3)] }, request).moments;
  assert.deepEqual(kept.map((moment) => [moment.window, moment.parts.kills]), [[0, undefined], [1, [50, 50]]]);
  const more = readRequest({ windows: [window0, window0, window0, { ...window0, kills: [12.4, 15, 19.25] }], count: 2 });
  assert.deepEqual(answerFor({ moments: [pick(0, 9), pick(1, 8), pick(2, 7), pick(3, 3)] }, more).moments.map((moment) => moment.window), [0, 3, 1]);
  // A pick in that window that misses the kills scores as any other.
  assert.equal(answerFor({ moments: [pick(1, 3, 25, 50)] }, request).moments[0].parts.kills, undefined);
});

test("a window can point at where chat reacted hardest, and a stretch outside the window is dropped", () => {
  const request = readRequest({ windows: [{ ...window0, focus: { start: 12, end: 32 } }, { ...window0, focus: { start: 50, end: 90 } }, window0] });
  assert.deepEqual(request.windows.map((window) => window.focus), [{ start: 12, end: 32 }, null, null]);
  assert.match(promptFor(request), /Chat reacted hardest from \[12\.0\] to \[32\.0\]/);
  assert.equal(promptFor(request).match(/Chat reacted hardest/g).length, 1);
});

test("virality adds up the model's read, chat's reaction and viewers' clips, in whole parts out of 100", () => {
  const sum = (parts) => Object.values(parts).reduce((total, [points]) => total + points, 0);
  const outOf = (parts) => Object.values(parts).reduce((total, [, of]) => total + of, 0);
  // Without viewer clips on the stream, the model and chat share the 100.
  const best = viralityOf(marks(10), { heat: 1 });
  assert.equal(best.score, 100);
  assert.deepEqual(Object.keys(best.parts), ["hook", "payoff", "standalone", "chat"]);
  assert.equal(viralityOf({ hook: -3, payoff: "x", standalone: null }, { heat: 0.3 }).score, 0);
  assert.equal(viralityOf({ hook: 15, payoff: 12, standalone: 99 }, { heat: 7 }).score, 100);
  // The model's read leads: a funny or relatable moment chat was quiet on outscores a middling one chat went off over.
  assert.ok(viralityOf(marks(8), { heat: 0.5 }).score >= 55);
  assert.ok(viralityOf(marks(8), { heat: 0.5 }).score > viralityOf(marks(4), { heat: 1 }).score);
  // Chat still counts: with the same read, the moment chat went off over scores higher.
  assert.ok(viralityOf(marks(6), { heat: 0.95 }).score > viralityOf(marks(6), { heat: 0.5 }).score);
  // A clip viewers clipped most gets all of viewers' points, and counts as chat's reaction too.
  const clipped = viralityOf(marks(0), { heat: 0, views: 9000, mostViews: 9000 });
  assert.deepEqual(clipped.parts.viewers, [25, 25]);
  assert.equal(clipped.score, 45);
  for (const { score, parts } of [best, clipped, viralityOf({ hook: 7, payoff: 8, standalone: 6 }, { heat: 0.9, views: 40, mostViews: 9000 })]) {
    assert.equal(sum(parts), score);
    assert.equal(outOf(parts), 100);
  }
  const pick = { window: 0, start: 2, end: 31, hook: 7, payoff: 8, standalone: 6, buzz: 9, title: "x", caption: "", reason: "" };
  const { moments } = answerFor({ moments: [pick] }, readRequest({ windows: [window0], count: 1, mostViews: 1500 }));
  // The stream has viewer clips to weigh by, so the model's read is 55 of the 100.
  assert.equal(moments[0].score, 41);
  assert.deepEqual(moments[0].marks, { hook: 7, payoff: 8, standalone: 6, buzz: 9 });
  // Too few to weigh by, they leave their points to the rest, even with a viewer clip in the window.
  const few = answerFor({ moments: [pick] }, readRequest({ windows: [window0], count: 1 })).moments[0];
  assert.deepEqual(Object.keys(few.parts), ["hook", "payoff", "standalone", "chat"]);
  assert.equal(few.score, 54);
});

test("a clip holding a multi-kill never scores below what highlights alone give it, and the rest of Virality adds to it", () => {
  const sum = (parts) => Object.values(parts).reduce((total, [points]) => total + points, 0);
  const outOf = (parts) => Object.values(parts).reduce((total, [, of]) => total + of, 0);
  for (const [kills, score] of [[3, 50], [4, 60], [5, 70]]) {
    const bare = viralityOf(marks(0), { heat: 0, mostViews: 9000, kills });
    assert.equal(bare.score, score);
    assert.deepEqual(bare.parts.kills, [score, score]);
    const read = viralityOf(marks(6), { heat: 0.9, mostViews: 9000, kills });
    assert.ok(read.score > score, `${kills} kills: ${read.score}`);
    assert.equal(sum(read.parts), read.score);
    assert.equal(outOf(read.parts), 100);
  }
  assert.equal(viralityOf(marks(10), { heat: 1, views: 9000, mostViews: 9000, kills: 5 }).score, 100);
  assert.equal(viralityOf(marks(6), { heat: 0.9 }).parts.kills, undefined);
});


test("a window sent without chat's heat, its chat too thin to go by, leaves the 100 to the model's read", () => {
  const quiet = readRequest({ windows: [{ length: 60, words: window0.words }], count: 1, thinChat: true });
  const { moments } = answerFor({ moments: [{ window: 0, start: 2, end: 31, ...marks(6), title: "x", caption: "", reason: "" }] }, quiet);
  assert.equal(moments[0].score, 60);
  assert.deepEqual(Object.keys(moments[0].parts), ["hook", "payoff", "standalone"]);
});

test("a clip viewers clipped most comes first, and a barely watched one doesn't outrank the model's best read", () => {
  const request = readRequest({
    windows: [
      { ...window0, clips: [] },
      { ...window0, clips: [{ title: "lol", views: 40, start: 0, end: 30 }] },
      { ...window0, clips: [{ title: "insane", views: 9000, start: 25, end: 55 }] },
    ],
    count: 3,
    mostViews: 9000,
  });
  const pick = (window, start, end, all) => ({ window, start, end, ...marks(all), title: `w${window}`, caption: "", reason: "" });
  const { moments } = answerFor({ moments: [pick(0, 2, 31, 10), pick(1, 2, 31, 3), pick(2, 30, 31, 2)] }, request);
  assert.deepEqual(moments.map((moment) => moment.window), [2, 0, 1]);
});

test("a stretch viewers replayed most, untitled as YouTube gives it, counts like a viewer clip and reaches the model", () => {
  const request = readRequest({ windows: [{ ...window0, clips: [{ title: "", views: 8520, start: 0, end: 60 }] }], mostViews: 10_000 });
  const pick = { window: 0, start: 2, end: 31, ...marks(7), title: "alien", caption: "", reason: "" };
  const [moment] = answerFor({ moments: [pick] }, request).moments;
  assert.deepEqual(moment.parts.viewers, [25, 25]);
  assert.deepEqual(moment.parts.chat, [20, 20]);
  assert.match(contentFor(request)[1].text, /Viewers replayed it most: \[0\.0\] to \[60\.0\]/);
  assert.doesNotMatch(contentFor(request)[1].text, /""/);
});

test("chat's heat weighs on the order and on which picks the count keeps, but a far better read outweighs it", () => {
  // Chat is quiet for the window's first 30 s and goes off after.
  const heat = [...Array(6).fill(0.1), ...Array(6).fill(0.9)];
  const request = readRequest({ windows: [{ ...window0, clips: [], heat }, { ...window0, clips: [], heat }], count: 2 });
  assert.equal(request.windows[0].heat.length, 12);
  const pick = (window, start, end, all) => ({ window, start, end, ...marks(all), title: `w${window} ${all} at ${start}`, caption: "", reason: "" });
  const { moments } = answerFor({ moments: [pick(0, 2, 20, 7), pick(1, 2, 20, 7), pick(1, 35, 55, 7)] }, request);
  assert.deepEqual(moments.map((moment) => moment.title), ["w1 7 at 35", "w0 7 at 2"]);
  // A funny or relatable moment chat stayed quiet on still beats a middling one chat went off over.
  const better = answerFor({ moments: [pick(0, 2, 20, 9), pick(1, 2, 20, 8), pick(1, 35, 55, 6)] }, request);
  assert.deepEqual(better.moments.map((moment) => moment.title), ["w0 9 at 2", "w1 8 at 2"]);
  // Heat that isn't a list of numbers from 0 to 1 is dropped rather than trusted.
  assert.deepEqual(readRequest({ windows: [{ ...window0, heat: [0.5, "x", 7] }] }).windows[0].heat, [0.5, 0, 1]);
  assert.deepEqual(readRequest({ windows: [window0] }).windows[0].heat, []);
});

test("hooks cut short keep the first titles, and the call still counts at Sonnet's price", async () => {
  const request = readRequest({ windows: [window0], count: 1 });
  const { moments } = answerFor({ moments: [{ window: 0, start: 2, end: 31, ...marks(8), title: "First try", caption: "", reason: "" }] }, request);
  const create = async () => ({ content: [{ type: "text", text: '{"hooks":[{"clip":0,"ideas":["a"],"hook":"Half' }], stop_reason: "max_tokens", usage: { input_tokens: 1000, output_tokens: 100 } });
  assert.equal(await rewriteHooks(moments, request, create), 20 * (1000 + 5 * 100));
  assert.equal(moments[0].title, "First try");
});

test("a stream with nothing said is refused before the model is asked", () => {
  assert.throws(() => readRequest({ windows: [{ ...window0, words: [] }] }), (error) => error instanceof Refused && error.status === 422);
});

const SUPABASE = "https://db.test";
const tokenFor = (id) => `h.${Buffer.from(JSON.stringify({ sub: id })).toString("base64url")}.s`;
const idOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).sub;

test("windows go to Haiku six at a time, a group it refuses is left out, and Sonnet writes the hooks again from plan.video's own day, never anyone's cap", async (t) => {
  const asked = [];
  const hooked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("http://127.0.0.1")) return real(input, init);
    if (url === `${SUPABASE}/auth/v1/user`) return Response.json({ id: idOf(new Headers(init.headers).get("authorization").slice(7)) });
    if (url.startsWith(`${SUPABASE}/rest/v1/user_data?`)) return Response.json([{ access_level: 2 }]);
    if (url.startsWith("https://api.anthropic.com/v1/messages")) {
      const body = JSON.parse(init.body);
      if (body.system.startsWith("You write the hook")) {
        hooked.push({ model: body.model, content: body.messages[0].content });
        // The third clip's hook comes back empty, so it keeps its first title.
        const hooks = [...body.messages[0].content.matchAll(/<clip id="(\d+)"/g)].map((match) => ({ clip: Number(match[1]), ideas: [], hook: match[1] === "2" ? " " : `hook ${match[1]}` }));
        return Response.json({ id: "msg_hooks", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: JSON.stringify({ hooks }) }], stop_reason: "end_turn", usage: { input_tokens: 2000, output_tokens: 0 } });
      }
      const ids = [...JSON.stringify(body.messages).matchAll(/<window id=\\"(\d+)\\"/g)].map((match) => Number(match[1]));
      asked.push({ model: body.model, fallbacks: body.fallbacks, ids });
      const refused = ids.includes(6);
      return Response.json({
        id: `msg_${asked.length}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: refused ? [] : [{ type: "text", text: JSON.stringify({ moments: ids.map((window) => ({ window, start: 2, end: 31, ...marks(8), title: `Window ${window}`, caption: "", reason: "" })) }) }],
        stop_reason: refused ? "refusal" : "end_turn",
        usage: { input_tokens: 60_000, output_tokens: 0 },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  t.after(() => (globalThis.fetch = real));

  const env = { anthropicKey: "k", supabaseUrl: SUPABASE, supabaseAnonKey: "a", requireInvite: false, momentsBudget: "150000", siteBudget: "300000", hooksBudget: "50000" };
  const server = createServer((req, res) => {
    handleMoments(req, res, env).catch((error) => json(res, error instanceof Refused ? error.status : 500, { error: String(error?.message ?? error) }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const send = (who = "u-haiku") =>
    new Promise((resolve, reject) => {
      const body = JSON.stringify({ windows: Array.from({ length: 7 }, () => window0), count: 30 });
      const req = request(`http://127.0.0.1:${server.address().port}/api/agent/moments`, { method: "POST", headers: { authorization: `Bearer ${tokenFor(who)}`, "content-type": "application/json" } }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
      });
      req.on("error", reject);
      req.end(body);
    });

  const first = await send();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.moments.map((moment) => moment.window).sort(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(asked.map((call) => call.ids.length).sort(), [1, 6]);
  assert.equal(hooked.length, 1);
  assert.equal(hooked[0].model, "claude-sonnet-5-5");
  assert.match(hooked[0].content, /First try: Window 0\nSaid:\n\[2\.1\] okay watch this/);
  assert.deepEqual(first.body.moments.map((moment) => moment.title).sort(), ["Window 2", "hook 0", "hook 1", "hook 3", "hook 4", "hook 5"]);
  assert.ok(asked.every((call) => call.model === "claude-haiku-5-5" && call.fallbacks === undefined));
  // Haiku's 120k of the person's 150k: Sonnet's 40k a scan would have spent their day.
  assert.equal((await send()).status, 200);
  assert.equal(hooked.length, 2);
  const third = await send();
  assert.equal(third.status, 429);
  assert.match(third.body.error, /today's limit for finding clips/);
  // Sonnet's day (80k of 50k) is spent and the site's isn't (240k of 300k): clips are still found, with Haiku's titles.
  const other = await send("u-other");
  assert.equal(other.status, 200, JSON.stringify(other.body));
  assert.equal(hooked.length, 2);
  assert.deepEqual(other.body.moments.map((moment) => moment.title).sort(), ["Window 0", "Window 1", "Window 2", "Window 3", "Window 4", "Window 5"]);
});

test("a full scan's request, every window with a busy frame sheet and a minute of talk, is read whole", async (t) => {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("http://127.0.0.1")) return real(input, init);
    if (url === `${SUPABASE}/auth/v1/user`) return Response.json({ id: "u-big-scan" });
    if (url.startsWith(`${SUPABASE}/rest/v1/user_data?`)) return Response.json([{ access_level: 2 }]);
    if (url.startsWith("https://api.anthropic.com/v1/messages")) {
      const ids = [...JSON.stringify(JSON.parse(init.body).messages).matchAll(/<window id=\\"(\d+)\\"/g)].map((match) => Number(match[1]));
      const moments = ids.map((window) => ({ window, start: 2, end: 31, ...marks(8), title: `Window ${window}`, caption: "", reason: "" }));
      return Response.json({ id: "msg", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: JSON.stringify({ moments }) }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 0 } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  t.after(() => (globalThis.fetch = real));
  const env = { anthropicKey: "k", supabaseUrl: SUPABASE, supabaseAnonKey: "a", requireInvite: false };
  const server = createServer((req, res) => {
    handleMoments(req, res, env).catch((error) => json(res, error instanceof Refused ? error.status : 500, { error: String(error?.message ?? error) }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  // A sheet of a busy game is up to ~120,000 base64 characters; the clips service sends up to 36 windows.
  const talk = Array.from({ length: 300 }, (_, i) => ({ text: "word", start: i * 0.2, end: i * 0.2 + 0.15, speaker: "A" }));
  const scan = { ...window0, words: talk, frames: { image: `/9j/${"A".repeat(120_000)}`, every: 5 } };
  const body = JSON.stringify({ windows: Array.from({ length: 36 }, () => scan), count: 10 });
  assert.ok(Buffer.byteLength(body) > 4 * 1024 * 1024);
  const answer = await new Promise((resolve, reject) => {
    const req = request(`http://127.0.0.1:${server.address().port}/api/agent/moments`, { method: "POST", headers: { authorization: `Bearer ${tokenFor("u-big-scan")}`, "content-type": "application/json" } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode, text }));
    });
    req.on("error", reject);
    req.end(body);
  });
  assert.equal(answer.status, 200, answer.text);
});

test("a window's frames reach the model as a picture right after it, and anything else is left out", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
  const request = readRequest({
    windows: [
      { ...window0, frames: { image: jpeg, every: 5 } },
      { ...window0, frames: { image: "<svg onload=x>", every: 5 } },
      { ...window0, frames: { image: "A".repeat(400_000), every: 5 } },
    ],
  });
  assert.deepEqual(request.windows.map((window) => window.frames), [{ image: jpeg, every: 5 }, null, null]);
  const content = contentFor(request);
  const at = content.findIndex((block) => block.type === "image");
  assert.deepEqual(content[at].source, { type: "base64", media_type: "image/jpeg", data: jpeg });
  assert.match(content[at - 1].text, /window 0.*every 5 seconds/s);
  assert.match(content[at - 2].text, /<window id="0"/);
  assert.equal(content.filter((block) => block.type === "image").length, 1);
});

test("a chat line cut in the middle of an emoji still makes a request the API can read", () => {
  // chatSummary cuts lines at 80 characters, which can leave half of an emoji's surrogate pair.
  const cut = `${"x".repeat(79)}😂😂`.slice(0, 80);
  const request = readRequest({ windows: [{ ...window0, chat: [`${cut} ×40`] }] });
  const body = JSON.stringify(contentFor(request));
  assert.equal(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i.test(body), false, "a lone high surrogate");
  assert.equal(body.isWellFormed(), true);
});
