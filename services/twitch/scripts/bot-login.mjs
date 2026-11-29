// Signs the plan.video bot's own Twitch account in, once, and prints the refresh token for twitch.env.
// Run it on your own computer, with the Twitch app's keys in the environment:
//   TWITCH_CLIENT_ID=… TWITCH_CLIENT_SECRET=… node services/twitch/scripts/bot-login.mjs
// then open the link it prints, in a browser signed in to Twitch as the bot (not as your channel).

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

import { authorizeUrl, BOT_SCOPES, exchangeCode, me } from "../twitch.mjs";

const PORT = 3000;
const redirectUri = `http://localhost:${PORT}`;
const env = { clientId: process.env.TWITCH_CLIENT_ID || "", clientSecret: process.env.TWITCH_CLIENT_SECRET || "" };
if (!env.clientId || !env.clientSecret) {
  console.error("Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET first.");
  process.exit(1);
}
const state = randomBytes(16).toString("hex");

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  if (url.searchParams.get("state") !== state) {
    res.writeHead(400).end("That's not the login this script started.");
    return;
  }
  try {
    const session = await exchangeCode(env, { code: url.searchParams.get("code") ?? "", redirectUri });
    const bot = await me(env, session.access);
    res.writeHead(200, { "Content-Type": "text/plain" }).end(`Signed in as ${bot.login}. Back to the terminal.`);
    console.log(`\nSigned in as ${bot.login} (${bot.id}). Add this line to /etc/plan-video/twitch.env:\n\nTWITCH_BOT_REFRESH_TOKEN=${session.refresh}\n`);
  } catch (error) {
    res.writeHead(500).end("Twitch refused the login. See the terminal.");
    console.error(error.message);
  }
  server.close();
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Add ${redirectUri} as an OAuth Redirect URL on the Twitch app if it isn't there, then open:\n\n${authorizeUrl(env, { redirectUri, state, scopes: BOT_SCOPES })}\n`);
});
