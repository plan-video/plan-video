// What the live chat bot keeps: each streamer's Twitch login and chat commands, the bot's own login, and
// the clips made from chat. Logins are sealed with TOKEN_KEY, so the database alone can't read them, and
// only this service, with the service role, reads the tables.

import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function sealer(base64Key) {
  const key = Buffer.from(base64Key || "", "base64");
  if (key.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes, base64.");
  return {
    seal(value, binding) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(binding));
      const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
      return `v1.${Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64")}`;
    },
    open(sealed, binding) {
      const raw = Buffer.from(String(sealed).slice(3), "base64");
      const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      decipher.setAAD(Buffer.from(binding));
      decipher.setAuthTag(raw.subarray(raw.length - 16));
      return JSON.parse(Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString("utf8"));
    },
  };
}

const CLIP_DAYS = 30;
const HOTKEY_LINK = /^(\d{1,32})\.([\w-]{43})$/;

/** What the bot says once a clip is made, unless the streamer wrote their own: `{link}` and `{user}` are filled in. */
export const DEFAULT_REPLY = "Clipped! {link}";
export const MOST_REPLY_LETTERS = 200;
/** How the bot behaves in a channel; these defaults are the database's too (a null reply is DEFAULT_REPLY). */
export const SETTINGS = { who: "everyone", cooldown: 30, clipSeconds: 30, replies: true, paused: false, reply: DEFAULT_REPLY };
export const CHOICES = { who: ["everyone", "members", "mods"], cooldown: [15, 30, 60, 120], clipSeconds: [15, 30, 60] };

const settingsOf = (row) => ({
  who: CHOICES.who.includes(row.who) ? row.who : SETTINGS.who,
  cooldown: CHOICES.cooldown.includes(row.cooldown) ? row.cooldown : SETTINGS.cooldown,
  clipSeconds: CHOICES.clipSeconds.includes(row.clip_seconds) ? row.clip_seconds : SETTINGS.clipSeconds,
  replies: typeof row.replies === "boolean" ? row.replies : SETTINGS.replies,
  paused: typeof row.paused === "boolean" ? row.paused : SETTINGS.paused,
  reply: typeof row.reply === "string" && row.reply.trim() ? row.reply : DEFAULT_REPLY,
});

