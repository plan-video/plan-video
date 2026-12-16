<a href="https://plan.video"><img src=".github/assets/banner.webp" alt="plan.video: turn your streams into viral clips, then edit and schedule them everywhere" width="100%"></a>

<p align="center">
  <a href="https://plan.video"><b>Website</b></a> ·
  <a href="https://plan.video/docs"><b>Docs</b></a> ·
  <a href="https://plan.video/changelog"><b>What's new</b></a> ·
  <a href="https://discord.gg/4C3g9FZsyr"><b>Discord</b></a>
</p>

# plan.video

Turn your streams into viral clips, edit them in a real video editor, and schedule them to 8 networks from one calendar. Pinterest is coming soon.

**[Start free at plan.video](https://plan.video)**: the hosted version runs this code, plus Clip Studio's clip finding, with the networks' developer apps already registered, so there's nothing to set up.

## Clip Studio

<a href="https://plan.video/features/clip-studio">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/cover-clip-studio-dark.jpg">
    <img src=".github/assets/cover-clip-studio-light.jpg" alt="Clip Studio: it finds the clips for you, ready for TikTok, Shorts and Reels" width="100%">
  </picture>
</a>

Paste a past stream from Twitch, Kick or YouTube, or drop in a video of your own, and Clip Studio hands back short vertical clips that are ready to post.

- **It finds the moments for you.** It reads the chat, how loud the stream gets and what viewers clipped, then gives each clip a virality score out of 100. A `!clip` in chat marks the moment too.
- **Your facecam and game, framed for phones.** Split, small or circle facecam, blurred or fullscreen, plus layouts made for Valorant, Fortnite, League of Legends, Counter-Strike 2, Dota 2 and Deadlock.
- **Captions, a hook and the extras.** Word-by-word captions in dozens of styles, a hook over the first seconds, zooms and shakes, colour grading, music, sound effects, a voiceover, your channel tag, chat bubbles and a Valorant killfeed.
- **Straight to the calendar.** Press **Schedule** and the clip goes to New post, or open it in the full editor first.

More in the [Clip Studio docs](apps/web/src/content/docs/clip-studio.md).

## The scheduler

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/week-dark.webp">
  <img src=".github/assets/week-light.webp" alt="The plan.video calendar, with a week of posts across networks" width="100%">
</picture>

### What's in it

- **A calendar and posting queue** for YouTube, TikTok, X, LinkedIn, Bluesky, Instagram, Facebook and Threads, with Pinterest coming soon.
- **A video editor in the browser**, with captions, transcript cutting, transitions, effects and colour grading.
- **Analytics** for what you've posted.
- **Plugs** that repost a post or reply under it with a link once it goes out.
- **Workspaces and team members**, with shared posts, comments and client approvals.
- **AI agents**: connect Claude, Claude Code, Codex, Cursor and others at `plan.video/mcp` and let them schedule posts for you.

<table>
  <tr>
    <td width="50%"><a href="https://plan.video/features/content-calendar"><img src=".github/assets/cover-content-calendar.jpg" alt="Your whole month of posts on one calendar, for every network"></a></td>
    <td width="50%"><a href="https://plan.video/features/cross-posting"><img src=".github/assets/cover-cross-posting.jpg" alt="Write it once and see it as it goes out on each network"></a></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://plan.video/features/timeline-editor"><img src=".github/assets/cover-timeline-editor.jpg" alt="A real video editor inside your scheduler"></a></td>
    <td width="50%"><a href="https://plan.video/features/analytics"><img src=".github/assets/cover-analytics.jpg" alt="See what's working and post more of it"></a></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://plan.video/features/ai-agents"><img src=".github/assets/cover-ai-agents.jpg" alt="Ask, and it's on the calendar, or tell Claude, Codex or Cursor"></a></td>
    <td width="50%"><a href="https://plan.video/features/plugs"><img src=".github/assets/cover-plugs.jpg" alt="Plug your post once it takes off: a repost, or a reply with your link"></a></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://plan.video/features/workspaces"><img src=".github/assets/cover-workspaces.jpg" alt="Every brand in its own workspace, with your team in the ones they work on"></a></td>
    <td width="50%"><a href="https://plan.video/features/client-links"><img src=".github/assets/cover-client-links.jpg" alt="Sign-off before it goes out: clients approve from a link, no account needed"></a></td>
  </tr>
</table>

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

You can run plan.video yourself: the dashboard and editor, the services that post for you and the database. (plan.video's own homepage and marketing pages aren't part of this repository; your copy opens straight into the dashboard. Nor is Clip Studio's finding of clips in streams, so there Clip Studio works with uploaded videos.) You'll need a Linux server, a Supabase project, a Cloudflare R2 bucket and your own developer app on each network. See [Self-hosting](apps/web/src/content/docs/self-hosting.md).

## Contributing

Fixes, features, translations and docs are all welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and ask anything in the [Discord community](https://discord.gg/4C3g9FZsyr).

Found a security problem? Please don't open an issue: see [SECURITY.md](SECURITY.md).

## License

plan.video is under the [GNU Affero General Public License v3.0](LICENSE). Files that carry the MPL notice stay under the [Mozilla Public License 2.0](LICENSES/MPL-2.0.txt). See [NOTICE](NOTICE).

The plan.video name and logos are trademarks and aren't covered by these licenses: if you run or share a changed version, give it a name of its own. Contributors sign the [Contributor License Agreement](CLA.md).
