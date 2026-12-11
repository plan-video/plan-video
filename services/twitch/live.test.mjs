import { test } from "node:test";
import assert from "node:assert/strict";

import { COOLDOWN_MS, createLive, FOLLOW_MS, mayClip, WSS } from "./live.mjs";
import { SETTINGS } from "./store.mjs";

const env = { clientId: "c", clientSecret: "s", botRefreshToken: "bot-refresh" };
const HOUR = 3600_000;

function channel(extra = {}) {
  return { userId: "u1", broadcasterId: "b1", login: "lirik", name: "LIRIK", picture: null, commands: ["!clip", "!clipThis"], settings: { ...SETTINGS }, session: { access: "streamer", refresh: "streamer-refresh", expiresAt: Date.now() + HOUR }, ...extra };
}

/** A Twitch that makes clips and answers Get Clips after `polls` tries, and keeps conduits and their subscriptions. */
function fakes({ create = async () => ({ id: "Slug1" }), polls = 1, twitch = { conduits: [], subscriptions: [] }, rows = [channel()] } = {}) {
  const calls = { clips: [], replies: [], created: [], attached: [], subscribed: [], unsubscribed: [], refreshed: [], saved: [], gets: 0 };
  const api = {
    refreshSession: async (_env, refresh) => {
      calls.refreshed.push(refresh);
      return { access: `new-${refresh}`, refresh, expiresAt: Date.now() + HOUR };
    },
    appToken: async () => ({ access: "app", expiresAt: Date.now() + HOUR }),
    me: async () => ({ id: "bot1", login: "planvideo" }),
    createClip: async (_env, token, broadcasterId, options) => {
      calls.clips.push({ token, broadcasterId, ...options });
      return create(token, options);
    },
    getClip: async (_env, token, id) => {
      calls.gets += 1;
      return calls.gets >= polls ? { id, url: `https://clips.twitch.tv/${id}`, title: "t", seconds: 30, thumb: null, createdAt: "2026-11-29T12:00:00Z" } : null;
    },
    sendChat: async (_env, token, message) => {
      calls.replies.push({ token, ...message });
      return true;
    },
    conduits: async () => twitch.conduits.map((id) => ({ id, shards: 1 })),
    createConduit: async () => {
      const id = `c${calls.created.length + 1}`;
      twitch.conduits.push(id);
      calls.created.push(id);
      return id;
    },
    attachShard: async (_env, token, { conduitId, sessionId }) => {
      if (token !== "app") throw Object.assign(new Error("app token only"), { status: 401 });
      if (!twitch.conduits.includes(conduitId)) throw Object.assign(new Error("conduit not found"), { status: 404 });
      calls.attached.push({ conduitId, sessionId });
    },
    subscribeChat: async (_env, token, { conduitId, broadcasterId, botId }) => {
      if (token !== "app") throw Object.assign(new Error("app token only"), { status: 401 });
      const id = `sub-${broadcasterId}-${conduitId}`;
      twitch.subscriptions.push({ id, status: "enabled", broadcasterId, userId: botId, conduitId });
      calls.subscribed.push({ conduitId, broadcasterId });
      return id;
    },
    chatSubscriptions: async (_env, token, conduitId) => twitch.subscriptions.filter((found) => found.conduitId === conduitId),
    unsubscribe: async (_env, token, id) => {
      calls.unsubscribed.push(id);
      twitch.subscriptions = twitch.subscriptions.filter((found) => found.id !== id);
    },
    validate: async () => true,
  };
  // Read like a database: a fresh copy each time, so the bot only sees what was saved.
  const copy = (row) => structuredClone(row);
  const store = {
    channels: async () => rows.map(copy),
    channelOfBroadcaster: async (id) => copy(rows.find((row) => row.broadcasterId === id) ?? null),
    connectedIds: async () => rows.map((row) => row.broadcasterId),
    botSession: async () => null,
    saveBotSession: async () => {},
    saveSession: async (_channel, session) => calls.saved.push(session),
    addClip: async (clip) => calls.saved.push(clip),
  };
  return { calls, api, store, twitch, rows };
}

function fakesLive(options = {}) {
  FakeSocket.all = [];
  const made = fakes(options);
  const live = createLive({ env, store: made.store, api: made.api, Socket: FakeSocket, pause: async () => {}, log: { error: () => {} } });
  return { live, ...made };
}

const chat = (text, extra = {}) => ({ broadcaster_user_id: "b1", chatter_user_id: "v1", chatter_user_login: "viewer", message_id: "m1", message: { text }, ...extra });

