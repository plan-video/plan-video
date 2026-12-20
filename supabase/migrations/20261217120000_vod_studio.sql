-- VOD Studio: a Twitch channel's past broadcasts, whole or in parts, sent to a YouTube channel.
-- A part is cut by services/clips (with SCAN_KEY, as no sign-in is left once the page has closed) into
-- vods/<user>/<post id>_vod in R2, and becomes a scheduled post the publisher uploads ahead of its time.

begin;

create table public.vod_channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id text not null check (workspace_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  twitch_login text not null check (twitch_login ~ '^[a-z0-9_]{2,25}$'),
  twitch_name text not null default '' check (char_length(twitch_name) <= 50),
  twitch_picture text check (char_length(twitch_picture) <= 500),
  -- Looks for each new broadcast and suggests its parts in To publish.
  automatic boolean not null default false,
  -- The page's own: the YouTube account, how a stream is split, titles, times and the thumbnail template.
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 65536),
  -- The newest broadcast automatic replays has looked at, so each is suggested once.
  seen_vod text check (seen_vod ~ '^\d{1,15}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, workspace_id, twitch_login)
);

create index vod_channels_automatic on public.vod_channels (id) where automatic;

-- Each stream counted against the month's allowance, once however many parts it's sent in. Never deleted by
-- the person, so removing parts doesn't give streams back.
create table public.vod_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,
  vod text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, month, vod)
);

create table public.vod_parts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.vod_channels (id) on delete cascade,
  vod text not null check (vod ~ '^\d{1,15}$'),
  -- The broadcast as it was when the part was made: title, date, length, category, picture.
  stream jsonb not null default '{}' check (jsonb_typeof(stream) = 'object' and octet_length(stream::text) <= 4096),
  start_s integer not null check (start_s >= 0),
  end_s integer not null,
  label text not null default '' check (char_length(label) <= 100),
  state text not null default 'suggested' check (state in ('suggested', 'dismissed', 'waiting', 'cutting', 'done', 'failed')),
  -- What to publish, as queue_vod_part checked it.
  post jsonb check (post is null or (jsonb_typeof(post) = 'object' and octet_length(post::text) <= 16384)),
  post_id text,
  bytes bigint,
  progress real,
  error text check (char_length(error) <= 500),
  -- services/clips' hold on a part while it cuts; a hold that runs out lets another try.
  holder text,
  held_until timestamptz,
  upload_id text check (char_length(upload_id) <= 1024),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  queued_at timestamptz,
  finished_at timestamptz,
  -- When its recording and thumbnail left R2, once the post went out.
  cleared_at timestamptz,
  check (end_s > start_s and end_s - start_s <= 24 * 3600),
  unique (channel_id, vod, start_s, end_s)
);

create index vod_parts_person on public.vod_parts (user_id, created_at desc);
create index vod_parts_next on public.vod_parts (queued_at) where state in ('waiting', 'cutting');
create index vod_parts_done on public.vod_parts (finished_at) where state = 'done' and cleared_at is null;

alter table public.vod_channels enable row level security;
alter table public.vod_usage enable row level security;
alter table public.vod_parts enable row level security;

create policy "Users read their own VOD channels" on public.vod_channels
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users add VOD channels" on public.vod_channels
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users change their own VOD channels" on public.vod_channels
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users remove their own VOD channels" on public.vod_channels
  for delete to authenticated using (
    user_id = (select auth.uid())
    and not exists (select 1 from public.vod_parts p where p.channel_id = vod_channels.id and p.state = 'cutting')
  );

create policy "Users read their own VOD allowance" on public.vod_usage
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Users read their own VOD parts" on public.vod_parts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users remove their own VOD parts" on public.vod_parts
  for delete to authenticated using (user_id = (select auth.uid()) and state <> 'cutting');

revoke all on public.vod_channels, public.vod_usage, public.vod_parts from anon;
revoke insert, update, delete on public.vod_usage from authenticated;
revoke insert, update on public.vod_parts from authenticated;
-- Its owner, Twitch login, workspace and the broadcast automatic replays last saw are set once.
revoke update on public.vod_channels from authenticated;
grant update (twitch_name, twitch_picture, automatic, settings) on public.vod_channels to authenticated;

