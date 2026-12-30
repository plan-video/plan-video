import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";

import { commandsOf, handleTwitch } from "./handler.mjs";
import { SETTINGS } from "./store.mjs";

const env = { clientId: "c", clientSecret: "s", publicUrl: "https://plan.video", supabaseUrl: "https://db.test", supabaseAnonKey: "anon", requireInvite: false };
const REDIRECT = "https://plan.video/twitch/callback";

function request(path, body, { method = body ? "POST" : "GET", user = "u1" } = {}) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(req, { method, url: path, headers: { authorization: `Bearer token-${user}` } });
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

/** Supabase knows each "token-<id>" as user <id>, and lets in everyone but "out-…". */
const supabase = async (url, init) => {
  const user = init.headers.Authorization.replace("Bearer token-", "");
  if (url.endsWith("/rpc/has_access")) return Response.json(!user.startsWith("out-"));
  return Response.json({ id: user });
};

function setup({ env: setupEnv = env, channels = [], scopes = ["channel:bot", "clips:edit"], broadcaster = { id: "b1", login: "lirik", name: "LIRIK", picture: null } } = {}) {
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
    botSession: async () => ({ login: "savedbot" }),
    clips: async () => [{ id: "Slug1", title: "Ace", seconds: 30, created_at: "2026-11-29T12:00:00Z", thumb: null, chatter: "viewer" }],
  };
  const live = { add: (channel) => calls.added.push(channel.broadcasterId), remove: async (id) => calls.removed.push(id), update: (channel) => calls.updated.push(channel), listening: () => true, moderator: () => true, botLogin: () => "planvideo" };
  const api = {
    exchangeCode: async () => ({ access: "fresh", refresh: "fresh-refresh", expiresAt: Date.now() + 3600_000, scopes }),
    me: async () => broadcaster,
    revoke: async (_env, token) => (calls.revoked.push(token), true),
  };
  const run = async (path, body, options) => {
    const { req, res } = request(path, body, options);
    try {
      await handleTwitch(req, res, path, { env: setupEnv, store, live: options?.live === undefined ? live : options.live, api, fetchImpl: supabase });
    } catch (error) {
      return { status: error.status, body: { error: error.message } };
    }
    return res;
  };
  return { run, rows, calls };
}

const old = { userId: "u1", broadcasterId: "b0", login: "old", name: "Old", picture: null, commands: ["!clip"], settings: { ...SETTINGS }, session: { access: "old-access", refresh: "old-refresh" } };

test("connecting a channel keeps its login on the server and starts listening to its chat", async () => {
  const { run, rows, calls } = setup();
  const res = await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT, commands: ["!clipthis", "bad one"] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.channel, { login: "lirik", name: "LIRIK", picture: null, commands: ["!clipthis"], settings: SETTINGS, listening: true, bot: "planvideo", moderator: true });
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
  const { run, calls } = setup({ channels: [old] });
  assert.equal((await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT })).status, 200);
  assert.deepEqual(calls.removed, ["b0"]);
  assert.deepEqual(calls.revoked, ["old-access"]);
});

test("disconnecting stops listening, forgets the login and ends it on Twitch", async () => {
  const { run, rows, calls } = setup({ channels: [old] });
  const res = await run("/api/twitch/disconnect", {});
  assert.deepEqual(res.body, { revoked: true });
  assert.equal(rows.has("u1"), false);
  assert.deepEqual(calls.removed, ["b0"]);
  assert.deepEqual(calls.revoked, ["old-access"]);
});