function liveWith(options = {}, clock = { at: 1_000_000 }) {
  const { calls, api, store, twitch, rows } = fakes(options);
  const live = createLive({ env, store, api, Socket: FakeSocket, pause: async () => {}, now: () => clock.at, log: { error: () => {} } });
  return { live, calls, clock, twitch, rows };
}

test("a chat command clips the moment with the streamer's login and replies from the bot with the link", async () => {
  const { live, calls } = liveWith({ polls: 3 });
  await live.start();
  const outcome = await live.onChat(chat("!CLIPTHIS what a flick"));
  assert.deepEqual(outcome, { kind: "clipped", url: "https://clips.twitch.tv/Slug1", id: "Slug1" });
  assert.deepEqual(calls.clips, [{ token: "streamer", broadcasterId: "b1", title: "what a flick", seconds: 30 }]);
  assert.deepEqual(calls.replies, [{ token: "app", broadcasterId: "b1", botId: "bot1", message: "Clipped! https://clips.twitch.tv/Slug1", replyTo: "m1" }]);
  assert.equal(calls.saved.at(-1).chatter, "viewer");
  assert.equal(calls.saved.at(-1).command, "!clipThis");
  assert.equal(calls.saved.at(-1).userId, "u1");
  live.stop();
});

test("asks within the cooldown are the same moment: one clip, one reply", async () => {
  const { live, calls, clock } = liveWith();
  await live.start();
  await live.onChat(chat("!clip"));
  clock.at += COOLDOWN_MS - 1;
  assert.deepEqual(await live.onChat(chat("!clip", { message_id: "m2" })), { kind: "cooldown" });
  clock.at += 1;
  await live.onChat(chat("!clip", { message_id: "m3" }));
  assert.equal(calls.clips.length, 2);
  assert.equal(calls.replies.length, 2);
  live.stop();
});

test("other messages, other commands and the bot's own replies make nothing", async () => {
  const { live, calls } = liveWith();
  await live.start();
  for (const text of ["clip", "!clips", "nice !clip", "!clipthat"]) assert.equal(await live.onChat(chat(text)), null);
  await live.onChat(chat("!clip"));
  assert.equal(calls.clips.length, 1);
  assert.equal(await live.onChat(chat("!clipthis", { chatter_user_id: "bot1", broadcaster_user_id: "b1" })), null);
  assert.equal(await live.onChat(chat("!clip", { broadcaster_user_id: "someone-else" })), null);
  live.stop();
});

test("Twitch's refusals are said plainly in chat", async () => {
  const refused = (status, message) => async () => {
    throw Object.assign(new Error(message), { status });
  };
  for (const [status, message, reply] of [
    [404, "must be broadcasting live", "plan.video can only clip while the stream is live."],
    [403, "restricted", "This channel only lets some people clip, so plan.video couldn't clip that."],
    [400, "The category is not clippable.", "Twitch doesn't allow clips in this category."],
  ]) {
    const { live, calls } = liveWith({ create: refused(status, message) });
    await live.start();
    await live.onChat(chat("!clip"));
    assert.deepEqual(calls.replies.map((entry) => entry.message), [reply]);
    live.stop();
  }
});

test("a title AutoMod refuses is dropped, and the clip still made", async () => {
  const { live, calls } = liveWith({
    create: async (_token, options) => {
      if (options.title) throw Object.assign(new Error("The title did not pass AutoMod checks."), { status: 400 });
      return { id: "Slug2" };
    },
  });
  await live.start();
  assert.equal((await live.onChat(chat("!clip some words"))).kind, "clipped");
  assert.deepEqual(calls.clips.map((entry) => entry.title), ["some words", undefined]);
  live.stop();
});

test("an expired streamer login is renewed and the clip made; one that's gone says nothing in chat", async () => {
  let first = true;
  const { live, calls } = liveWith({
    create: async (token) => {
      if (first) {
        first = false;
        throw Object.assign(new Error("expired"), { status: 401 });
      }
      return { id: `made-with-${token}` };
    },
  });
  await live.start();
  assert.equal((await live.onChat(chat("!clip"))).id, "made-with-new-streamer-refresh");
  assert.deepEqual(calls.refreshed.filter((token) => token === "streamer-refresh").length, 1);
  live.stop();

  const gone = liveWith({ create: async () => Promise.reject(Object.assign(new Error("revoked"), { status: 401 })) });
  await gone.live.start();
  assert.deepEqual(await gone.live.onChat(chat("!clip")), { kind: "unauthorized" });
  assert.equal(gone.calls.replies.length, 0);
  gone.live.stop();
});

