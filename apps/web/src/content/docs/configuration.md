The website takes its settings when it's built. Each service reads its files from `/etc/plan-video` when it starts.

## The website

`apps/web/.env`, read by the dev server and by `npm run build`. Start from `apps/web/.env.example`.

| Key | | What it does |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Required | Your Supabase project's address. Without it and the key, sign-in is off. |
| `VITE_SUPABASE_ANON_KEY` | Required | Its publishable key, which is safe in a browser |
| `VITE_INVITE_ONLY` | | `true` makes the website stop anyone not let in, as well as the database and services. A copy built from this repository leaves it off unless you set it. |
| `VITE_TURNSTILE_SITE_KEY` | | A [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) site key, which checks for bots when someone asks for a sign-in email or enters a password. Build and put up the site with it first, then turn on CAPTCHA protection in Supabase under **Authentication** → **Attack Protection**, with Turnstile's secret key. Turning it on first refuses every sign-in. |
| `VITE_APP_URL` | | Your site's address, like `https://your-domain.com`; set it for every build. Sign-in emails and the networks' logins come back to it, and the dashboard shows the agent address with it. Leave it empty on the dev server, so sign-in comes back to `localhost`. |
| `VITE_LINKEDIN_PAGES` | | `true` lets LinkedIn's **Connect** button in Connections add company Pages. See [LinkedIn app](/docs/linkedin-app). |
| `VITE_SENTRY_DSN` | | A [Sentry](https://sentry.io) project's DSN, for reporting a build's errors. Without it, nothing is reported and Sentry isn't loaded. |
| `VITE_UMAMI_WEBSITE_ID`, `VITE_UMAMI_SCRIPT_URL`, `VITE_UMAMI_DOMAINS` | | [Umami](https://umami.is) analytics. Off when empty. |
| `VITE_PUBLISHER_URL` | | Where the dev server sends `/api/publisher`. Default `VITE_APP_URL`, else `https://plan.video`. Only the dev server reads it. |
| `VITE_AGENT_CHAT_URL` | | An agent chat host for the editor. Without it, the editor's agent chat stays off. |
| `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY` | | Adds files from Google Drive. Off unless both are set. See [Google Drive](#google-drive). |

Keys with the `VITE_` prefix are built into the browser bundle, so `apps/web/.env` holds nothing else: the dev server and the build stop if it does.

The secrets the dev server needs to stand in for the services go in `apps/web/server.env`, from `apps/web/server.env.example`: the networks' keys, `ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY`, and Stripe's keys with `BILLING_DB_KEY`. Vite never reads that file, git ignores it, and a build fails if any of its values turns up in what it wrote.

<Warning>
Set `VITE_APP_URL` for every build you put up. Without it, the website takes itself for plan.video: connecting TikTok, YouTube, LinkedIn, X, Instagram, Facebook or Threads asks people to open plan.video, and "Sign in with Bluesky" is off.
</Warning>

## Google Drive

With these two keys, **Google Drive** buttons sit next to Upload in Media, in New post and in the editor's Assets panel. Google's file picker opens in a window of its own, and the files people choose are copied in then, so a post never depends on the file staying in Drive. Guest mode never shows them.

<Steps>
  <Step title="Use a Google Cloud project">
    The one from [YouTube app](/docs/youtube-app) works. Enable the **Google Drive API** and the **Google Picker API**.
  </Step>
  <Step title="Add the scope">
    On the consent screen, add `drive.file`. It only opens the files a person picks, so it's not a restricted scope.
  </Step>
  <Step title="Set up an OAuth client">
    A client of type **Web application**: the YouTube one works too. Under **Authorized redirect URIs**, add `https://your-domain.com/google-drive.html`, plus `http://localhost:5173/google-drive.html` for the dev server.
  </Step>
  <Step title="Make an API key">
    Under **Credentials**, create an API key. Limit it to the Google Picker API and to your site's address.
  </Step>
</Steps>

```bash apps/web/.env
VITE_GOOGLE_CLIENT_ID=123456789012-abc.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-api-key
```

Both are safe in a browser. Build again, and serve `/google-drive.html` without the cross-origin headers the rest of the site sends, as the [Caddy file](/docs/website) does: with them, the browser refuses Google's picker.

## Shared: r2.env

Read by every service except `mcp`, `monitor` and `photos`.

| Key | | What it does |
| --- | --- | --- |
| `SUPABASE_URL` | Required | Your Supabase project's address |
| `SUPABASE_ANON_KEY` | Required | Its publishable key, for checking who's signed in |
| `R2_ACCOUNT_ID` | Required | Your Cloudflare account ID |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Required | An R2 API token with read and write access to the bucket |
| `R2_BUCKET` | Required | The bucket's name |
| `R2_JURISDICTION` | | The bucket's jurisdiction: `eu`, `fedramp`, or `default` for a bucket made without one. Default `eu`. |
| `R2_ENDPOINT` | | The bucket's full S3 address, in place of the R2 one the two keys above make, such as another S3-compatible store's |
| `REQUIRE_INVITE` | | `false` lets everyone in. Otherwise the services that act for a person, all but `billing` and `mcp`, check they were let in. |
| `PUBLIC_URL` | | Your site's address. The TikTok, YouTube, LinkedIn and X services allow sign-ins to come back to it and its `www.` address. Default `https://plan.video`. |

## publisher.env

| Key | | What it does |
| --- | --- | --- |
| `SUPABASE_URL` | Required | Your Supabase project's address, if not in `r2.env` |
| `SUPABASE_ANON_KEY` | | Its publishable key, if not in `r2.env` |
| `REQUIRE_INVITE` | | As in `r2.env`, if it's not there |
| `SUPABASE_SERVICE_ROLE_KEY` | Required | A secret key for your project. The publisher reads and writes tables browsers can't. |
| `TOKEN_KEY` | Required | 32 random bytes in base64, from `make-keys`. Seals logins, tickets and media links. |
| `SENDER_SECRET` | | The password the gateway reaches the publisher with. `services/deploy.sh` adds it. Without it only the health check reaches the publisher: the dashboard can't send, and networks that pull a post's files can't get them. |
| `BLUESKY_OAUTH_JWK` | | The "Sign in with Bluesky" key, from `make-keys`. Without it, Bluesky connects with app passwords only. |
| `PUBLIC_URL` | | Your site's address, for media links, emails, the networks' sign-in callbacks and Bluesky. Default `https://plan.video`. |
| `SEND_FROM` | | A time in ISO 8601. Runs due before it are never sent. `make-keys` sets it; without it, runs that fell due while the publisher was down are skipped. |
| `RESEND_API_KEY` | | A [Resend](https://resend.com) key, to email owners about failed posts and LinkedIn logins running out, and people whose Clip Studio scan finished (that one needs the migration `20261208140000_clip_ready_emails.sql`). It also emails everyone in `public.admins` when the admin page shows something in red, such as a network failing or posts running late, and again when it's fixed. |
| `NOTICE_FROM` | | Who those emails come from, at a domain your Resend account can send from. Set it with `RESEND_API_KEY`: the default, `plan.video <hello@plan.video>`, is plan.video's. |
| `WELCOME_FROM` | | Who plan.video's own emails come from: the welcome after someone's first sign-in, a thank-you when a free trial starts, a reminder on day 2 of a trial if no stream has been clipped yet, a short note 3 hours after someone leaves Checkout without starting a plan, and a note on Free when the Twitch channel someone clipped finishes its next stream. They're signed by its founder, so leave it out on your own copy and none are sent. Needs `RESEND_API_KEY` and the migrations `20261128120000_welcome_emails.sql`, `20261205180000_trial_thanks.sql`, `20261208120000_trial_nudge.sql`, `20261208130000_checkout_notes.sql` and `20261211120000_next_stream_emails.sql`. |
| `SUPPORT_TO`, `SUPPORT_FROM` | | Who the site's support form emails, and from which address. Only plan.video's own website has that form, so a copy without it can leave these out. |
| `BILLING_URL` | | Where the billing service is, to end a plan when an account is deleted. Default `http://127.0.0.1:8799`. |
| `TWITCH_URL` | | Where the twitch service is, to end a deleted account's Twitch login. Default `http://127.0.0.1:8801`. |
| `PHOTOS_URL` | | Where the photos service is, to make pictures for posts. Default `http://127.0.0.1:8793`. |
| `YOUTUBE_UPLOADS_PER_DAY` | | YouTube uploads a day per owner, Free to Agency. Default `3,50,100,200`. |
| `X_POSTS_PER_MONTH` | | Posts to X in any 30 days per owner, Free to Agency. Default `0,150,400,800`. |
| `X_LINK_POSTS_PER_MONTH` | | How many of those can have a link. Default `0,10,25,40`. |
| `YOUTUBE_DAILY_UNITS` | | Your Google project's daily YouTube quota units, if Google raised them, for the [admin page](/docs/self-hosting#the-admin-page). Default `10000`. |
| `YOUTUBE_DAILY_UPLOADS` | | Uploads a day your Google project may start, for all owners together (a separate bucket from the units), if Google raised it. For the admin page. Default `100`. |
| `ADMIN_MONTHLY_COSTS` | | Fixed monthly costs in US dollars for the admin page, as `name=amount` pairs: `Server=8,Database=25`. |
| `HETZNER_API_TOKEN` | | A read-only Hetzner Cloud API token, if your server is on Hetzner Cloud. The admin page then shows the server's plan, traffic, backups and monthly price. Make one in the Hetzner Cloud Console under Security → API tokens, with Read permission. |
| `HETZNER_SERVER_ID` | | Which server in that project is this one. Only needed when the project has several servers and none is named like this machine's hostname. |

## gateway.env

| Key | | What it does |
| --- | --- | --- |
| `SENDER_SECRET` | Required | The same value as in `publisher.env`. `services/deploy.sh` writes it. |

## Network files

The network's service and the publisher both read these. `meta.env` has no service of its own: only the publisher reads it.

| File | Keys |
| --- | --- |
| `tiktok.env` | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, and `TIKTOK_READ_VIDEOS=true` once your app has `video.list` |
| `youtube.env` | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` |
| `linkedin.env` | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, and for company Pages `LINKEDIN_PAGES_CLIENT_ID`, `LINKEDIN_PAGES_CLIENT_SECRET` |
| `x.env` | `X_CLIENT_ID`, `X_CLIENT_SECRET` |
| `meta.env` | `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `FACEBOOK_CONFIG_ID`, `THREADS_APP_ID`, `THREADS_APP_SECRET` |

[Network apps](/docs/network-apps) shows where to get each one.

## agent.env

| Key | | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Required | An API key from the [Claude Console](https://platform.claude.com) |
| `AGENT_PERSON_BUDGET` | | How much each person can use the Assistant in a day, in input tokens, with output counted five times. One number is Creator's, and Free gets a quarter of it, Pro twice and Agency four times; or give all four as `Free,Creator,Pro,Agency`. Default `4000000`. A team member on Free uses their owner's. |
| `AGENT_SITE_BUDGET` | | The same for everyone together, the caption tools included. Default `200000000`. |
| `AGENT_FREE_SHARE` | | The share of `AGENT_SITE_BUDGET` that Free accounts can use between them, from `0` to `1`, so they never use up what paying ones need. Default `0.5`. |
| `AGENT_NETWORK_BUDGET` | | What Free accounts on one network (IP address, or IPv6 /64) can use between them in a day, the Assistant and caption tools together. Default `4000000`. |
| `CAPTIONS_PERSON_BUDGET` | | Each person's daily share of the caption tools, by plan like `AGENT_PERSON_BUDGET`. Default `4000000`. |
| `MOMENTS_PERSON_BUDGET` | | Each person's daily share of finding clips in streams, by plan like `AGENT_PERSON_BUDGET`. One stream is about `120000`. Default `15000000`. |
| `AGENT_HOOKS_BUDGET` | | What Claude Sonnet may spend in a day rewriting the hooks on found clips, counted at 20 times the price. It counts toward nobody's budget above; once it's spent, clips keep their first hooks until the next day. Default `200000000`. |
| `AGENT_SIGNING_SECRET` | | Signs the Assistant's replies, so a browser can't make up its turns. By default it comes from the API key, so a new key ends open chats. |

## transcribe.env

| Key | | What it does |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | Required | An [ElevenLabs](https://elevenlabs.io) key with the Speech to Text permission |
| `ELEVENLABS_VOICE_KEY` | | A key with the Text to Speech permission, for voiceovers. Without it, voiceovers use `ELEVENLABS_API_KEY`, which then needs that permission too. |
| `DEEPINFRA_API_KEY` | | A [DeepInfra](https://deepinfra.com) key, for Whisper. Clip Studio then listens to streams with it, and ElevenLabs only hears again the stretches its clips are cut from, for their captions. Auto-captions move to Whisper too once the month's ElevenLabs credits are nearly spent. To switch before they run out, give the ElevenLabs key User: Read (`user_read`). Without that, it switches when ElevenLabs refuses for quota. |
| `SCAN_KEY` | | Marks Clip Studio's stream scans, which count apart from auto-captions. Run `node services/clips/scripts/scan-key.mjs`: put its `SCAN_KEY` line here and in `clips.env`, and run its SQL in Supabase's SQL editor. Without it, Clip Studio can't scan streams. |

## clips.env

Clip Studio needs `SCAN_KEY`; the rest is optional.

| Key | | What it does |
| --- | --- | --- |
| `SCAN_KEY` | | The same text as `SCAN_KEY` in `transcribe.env`. |
| `YTDLP_COOKIES` | | A cookies file in Netscape format, exported from a browser signed in to YouTube, for when YouTube asks your server to sign in. Put it at `/var/lib/plan-video-clips/cookies.txt`, the one folder the service can write to, owned by `planvideo-clips` with mode `600`. |
| `HOST` | | The address it listens on. Default `127.0.0.1`; a private address when `clips` has [a server of its own](/docs/services#clip-studio-on-a-server-of-its-own). |
| `TRANSCRIBE_URL` | | Where it asks `transcribe`. Default `http://127.0.0.1:8792/api/transcribe`. |
| `AGENT_URL` | | Where it asks `agent`. Default `http://127.0.0.1:8796/api/agent/moments`. |

## twitch.env

For Clip Studio's live chat bot; without it, `twitch` offers nothing. [Twitch app](/docs/twitch-app) explains each one.

| Key | | What it does |
| --- | --- | --- |
| `TWITCH_CLIENT_ID` | required | The Twitch app's Client ID |
| `TWITCH_CLIENT_SECRET` | required | One of its Client Secrets |
| `TWITCH_BOT_REFRESH_TOKEN` | required | The bot account's login, from `services/twitch/scripts/bot-login.mjs`. Renewed copies are kept in the database after that. |
| `SUPABASE_SERVICE_ROLE_KEY` | required | Reads and writes the `twitch_` tables |
| `TOKEN_KEY` | required | 32 random bytes, base64 (`openssl rand -base64 32`), that seal each streamer's Twitch login. Keep it: a new one means everyone connects again. |

## billing.env

| Key | | What it does |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Required | Your Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Required | The signing secret of the webhook `setup-stripe.mjs` makes |
| `BILLING_DB_KEY` | Required | Lets billing write each person's plan and nothing else. Make it as below. |
| `PUBLIC_URL` | | Where Stripe sends people back. Default `https://plan.video`. |
| `STRIPE_AUTOMATIC_TAX` | | `true` turns on Stripe Tax in Checkout |

Make the products, prices, billing portal and webhook with `services/billing/scripts/setup-stripe.mjs`:

```bash
STRIPE_SECRET_KEY=sk_... PUBLIC_URL=https://your-domain.com node services/billing/scripts/setup-stripe.mjs
```

It's safe to run again, and prints the webhook's secret the first time.

Make `BILLING_DB_KEY` with `services/billing/scripts/db-key.mjs`. It prints the line for `billing.env`, and SQL for your project's SQL editor that stores only the key's hash:

```bash
node services/billing/scripts/db-key.mjs
```

## mcp.env

| Key | | What it does |
| --- | --- | --- |
| `SUPABASE_URL` | Required | Your Supabase project's address. Agents sign in at its OAuth server. |
| `SUPABASE_ANON_KEY` | Required | Its publishable key |
| `PUBLIC_URL` | | Your site's address. It names the server to agents, and the site they ask people to open, so it must be right. Default `https://plan.video`. |
| `STORAGE_URL` | | Where it reaches `storage` to attach files to agents' posts. Default `http://127.0.0.1:8788`, the same server. |
| `PUBLISHER_URL` | | Where it reaches the publisher, through `gateway`, to send posts now and read networks. Default `http://127.0.0.1:8798`, the same server. |
| `OPENAI_APPS_CHALLENGE` | | The token ChatGPT's app review asks your domain to serve at `/.well-known/openai-apps-challenge`. Only for listing your copy in ChatGPT. |

## monitor.env

| Key | | What it does |
| --- | --- | --- |
| `HC_PING_URL` | | Your check's ping address from [Healthchecks.io](https://healthchecks.io). Without it, problems only go to `journalctl -u plan-video-monitor`. |
| `PUBLIC_URL` | | Your site's address. The watchdog loads it and the publisher's health from outside, and checks its certificate. Default `https://plan.video`. |
| `HC_YOUTUBE_PING_URL` | | A second check's ping address, for Clip Studio reading YouTube alone. Set its period to 1 minute. Without it, YouTube problems go to `HC_PING_URL`. |
| `OTHER_PORTS` | | Services on other servers for the watchdog to check, as `name:host:port` separated by spaces, like `clips:10.0.0.3:8800`. |
