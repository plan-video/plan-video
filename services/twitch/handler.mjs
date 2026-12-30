// Stream Clipper's live chat bot, as the dashboard sees it: connect a Twitch channel, keep its chat
// commands in step, list the clips chat made, disconnect. Twitch's tokens never leave this service.

import * as twitch from "./twitch.mjs";
import { bttvPicture, emotesOf } from "./emotes.mjs";
import { CHOICES, DEFAULT_REPLY, MOST_REPLY_LETTERS, SETTINGS } from "./store.mjs";

const JSON_MAX = 16 * 1024;
const MOST_COMMANDS = 5;
const MOST_COMMAND_LETTERS = 30;
const SESSIONS = new Map();
const WINDOWS = new Map();
/** Open event streams per person (a tab each), and in all. */
const STREAMS = new Map();
const MOST_STREAMS_EACH = 5;
const MOST_STREAMS = 2000;
/** Proxies drop a quiet connection; a comment line now and then keeps it open. */
const BEAT_MS = 25_000;
/** The sign-in was checked when the stream opened, so it ends now and then and the dashboard opens it again with a fresh one. */
const STREAM_MS = 30 * 60_000;

export class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** One word each, at most five, "!clip" when there are none; services/clips/said.mjs checks them the same way. */
export function commandsOf(value) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    if (typeof entry !== "string") continue;
    const text = entry.trim();
    if (!text || /\s/.test(text) || text.length > MOST_COMMAND_LETTERS || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length >= MOST_COMMANDS) break;
  }
  return out.length ? out : ["!clip"];
}

function limit(name, max, seconds) {
  const now = Date.now();
  const entry = WINDOWS.get(name);
  if (!entry || entry.reset <= now) {
    WINDOWS.set(name, { count: 1, reset: now + seconds * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > max) throw new Refused(429, "Too many requests. Wait a few minutes and try again.");
}

// OAuth-client tokens (Claude's connector, say) carry `client_id` and only work at /mcp.
function grantedToApp(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))?.client_id != null;
  } catch {
    return false;
  }
}

const supabaseCall = (env, fetchImpl, token, path, init = {}) =>
  fetchImpl(`${env.supabaseUrl}${path}`, { ...init, headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(5000) });

/** The signed-in person's session; `allowed` turns true only once has_access said so, and a refusal is asked again next time. */
async function sessionFor(req, env, fetchImpl) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096 || grantedToApp(token)) throw new Refused(401, "Sign in to connect Twitch.");
  const cached = SESSIONS.get(token);
  if (cached && cached.until > Date.now()) return cached;

  const res = await supabaseCall(env, fetchImpl, token, "/auth/v1/user");
  const user = res.ok ? await res.json() : null;
  if (typeof user?.id !== "string") throw new Refused(401, "Sign in to connect Twitch.");
  if (SESSIONS.size > 5000) SESSIONS.clear();
  const session = { token, user: { id: user.id }, allowed: !env.requireInvite, until: Date.now() + 60_000 };
  SESSIONS.set(token, session);
  return session;
}

async function letIn(session, env, fetchImpl) {
  if (session.allowed) return;
  const access = await supabaseCall(env, fetchImpl, session.token, "/rest/v1/rpc/has_access", { method: "POST", body: "{}" });
  if (!access.ok || (await access.json()) !== true) throw new Refused(403, "This account hasn't been let in yet.");
  session.allowed = true;
}

/** Someone no longer let in can still stop the bot acting for them: pause it or disconnect. */
const onlyStops = (path, body) => path === "/api/twitch/disconnect" || (path === "/api/twitch/settings" && body?.paused === true && Object.keys(body).length === 1);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > JSON_MAX) {
        reject(new Refused(413, "That request is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Refused(400, "That request can't be read."));
      }
    });
    req.on("error", reject);
  });
}

export function json(res, status, body) {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(payload);
}

/** The channel as the dashboard sees it, with the bot's name: a dev server has no bot running, so it reads the saved login. */
async function shown(channel, { live, store }) {
  const bot = live?.botLogin() || (await store.botSession().catch(() => null))?.login || "";
  return { login: channel.login, name: channel.name, picture: channel.picture, commands: channel.commands, settings: channel.settings, listening: live?.listening(channel.broadcasterId) ?? false, bot, moderator: live?.moderator(channel.broadcasterId) ?? false };
}