test("a clip Twitch never finishes is reported once, after a minute of asking", async () => {
  const { live, calls } = liveWith({ polls: Infinity });
  await live.start();
  assert.deepEqual(await live.onChat(chat("!clip")), { kind: "failed" });
  assert.equal(calls.gets, 61);
  assert.deepEqual(calls.replies.map((entry) => entry.message), ["Twitch couldn't make that clip. Try again in a moment."]);
  live.stop();
});

test("the streamer's dashboard hears a clip the moment it's asked for, then again once Twitch has it saved", async () => {
  const { live, calls } = liveWith({ polls: 3 });
  await live.start();
  const heard = [];
  const stop = live.watch((userId, event) => heard.push({ userId, ...event, savedYet: calls.saved.some((row) => row.chatter) }));
  await live.onChat(chat("!clip what a flick"));
  assert.deepEqual(heard, [
    { userId: "u1", type: "clipping", id: "twclip:Slug1", chatter: "viewer", command: "!clip", title: "what a flick", at: new Date(1_000_000).toISOString(), savedYet: false },
    { userId: "u1", type: "clip", id: "twclip:Slug1", savedYet: true },
  ]);
  assert.equal(calls.gets, 3);
  stop();
  live.stop();
});

test("a clip Twitch never finishes tells the dashboard it failed, and a stopped watcher hears nothing", async () => {
  const { live } = liveWith({ polls: Infinity });
  await live.start();
  const heard = [];
  const quiet = [];
  live.watch((_userId, event) => heard.push(event.type));
  live.watch((_userId, event) => quiet.push(event.type))();
  await live.onChat(chat("!clip"));
  assert.deepEqual(heard, ["clipping", "failed"]);
  assert.deepEqual(quiet, []);
  live.stop();
});

test("the bot stays under Twitch's reply limit across channels", async () => {
  const many = Array.from({ length: 25 }, (_, i) => channel({ broadcasterId: `b${i}`, userId: `u${i}` }));
  const { calls, api, store } = fakes({ rows: many });
  const live = createLive({ env, store, api, Socket: FakeSocket, pause: async () => {}, now: () => 5_000, log: { error: () => {} } });
  await live.start();
  for (let i = 0; i < 25; i++) await live.onChat(chat("!clip", { broadcaster_user_id: `b${i}` }));
  assert.equal(calls.clips.length, 25);
  assert.equal(calls.replies.length, 18);
  live.stop();
});

test("where its own replies show it's a mod or VIP, the bot keeps replying past the limit, and only there", async () => {
  const many = Array.from({ length: 25 }, (_, i) => channel({ broadcasterId: `b${i}`, userId: `u${i}` }));
  const { calls, api, store } = fakes({ rows: many });
  const live = createLive({ env, store, api, Socket: FakeSocket, pause: async () => {}, now: () => 5_000, log: { error: () => {} } });
  await live.start();
  const echo = (broadcaster, badges) => live.onChat(chat("Clipped!", { broadcaster_user_id: broadcaster, chatter_user_id: "bot1", badges: badges.map((set_id) => ({ set_id })) }));
  for (let i = 0; i < 18; i++) await live.onChat(chat("!clip", { broadcaster_user_id: `b${i}` }));
  await echo("b20", ["moderator"]);
  await echo("b21", ["vip"]);
  await echo("b22", ["moderator"]);
  await echo("b22", []);
  for (const id of ["b18", "b20", "b21", "b22"]) await live.onChat(chat("!clip", { broadcaster_user_id: id }));
  assert.deepEqual(calls.replies.slice(18).map((reply) => reply.broadcasterId), ["b20", "b21"]);
  assert.equal(live.moderator("b20"), true);
  assert.equal(live.moderator("b22"), false);
  assert.equal(live.botLogin(), "planvideo");
  live.stop();
});

test("who may clip goes by chat badges, and the broadcaster always may", () => {
  const by = (...badges) => chat("!clip", { badges: badges.map((set_id) => ({ set_id, id: "1", info: "" })) });
  assert.equal(mayClip(by(), "everyone"), true);
  assert.equal(mayClip(by(), "members"), false);
  assert.equal(mayClip(by("subscriber"), "members"), true);
  assert.equal(mayClip(by("vip"), "members"), true);
  assert.equal(mayClip(by("vip"), "mods"), false);
  assert.equal(mayClip(by("moderator"), "mods"), true);
  assert.equal(mayClip(by("lead_moderator"), "mods"), true);
  assert.equal(mayClip(chat("!clip", { chatter_user_id: "b1" }), "mods"), true);
});

