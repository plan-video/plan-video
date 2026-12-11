// The live chat bot: every connected channel's chat, as the plan.video bot, through one EventSub conduit
// whose only shard is this service's WebSocket. When someone types one of the streamer's chat commands, it
// clips the last 30 seconds with the streamer's login and replies with the link, with the Chat Bot badge.

import * as twitch from "./twitch.mjs";
import { DEFAULT_REPLY, SETTINGS } from "./store.mjs";

export const WSS = "wss://eventsub.wss.twitch.tv/ws";
const WSS_HOST = "eventsub.wss.twitch.tv";

/** Twitch's move, rebuilt on Twitch's own host; null for anywhere else. */
export function reconnectTo(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    return null;
  }
  if (url.protocol !== "wss:" || url.hostname !== WSS_HOST || url.port || url.username) return null;
  const path = url.pathname === "/ws" ? "ws" : url.pathname === "/" ? "" : null;
  if (path === null) return null;
  // Only the query comes from Twitch, after a literal "?", so CodeQL can see the address is fixed (js/request-forgery).
  return `wss://${WSS_HOST}/${path}?${url.search.slice(1)}`;
}
/** One clip per channel in this many seconds unless the streamer chose otherwise; asks inside it are the same moment. */
export const COOLDOWN_MS = SETTINGS.cooldown * 1000;
/** Twitch: "If after 60 seconds Get Clips hasn't returned the clip, assume it failed." */
const CLIP_WAIT_MS = 60_000;
const CLIP_POLL_MS = 1_000;
/** A bot that isn't a mod may send 20 messages in 30 seconds before Twitch ignores it for an hour. */
const REPLIES = 18;
/** Where it's a mod or VIP it may go on to 100, though those messages still count toward the 20. */
const REPLIES_RAISED = 90;
const REPLIES_MS = 30_000;
const RAISED = new Set(["broadcaster", "lead_moderator", "moderator", "vip"]);
/** Twitch says badges change and should be read on each message, so a role seen on the bot's own reply is trusted this long. */
const ROLE_MS = 30 * 60_000;
const AHEAD_MS = 5 * 60_000;
const VALIDATE_MS = 60 * 60_000;
export const FOLLOW_MS = 5_000;
/** The `command` a clip made with the streamer's hotkey is saved with. */
export const HOTKEY = "hotkey";
const BACKOFF_MS = [1_000, 2_000, 5_000, 15_000, 60_000];
const SEEN = 500;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The command a message starts with, as the streamer wrote it, or null. */
export function commandIn(text, commands) {
  const first = String(text ?? "").trim().split(/\s/, 1)[0].toLowerCase();
  return commands.find((command) => command.toLowerCase() === first) ?? null;
}

const MODS = new Set(["broadcaster", "lead_moderator", "moderator"]);
const MEMBERS = new Set([...MODS, "vip", "subscriber", "founder"]);

/** Whether the chatter may clip under the channel's `who`: by their chat badges, and always the broadcaster. */
export function mayClip(event, who) {
  if (who === "everyone" || event.chatter_user_id === event.broadcaster_user_id) return true;
  const allowed = who === "mods" ? MODS : MEMBERS;
  return (event.badges ?? []).some((badge) => allowed.has(badge?.set_id));
}

/** What chat typed after the command, as the clip's title. */
export const titleAfter = (text, command) => String(text).trim().slice(command.length).replace(/\s+/g, " ").trim().slice(0, 100);

/** The streamer's message with `{link}` and `{user}` filled in; just the link if nothing else is left. */
export function fillReply(message, { link, user }) {
  const text = String(message || DEFAULT_REPLY)
    .replace(/\{(link|user)\}/gi, (_, key) => (key.toLowerCase() === "link" ? link : user))
    .replace(/\s+/g, " ")
    .trim();
  return text || link;
}

/** `message` is the streamer's own for a clip that was made; `user` is who asked. */
export function replyFor(outcome, { message = DEFAULT_REPLY, user = "" } = {}) {
  switch (outcome.kind) {
    case "clipped":
      return fillReply(message, { link: outcome.url, user });
    case "offline":
      return "plan.video can only clip while the stream is live.";
    case "restricted":
      return "This channel only lets some people clip, so plan.video couldn't clip that.";
    case "unclippable":
      return "Twitch doesn't allow clips in this category.";
    default:
      return "Twitch couldn't make that clip. Try again in a moment.";
  }
}

