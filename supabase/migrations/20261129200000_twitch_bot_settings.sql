-- The live chat bot's settings for each connected channel (Stream Clipper → Chat, and Settings → Twitch bot). The defaults are how it
-- behaved before they existed.
--
--   who           who can clip: 'everyone', 'members' (subscribers, VIPs and mods) or 'mods'; the
--                 broadcaster always can.
--   cooldown      seconds between clips in the channel.
--   clip_seconds  how far back each clip reaches.
--   replies       whether the bot answers in chat; off, clips are still made.
--   paused        chat commands do nothing, but the channel stays connected.

alter table public.twitch_channels
  add column who text not null default 'everyone' check (who in ('everyone', 'members', 'mods')),
  add column cooldown smallint not null default 30 check (cooldown in (15, 30, 60, 120)),
  add column clip_seconds smallint not null default 30 check (clip_seconds in (15, 30, 60)),
  add column replies boolean not null default true,
  add column paused boolean not null default false;