test("the bot says the streamer's own message, with the link and who asked filled in, or no link when they left it out", async () => {
  const { live, calls, clock, rows } = liveWith();
  await live.start();
  rows[0].settings.reply = "GG {user}, it's saved: {LINK}";
  await live.onChat(chat("!clip", { chatter_user_name: "Viewer" }));
  rows[0].settings.reply = "Got it {user}!";
  clock.at += COOLDOWN_MS;
  await live.onChat(chat("!clip", { message_id: "m2" }));
  rows[0].settings.reply = "{link}";
  clock.at += COOLDOWN_MS;
  await live.onChat(chat("!clip", { message_id: "m3" }));
  assert.deepEqual(
    calls.replies.map((entry) => entry.message),
    ["GG Viewer, it's saved: https://clips.twitch.tv/Slug1", "Got it viewer!", "https://clips.twitch.tv/Slug1"],
  );
  live.stop();
});

test("settings saved anywhere apply on the next ask: paused, quiet, longer clips, a longer wait", async () => {
  const { live, calls, clock, rows } = liveWith();
  await live.start();
  rows[0].settings.paused = true;
  assert.equal(await live.onChat(chat("!clip")), null);
  assert.equal(calls.clips.length + calls.replies.length, 0);

  // Asks while paused didn't start a wait.
  Object.assign(rows[0].settings, { paused: false, replies: false, clipSeconds: 60, cooldown: 120 });
  assert.equal((await live.onChat(chat("!clip", { message_id: "m2" }))).kind, "clipped");
  assert.equal(calls.clips[0].seconds, 60);
  assert.equal(calls.replies.length, 0);

  clock.at += 60_000;
  assert.deepEqual(await live.onChat(chat("!clip", { message_id: "m3" })), { kind: "cooldown" });
  clock.at += 60_000;
  assert.equal((await live.onChat(chat("!clip", { message_id: "m4" }))).kind, "clipped");

  // A command removed elsewhere no longer clips.
  clock.at += 120_000;
  rows[0].commands = ["!clipThis"];
  assert.equal(await live.onChat(chat("!clip", { message_id: "m5" })), null);
  assert.equal(calls.clips.length, 2);
  live.stop();
});

test("an ask from someone who may not clip is ignored, and doesn't hold back one who may", async () => {
  const { live, calls, rows } = liveWith();
  rows[0].settings.who = "mods";
  await live.start();
  assert.equal(await live.onChat(chat("!clip")), null);
  assert.equal(calls.replies.length, 0);
  assert.equal((await live.onChat(chat("!clip", { message_id: "m2", badges: [{ set_id: "moderator" }] }))).kind, "clipped");
  live.stop();
});

test("channels connected or removed elsewhere join or leave the conduit within seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  FakeSocket.all = [];
  const { live, calls, rows } = liveWith();
  await live.start();
  welcome(FakeSocket.all[0], "s1");
  await settle();
  rows.push(channel({ broadcasterId: "b2", userId: "u2" }));
  rows.splice(0, 1);
  t.mock.timers.tick(FOLLOW_MS);
  for (let i = 0; i < 5; i++) await settle();
  assert.deepEqual(calls.subscribed.map((entry) => entry.broadcasterId), ["b1", "b2"]);
  assert.deepEqual(calls.unsubscribed, ["sub-b1-c1"]);
  assert.equal(live.listening("b2"), true);
  assert.equal(live.listening("b1"), false);
  live.stop();
});

test("a channel connected here while the bot looks for others isn't dropped by the older list", async () => {
  let answer;
  const { live, calls, rows, store } = fakesLive();
  await live.start();
  welcome(FakeSocket.all[0], "s1");
  await settle();
  store.connectedIds = () => new Promise((resolve) => (answer = resolve));
  const looking = live.follow();
  const fresh = channel({ broadcasterId: "b2", userId: "u2" });
  rows.push(fresh);
  live.add(fresh);
  answer(["b1"]);
  await looking;
  await settle();
  assert.equal(live.listening("b2"), true);
  assert.deepEqual(calls.unsubscribed, []);
  live.stop();
});