create function private.vod_channels_touch()
returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  elsif (select count(*) from public.vod_channels c where c.user_id = new.user_id) >= 10 then
    raise exception 'VOD Studio takes up to 10 channels.' using errcode = '54000';
  end if;
  return new;
end $$;

create trigger vod_channels_touch before insert or update on public.vod_channels
  for each row execute function private.vod_channels_touch();

-- The post id a part becomes; its recording is `<id>_vod` and its thumbnail `<id>_vodthumb` (services/publisher/media.mjs).
create function public.vod_post_id(part uuid)
returns text
language sql immutable set search_path = '' as $$
  select 'vod' || replace(part::text, '-', '');
$$;

-- Streams each plan sends a calendar month (UTC), by access level; vodStreams in apps/web/src/lib/plans.ts must match.
-- A free trial sends at most five.
create function private.vod_allowance(level integer, trial boolean)
returns integer
language sql immutable set search_path = '' as $$
  select case when trial then least(5, x) else x end
  from (select case greatest(1, least(4, coalesce(level, 1))) when 1 then 2 when 2 then 30 when 3 then 100 else 200 end as x) a;
$$;

-- A part of a broadcast, new or moved, waiting in To publish. Only parts not yet sent can change.
create function public.save_vod_part(channel uuid, vod text, stream jsonb, part uuid, start_s integer, end_s integer, label text)
returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  saved uuid;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vod_channels c where c.id = channel and c.user_id = me) then
    raise exception 'That channel isn''t in VOD Studio.' using errcode = 'P0002';
  end if;
  if part is null then
    if (select count(*) from public.vod_parts p where p.channel_id = channel and p.vod = vod) >= 50 then
      raise exception 'A stream has at most 50 parts.' using errcode = '54000';
    end if;
    insert into public.vod_parts (user_id, channel_id, vod, stream, start_s, end_s, label)
    values (me, channel, vod, coalesce(stream, '{}'), start_s, end_s, coalesce(label, ''))
    on conflict on constraint vod_parts_channel_id_vod_start_s_end_s_key do update
      set state = case when public.vod_parts.state = 'dismissed' then 'suggested' else public.vod_parts.state end, label = excluded.label
    returning id into saved;
    return saved;
  end if;
  update public.vod_parts p
    set start_s = save_vod_part.start_s, end_s = save_vod_part.end_s, label = coalesce(save_vod_part.label, ''),
      stream = coalesce(save_vod_part.stream, p.stream)
    where p.id = part and p.user_id = me and p.state in ('suggested', 'dismissed', 'failed')
    returning p.id into saved;
  if saved is null then
    raise exception 'That part is already on its way.' using errcode = '55000';
  end if;
  return saved;
end $$;

-- Hides parts from To publish, or brings them back.
create function public.dismiss_vod_parts(parts uuid[], dismissed boolean)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  moved integer;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  update public.vod_parts p
    set state = case when dismissed then 'dismissed' else 'suggested' end
    where p.id = any(parts) and p.user_id = me and p.state in (case when dismissed then 'suggested' else 'dismissed' end, case when dismissed then 'failed' else 'dismissed' end);
  get diagnostics moved = row_count;
  return moved;
end $$;

