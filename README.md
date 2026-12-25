<a href="https://plan.video"><img src=".github/assets/readme-banner.webp" alt="plan.video: turn your streams into viral clips. Paste a stream link. We find your best moments and schedule them to 8 networks." width="100%"></a>

<p align="center">
  <a href="https://plan.video"><b>Website</b></a> ·
  <a href="https://plan.video/docs"><b>Docs</b></a> ·
  <a href="https://plan.video/changelog"><b>What's new</b></a> ·
  <a href="https://discord.gg/4C3g9FZsyr"><b>Discord</b></a>
</p>

# plan.video

Turn your streams into viral clips, edit them in a real video editor, and schedule them to 8 networks from one calendar: YouTube, TikTok, Instagram, Facebook, Threads, X, LinkedIn and Bluesky. Pinterest is coming soon.

**[Start free at plan.video](https://plan.video)**: the hosted version runs this code, plus the part that reads streams for Clip Studio and VOD Studio, with the networks' developer apps already registered, so there's nothing to set up.

## Clip Studio

<a href="https://plan.video/features/clip-studio"><img src=".github/assets/readme-clip-studio.webp" alt="Clip Studio: it finds the clips for you, from what was said and what chat did" width="100%"></a>

Paste a past stream from Twitch, Kick or YouTube, or drop in a video of your own, and get short vertical clips that are ready to post.

- **It finds the moments.** It reads the chat, how loud the stream gets and what viewers clipped, then gives each clip a virality score out of 100. A `!clip` in chat marks the moment too.
- **It frames them for phones.** Your facecam and gameplay are laid out together, with layouts made for games like Valorant, Fortnite and League of Legends.
- **It adds the words.** Captions that follow your voice, and a hook over the first seconds.

More in the [Clip Studio docs](apps/web/src/content/docs/clip-studio.md).

## The video editor

<a href="https://plan.video/features/timeline-editor"><img src=".github/assets/readme-editor.webp" alt="The plan.video editor: a clip with its hook, captions and timeline, beside dozens of hook styles" width="100%"></a>

Every clip opens in a full editor in your browser, and so does any video you start yourself.

- **Text and captions:** caption and hook styles, or your own, and every word there to correct.
- **Effects:** transitions, colour grading, camera moves and motion blur.
- **Audio:** music, sound effects, voiceover and noise removal.
- **Library:** layouts, killfeeds, chat messages, GIFs, memes and stickers.

Press **Schedule post** when it's done, or export it in up to 4K. More in the [editor docs](apps/web/src/content/docs/editor.md).

## The scheduler

<a href="https://plan.video/features/content-calendar"><img src=".github/assets/readme-calendar.webp" alt="The plan.video calendar: a whole month of posts, across all eight networks" width="100%"></a>

Write a post once, see it as each network will show it, and drag it to another day when plans change. **Auto-schedule** fills your regular posting times for you. More in [Scheduling](apps/web/src/content/docs/scheduling.md).

## And the rest

<table>
  <tr>
    <td width="50%"><a href="https://plan.video/features/analytics"><img src=".github/assets/readme-analytics.webp" alt="Analytics: see what's working and post more of it"></a></td>
    <td width="50%"><a href="https://plan.video/features/assistant"><img src=".github/assets/readme-assistant.webp" alt="The Assistant: ask, and it's on the calendar"></a></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://plan.video/features/ai-agents"><img src=".github/assets/readme-agents.webp" alt="Bring your own AI: Claude, Codex, Cursor and more"></a></td>
    <td width="50%"><a href="https://plan.video/features/workspaces"><img src=".github/assets/readme-workspaces.webp" alt="Workspaces: every brand in its own workspace, with your team in the ones they work on"></a></td>
  </tr>
</table>

- **[VOD Studio](apps/web/src/content/docs/vod-studio.md)** sends your full Twitch streams to YouTube, whole or in parts, each with its own title, thumbnail and time.
- **[AI agents](apps/web/src/content/docs/agents.md)** such as Claude, Codex and Cursor connect at `plan.video/mcp` and schedule posts for you.
- **Plugs** repost your X or Bluesky post, or reply under it with a link, once it takes off.
- **[Client links](apps/web/src/content/docs/clients.md)** let clients comment, approve posts and connect their own accounts, with no plan.video account.

## Run it locally

You need Node.js 22, npm, git and a Chromium browser.

```bash
git clone https://github.com/plan-video/plan-video.git
cd plan-video
npm install
npm run dev -w @plan.video/web
```

Open [http://localhost:5173/try](http://localhost:5173/try) for the dashboard and editor with sample posts. You need no account or keys for that, and nothing is ever sent.

To sign in, post and turn on more, see [Local development](apps/web/src/content/docs/local-development.md).

## The repository

```text
apps/web     the dashboard and editor (SolidJS, Vite, Tailwind CSS)
packages/    the editor's engine and shared code
services/    the server's services: the publisher, billing, each network, and more
supabase/    the database's migrations, policies and email templates
scripts/     tools for installing, translating and releasing
```

More in [The repository](apps/web/src/content/docs/repository.md) and [Architecture](apps/web/src/content/docs/architecture.md).

## Self-hosting

You can run plan.video yourself: the dashboard and editor, the services that post for you and the database. (plan.video's own homepage and marketing pages aren't part of this repository; your copy opens straight into the dashboard. Nor is the part that reads streams, so there Clip Studio works with uploaded videos, and VOD Studio isn't available.) You'll need a Linux server, a Supabase project, a Cloudflare R2 bucket and your own developer app on each network. See [Self-hosting](apps/web/src/content/docs/self-hosting.md).

## Contributing

Fixes, features, translations and docs are all welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and ask anything in the [Discord community](https://discord.gg/4C3g9FZsyr).

Found a security problem? Please don't open an issue: see [SECURITY.md](SECURITY.md).

## License

plan.video is under the [GNU Affero General Public License v3.0](LICENSE). Files that carry the MPL notice stay under the [Mozilla Public License 2.0](LICENSES/MPL-2.0.txt). See [NOTICE](NOTICE).

The plan.video name and logos are trademarks and aren't covered by these licenses: if you run or share a changed version, give it a name of its own. Contributors sign the [Contributor License Agreement](CLA.md).