/**
 * `store` is store.mjs's, `api` defaults to twitch.mjs (tests swap it), `Socket` is a WebSocket class.
 * Call `start()` once; `add`, `remove` and `update` keep it in step with the routes.
 */
export function createLive({ env, store, api = twitch, Socket = globalThis.WebSocket, pause = wait, now = Date.now, log = console }) {
  const channels = new Map();
  const subscriptions = new Map();
  const lastClip = new Map();
  const raised = new Map();
  const seen = new Set();
  const sent = [];
  const pending = new Map();
  /** Dashboards listening for their clips (handler.mjs /api/twitch/events), told as each one starts and lands. */
  const watchers = new Set();
  const tell = (userId, event) => {
    for (const watcher of watchers) {
      try {
        watcher(userId, event);
      } catch (error) {
        log.error("twitch: a watcher failed", error?.message ?? error);
      }
    }
  };
  let bot = null;
  let app = null;
  let socket = null;
  let conduitId = "";
  let attached = "";
  let synced = false;
  let keepalive = null;
  let keepaliveFor = 10;
  let retry = null;
  let failures = 0;
  let validating = null;
  let watching = null;
  let following = false;
  let followFailed = false;
  let stopped = false;

  async function botAccess(force = false) {
    if (!bot) {
      bot = (await store.botSession()) ?? { access: "", refresh: env.botRefreshToken, expiresAt: 0 };
      if (!bot.refresh) throw new Error("The Twitch bot isn't signed in: set TWITCH_BOT_REFRESH_TOKEN.");
    }
    if (force || !bot.access || bot.expiresAt - now() < AHEAD_MS) {
      bot = { ...(await api.refreshSession(env, bot.refresh)), id: bot.id, login: bot.login };
      await store.saveBotSession(bot).catch((error) => log.error("twitch: bot login not saved", error));
    }
    if (!bot.id || !bot.login) {
      const { id, login } = await api.me(env, bot.access);
      bot = { ...bot, id, login };
      // Saved with its name, so a dev server can tell streamers which account to make a mod.
      await store.saveBotSession(bot).catch((error) => log.error("twitch: bot login not saved", error));
    }
    return bot;
  }

  async function appAccess() {
    if (!app || app.expiresAt - now() < AHEAD_MS) app = await api.appToken(env);
    return app.access;
  }

  /** The streamer's access token, renewed once at a time per channel. */
  function streamerAccess(channel, force = false) {
    if (!force && channel.session.expiresAt - now() > AHEAD_MS) return Promise.resolve(channel.session.access);
    if (pending.has(channel.broadcasterId)) return pending.get(channel.broadcasterId);
    const renewing = (async () => {
      const session = await api.refreshSession(env, channel.session.refresh);
      channel.session = session;
      await store.saveSession(channel, session).catch((error) => log.error("twitch: channel login not saved", error));
      return session.access;
    })().finally(() => pending.delete(channel.broadcasterId));
    pending.set(channel.broadcasterId, renewing);
    return renewing;
  }

  const raisedIn = (broadcasterId) => now() - (raised.get(broadcasterId) ?? -Infinity) < ROLE_MS;

  function reply(channel, message, replyTo) {
    const at = now();
    while (sent.length && at - sent[0] > REPLIES_MS) sent.shift();
    if (sent.length >= (raisedIn(channel.broadcasterId) ? REPLIES_RAISED : REPLIES)) return Promise.resolve(false);
    sent.push(at);
    return (async () => {
      const id = (await botAccess()).id;
      return api.sendChat(env, await appAccess(), { broadcasterId: channel.broadcasterId, botId: id, message, replyTo });
    })().catch((error) => {
      log.error("twitch: reply not sent", error?.message ?? error);
      return false;
    });
  }

  async function createClip(channel, title) {
    const seconds = channel.settings.clipSeconds;
    const make = async (token) => {
      try {
        return await api.createClip(env, token, channel.broadcasterId, { title, seconds });
      } catch (error) {
        // AutoMod can refuse the title chat typed; the clip itself is still wanted.
        if (error.status === 400 && title && /title/i.test(error.message)) return api.createClip(env, token, channel.broadcasterId, { seconds });
        throw error;
      }
    };
    try {
      return await make(await streamerAccess(channel));
    } catch (error) {
      if (error.status !== 401) throw error;
      return make(await streamerAccess(channel, true));
    }
  }

  /** The channel's commands and settings as saved now: another process (the dev server) may have changed them. */
  async function latest(channel) {
    const saved = await store.channelOfBroadcaster(channel.broadcasterId).catch((error) => {
      log.error("twitch: settings not read", error?.message ?? error);
      return channel;
    });
    if (!saved) return null;
    channel.commands = saved.commands;
    channel.settings = saved.settings;
    return channel;
  }

  /** Clips the moment someone asked for and replies. Returns what happened, for tests and logs. */
  async function onChat(event) {
    if (bot?.id && event.chatter_user_id === bot.id) {
      if ((event.badges ?? []).some((badge) => RAISED.has(badge?.set_id))) raised.set(event.broadcaster_user_id, now());
      else raised.delete(event.broadcaster_user_id);
      return null;
    }
    let channel = channels.get(event.broadcaster_user_id);
    if (!channel || event.chatter_user_id === bot?.id || !commandIn(event.message?.text, channel.commands)) return null;
    const at = now();
    const previous = lastClip.get(channel.broadcasterId);
    if (at - (previous ?? -Infinity) < channel.settings.cooldown * 1000) return { kind: "cooldown" };
    // Held while the settings are read, so a second ask meanwhile is the same moment.
    lastClip.set(channel.broadcasterId, at);
    channel = await latest(channel);
    const command = channel && commandIn(event.message.text, channel.commands);
    if (!channel || !command || channel.settings.paused || !mayClip(event, channel.settings.who)) {
      if (previous === undefined) lastClip.delete(event.broadcaster_user_id);
      else lastClip.set(event.broadcaster_user_id, previous);
      return null;
    }

    const title = titleAfter(event.message.text, command);
    const chatter = String(event.chatter_user_login ?? "");
    const outcome = await clip(channel, { title, chatter, command, at });
    // A streamer who took plan.video's access away: say nothing in chat, they'll see it in Stream Clipper.
    if (outcome.kind === "unauthorized") return outcome;
    if (channel.settings.replies) await reply(channel, replyFor(outcome, { message: channel.settings.reply, user: String(event.chatter_user_name || event.chatter_user_login || "") }), event.message_id);
    return outcome;
  }

  /**
   * Makes the clip, tells the dashboard and saves it once Twitch has it. `started` hears the moment Twitch
   * takes the ask (`clipping`) or refuses it; the promise ends with the clip made or not.
   */
  async function clip(channel, { title, chatter, command, at }, started = () => {}) {
    let id;
    try {
      ({ id } = await createClip(channel, title));
    } catch (error) {
      const outcome = error.status === 401 ? { kind: "unauthorized" } : error.status === 404 ? { kind: "offline" } : error.status === 403 ? { kind: "restricted" } : error.status === 400 && /categor/i.test(error.message) ? { kind: "unclippable" } : { kind: "failed" };
      if (outcome.kind === "failed") log.error("twitch: clip not made", error?.message ?? error);
      started(outcome);
      return outcome;
    }
    tell(channel.userId, { type: "clipping", id: `twclip:${id}`, chatter, command, title, at: new Date(at).toISOString() });
    started({ kind: "clipping", id });
    let made = null;
    try {
      const appToken = await appAccess();
      for (let waited = 0; !made && waited <= CLIP_WAIT_MS; waited += CLIP_POLL_MS) {
        await pause(CLIP_POLL_MS);
        made = await api.getClip(env, appToken, id).catch(() => null);
      }
      if (made) await store.addClip({ ...made, userId: channel.userId, broadcasterId: channel.broadcasterId, chatter, command });
    } catch (error) {
      log.error("twitch: clip not saved", error?.message ?? error);
      made = null;
    }
    if (!made) {
      tell(channel.userId, { type: "failed", id: `twclip:${id}` });
      return { kind: "failed" };
    }
    tell(channel.userId, { type: "clip", id: `twclip:${made.id}` });
    return { kind: "clipped", url: made.url, id: made.id };
  }

  /**
   * The streamer's own hotkey (handler.mjs /api/twitch/hotkey/<link>): their clip whether or not chat may
   * clip, under the same cooldown. Answers once Twitch takes it, with `done` for the rest; a refusal frees
   * the cooldown so the next press tries again.
   */
  async function hotkey(broadcasterId) {
    let channel = channels.get(broadcasterId);
    if (!channel) return { kind: "unknown" };
    const at = now();
    const previous = lastClip.get(broadcasterId);
    if (at - (previous ?? -Infinity) < channel.settings.cooldown * 1000) return { kind: "cooldown" };
    lastClip.set(broadcasterId, at);
    channel = await latest(channel);
    if (!channel) {
      lastClip.delete(broadcasterId);
      return { kind: "unknown" };
    }
    return new Promise((resolve) => {
      const done = clip(channel, { title: "", chatter: "", command: HOTKEY, at }, (outcome) => {
        if (outcome.kind === "clipping") return resolve({ ...outcome, done });
        if (previous === undefined) lastClip.delete(broadcasterId);
        else lastClip.set(broadcasterId, previous);
        resolve(outcome);
      }).then(async (outcome) => {
        if (outcome.kind === "clipped" && channel.settings.replies) await reply(channel, replyFor(outcome, { message: channel.settings.reply, user: channel.name }));
        return outcome;
      });
    });
  }

  async function subscribe(channel) {
    if (!conduitId || subscriptions.has(channel.broadcasterId)) return;
    try {
      const id = await api.subscribeChat(env, await appAccess(), { conduitId, broadcasterId: channel.broadcasterId, botId: (await botAccess()).id });
      // Removed while Twitch was answering.
      if (!channels.has(channel.broadcasterId)) await api.unsubscribe(env, await appAccess(), id);
      else subscriptions.set(channel.broadcasterId, id);
    } catch (error) {
      log.error(`twitch: can't listen to ${channel.login}'s chat`, error?.message ?? error);
    }
  }

  /** Matches the conduit's subscriptions to the connected channels: ends the ones left over, makes the missing. */
  async function sync() {
    const token = await appAccess();
    const botId = (await botAccess()).id;
    const kept = new Map();
    for (const found of await api.chatSubscriptions(env, token, conduitId)) {
      if (found.status === "enabled" && found.userId === botId && channels.has(found.broadcasterId) && !kept.has(found.broadcasterId)) kept.set(found.broadcasterId, found.id);
      else await api.unsubscribe(env, token, found.id);
    }
    subscriptions.clear();
    for (const [broadcasterId, id] of kept) subscriptions.set(broadcasterId, id);
    synced = true;
    for (const channel of channels.values()) await subscribe(channel);
  }

  async function findConduit() {
    const token = await appAccess();
    return (await api.conduits(env, token))[0]?.id ?? (await api.createConduit(env, token));
  }

  /** Points the conduit at this session. Twitch deletes a conduit left without a shard for 72 hours. */
  async function attach(next, id) {
    try {
      if (!conduitId) conduitId = await findConduit();
      try {
        await api.attachShard(env, await appAccess(), { conduitId, sessionId: id });
      } catch (error) {
        if (error.status !== 404) throw error;
        conduitId = await api.createConduit(env, await appAccess());
        synced = false;
        await api.attachShard(env, await appAccess(), { conduitId, sessionId: id });
      }
      if (next !== socket) return;
      attached = id;
      failures = 0;
    } catch (error) {
      log.error("twitch: the conduit didn't take this connection", error?.message ?? error);
      if (next === socket) restart();
      return;
    }
    // Missed now, it's tried again within the hour.
    if (!synced) await sync().catch((error) => log.error("twitch: chat subscriptions not matched", error?.message ?? error));
  }

  function armKeepalive(seconds) {
    clearTimeout(keepalive);
    // Twitch sends something at least this often; silence means the connection is gone.
    keepalive = setTimeout(() => restart(), (seconds + 5) * 1000);
  }

  function open(url = WSS, reconnecting = false) {
    const next = new Socket(url);
    next.addEventListener("message", (message) => {
      let data;
      try {
        data = JSON.parse(String(message.data));
      } catch {
        return;
      }
      const type = data?.metadata?.message_type;
      const messageId = data?.metadata?.message_id;
      if (messageId) {
        // Twitch can send one event twice.
        if (seen.has(messageId)) return;
        seen.add(messageId);
        if (seen.size > SEEN) seen.delete(seen.values().next().value);
      }
      if (type === "session_welcome") {
        const old = socket;
        socket = next;
        const id = String(data.payload.session.id);
        keepaliveFor = Number(data.payload.session.keepalive_timeout_seconds) || 10;
        armKeepalive(keepaliveFor);
        if (reconnecting && old && old !== next) old.close();
        // Twitch doesn't say whether a moved session keeps its id; a new one is attached again.
        if (id !== attached) void attach(next, id);
        return;
      }
      if (next !== socket) return;
      armKeepalive(keepaliveFor);
      if (type === "session_reconnect") {
        const url = reconnectTo(data.payload?.session?.reconnect_url);
        if (url) open(url, true);
        else log.error("twitch: ignored a reconnect away from Twitch");
      }
      else if (type === "revocation") subscriptions.delete(data.payload.subscription.condition?.broadcaster_user_id);
      else if (type === "notification" && data.payload?.subscription?.type === "channel.chat.message") void onChat(data.payload.event);
    });
    next.addEventListener("close", () => {
      if (next === socket && !stopped) restart();
    });
    if (!reconnecting) socket = next;
    return next;
  }

  /** A new connection; the subscriptions stay on the conduit meanwhile. */
  function restart() {
    clearTimeout(keepalive);
    const old = socket;
    socket = null;
    attached = "";
    old?.close();
    if (stopped) return;
    clearTimeout(retry);
    retry = setTimeout(() => open(), BACKOFF_MS[Math.min(failures++, BACKOFF_MS.length - 1)]);
  }

  function add(channel) {
    channels.set(channel.broadcasterId, channel);
    void subscribe(channel);
  }

  async function remove(broadcasterId) {
    channels.delete(broadcasterId);
    const id = subscriptions.get(broadcasterId);
    subscriptions.delete(broadcasterId);
    if (id) await api.unsubscribe(env, await appAccess(), id);
  }

  /** Channels connected or removed by another process (the dev server) join or leave within seconds. */
  async function follow() {
    if (following) return;
    following = true;
    try {
      // Only channels known before the list was read can be missing from it; one added meanwhile stays.
      const known = new Set(channels.keys());
      const ids = new Set(await store.connectedIds());
      for (const id of known) if (!ids.has(id) && channels.has(id)) await remove(id);
      for (const id of ids) {
        if (channels.has(id)) continue;
        const channel = await store.channelOfBroadcaster(id);
        if (channel && !channels.has(id)) add(channel);
      }
      if (followFailed) log.error("twitch: following connected channels again");
      followFailed = false;
    } catch (error) {
      if (!followFailed) log.error("twitch: connected channels not read", error?.message ?? error);
      followFailed = true;
    } finally {
      following = false;
    }
  }

  /** Hourly: each login checked, as Twitch asks, and the channels and subscriptions matched again in case one was lost. */
  async function validateAll() {
    const { access } = await botAccess();
    if ((await api.validate(access)) === false) await botAccess(true);
    for (const channel of channels.values()) {
      if ((await api.validate(channel.session.access)) === false) await streamerAccess(channel, true).catch(() => log.error(`twitch: ${channel.login}'s login stopped working`));
    }
    // Between connections, the next one matches them.
    if (attached) await sync();
    else synced = false;
  }

  return {
    onChat,
    hotkey,
    async start() {
      for (const channel of await store.channels()) channels.set(channel.broadcasterId, channel);
      open();
      validating = setInterval(() => void validateAll().catch((error) => log.error("twitch: validating", error?.message ?? error)), VALIDATE_MS);
      validating.unref?.();
      watching = setInterval(() => void follow(), FOLLOW_MS);
      watching.unref?.();
    },
    stop() {
      stopped = true;
      clearInterval(validating);
      clearInterval(watching);
      clearTimeout(keepalive);
      clearTimeout(retry);
      socket?.close();
    },
    add,
    remove,
    follow,
    /** New commands or settings from the dashboard. */
    update({ broadcasterId, commands, settings }) {
      const channel = channels.get(broadcasterId);
      if (channel) Object.assign(channel, { commands, settings });
    },
    listening: (broadcasterId) => subscriptions.has(broadcasterId),
    /** `watcher(userId, event)` hears every clip as it starts ("clipping"), lands ("clip") or doesn't ("failed"); returns the way to stop. */
    watch(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    /** Whether the bot's last reply in that chat carried a mod or VIP badge. */
    moderator: raisedIn,
    botLogin: () => bot?.login ?? "",
  };
}