/** `rest(method, path, body?)` is a PostgREST call with the service role. */
export function createStore({ rest, key }) {
  const box = sealer(key);
  // A hotkey link is the channel's id and a MAC of its current `hotkey`, so the database never holds the link itself.
  const hotkeyKey = createHmac("sha256", Buffer.from(key, "base64")).update("plan.video twitch hotkey").digest();
  const hotkeyMac = (userId, broadcasterId, nonce) => createHmac("sha256", hotkeyKey).update(`${userId}:${broadcasterId}:${nonce}`).digest("base64url");
  const channelOf = (row) =>
    row && {
      userId: row.user_id,
      broadcasterId: row.broadcaster_id,
      login: row.login,
      name: row.name,
      picture: row.picture,
      commands: Array.isArray(row.commands) && row.commands.length ? row.commands : ["!clip"],
      settings: settingsOf(row),
      hotkey: typeof row.hotkey === "string" && row.hotkey ? row.hotkey : null,
      session: box.open(row.sealed, `twitch:${row.user_id}:${row.broadcaster_id}`),
    };
  const sealedFor = (userId, broadcasterId, session) => box.seal(session, `twitch:${userId}:${broadcasterId}`);
  const eq = (value) => `eq.${encodeURIComponent(value)}`;

  return {
    async channel(userId) {
      const rows = await rest("GET", `twitch_channels?select=*&user_id=${eq(userId)}`);
      return channelOf(rows?.[0]) ?? null;
    },
    async channelOfBroadcaster(broadcasterId) {
      const rows = await rest("GET", `twitch_channels?select=*&broadcaster_id=${eq(broadcasterId)}`);
      return channelOf(rows?.[0]) ?? null;
    },
    async connectedIds() {
      return ((await rest("GET", "twitch_channels?select=broadcaster_id")) ?? []).map((row) => row.broadcaster_id);
    },
    async channels() {
      return ((await rest("GET", "twitch_channels?select=*")) ?? []).map(channelOf);
    },
    async saveChannel({ userId, broadcaster, session, commands }) {
      await rest("POST", "twitch_channels?on_conflict=user_id", {
        user_id: userId,
        broadcaster_id: broadcaster.id,
        login: broadcaster.login,
        name: broadcaster.name,
        picture: broadcaster.picture,
        commands,
        sealed: sealedFor(userId, broadcaster.id, session),
        updated_at: new Date().toISOString(),
      }, "resolution=merge-duplicates,return=minimal");
    },
    async saveSession(channel, session) {
      await rest("PATCH", `twitch_channels?user_id=${eq(channel.userId)}`, { sealed: sealedFor(channel.userId, channel.broadcasterId, session), updated_at: new Date().toISOString() });
    },
    /** `changes` holds `commands` and any of SETTINGS, already checked. */
    async saveSettings(userId, changes) {
      const row = { updated_at: new Date().toISOString() };
      if (changes.commands) row.commands = changes.commands;
      if (changes.who !== undefined) row.who = changes.who;
      if (changes.cooldown !== undefined) row.cooldown = changes.cooldown;
      if (changes.clipSeconds !== undefined) row.clip_seconds = changes.clipSeconds;
      if (changes.replies !== undefined) row.replies = changes.replies;
      if (changes.paused !== undefined) row.paused = changes.paused;
      if (changes.reply !== undefined) row.reply = changes.reply === DEFAULT_REPLY ? null : changes.reply;
      await rest("PATCH", `twitch_channels?user_id=${eq(userId)}`, row);
    },
    /** Turning it on again makes a new link, so any copy of the old one stops working. */
    async saveHotkey(userId, on) {
      await rest("PATCH", `twitch_channels?user_id=${eq(userId)}`, { hotkey: on ? randomBytes(18).toString("base64url") : null, updated_at: new Date().toISOString() });
    },
    /** The secret part of the channel's hotkey link, or null while the hotkey is off. */
    hotkeyLink(channel) {
      return channel?.hotkey ? `${channel.broadcasterId}.${hotkeyMac(channel.userId, channel.broadcasterId, channel.hotkey)}` : null;
    },
    async channelOfHotkey(link) {
      const match = HOTKEY_LINK.exec(String(link ?? ""));
      if (!match) return null;
      const rows = await rest("GET", `twitch_channels?select=*&broadcaster_id=${eq(match[1])}`);
      const row = rows?.[0];
      if (!row?.hotkey) return null;
      const expected = Buffer.from(hotkeyMac(row.user_id, row.broadcaster_id, row.hotkey));
      const given = Buffer.from(match[2]);
      return given.length === expected.length && timingSafeEqual(given, expected) ? channelOf(row) : null;
    },
    async removeChannel(userId) {
      await rest("DELETE", `twitch_channels?user_id=${eq(userId)}`);
    },
    async addClip(clip) {
      await rest("POST", "twitch_live_clips?on_conflict=id", {
        id: clip.id,
        user_id: clip.userId,
        broadcaster_id: clip.broadcasterId,
        title: clip.title,
        seconds: clip.seconds,
        thumb: clip.thumb,
        chatter: clip.chatter,
        command: clip.command,
        created_at: clip.createdAt,
      }, "resolution=ignore-duplicates,return=minimal");
    },
    async clips(userId) {
      const since = new Date(Date.now() - CLIP_DAYS * 86_400_000).toISOString();
      return (await rest("GET", `twitch_live_clips?select=*&user_id=${eq(userId)}&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=100`)) ?? [];
    },
    async botSession() {
      const rows = await rest("GET", "twitch_bot?select=sealed&id=eq.1");
      return rows?.[0] ? box.open(rows[0].sealed, "twitch-bot") : null;
    },
    async saveBotSession(session) {
      await rest("POST", "twitch_bot?on_conflict=id", { id: 1, sealed: box.seal(session, "twitch-bot"), updated_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal");
    },
  };
}

export function postgrest({ url, serviceKey, fetchImpl = fetch }) {
  return async (method, path, body, prefer = "return=minimal") => {
    const response = await fetchImpl(`${url}/rest/v1/${path}`, {
      method,
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", ...(method === "GET" ? {} : { Prefer: prefer }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`The database refused ${method} ${path.split("?")[0]}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
}
