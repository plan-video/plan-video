Clip Studio can clip a stream while it's live: when someone types one of the streamer's chat commands, such as `!clip`, plan.video makes a Twitch clip of that moment and replies in chat with the link, from a bot account of your own. This needs a Twitch app, a Twitch account for the bot, and the `twitch` service. Without them, Clip Studio still finds clips in past streams.

The same app and service list a channel's emotes, with the ones it has on 7TV and BTTV, for **Twitch emotes** in the editor's library, which is left out without them. That part doesn't need the bot, and 7TV and BTTV need no keys.

## Create the app

<Steps>
  <Step title="Register the app">
    Sign in at [dev.twitch.tv/console](https://dev.twitch.tv/console) and register an application. Choose the category **Chat Bot** and the client type **Confidential**.
  </Step>
  <Step title="Add the redirect URLs">
    Add `https://your-domain.com/twitch/callback`, `http://localhost:3000` for signing the bot in, and `http://127.0.0.1:5173/twitch/callback` for the dev server.
  </Step>
</Steps>

Streamers who connect allow `channel:bot`, so the bot can speak in their chat with Twitch's Chat Bot badge, and `clips:edit`, so it can make clips of their stream.

## Sign the bot in

Make a separate Twitch account for the bot, such as `yoursitebot`; its name is what chat sees. Then, on your own computer, with the app's **Client ID** and a **Client Secret**:

```bash
TWITCH_CLIENT_ID=your-client-id TWITCH_CLIENT_SECRET=your-client-secret node services/twitch/scripts/bot-login.mjs
```

Open the link it prints in a browser signed in to Twitch as the bot, not as your own channel. It prints a `TWITCH_BOT_REFRESH_TOKEN` line for the settings below.

## Add the keys

```bash /etc/plan-video/twitch.env
TWITCH_CLIENT_ID=your-client-id
TWITCH_CLIENT_SECRET=your-client-secret
TWITCH_BOT_REFRESH_TOKEN=from-the-script
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
# Seals each streamer's Twitch login in the database: openssl rand -base64 32
TOKEN_KEY=a-new-key
```

Apply the three Twitch migrations in `supabase/migrations` (`…_twitch_live.sql`, `…_twitch_bot_settings.sql` and `…_twitch_bot_reply.sql`), add the route below to Caddy before the site's own `handle`, deploy the `twitch` service and restart it:

```caddy
handle /api/twitch/* {
	reverse_proxy 127.0.0.1:8801
}
```

```bash
systemctl restart plan-video-twitch
```

To try it from the dev server, put the same keys in `apps/web/server.env`, with the sealing key as `TWITCH_TOKEN_KEY`. The dev server only connects channels and lists their clips; it never answers chat.

## Limits

- Each channel gets one clip every 30 seconds by default; typing a command again inside that time doesn't make another or reply again. Each streamer can change this, the clip length, who can clip, whether the bot replies and what it says (`{link}` is the clip's link, `{user}` who asked) under **Clip live from Twitch chat** in Clip Studio or in **Settings → Twitch bot**.
- The bot replies at most 18 times in 30 seconds across every channel, under Twitch's limit for bots that aren't moderators. In a channel where the bot is a moderator or VIP it can go on to 90, so Clip Studio suggests streamers type `/mod <bot>` in their chat. It sees its role from the badges on its own replies there.
- There's no cap on how many channels connect. The bot listens through one EventSub conduit with the app's token, and channels whose streamer allowed `channel:bot` don't count toward Twitch's 100-channel limit. Twitch keeps the conduit for 72 hours while the service is down; after that the service makes a new one when it starts.
- A Twitch clip is the last 15, 30 or 60 seconds of the stream, and only while it's live.