test("someone no longer let in can still pause and disconnect the bot, and nothing else", async () => {
  const { run, rows } = setup({ env: { ...env, requireInvite: true }, channels: [{ ...old, userId: "out-1" }, { ...old, userId: "in-1", broadcasterId: "b2" }] });
  const out = { user: "out-1" };
  assert.equal((await run("/api/twitch/settings", { who: "mods" }, { user: "in-1" })).status, 200);

  assert.equal((await run("/api/twitch/settings", { paused: true }, out)).status, 200);
  assert.equal(rows.get("out-1").settings.paused, true);
  for (const change of [{ paused: false }, { paused: true, who: "everyone" }, { commands: ["!x"] }]) {
    assert.equal((await run("/api/twitch/settings", change, out)).status, 403, JSON.stringify(change));
  }
  assert.equal(rows.get("out-1").settings.who, "everyone");

  assert.deepEqual((await run("/api/twitch/disconnect", {}, out)).body, { revoked: true });
  assert.equal(rows.has("out-1"), false);
  assert.equal((await run("/api/twitch/channel", undefined, out)).status, 403, "the calls let through didn't let the session in");
  assert.equal((await run("/api/twitch/connect", { code: "abc", redirectUri: REDIRECT }, out)).status, 403);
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

/** What Twitch, 7TV and BTTV answer, by the start of the address, or a refusal. */
const network = (answers) => async (url, init) => {
  const found = Object.entries(answers).find(([start]) => String(url).startsWith(start));
  return found ? found[1](new URL(url), init) : supabase(url, init);
};
const HELIX = "https://api.twitch.tv/helix/";
const app = { "https://id.twitch.tv/oauth2/token": () => Response.json({ access_token: "app-2", expires_in: 5000 }) };
const none = { "https://7tv.io/": () => new Response("{}", { status: 404 }), "https://api.betterttv.net/": () => new Response("{}", { status: 404 }) };
const get = async (path, query, fetchImpl) => {
  const { req, res } = request(`${path}?${new URLSearchParams(query)}`, null, { user: "emotes" });
  res.end = (body) => (res.body = body);
  await handleTwitch(req, res, path, { env, store: {}, live: null, fetchImpl });
  return res.body;
};
const emotes = async (channel, fetchImpl) => JSON.parse(await get("/api/twitch/emotes", { channel }, fetchImpl));

test("anyone signed in reads a channel's emotes, with a new app token when Twitch ends the old one", async () => {
  let tokens = 0;
  let asked = 0;
  const fetchImpl = network({
    ...none,
    "https://id.twitch.tv/": () => Response.json({ access_token: `app-${++tokens}`, expires_in: 5000 }),
    [HELIX]: ({ pathname, searchParams }, init) => {
      asked++;
      if (init.headers.Authorization === "Bearer app-1") return Response.json({ message: "Invalid OAuth token" }, { status: 401 });
      if (pathname === "/helix/users") return Response.json({ data: searchParams.get("login") === "lirik" ? [{ id: "b1", login: "lirik", display_name: "LIRIK", profile_image_url: "https://pic" }] : [] });
      return Response.json({ data: [{ id: "emotesv2_a", name: "lirikGG", format: ["static"] }, { id: "emotesv2_b", name: "lirikDance", format: ["static", "animated"] }, { id: "../x", name: "bad", format: ["static"] }] });
    },
  });
  const lirik = { channel: { login: "lirik", name: "LIRIK", picture: "https://pic" }, emotes: [{ from: "twitch", id: "emotesv2_a", name: "lirikGG", moving: false }, { from: "twitch", id: "emotesv2_b", name: "lirikDance", moving: true }], away: [] };
  assert.deepEqual(await emotes("LIRIK", fetchImpl), lirik);
  assert.equal(tokens, 2);
  const before = asked;
  assert.deepEqual(await emotes("lirik", fetchImpl), lirik);
  assert.equal(asked, before, "the second time comes from what's kept");
  assert.deepEqual(await emotes("nobody_here", fetchImpl), { channel: null, emotes: [], away: [] });
  await assert.rejects(emotes("a&id=1", fetchImpl), { status: 400 });
});

test("7TV and BTTV emotes come after Twitch's, and one that's down is named and asked again", async () => {
  let up = false;
  const fetchImpl = network({
    ...app,
    [`${HELIX}users`]: () => Response.json({ data: [{ id: "77", login: "both", display_name: "Both" }] }),
    [`${HELIX}chat/emotes`]: () => Response.json({ data: [{ id: "1", name: "bothHi", format: ["static"] }] }),
    "https://7tv.io/v4/gql": (_url, init) => {
      if (!up) return Response.json({ data: null, errors: [{ message: "internal" }] });
      assert.equal(JSON.parse(init.body).variables.id, "77");
      const clap = { id: "01FNEXWQJG000FZADBM40VPG4E", flags: { animated: true } };
      const items = [{ alias: "peepoClap", emote: clap }, { alias: "bad", emote: { id: "no/pe" } }, { alias: "clapAgain", emote: clap }];
      return Response.json({ data: { users: { userByConnection: { style: { activeEmoteSet: { emotes: { items } } } } } } });
    },
    "https://api.betterttv.net/3/cached/users/twitch/77": () => Response.json({ channelEmotes: [{ id: "5ff827395ef7d10c7912c106", code: "Pog", animated: false }], sharedEmotes: [{ id: "588763bbafc2ff756c3f4c26", code: "Hype", animated: true }] }),
  });
  const down = await emotes("both", fetchImpl);
  assert.deepEqual(down.emotes.map((emote) => emote.name), ["bothHi", "Pog", "Hype"]);
  assert.deepEqual(down.away, ["7tv"]);
  up = true;
  const whole = await emotes("both", fetchImpl);
  assert.deepEqual(whole.away, []);
  assert.deepEqual(whole.emotes.slice(1), [
    { from: "7tv", id: "01FNEXWQJG000FZADBM40VPG4E", name: "peepoClap", moving: true },
    { from: "bttv", id: "5ff827395ef7d10c7912c106", name: "Pog", moving: false },
    { from: "bttv", id: "588763bbafc2ff756c3f4c26", name: "Hype", moving: true },
  ]);
});

test("a BTTV picture is passed on only when it is one, by an emote's own id", async () => {
  const webp = Buffer.from("RIFF0000WEBPVP8 ");
  const still = network({ "https://cdn.betterttv.net/": ({ pathname }) => (pathname.includes("/static/") ? new Response("", { status: 404 }) : new Response(webp)) });
  assert.deepEqual(await get("/api/twitch/bttv", { id: "5ff827395ef7d10c7912c106" }, still), webp);
  await assert.rejects(get("/api/twitch/bttv", { id: "../../etc" }, still), { status: 400 });
  const page = network({ "https://cdn.betterttv.net/": () => new Response("<html>") });
  // Not a 404: the browser takes one to mean this server has no Twitch at all.
  await assert.rejects(get("/api/twitch/bttv", { id: "5ff827395ef7d10c7912c106", moving: "true" }, page), { status: 502 });
  const cut = network({ "https://cdn.betterttv.net/": () => new Response(new ReadableStream({ pull: (stream) => stream.error(new Error("cut off")) })) });
  await assert.rejects(get("/api/twitch/bttv", { id: "5ff827395ef7d10c7912c106", moving: "true" }, cut), { status: 502 });
});