class FakeSocket {
  static all = [];
  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.closed = false;
    FakeSocket.all.push(this);
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const listener of this.listeners.close ?? []) listener({});
  }
  send(type, payload = {}, id = Math.random().toString(36)) {
    for (const listener of this.listeners.message ?? []) listener({ data: JSON.stringify({ metadata: { message_id: id, message_type: type }, payload }) });
  }
}

const welcome = (socket, id, keepalive = 10) => socket.send("session_welcome", { session: { id, keepalive_timeout_seconds: keepalive } });
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the conduit listens to every channel, follows Twitch's moves, and survives silence without subscribing twice", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  FakeSocket.all = [];
  const { live, calls, clock } = liveWith();
  await live.start();
  const [first] = FakeSocket.all;
  assert.equal(first.url, WSS);
  welcome(first, "s1");
  await settle();
  assert.deepEqual(calls.created, ["c1"]);
  assert.deepEqual(calls.attached, [{ conduitId: "c1", sessionId: "s1" }]);
  assert.deepEqual(calls.subscribed, [{ conduitId: "c1", broadcasterId: "b1" }]);
  assert.ok(live.listening("b1"));

  // A chat event delivered twice clips once, even after the cooldown.
  const event = { subscription: { type: "channel.chat.message" }, event: chat("!clip") };
  first.send("notification", event, "same");
  await settle();
  clock.at += COOLDOWN_MS;
  first.send("notification", event, "same");
  await settle();
  await settle();
  assert.equal(calls.clips.length, 1);

  // Twitch moves the session: the old socket closes once the new one is welcomed; a new session id is attached.
  // A move to anywhere but Twitch is ignored; Twitch closing the old socket then starts afresh.
  first.send("session_reconnect", { session: { reconnect_url: "wss://moved.test/ws" } }, "elsewhere");
  first.send("session_reconnect", { session: { reconnect_url: "wss://eventsub.wss.twitch.tv/other/ws?x=1" } }, "odd-path");
  assert.equal(FakeSocket.all.length, 1);
  first.send("session_reconnect", { session: { reconnect_url: "wss://eventsub.wss.twitch.tv/ws?challenge=x" } });
  const moved = FakeSocket.all[1];
  assert.equal(moved.url, "wss://eventsub.wss.twitch.tv/ws?challenge=x");
  welcome(moved, "s1-moved");
  await settle();
  assert.ok(first.closed);
  assert.deepEqual(calls.attached.at(-1), { conduitId: "c1", sessionId: "s1-moved" });

  // Nothing for longer than the keepalive: a new connection, attached again; the subscriptions stayed on the conduit.
  t.mock.timers.tick(15_000);
  assert.ok(moved.closed);
  t.mock.timers.tick(1_000);
  const fresh = FakeSocket.all[2];
  assert.equal(fresh.url, WSS);
  welcome(fresh, "s2");
  await settle();
  assert.deepEqual(calls.attached.at(-1), { conduitId: "c1", sessionId: "s2" });
  assert.equal(calls.subscribed.length, 1);
  assert.deepEqual(calls.created, ["c1"]);

  await live.remove("b1");
  assert.deepEqual(calls.unsubscribed, ["sub-b1-c1"]);
  assert.equal(live.listening("b1"), false);
  live.stop();
});

test("after a restart the bot takes up its conduit and keeps only the subscriptions a connected channel needs", async () => {
  FakeSocket.all = [];
  const enabled = (id, broadcasterId, userId = "bot1") => ({ id, status: "enabled", broadcasterId, userId, conduitId: "c0" });
  const twitch = {
    conduits: ["c0"],
    subscriptions: [enabled("old-bot", "b1", "bot0"), { ...enabled("revoked", "b1"), status: "authorization_revoked" }, enabled("keep", "b1"), enabled("again", "b1"), enabled("gone", "b9")],
  };
  const { live, calls } = liveWith({ twitch });
  await live.start();
  welcome(FakeSocket.all[0], "s1");
  await settle();
  assert.deepEqual(calls.created, []);
  assert.deepEqual(calls.attached, [{ conduitId: "c0", sessionId: "s1" }]);
  assert.deepEqual(calls.unsubscribed.sort(), ["again", "gone", "old-bot", "revoked"]);
  assert.deepEqual(calls.subscribed, []);
  await live.remove("b1");
  assert.deepEqual(calls.unsubscribed.at(-1), "keep");
  live.stop();
});

