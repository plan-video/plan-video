import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";

import { commandsOf, handleTwitch } from "./handler.mjs";
import { SETTINGS } from "./store.mjs";

const env = { clientId: "c", clientSecret: "s", publicUrl: "https://plan.video", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
const REDIRECT = "https://plan.video/twitch/callback";

function request(path, body, { method = body ? "POST" : "GET", user = "u1" } = {}) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req, { method, url: path, headers: user ? { authorization: `Bearer token-${user}` } : {} });
  const res = {
    status: 0,
    body: null,
    writableEnded: false,
    writeHead(status) {
      this.status = status;
    },
    end(payload) {
      this.body = JSON.parse(payload);
      this.writableEnded = true;
    },
  };
  return { req, res };
}

/** Supabase knows each "token-<id>" as user <id>. */
const supabase = async (url, init) => {
  const user = init.headers.Authorization.replace("Bearer token-", "");
  return Response.json({ id: user });
};

function setup({ hotkeyOutcome = { kind: "clipping", id: "Slug9", done: Promise.resolve() }, channels = [], scopes = ["channel:bot", "clips:edit"], broadcaster = { id: "b1", login: "lirik", name: "LIRIK", picture: null } } = {}) {
  const rows = new Map(channels.map((channel) => [channel.userId, channel]));
  const calls = { revoked: [], added: [], removed: [], updated: [] };
  const store = {
    channel: async (userId) => rows.get(userId) ?? null,
    channelOfBroadcaster: async (id) => [...rows.values()].find((row) => row.broadcasterId === id) ?? null,
    saveChannel: async ({ userId, broadcaster: b, session, commands }) =>
      rows.set(userId, { settings: { ...SETTINGS }, ...rows.get(userId), userId, broadcasterId: b.id, login: b.login, name: b.name, picture: b.picture, commands, session }),
    saveSettings: async (userId, { commands, ...settings }) => {
      const row = rows.get(userId);
      Object.assign(row, { commands: commands ?? row.commands, settings: { ...row.settings, ...settings } });
    },
    removeChannel: async (userId) => rows.delete(userId),
    saveHotkey: async (userId, on) => {
      const row = rows.get(userId);
      row.hotkey = on ? `n${(row.hotkey ?? "n0").slice(1) * 1 + 1}` : null;
    },
    hotkeyLink: (channel) => (channel.hotkey ? `${channel.broadcasterId}.${channel.hotkey}` : null),
    channelOfHotkey: async (link) => [...rows.values()].find((row) => row.hotkey && `${row.broadcasterId}.${row.hotkey}` === link) ?? null,
    botSession: async () => ({ login: "savedbot" }),
    clips: async () => [{ id: "Slug1", title: "Ace", seconds: 30, created_at: "2026-11-29T12:00:00Z", thumb: null, chatter: "viewer" }],
  };
  const pressed = [];
  const live = { hotkey: async (id) => (pressed.push(id), hotkeyOutcome), add: (channel) => calls.added.push(channel.broadcasterId), remove: async (id) => calls.removed.push(id), update: (channel) => calls.updated.push(channel), listening: () => true, moderator: () => true, botLogin: () => "planvideo" };
  const api = {
    exchangeCode: async () => ({ access: "fresh", refresh: "fresh-refresh", expiresAt: Date.now() + 3600_000, scopes }),
    me: async () => broadcaster,
    revoke: async (_env, token) => (calls.revoked.push(token), true),
  };
  const run = async (path, body, options) => {
    const { req, res } = request(path, body, options);
    try {
      await handleTwitch(req, res, path, { env, store, live: options?.live === undefined ? live : options.live, api, fetchImpl: supabase });
    } catch (error) {
      return { status: error.status, body: { error: error.message } };
    }
    return res;
  };
  return { run, rows, calls, pressed };
}

const old = { userId: "u1", broadcasterId: "b0", login: "old", name: "Old", picture: null, commands: ["!clip"], settings: { ...SETTINGS }, session: { access: "old-access", refresh: "old-refresh" } };

test("connecting a channel keeps its login on the server and starts listening to its chat", async () => {
  const { run, rows, calls } = setup();
  const res = await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT, commands: ["!clipthis", "bad one"] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.channel, { login: "lirik", name: "LIRIK", picture: null, commands: ["!clipthis"], settings: SETTINGS, listening: true, bot: "planvideo", moderator: true, hotkey: null });
  assert.equal(JSON.stringify(res.body).includes("fresh"), false, "no token goes back to the browser");
  assert.equal(rows.get("u1").session.refresh, "fresh-refresh");
  assert.deepEqual(calls.added, ["b1"]);
});

test("a channel already connected to someone else isn't taken over, and the new login is ended", async () => {
  const { run, rows, calls } = setup({ channels: [{ ...old, userId: "u2", broadcasterId: "b1" }] });
  const res = await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT });
  assert.equal(res.status, 409);
  assert.deepEqual(calls.revoked, ["fresh"]);
  assert.equal(rows.get("u2").session.access, "old-access");
  assert.equal(rows.has("u1"), false);
});

