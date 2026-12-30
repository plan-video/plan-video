// Twitch's own API, for the live chat bot. The streamer's login makes clips (clips:edit) and lets the bot
// speak in their chat with Twitch's Chat Bot badge (channel:bot); the bot's grant (user:bot, user:read:chat,
// user:write:chat) lets the app's token read and write chat as the bot.

const ID = "https://id.twitch.tv/oauth2";
const HELIX = "https://api.twitch.tv/helix";
const TIMEOUT_MS = 15_000;

export const STREAMER_SCOPES = "channel:bot clips:edit";
export const BOT_SCOPES = "user:bot user:read:chat user:write:chat";

export class TwitchError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** The redirect URIs must match the ones saved on the Twitch app exactly. */
export function redirectsFor(site = "https://plan.video") {
  const own = new URL(site);
  const www = new URL(site);
  if (!www.hostname.startsWith("www.")) www.hostname = `www.${www.hostname}`;
  return new Set([`${own.origin}/twitch/callback`, `${www.origin}/twitch/callback`, "http://127.0.0.1:5173/twitch/callback", "http://localhost:5173/twitch/callback"]);
}

export function authorizeUrl(env, { redirectUri, state, scopes = STREAMER_SCOPES }) {
  const url = new URL(`${ID}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopes);
  url.searchParams.set("state", state);
  // Always ask, so someone signed in to Twitch as the wrong channel can switch.
  url.searchParams.set("force_verify", "true");
  return url.toString();
}

async function tokenCall(env, params, fetchImpl) {
  const response = await fetchImpl(`${ID}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.clientId, client_secret: env.clientSecret, ...params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.access_token !== "string") {
    throw new TwitchError(response.status === 400 || response.status === 401 ? 401 : 502, response.status < 500 ? "Twitch login expired. Connect Twitch again." : "Twitch didn't answer. Try again in a moment.");
  }
  return body;
}

/** `{ access, refresh, expiresAt, scopes }` from a login code. */
export async function exchangeCode(env, { code, redirectUri }, fetchImpl = fetch) {
  return session(await tokenCall(env, { code, grant_type: "authorization_code", redirect_uri: redirectUri }, fetchImpl));
}

export async function refreshSession(env, refresh, fetchImpl = fetch) {
  const renewed = session(await tokenCall(env, { grant_type: "refresh_token", refresh_token: refresh }, fetchImpl));
  // Twitch may hand back a new refresh token; when it doesn't, the old one still works.
  return { ...renewed, refresh: renewed.refresh || refresh };
}

/** The app's own token, for sending chat with the Chat Bot badge. It can't be refreshed, only asked for again. */
export async function appToken(env, fetchImpl = fetch) {
  return session(await tokenCall(env, { grant_type: "client_credentials" }, fetchImpl));
}

const session = (body) => ({
  access: body.access_token,
  refresh: typeof body.refresh_token === "string" ? body.refresh_token : "",
  expiresAt: Date.now() + Math.max(60, Number(body.expires_in) || 3600) * 1000,
  scopes: Array.isArray(body.scope) ? body.scope : [],
});