/** The bot's message after a clip, on one line; empty goes back to the default. */
export function replyOf(value) {
  if (typeof value !== "string") throw new Refused(400, "That message can't be used.");
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return DEFAULT_REPLY;
  if (text.length > MOST_REPLY_LETTERS) throw new Refused(400, `Keep the message under ${MOST_REPLY_LETTERS} letters.`);
  // Twitch reads a message starting with / or . as a chat command.
  if (/^[/.]/.test(text)) throw new Refused(400, "The message can't start with / or a dot.");
  return text;
}

/** The changes a person asked for, each one checked: `commands` and any of the bot's settings. */
export function changesOf(body) {
  const changes = {};
  if (body.commands !== undefined) changes.commands = commandsOf(body.commands);
  if (body.reply !== undefined) changes.reply = replyOf(body.reply);
  for (const key of ["who", "cooldown", "clipSeconds"]) {
    if (body[key] === undefined) continue;
    if (!CHOICES[key].includes(body[key])) throw new Refused(400, "That setting isn't one plan.video offers.");
    changes[key] = body[key];
  }
  for (const key of ["replies", "paused"]) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") throw new Refused(400, "That setting isn't one plan.video offers.");
    changes[key] = body[key];
  }
  return changes;
}

/** Sends the person's clips as chat asks for them, as server-sent events; 204 where no bot runs (the dashboard then only polls). */
function watchClips(req, res, user, live) {
  if (!live) {
    res.writeHead(204);
    res.end();
    return;
  }
  const open = STREAMS.get(user.id) ?? 0;
  let total = 0;
  for (const count of STREAMS.values()) total += count;
  if (open >= MOST_STREAMS_EACH || total >= MOST_STREAMS) throw new Refused(429, "Too many open tabs. Close one and try again.");
  STREAMS.set(user.id, open + 1);
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  res.write(": open\n\n");
  const stop = live.watch((userId, event) => {
    if (userId === user.id) res.write(`data: ${JSON.stringify(event)}\n\n`);
  });
  const beat = setInterval(() => res.write(": beat\n\n"), BEAT_MS);
  const end = setTimeout(() => res.end(), STREAM_MS);
  beat.unref?.();
  end.unref?.();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    stop();
    clearInterval(beat);
    clearTimeout(end);
    const left = (STREAMS.get(user.id) ?? 1) - 1;
    if (left > 0) STREAMS.set(user.id, left);
    else STREAMS.delete(user.id);
  };
  req.on("close", close);
  res.on("close", close);
}