test("a login without both permissions is refused and ended", async () => {
  const { run, calls } = setup({ scopes: ["clips:edit"] });
  assert.equal((await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT })).status, 400);
  assert.deepEqual(calls.revoked, ["fresh"]);
});

test("connecting a different channel replaces the old one and ends its login", async () => {
  const { run, rows, calls } = setup({ channels: [{ ...old, hotkey: "n1" }] });
  assert.equal((await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT })).status, 200);
  assert.deepEqual(calls.removed, ["b0"]);
  assert.deepEqual(calls.revoked, ["old-access"]);
  // The old channel's hotkey link doesn't carry over to the new one.
  assert.equal(rows.get("u1").hotkey, null);
});

test("disconnecting stops listening, forgets the login and ends it on Twitch", async () => {
  const { run, rows, calls } = setup({ channels: [old] });
  const res = await run("/api/twitch/disconnect", {});
  assert.deepEqual(res.body, { revoked: true });
  assert.equal(rows.has("u1"), false);
  assert.deepEqual(calls.removed, ["b0"]);
  assert.deepEqual(calls.revoked, ["old-access"]);
});

test("only the site's own callback can receive a Twitch login", async () => {
  const { run } = setup();
  assert.equal((await run("/api/twitch/authorize", { redirectUri: "https://evil.test/twitch/callback", state: "a".repeat(32) })).status, 400);
  const ok = await run("/api/twitch/authorize", { redirectUri: REDIRECT, state: "a".repeat(32) });
  assert.match(ok.body.url, /scope=channel%3Abot\+clips%3Aedit/);
  assert.equal((await run("/api/twitch/connect", { code: "abc", redirectUri: "https://evil.test/twitch/callback" })).status, 400);
});

test("each person sees only their own clips, as Stream Clipper opens them", async () => {
  const { run } = setup({ channels: [old] });
  const res = await run("/api/twitch/clips");
  assert.deepEqual(res.body.clips[0], { id: "twclip:Slug1", source: "twitch", title: "Ace", seconds: 30, createdAt: "2026-11-29T12:00:00Z", game: "", thumb: null, views: 0, channel: "Old", login: "old", chatter: "viewer", command: "!clip" });
});

test("without the Twitch app's keys nothing is asked of Twitch", async () => {
  const { req, res } = request("/api/twitch/channel");
  await handleTwitch(req, res, "/api/twitch/channel", { env: { ...env, clientId: "" }, store: null, live: null, fetchImpl: supabase });
  assert.equal(res.status, 503);
});

test("the bot's settings are saved, checked and passed to it at once; connecting again keeps them", async () => {
  const { run, rows, calls } = setup({ channels: [{ ...old, broadcasterId: "b1" }] });
  const res = await run("/api/twitch/settings", { who: "mods", cooldown: 60, clipSeconds: 15, replies: false, paused: true });
  assert.equal(res.status, 200);
  const settings = { who: "mods", cooldown: 60, clipSeconds: 15, replies: false, paused: true, reply: "Clipped! {link}" };
  assert.deepEqual(res.body.channel.settings, settings);
  assert.deepEqual(rows.get("u1").settings, settings);
  assert.deepEqual(calls.updated.at(-1).settings, settings);

  for (const wrong of [{ who: "friends" }, { cooldown: 5 }, { clipSeconds: 90 }, { replies: "no" }, { paused: 1 }]) {
    assert.equal((await run("/api/twitch/settings", wrong)).status, 400, JSON.stringify(wrong));
  }
  assert.deepEqual(rows.get("u1").settings, settings);

  assert.deepEqual((await run("/api/twitch/settings", { commands: ["!clipit"] })).body.channel.commands, ["!clipit"]);
  assert.deepEqual(rows.get("u1").settings, settings, "commands alone leave the settings be");

  const again = await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT });
  assert.deepEqual(again.body.channel.settings, settings);
});

test("the bot's message is the streamer's own: one line, not too long, never a chat command, empty for the default", async () => {
  const { run, rows } = setup({ channels: [{ ...old, broadcasterId: "b1" }] });
  const saved = async (reply) => (await run("/api/twitch/settings", { reply })).body?.channel?.settings.reply;
  assert.equal(await saved("  GG {user}!\n  here it is:   {link} "), "GG {user}! here it is: {link}");
  assert.equal(await saved("Clipped, no link this time"), "Clipped, no link this time");
  assert.equal(await saved("   "), "Clipped! {link}");
  for (const wrong of ["/ban {user}", ".timeout x", "x".repeat(201), 42]) {
    assert.equal((await run("/api/twitch/settings", { reply: wrong })).status, 400, String(wrong));
  }
  assert.equal(rows.get("u1").settings.reply, "Clipped! {link}");
});

test("chat commands are one word each, at most five, and !clip when there are none", () => {
  assert.deepEqual(commandsOf([" !clipthis ", "!ClipThis", "clip that", ""]), ["!clipthis"]);
  assert.deepEqual(commandsOf([]), ["!clip"]);
  assert.equal(commandsOf(Array.from({ length: 9 }, (_, i) => `!c${i}`)).length, 5);
});