-- Sends a part: counts its stream against the month's allowance, then waits for services/clips to cut it.
-- `post`, from New post: title, description, privacy, madeForKids, tags, account (the YouTube account's id),
-- thumbnail (true once one is uploaded) and `at` ({ day, start, timeZone }, or absent for as soon as it's cut).
create function public.queue_vod_part(part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  picked_part public.vod_parts;
  level integer;
  trial boolean;
  allowance integer;
  month date := date_trunc('month', now() at time zone 'utc')::date;
  used integer;
  asked_at jsonb := post -> 'at';
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into picked_part from public.vod_parts p where p.id = part and p.user_id = me for update;
  if not found then
    raise exception 'That part is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  if picked_part.state not in ('suggested', 'dismissed', 'failed') then
    raise exception 'That part is already on its way.' using errcode = '55000';
  end if;
  if post is null or jsonb_typeof(post) <> 'object'
    or char_length(coalesce(post ->> 'title', '')) not between 1 and 100
    or char_length(coalesce(post ->> 'description', '')) > 5000
    or coalesce(post ->> 'privacy', '') not in ('public', 'unlisted', 'private')
    or coalesce(post ->> 'account', '') !~ '^[A-Za-z0-9_:.@-]{1,200}$'
    or (post ? 'thumbnail' and jsonb_typeof(post -> 'thumbnail') <> 'boolean')
    or (post ? 'madeForKids' and jsonb_typeof(post -> 'madeForKids') <> 'boolean')
    or (post ? 'tags' and (jsonb_typeof(post -> 'tags') <> 'array' or jsonb_array_length(post -> 'tags') > 100
      or exists (select 1 from jsonb_array_elements(post -> 'tags') as tag (value) where jsonb_typeof(tag.value) <> 'string' or char_length(tag.value #>> '{}') > 100))) then
    raise exception 'That isn''t a video to publish.' using errcode = '22023';
  end if;
  if asked_at is not null and jsonb_typeof(asked_at) <> 'null' then
    if coalesce(asked_at ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(asked_at ->> 'start', '') !~ '^\d{2}:\d{2}$'
      or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = asked_at ->> 'timeZone') then
      raise exception 'Pick a date and a time.' using errcode = '22023';
    end if;
  end if;

  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = me;
  allowance := private.vod_allowance(level, trial);
  perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || me::text, 0));
  if not exists (select 1 from public.vod_usage u where u.user_id = me and u.month = month and u.vod = picked_part.vod) then
    select count(*) into used from public.vod_usage u where u.user_id = me and u.month = month;
    if used >= allowance then
      raise exception 'You''ve sent this month''s % streams.', allowance
        using errcode = 'P0001', hint = 'vod_month_spent', detail = allowance::text;
    end if;
    insert into public.vod_usage (user_id, month, vod) values (me, month, picked_part.vod);
  end if;

  update public.vod_parts p
    set state = 'waiting', post = queue_vod_part.post, post_id = public.vod_post_id(p.id), queued_at = now(),
      error = null, progress = null, bytes = null, holder = null, held_until = null, attempts = 0
    where p.id = part;
  return jsonb_build_object('post', public.vod_post_id(part), 'allowance', allowance);
end $$;

-- The longest-waiting part, or one whose hold ran out, now held by `holder` for five minutes. One part per
-- person cuts at a time, so one person's week of streams doesn't hold up everyone else's.
create function public.claim_vod_part(key text, holder text)
returns table (id uuid, user_id uuid, vod text, start_s integer, end_s integer, post_id text, upload_id text, attempts integer, workspace_id text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked uuid;
begin
  perform private.check_scan_key(key);
  if coalesce(holder, '') = '' then
    raise exception 'Say who holds it.' using errcode = '22023';
  end if;
  update public.vod_parts p set state = 'failed', error = 'This part couldn''t be cut. Try again.', holder = null, held_until = null, finished_at = now()
    where p.state = 'cutting' and p.held_until < now() and p.attempts >= 3;
  select p.id into picked from public.vod_parts p
    where (p.state = 'waiting' or (p.state = 'cutting' and p.held_until < now()))
      and not exists (select 1 from public.vod_parts o where o.user_id = p.user_id and o.state = 'cutting' and o.held_until >= now() and o.id <> p.id)
    order by p.queued_at, p.id
    limit 1
    for update skip locked;
  if picked is null then
    return;
  end if;
  return query
    update public.vod_parts p
      set state = 'cutting', holder = claim_vod_part.holder, held_until = now() + interval '5 minutes', attempts = p.attempts + 1
      from public.vod_channels c
      where p.id = picked and c.id = p.channel_id
      returning p.id, p.user_id, p.vod, p.start_s, p.end_s, p.post_id, p.upload_id, p.attempts, c.workspace_id;
end $$;

-- Keeps the hold for five more minutes and notes how far the cut is; false once the part isn't this holder's.
create function public.hold_vod_part(key text, part uuid, holder text, progress real, bytes bigint, upload text)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.check_scan_key(key);
  update public.vod_parts p
    set held_until = now() + interval '5 minutes', progress = least(1, greatest(0, coalesce(progress, p.progress))),
      bytes = coalesce(bytes, p.bytes), upload_id = coalesce(upload, p.upload_id)
    where p.id = part and p.state = 'cutting' and p.holder = holder;
  return found;
end $$;

-- A cut part becomes a scheduled post to its YouTube account, uploaded ahead of its time (services/publisher/schedule.mjs);
-- with `failure`, the part failed and can be sent again. Returns the post's id, or null when the part wasn't this holder's.
create function public.finish_vod_part(key text, part uuid, holder text, bytes bigint, failure text)
returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked_part public.vod_parts;
  workspace text;
  asked jsonb;
  zone text;
  due timestamptz;
  file text;
  thumbnail text;
  data jsonb;
begin
  perform private.check_scan_key(key);
  select * into picked_part from public.vod_parts p where p.id = part and p.state = 'cutting' and p.holder = holder for update;
  if not found then
    return null;
  end if;
  if failure is not null then
    update public.vod_parts p set state = 'failed', error = left(failure, 500), holder = null, held_until = null, finished_at = now() where p.id = part;
    return null;
  end if;
  if coalesce(bytes, 0) < 1 then
    raise exception 'A part needs its recording.' using errcode = '22023';
  end if;
  select c.workspace_id into workspace from public.vod_channels c where c.id = picked_part.channel_id;
  asked := picked_part.post -> 'at';
  zone := coalesce(nullif(asked ->> 'timeZone', ''), 'UTC');
  due := case when jsonb_typeof(asked) = 'object' then ((asked ->> 'day') || ' ' || (asked ->> 'start'))::timestamp at time zone zone end;
  -- Asked for now, or its time passed while it was cut: it goes out at the next minute.
  if due is null or due < now() + interval '2 minutes' then
    due := date_trunc('minute', now()) + interval '2 minutes';
  end if;
  file := picked_part.post_id || '_vod';
  thumbnail := case when (picked_part.post ->> 'thumbnail')::boolean then picked_part.post_id || '_vodthumb' end;
  data := jsonb_build_object(
    'id', picked_part.post_id,
    'allDay', false,
    'calendarId', 'posts',
    'createdAt', to_jsonb(now()),
    'day', to_char(due at time zone zone, 'YYYY-MM-DD'),
    'start', to_char(due at time zone zone, 'HH24:MI'),
    'timeZone', zone,
    'duration', 15,
    'title', picked_part.post ->> 'title',
    'description', nullif(picked_part.post ->> 'description', ''),
    'link', null,
    'platforms', jsonb_build_array('youtube'),
    'accounts', jsonb_build_object('youtube', jsonb_build_array(picked_part.post ->> 'account')),
    'files', jsonb_build_array(file),
    'media', jsonb_build_array(jsonb_build_object(
      'id', file, 'name', left(picked_part.post ->> 'title', 90) || '.mp4', 'type', 'video/mp4', 'size', bytes,
      'cloud', jsonb_build_object('key', format('vods/%s/%s', picked_part.user_id, file), 'at', to_jsonb(now()))
    )),
    'youtube', jsonb_strip_nulls(jsonb_build_object(
      'title', picked_part.post ->> 'title',
      'description', coalesce(picked_part.post ->> 'description', ''),
      'privacy', picked_part.post ->> 'privacy',
      'madeForKids', coalesce((picked_part.post ->> 'madeForKids')::boolean, false),
      'tags', coalesce(picked_part.post -> 'tags', '[]'::jsonb),
      'short', false,
      'thumbnail', thumbnail
    )),
    'projectId', null,
    'coverTime', null,
    'recurrence', null,
    'recurrenceExceptions', '[]'::jsonb,
    'recurrenceEnd', null,
    'status', 'scheduled',
    'sendFrom', to_jsonb(now()),
    'uploadAhead', true,
    'vod', jsonb_build_object('part', picked_part.id, 'stream', picked_part.vod)
  );
  insert into public.posts (owner_id, id, workspace_id, data) values (picked_part.user_id, picked_part.post_id, workspace, data);
  update public.vod_parts p
    set state = 'done', bytes = finish_vod_part.bytes, progress = 1, holder = null, held_until = null, finished_at = now(), error = null
    where p.id = part;
  return picked_part.post_id;
end $$;

-- Channels with automatic replays on, for services/clips to look for new broadcasts.
create function public.automatic_vod_channels(key text)
returns table (id uuid, user_id uuid, twitch_login text, settings jsonb, seen_vod text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.check_scan_key(key);
  return query select c.id, c.user_id, c.twitch_login, c.settings, c.seen_vod from public.vod_channels c where c.automatic order by c.id;
end $$;

-- A new broadcast's parts, waiting in To publish; the channel remembers it was seen.
create function public.suggest_vod_parts(key text, channel uuid, vod text, stream jsonb, parts jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  owner uuid;
  added integer;
begin
  perform private.check_scan_key(key);
  select c.user_id into owner from public.vod_channels c where c.id = channel;
  if owner is null then
    return 0;
  end if;
  insert into public.vod_parts (user_id, channel_id, vod, stream, start_s, end_s, label)
    select owner, channel, vod, coalesce(stream, '{}'), (p ->> 'start')::integer, (p ->> 'end')::integer, left(coalesce(p ->> 'label', ''), 100)
    from jsonb_array_elements(case when jsonb_typeof(parts) = 'array' then parts else '[]'::jsonb end) with ordinality as x(p, n)
    where n <= 50
    on conflict on constraint vod_parts_channel_id_vod_start_s_end_s_key do nothing;
  get diagnostics added = row_count;
  update public.vod_channels c set seen_vod = vod where c.id = channel
    and (c.seen_vod is null or c.seen_vod::bigint < vod::bigint);
  return added;
end $$;

-- Recordings services/clips can take out of R2: their post went out a day ago, was deleted, or never will.
create function public.vod_files_to_clear(key text)
returns table (id uuid, user_id uuid, post_id text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.check_scan_key(key);
  return query
    select v.id, v.user_id, v.post_id from public.vod_parts v
    left join public.posts p on p.owner_id = v.user_id and p.id = v.post_id
    where v.state = 'done' and v.cleared_at is null and v.finished_at < now() - interval '1 day'
      and (p.id is null or p.deleted_at is not null or p.data ->> 'status' = 'posted' or v.finished_at < now() - interval '30 days')
    order by v.finished_at
    limit 200;
end $$;

create function public.cleared_vod_files(key text, parts uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  update public.vod_parts p set cleared_at = now() where p.id = any(parts);
end $$;

revoke execute on function private.vod_channels_touch() from public, anon, authenticated;
revoke execute on function private.vod_allowance(integer, boolean) from public, anon, authenticated;
revoke execute on function public.vod_post_id(uuid) from public, anon;
grant execute on function public.vod_post_id(uuid) to authenticated;
revoke execute on function public.save_vod_part(uuid, text, jsonb, uuid, integer, integer, text) from public, anon;
grant execute on function public.save_vod_part(uuid, text, jsonb, uuid, integer, integer, text) to authenticated;
revoke execute on function public.dismiss_vod_parts(uuid[], boolean) from public, anon;
grant execute on function public.dismiss_vod_parts(uuid[], boolean) to authenticated;
revoke execute on function public.queue_vod_part(uuid, jsonb) from public, anon;
grant execute on function public.queue_vod_part(uuid, jsonb) to authenticated;
revoke execute on function public.claim_vod_part(text, text) from public;
grant execute on function public.claim_vod_part(text, text) to anon, authenticated;
revoke execute on function public.hold_vod_part(text, uuid, text, real, bigint, text) from public;
grant execute on function public.hold_vod_part(text, uuid, text, real, bigint, text) to anon, authenticated;
revoke execute on function public.finish_vod_part(text, uuid, text, bigint, text) from public;
grant execute on function public.finish_vod_part(text, uuid, text, bigint, text) to anon, authenticated;
revoke execute on function public.automatic_vod_channels(text) from public;
grant execute on function public.automatic_vod_channels(text) to anon, authenticated;
revoke execute on function public.suggest_vod_parts(text, uuid, text, jsonb, jsonb) from public;
grant execute on function public.suggest_vod_parts(text, uuid, text, jsonb, jsonb) to anon, authenticated;
revoke execute on function public.vod_files_to_clear(text) from public;
grant execute on function public.vod_files_to_clear(text) to anon, authenticated;
revoke execute on function public.cleared_vod_files(text, uuid[]) from public;
grant execute on function public.cleared_vod_files(text, uuid[]) to anon, authenticated;

commit;