/** `live` is live.mjs's bot, or null where it isn't running (it's then only connecting and listing). */
export async function handleTwitch(req, res, path, { env, store, live, api = twitch, fetchImpl = fetch }) {
  if (!env.clientId || !env.clientSecret || !store) {
    json(res, 503, { error: "Live clipping isn't set up on this server." });
    return;
  }
  const session = await sessionFor(req, env, fetchImpl);
  const { user } = session;
  limit(`twitch:${user.id}`, 300, 600);
  if (req.method !== "POST") await letIn(session, env, fetchImpl);

  if (req.method === "GET" && path === "/api/twitch/channel") {
    const channel = await store.channel(user.id);
    json(res, 200, { channel: channel ? await shown(channel, { live, store }) : null });
    return;
  }

  if (req.method === "GET" && path === "/api/twitch/clips") {
    const channel = await store.channel(user.id);
    const rows = await store.clips(user.id);
    json(res, 200, {
      clips: rows.map((row) => ({
        id: `twclip:${row.id}`,
        source: "twitch",
        title: row.title ?? "",
        seconds: Number(row.seconds) || 30,
        createdAt: row.created_at,
        game: "",
        thumb: row.thumb ?? null,
        views: 0,
        channel: channel?.name ?? "",
        login: channel?.login ?? "",
        chatter: row.chatter ?? "",
        command: row.command ?? "!clip",
      })),
    });
    return;
  }

  if (req.method === "GET" && path === "/api/twitch/emotes") {
    const login = (new URL(req.url, "http://localhost").searchParams.get("channel") ?? "").toLowerCase();
    if (!/^[a-z0-9_]{2,25}$/.test(login)) throw new Refused(400, "That isn't a Twitch channel's name.");
    json(res, 200, await emotesOf(env, login, { api, fetchImpl }));
    return;
  }

  if (req.method === "GET" && path === "/api/twitch/bttv") {
    const { searchParams } = new URL(req.url, "http://localhost");
    const bytes = await bttvPicture(searchParams.get("id") ?? "", searchParams.get("moving") === "true", fetchImpl);
    res.writeHead(200, { "Content-Type": "image/webp", "Content-Length": bytes.length, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
    res.end(bytes);
    return;
  }

  if (req.method === "GET" && path === "/api/twitch/events") {
    watchClips(req, res, user, live);
    return;
  }

  if (req.method !== "POST") throw new Refused(405, "Use POST.");
  const body = await readBody(req);
  if (!onlyStops(path, body)) await letIn(session, env, fetchImpl);

  if (path === "/api/twitch/authorize") {
    const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri : "";
    const state = typeof body.state === "string" ? body.state : "";
    if (!twitch.redirectsFor(env.publicUrl).has(redirectUri) || !/^[\w-]{16,128}$/.test(state)) throw new Refused(400, "That Twitch redirect address isn't allowed.");
    json(res, 200, { url: twitch.authorizeUrl(env, { redirectUri, state }) });
    return;
  }

  if (path === "/api/twitch/connect") {
    limit(`twitch-connect:${user.id}`, 20, 3600);
    const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri : "";
    const code = typeof body.code === "string" ? body.code : "";
    if (!twitch.redirectsFor(env.publicUrl).has(redirectUri) || !code || code.length > 512) throw new Refused(400, "That Twitch login can't be used. Start again.");
    const session = await api.exchangeCode(env, { code, redirectUri }, fetchImpl);
    if (!twitch.STREAMER_SCOPES.split(" ").every((scope) => session.scopes.includes(scope))) {
      await api.revoke(env, session.access, fetchImpl);
      throw new Refused(400, "plan.video needs both permissions Twitch asked about. Connect Twitch again and allow them.");
    }
    const broadcaster = await api.me(env, session.access, fetchImpl);
    const other = await store.channelOfBroadcaster(broadcaster.id);
    if (other && other.userId !== user.id) {
      await api.revoke(env, session.access, fetchImpl);
      throw new Refused(409, "That Twitch channel is already connected to another plan.video account.");
    }
    const before = await store.channel(user.id);
    const commands = commandsOf(body.commands);
    await store.saveChannel({ userId: user.id, broadcaster, session, commands });
    // A different channel replaces the old one, whose login is ended.
    if (before && before.broadcasterId !== broadcaster.id) {
      await live?.remove(before.broadcasterId);
      await api.revoke(env, before.session.access, fetchImpl);
    }
    const channel = { userId: user.id, broadcasterId: broadcaster.id, login: broadcaster.login, name: broadcaster.name, picture: broadcaster.picture, commands, settings: before?.settings ?? { ...SETTINGS }, session };
    live?.add(channel);
    json(res, 200, { channel: await shown(channel, { live, store }) });
    return;
  }

  if (path === "/api/twitch/settings") {
    const channel = await store.channel(user.id);
    if (!channel) throw new Refused(404, "Connect Twitch first.");
    const { commands, ...settings } = changesOf(body);
    await store.saveSettings(user.id, { commands, ...settings });
    const changed = { ...channel, commands: commands ?? channel.commands, settings: { ...channel.settings, ...settings } };
    live?.update(changed);
    json(res, 200, { channel: await shown(changed, { live, store }) });
    return;
  }

  if (path === "/api/twitch/disconnect") {
    const channel = await store.channel(user.id);
    if (!channel) {
      json(res, 200, { revoked: true });
      return;
    }
    await store.removeChannel(user.id);
    await live?.remove(channel.broadcasterId);
    const revoked = await api.revoke(env, channel.session.access, fetchImpl);
    json(res, 200, { revoked });
    return;
  }

  throw new Refused(404, "Unknown Twitch route.");
}