test("a conduit Twitch deleted is made again, with every channel subscribed to it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  FakeSocket.all = [];
  const twitch = { conduits: ["c0"], subscriptions: [{ id: "old", status: "enabled", broadcasterId: "b1", userId: "bot1", conduitId: "c0" }] };
  const { live, calls } = liveWith({ twitch });
  await live.start();
  welcome(FakeSocket.all[0], "s1");
  await settle();
  assert.deepEqual(calls.attached, [{ conduitId: "c0", sessionId: "s1" }]);
  // Twitch deletes a conduit left without a shard for 72 hours.
  twitch.conduits = [];
  FakeSocket.all[0].close();
  t.mock.timers.tick(1_000);
  welcome(FakeSocket.all[1], "s2");
  await settle();
  assert.deepEqual(calls.attached.at(-1), { conduitId: "c1", sessionId: "s2" });
  assert.deepEqual(calls.subscribed, [{ conduitId: "c1", broadcasterId: "b1" }]);
  live.stop();
});

test("a connection the conduit won't take is dropped and tried again, backing off", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  FakeSocket.all = [];
  const { live, calls } = liveWith();
  await live.start();
  calls.attached.push = () => {
    throw Object.assign(new Error("websocket transport session does not exist or has already disconnected"), { status: 400 });
  };
  welcome(FakeSocket.all[0], "s1");
  await settle();
  assert.ok(FakeSocket.all[0].closed);
  t.mock.timers.tick(999);
  assert.equal(FakeSocket.all.length, 1);
  t.mock.timers.tick(1);
  welcome(FakeSocket.all[1], "s2");
  await settle();
  t.mock.timers.tick(1_999);
  assert.equal(FakeSocket.all.length, 2);
  t.mock.timers.tick(1);
  assert.equal(FakeSocket.all.length, 3);
  live.stop();
});

test("the streamer's hotkey clips at once, even with chat clipping paused, and posts the link once Twitch has it", async () => {
  const { live, calls } = liveWith({ polls: 3, rows: [channel({ settings: { ...SETTINGS, paused: true, who: "mods" } })] });
  await live.start();
  const heard = [];
  live.watch((userId, event) => heard.push(event.type));
  const started = await live.hotkey("b1");
  assert.equal(started.kind, "clipping");
  assert.equal(started.id, "Slug1");
  assert.deepEqual(await started.done, { kind: "clipped", url: "https://clips.twitch.tv/Slug1", id: "Slug1" });
  assert.deepEqual(calls.clips, [{ token: "streamer", broadcasterId: "b1", title: "", seconds: 30 }]);
  assert.deepEqual(calls.replies, [{ token: "app", broadcasterId: "b1", botId: "bot1", message: "Clipped! https://clips.twitch.tv/Slug1", replyTo: undefined }]);
  assert.equal(calls.saved.at(-1).command, "hotkey");
  assert.equal(calls.saved.at(-1).chatter, "");
  assert.deepEqual(heard, ["clipping", "clip"]);
  live.stop();
});

test("the hotkey and chat share one cooldown, so a moment pressed and typed is clipped once", async () => {
  const { live, calls, clock } = liveWith();
  await live.start();
  await live.onChat(chat("!clip"));
  assert.deepEqual(await live.hotkey("b1"), { kind: "cooldown" });
  clock.at += COOLDOWN_MS;
  await (await live.hotkey("b1")).done;
  assert.deepEqual(await live.onChat(chat("!clip", { message_id: "m2" })), { kind: "cooldown" });
  assert.equal(calls.clips.length, 2);
  live.stop();
});

test("a hotkey Twitch refuses says why to the one who pressed it, never in chat, and doesn't hold back the next press", async () => {
  const { live, calls } = liveWith({ create: async () => { throw Object.assign(new Error("not live"), { status: 404 }); } });
  await live.start();
  assert.deepEqual(await live.hotkey("b1"), { kind: "offline" });
  assert.deepEqual(await live.hotkey("b1"), { kind: "offline" });
  assert.equal(calls.clips.length, 2);
  assert.deepEqual(calls.replies, []);
  assert.deepEqual(await live.hotkey("someone-else"), { kind: "unknown" });
  live.stop();
});

test("a hotkey whose replies are off clips quietly", async () => {
  const { live, calls } = liveWith({ rows: [channel({ settings: { ...SETTINGS, replies: false } })] });
  await live.start();
  assert.equal((await (await live.hotkey("b1")).done).kind, "clipped");
  assert.deepEqual(calls.replies, []);
  live.stop();
});
