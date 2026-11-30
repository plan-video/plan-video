-- Stream Clipper's live chat bot (services/twitch). When someone types a streamer's chat command,
-- the bot clips that moment on Twitch and replies in chat. Only that service reads or writes these
-- tables, with the service role; browsers ask it through /api/twitch/.
--
--   twitch_channels    each person's connected Twitch channel: its login, sealed with the service's
--                      TOKEN_KEY so the database alone can't read it, and the chat commands to answer.
--   twitch_live_clips  the clips chat made, listed in Stream Clipper.
--   twitch_bot         the plan.video bot's own login, renewed as it's used.

create table public.twitch_channels (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- One plan.video account per channel, so two people can't both answer its chat.
  broadcaster_id text not null unique check (broadcaster_id ~ '^[0-9]{1,20}$'),
  login text not null check (char_length(login) <= 50),
  name text not null check (char_length(name) <= 100),
  picture text check (char_length(picture) <= 500),
  commands text[] not null default '{!clip}' check (cardinality(commands) between 1 and 5),
  -- AES-256-GCM: version, iv, ciphertext and tag, base64.
  sealed text not null check (char_length(sealed) <= 8192),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.twitch_channels enable row level security;
revoke all on table public.twitch_channels from anon, authenticated;

create table public.twitch_live_clips (
  -- Twitch's own clip id, as in clips.twitch.tv/<id>.
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  broadcaster_id text not null,
  title text not null default '' check (char_length(title) <= 200),
  seconds real not null default 30,
  thumb text check (char_length(thumb) <= 500),
  -- Who typed the command, by their Twitch login.
  chatter text not null default '' check (char_length(chatter) <= 50),
  -- The chat command typed.
  command text not null default '!clip' check (char_length(command) <= 30),
  created_at timestamptz not null default now()
);

create index twitch_live_clips_user_created on public.twitch_live_clips (user_id, created_at desc);

alter table public.twitch_live_clips enable row level security;
revoke all on table public.twitch_live_clips from anon, authenticated;

create table public.twitch_bot (
  id smallint primary key default 1 check (id = 1),
  sealed text not null check (char_length(sealed) <= 8192),
  updated_at timestamptz not null default now()
);

alter table public.twitch_bot enable row level security;
revoke all on table public.twitch_bot from anon, authenticated;
