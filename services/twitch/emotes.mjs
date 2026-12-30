// The emotes in a channel's chat, for the editor's library: its own on Twitch, and what it added on 7TV and
// BTTV. Twitch lists any channel's to the app's own token, so nobody has to connect their channel for this.

const KEPT_MS = 10 * 60_000;
const MOST_KEPT = 50;
const AHEAD_MS = 60_000;
const TIMEOUT_MS = 6000;
const MOST_BYTES = 8_000_000;
const BTTV_ID = /^[0-9a-f]{24}$/;

const kept = new Map();
let app = null;

async function appAccess(env, api, fetchImpl) {
  if (!app || app.expiresAt - Date.now() < AHEAD_MS) app = await api.appToken(env, fetchImpl);
  return app.access;
}

const failed = (status, message) => Object.assign(new Error(message), { status });

/** Null when the service knows nothing of the channel. */
async function listed(url, fetchImpl, init = {}) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  return response.json();
}

// Its plain address sends megabytes for a big channel, and a few of those at once is all the memory this service has.
const SEVENTV = "query($id:String!){users{userByConnection(platform:TWITCH,platformId:$id){style{activeEmoteSet{emotes{items{alias emote{id flags{animated}}}}}}}}}";

const OTHERS = {
  "7tv": async (channelId, fetchImpl) => {
    const found = await listed("https://7tv.io/v4/gql", fetchImpl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: SEVENTV, variables: { id: channelId } }) });
    if (found?.errors?.length) throw new Error("7tv.io couldn't answer that");
    return (found?.data?.users?.userByConnection?.style?.activeEmoteSet?.emotes?.items ?? [])
      .filter(({ alias, emote }) => /^[0-9A-Za-z]{24,26}$/.test(emote?.id) && typeof alias === "string" && alias)
      .map(({ alias, emote }) => ({ from: "7tv", id: emote.id, name: alias, moving: emote.flags?.animated === true }));
  },
  bttv: async (channelId, fetchImpl) => {
    const found = await listed(`https://api.betterttv.net/3/cached/users/twitch/${channelId}`, fetchImpl);
    return [...(found?.channelEmotes ?? []), ...(found?.sharedEmotes ?? [])]
      .filter((emote) => BTTV_ID.test(emote?.id) && typeof emote.code === "string" && emote.code)
      .map((emote) => ({ from: "bttv", id: emote.id, name: emote.code, moving: emote.animated === true }));
  },
};

/** Each of the others on its own: one that's down doesn't keep the rest back, and is named in `away`. */
async function fromOthers(channelId, fetchImpl) {
  const names = Object.keys(OTHERS);
  const answers = await Promise.allSettled(names.map((name) => OTHERS[name](channelId, fetchImpl)));
  // A channel can have one emote under two names, which would be the same tile twice.
  const emotes = new Map();
  for (const emote of answers.flatMap((answer) => answer.value ?? [])) if (!emotes.has(emote.id)) emotes.set(emote.id, emote);
  return { emotes: [...emotes.values()], away: names.filter((_, i) => answers[i].status === "rejected") };
}

/** BTTV's files can't be read from another site's page, so the ones added to a video come through here. */
export async function bttvPicture(id, moving, fetchImpl) {
  if (!BTTV_ID.test(id)) throw failed(400, "That isn't a BTTV emote.");
  const read = async (path) => {
    const response = await fetchImpl(`https://cdn.betterttv.net/emote/${id}/${path}`, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
    if (!response?.ok || Number(response.headers.get("content-length")) > MOST_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer().catch(() => []));
    return bytes.length <= MOST_BYTES && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? bytes : null;
  };
  // Only a moving one has a still copy, and the other way round its own file is the still.
  const bytes = moving ? await read("3x.webp") : ((await read("static/3x.webp")) ?? (await read("3x.webp")));
  if (!bytes) throw failed(502, "That emote couldn't be loaded from BTTV.");
  return bytes;
}

async function read(env, login, { api, fetchImpl }, again = true) {
  const access = await appAccess(env, api, fetchImpl);
  try {
    const channel = await api.channelByLogin(env, access, login, fetchImpl);
    if (!channel) return { channel: null, emotes: [], away: [] };
    const [own, others] = await Promise.all([api.channelEmotes(env, access, channel.id, fetchImpl), fromOthers(channel.id, fetchImpl)]);
    return {
      channel: { login: channel.login, name: channel.name, picture: channel.picture },
      emotes: [...own.map((emote) => ({ from: "twitch", ...emote })), ...others.emotes],
      away: others.away,
    };
  } catch (error) {
    if (error?.status !== 401) throw error;
    // Twitch can end the app's token early.
    app = null;
    if (again) return read(env, login, { api, fetchImpl }, false);
    // Passed on as it is, a 401 would tell the browser its own sign-in had ended.
    throw failed(502, "Twitch didn't answer. Try again in a moment.");
  }
}

/** `{ channel, emotes, away }`; `channel` is null when Twitch has none with that name. */
export function emotesOf(env, login, { api, fetchImpl }) {
  const known = kept.get(login);
  if (known && Date.now() - known.at < KEPT_MS) return known.answer;
  const answer = read(env, login, { api, fetchImpl });
  kept.delete(login);
  kept.set(login, { answer, at: Date.now() });
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value);
  const forget = () => kept.get(login)?.answer === answer && kept.delete(login);
  answer.then(({ away }) => away.length && forget(), forget);
  return answer;
}