export async function revoke(env, token, fetchImpl = fetch) {
  const response = await fetchImpl(`${ID}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.clientId, token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => null);
  // A token that's already gone is what was asked for.
  return !!response && (response.ok || response.status === 400);
}

/** One Helix call. `token` is a user's or the app's access token. */
export async function helix(env, token, path, { method = "GET", body, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${HELIX}${path}`, {
    method,
    headers: { "Client-Id": env.clientId, Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new TwitchError(response.status, typeof payload?.message === "string" ? payload.message.slice(0, 300) : `Twitch answered ${response.status}.`);
  return payload;
}

/** The Twitch user a token belongs to: `{ id, login, name, picture }`. */
export async function me(env, token, fetchImpl = fetch) {
  const payload = await helix(env, token, "/users", { fetchImpl });
  const user = userOf(payload);
  if (!user) throw new TwitchError(502, "Twitch didn't say which channel signed in.");
  return user;
}

const userOf = (payload) => {
  const user = payload?.data?.[0];
  if (typeof user?.id !== "string") return null;
  return { id: user.id, login: String(user.login ?? ""), name: String(user.display_name || user.login || ""), picture: typeof user.profile_image_url === "string" ? user.profile_image_url : null };
};

/** The channel with that name in its address, or null when Twitch has none. */
export async function channelByLogin(env, token, login, fetchImpl = fetch) {
  return userOf(await helix(env, token, `/users?login=${encodeURIComponent(login)}`, { fetchImpl }));
}

/** The emotes a channel made for its subscribers, followers and cheerers: `{ id, name, moving }`. */
export async function channelEmotes(env, token, broadcasterId, fetchImpl = fetch) {
  const payload = await helix(env, token, `/chat/emotes?broadcaster_id=${encodeURIComponent(broadcasterId)}`, { fetchImpl });
  return (payload?.data ?? [])
    .filter((emote) => /^\w+$/.test(emote?.id) && typeof emote.name === "string" && emote.name)
    .map((emote) => ({ id: emote.id, name: emote.name, moving: Array.isArray(emote.format) && emote.format.includes("animated") }));
}

/** Starts a clip of the last `seconds` of the broadcast. Twitch makes it in the background: `{ id }`. */
export async function createClip(env, token, broadcasterId, { title = "", seconds = 30, fetchImpl = fetch } = {}) {
  const query = new URLSearchParams({ broadcaster_id: broadcasterId, duration: String(seconds) });
  if (title) query.set("title", title);
  const payload = await helix(env, token, `/clips?${query}`, { method: "POST", fetchImpl });
  const id = payload?.data?.[0]?.id;
  if (typeof id !== "string") throw new TwitchError(502, "Twitch didn't make the clip.");
  return { id };
}

/** A clip once Twitch has made it, or null while it's still being made. */
export async function getClip(env, token, id, fetchImpl = fetch) {
  const payload = await helix(env, token, `/clips?id=${encodeURIComponent(id)}`, { fetchImpl });
  const clip = payload?.data?.[0];
  if (!clip) return null;
  return {
    id: clip.id,
    url: String(clip.url || `https://clips.twitch.tv/${clip.id}`),
    title: String(clip.title ?? ""),
    seconds: Number(clip.duration) || 30,
    thumb: typeof clip.thumbnail_url === "string" ? clip.thumbnail_url : null,
    game: String(clip.game_id ?? ""),
    createdAt: typeof clip.created_at === "string" ? clip.created_at : new Date().toISOString(),
  };
}

/** Sends `message` to the channel's chat as the bot, as a reply when `replyTo` is a message id. */
export async function sendChat(env, appAccess, { broadcasterId, botId, message, replyTo }, fetchImpl = fetch) {
  const payload = await helix(env, appAccess, "/chat/messages", {
    method: "POST",
    body: { broadcaster_id: broadcasterId, sender_id: botId, message: message.slice(0, 500), ...(replyTo ? { reply_parent_message_id: replyTo } : {}) },
    fetchImpl,
  });
  return payload?.data?.[0]?.is_sent === true;
}

// The bot listens through a conduit, with the app's token: Twitch keeps the subscriptions while the service
// restarts, and a channel whose streamer granted channel:bot doesn't count toward the 100-channel join limit.

/** The app's conduits, `{ id, shards }`; plan.video keeps one. */
export async function conduits(env, appAccess, fetchImpl = fetch) {
  const payload = await helix(env, appAccess, "/eventsub/conduits", { fetchImpl });
  return (payload?.data ?? []).map((conduit) => ({ id: String(conduit.id), shards: Number(conduit.shard_count) || 0 }));
}

export async function createConduit(env, appAccess, fetchImpl = fetch) {
  const payload = await helix(env, appAccess, "/eventsub/conduits", { method: "POST", body: { shard_count: 1 }, fetchImpl });
  const id = payload?.data?.[0]?.id;
  if (typeof id !== "string") throw new TwitchError(502, "Twitch didn't make the conduit.");
  return id;
}

/** Points the conduit's only shard at a WebSocket session; Twitch closes a session not attached within 10 s. */
export async function attachShard(env, appAccess, { conduitId, sessionId }, fetchImpl = fetch) {
  const payload = await helix(env, appAccess, "/eventsub/conduits/shards", {
    method: "PATCH",
    body: { conduit_id: conduitId, shards: [{ id: "0", transport: { method: "websocket", session_id: sessionId } }] },
    fetchImpl,
  });
  // A 202 can still carry a refusal for the shard.
  const error = payload?.errors?.[0];
  if (error) throw new TwitchError(400, String(error.message ?? "Twitch didn't attach the shard.").slice(0, 300));
}

/** Listens to a channel's chat through the conduit, as the bot: the subscription's id. */
export async function subscribeChat(env, appAccess, { conduitId, broadcasterId, botId }, fetchImpl = fetch) {
  try {
    const payload = await helix(env, appAccess, "/eventsub/subscriptions", {
      method: "POST",
      body: { type: "channel.chat.message", version: "1", condition: { broadcaster_user_id: broadcasterId, user_id: botId }, transport: { method: "conduit", conduit_id: conduitId } },
      fetchImpl,
    });
    return String(payload?.data?.[0]?.id ?? "");
  } catch (error) {
    // Already listening: Twitch names the subscription that exists.
    if (error.status === 409) return error.message.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? "";
    throw error;
  }
}

/** Every chat subscription on the conduit: `{ id, status, broadcasterId, userId }`. */
export async function chatSubscriptions(env, appAccess, conduitId, fetchImpl = fetch) {
  const found = [];
  let after = "";
  do {
    const query = new URLSearchParams({ conduit_id: conduitId });
    if (after) query.set("after", after);
    const payload = await helix(env, appAccess, `/eventsub/subscriptions?${query}`, { fetchImpl });
    for (const subscription of payload?.data ?? []) {
      if (subscription.type !== "channel.chat.message") continue;
      found.push({ id: String(subscription.id), status: String(subscription.status), broadcasterId: String(subscription.condition?.broadcaster_user_id ?? ""), userId: String(subscription.condition?.user_id ?? "") });
    }
    after = typeof payload?.pagination?.cursor === "string" ? payload.pagination.cursor : "";
  } while (after);
  return found;
}

export async function unsubscribe(env, appAccess, id, fetchImpl = fetch) {
  await helix(env, appAccess, `/eventsub/subscriptions?id=${encodeURIComponent(id)}`, { method: "DELETE", fetchImpl }).catch(() => {});
}

/** Whether a user token still works; Twitch asks apps to check each one when they start and every hour. */
export async function validate(token, fetchImpl = fetch) {
  const response = await fetchImpl(`${ID}/validate`, { headers: { Authorization: `OAuth ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!response) return null;
  if (response.status === 401) return false;
  return response.ok;
}