test("the events stream sends a person only their own clips, caps open tabs, and lets go when a tab closes", async () => {
  const { EventEmitter } = await import("node:events");
  const store = { channel: async () => null };
  const watchers = new Set();
  const live = { watch: (watcher) => (watchers.add(watcher), () => watchers.delete(watcher)) };
  const open = async (user, bot = live) => {
    const { req } = request("/api/twitch/events", null, { user });
    const res = Object.assign(new EventEmitter(), {
      status: 0,
      sent: "",
      writeHead(status) {
        this.status = status;
      },
      write(chunk) {
        this.sent += chunk;
      },
      end() {
        this.emit("close");
      },
    });
    try {
      await handleTwitch(req, res, "/api/twitch/events", { env, store, live: bot, fetchImpl: supabase });
    } catch (error) {
      return { status: error.status, req, res };
    }
    return { status: res.status, req, res };
  };

  const mine = await open("events-a");
  await open("events-b");
  assert.equal(mine.status, 200);
  for (const watcher of watchers) watcher("events-a", { type: "clipping", id: "twclip:Slug1" });
  for (const watcher of watchers) watcher("events-b", { type: "clipping", id: "twclip:Theirs" });
  assert.match(mine.res.sent, /data: \{"type":"clipping","id":"twclip:Slug1"\}/);
  assert.doesNotMatch(mine.res.sent, /Theirs/);

  const tabs = [mine];
  for (let i = 0; i < 4; i++) tabs.push(await open("events-a"));
  assert.equal((await open("events-a")).status, 429);
  tabs[0].req.emit("close");
  assert.equal((await open("events-a")).status, 200);
  assert.equal(watchers.size, 6, "the closed tab stopped listening");

  assert.equal((await open("events-c", null)).status, 204, "no bot here: the dashboard only polls");
  for (const tab of tabs) tab.res.end();
});

test("where no bot runs (a dev server), the channel names the bot from its saved login and doesn't claim it's a mod", async () => {
  const { run } = setup({ channels: [{ ...old }] });
  const res = await run("/api/twitch/channel", undefined, { live: null });
  assert.equal(res.body.channel.bot, "savedbot");
  assert.equal(res.body.channel.moderator, false);
  assert.equal(res.body.channel.listening, false);
});

test("the streamer turns the hotkey link on, resets it to a new one, turns it off, and sees it with the channel", async () => {
  const { run } = setup({ channels: [{ ...old }] });
  assert.equal((await run("/api/twitch/channel")).body.channel.hotkey, null);
  const first = (await run("/api/twitch/hotkey", { on: true })).body.channel.hotkey;
  assert.equal(first, "https://plan.video/api/twitch/hotkey/b0.n1");
  assert.equal((await run("/api/twitch/channel")).body.channel.hotkey, first);
  assert.equal((await run("/api/twitch/hotkey", { on: true })).body.channel.hotkey, "https://plan.video/api/twitch/hotkey/b0.n2");
  assert.equal((await run("/api/twitch/hotkey", { on: false })).body.channel.hotkey, null);
  assert.equal((await run("/api/twitch/hotkey", { on: "yes" })).status, 400);
  assert.equal((await setup().run("/api/twitch/hotkey", { on: true })).status, 404);
});

test("pressing the hotkey clips that channel without a sign-in, by GET or POST, and says plainly what happened", async () => {
  const { run, pressed } = setup({ channels: [{ ...old, hotkey: "n1" }] });
  const pressedOk = await run("/api/twitch/hotkey/b0.n1", undefined, { user: null });
  assert.equal(pressedOk.status, 200);
  assert.equal(pressedOk.body.clip, "twclip:Slug9");
  assert.equal((await run("/api/twitch/hotkey/b0.n1", {}, { user: null })).status, 200);
  assert.deepEqual(pressed, ["b0", "b0"]);
  for (const link of ["b0.n2", "b0", "nothing", "b0.n1/extra"]) assert.equal((await run(`/api/twitch/hotkey/${link}`, undefined, { user: null })).status, 404, link);
  assert.equal(pressed.length, 2);
  assert.equal((await run("/api/twitch/hotkey/b0.n1", undefined, { user: null, live: null })).status, 503);
  assert.equal((await run("/api/twitch/hotkey/b0.n1", undefined, { user: null, method: "DELETE" })).status, 405);
});

test("a press Twitch refuses, or one inside the wait between clips, answers in words the streamer can act on", async () => {
  const answers = { cooldown: 200, offline: 409, restricted: 409, unclippable: 409, unauthorized: 409, failed: 502, unknown: 503 };
  for (const [kind, status] of Object.entries(answers)) {
    const { run } = setup({ channels: [{ ...old, hotkey: "n1" }], hotkeyOutcome: { kind } });
    const res = await run("/api/twitch/hotkey/b0.n1", undefined, { user: null });
    assert.equal(res.status, status, kind);
    assert.ok((res.body.message ?? res.body.error).length > 10, kind);
  }
});
