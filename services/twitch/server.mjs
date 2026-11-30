import { createServer } from "node:http";
import { readFileSync } from "node:fs";

import { handleTwitch, json, Refused } from "./handler.mjs";
import { createLive } from "./live.mjs";
import { createStore, postgrest } from "./store.mjs";

const HOST = "127.0.0.1";
const PORT = 8801;

function loadEnv(path) {
  const env = {};
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return env;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

const shared = loadEnv("/etc/plan-video/r2.env");
const own = loadEnv(process.env.TWITCH_ENV || "/etc/plan-video/twitch.env");

const env = {
  // The site its logins come back to, for the redirect addresses (twitch.mjs redirectsFor).
  publicUrl: own.PUBLIC_URL || shared.PUBLIC_URL || "https://plan.video",
  clientId: own.TWITCH_CLIENT_ID || "",
  clientSecret: own.TWITCH_CLIENT_SECRET || "",
  // The plan.video bot's own login, made once with scripts/bot-login.mjs; renewed copies are kept in the database.
  botRefreshToken: own.TWITCH_BOT_REFRESH_TOKEN || "",
  supabaseUrl: shared.SUPABASE_URL || own.SUPABASE_URL || "",
  supabaseAnonKey: shared.SUPABASE_ANON_KEY || own.SUPABASE_ANON_KEY || "",
  requireInvite: (own.REQUIRE_INVITE || shared.REQUIRE_INVITE) !== "false",
};

const configured = env.clientId && env.clientSecret && own.SUPABASE_SERVICE_ROLE_KEY && own.TOKEN_KEY;
const store = configured ? createStore({ rest: postgrest({ url: env.supabaseUrl, serviceKey: own.SUPABASE_SERVICE_ROLE_KEY }), key: own.TOKEN_KEY }) : null;
const live = store && env.botRefreshToken ? createLive({ env, store }) : null;
if (!configured) console.log("twitch: not set up; see the Twitch app page in the docs");
else if (!live) console.log("twitch: TWITCH_BOT_REFRESH_TOKEN is missing, so nothing listens to chat");

const server = createServer((req, res) => {
  const path = (req.url || "").split("?")[0];
  if (!path.startsWith("/api/twitch/")) {
    json(res, 404, { error: "Unknown Twitch route." });
    return;
  }
  handleTwitch(req, res, path, { env, store, live }).catch((error) => {
    if (error instanceof Refused || Number.isInteger(error?.status)) json(res, error.status >= 400 && error.status < 600 ? error.status : 502, { error: error.message });
    else {
      console.error("twitch:", error);
      json(res, 500, { error: "Twitch isn't available right now." });
    }
  });
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.listen(PORT, HOST, () => console.log(`twitch listening on ${HOST}:${PORT}`));
live?.start().catch((error) => console.error("twitch: the chat bot didn't start", error));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    live?.stop();
    server.close(() => process.exit(0));
  });
}
