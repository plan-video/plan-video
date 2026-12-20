-- VOD Studio's moments: each stream is heard in full once by services/clips (Whisper, through the transcribe
-- service), its words kept in R2 at vods/<user>/heard_<vod>.json. From them it finds where the talking starts,
-- after the waiting screen, and asks Claude for the stream's moments; the person can ask for more by subject.
-- A stream heard counts against the month's VOD allowance once, as a stream published does.

begin;

create table public.vod_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.vod_channels (id) on delete cascade,
  vod text not null check (vod ~ '^\d{1,15}$'),
  -- The broadcast as it was when it was queued: title, date, length, category, picture.
  stream jsonb not null default '{}' check (jsonb_typeof(stream) = 'object' and octet_length(stream::text) <= 4096),
  seconds integer not null check (seconds between 1 and 48 * 3600),
  state text not null default 'waiting' check (state in ('waiting', 'hearing', 'finding', 'ready', 'failed')),
  -- How far it's been heard, from the start.
  heard_s integer not null default 0 check (heard_s >= 0),
  -- Where the talking starts, after the stream's waiting screen; null until it's heard.
  starts_s integer check (starts_s >= 0),
  error text check (char_length(error) <= 500),
  -- Questions asked about it today (UTC), for ask_vod_stream's daily limit.
  asked_on date,
  asked integer not null default 0,
  holder text,
  held_until timestamptz,
  attempts integer not null default 0,
  queued_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (channel_id, vod)
);

create index vod_streams_next on public.vod_streams (queued_at) where state in ('waiting', 'hearing', 'finding');
create index vod_streams_person on public.vod_streams (user_id, created_at desc);

create table public.vod_moments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  stream_id uuid not null references public.vod_streams (id) on delete cascade,
  start_s integer not null check (start_s >= 0),
  end_s integer not null,
  title text not null check (char_length(title) between 1 and 100),
  reason text not null default '' check (char_length(reason) <= 300),
  -- What the person asked for; null for the moments found when the stream was heard.
  asked text check (char_length(asked) between 1 and 200),
  dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_s > start_s and end_s - start_s <= 12 * 3600)
);

create index vod_moments_stream on public.vod_moments (stream_id, start_s);
create index vod_moments_person on public.vod_moments (user_id, created_at desc);

alter table public.vod_streams enable row level security;
alter table public.vod_moments enable row level security;

create policy "Users read their own heard streams" on public.vod_streams
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their own moments" on public.vod_moments
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users dismiss their own moments" on public.vod_moments
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.vod_streams, public.vod_moments from anon;
revoke insert, update, delete on public.vod_streams from authenticated;
revoke insert, update, delete on public.vod_moments from authenticated;
grant update (dismissed) on public.vod_moments to authenticated;

-- Counts `vod` against `person`'s allowance this month, once however often it's heard or published. False,
-- or with `refuse` an error, when the month's streams are spent.
create function private.take_vod_stream(person uuid, vod text, refuse boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  level integer;
  trial boolean;
  allowance integer;
  month date := date_trunc('month', now() at time zone 'utc')::date;
begin
  perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || person::text, 0));
  if exists (select 1 from public.vod_usage u where u.user_id = person and u.month = month and u.vod = take_vod_stream.vod) then
    return true;
  end if;
  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = person;
  allowance := private.vod_allowance(level, trial);
  if (select count(*) from public.vod_usage u where u.user_id = person and u.month = month) >= allowance then
    if refuse then
      raise exception 'You''ve sent this month''s % streams.', allowance
        using errcode = 'P0001', hint = 'vod_month_spent', detail = allowance::text;
    end if;
    return false;
  end if;
  insert into public.vod_usage (user_id, month, vod) values (person, month, take_vod_stream.vod);
  return true;
end $$;

-- Queues a stream to be heard and its moments found, for the person on the page. A stream heard before is
-- left as it is, or queued again once it failed.
create function public.hear_vod_stream(channel uuid, vod text, stream jsonb, seconds integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  found_stream public.vod_streams;
  heard_before boolean;
  queued uuid;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vod_channels c where c.id = channel and c.user_id = me) then
    raise exception 'That channel isn''t in VOD Studio.' using errcode = 'P0002';
  end if;
  if vod !~ '^\d{1,15}$' or seconds is null or seconds not between 1 and 48 * 3600 then
    raise exception 'That isn''t a broadcast to hear.' using errcode = '22023';
  end if;
  select * into found_stream from public.vod_streams s where s.channel_id = channel and s.vod = vod for update;
  heard_before := found;
  if heard_before and found_stream.state <> 'failed' then
    return found_stream.id;
  end if;
  perform private.take_vod_stream(me, vod, true);
  if heard_before then
    update public.vod_streams s set state = 'waiting', error = null, attempts = 0, holder = null, held_until = null, queued_at = now()
      where s.id = found_stream.id;
    return found_stream.id;
  end if;
  insert into public.vod_streams (user_id, channel_id, vod, stream, seconds)
    values (me, channel, vod, coalesce(stream, '{}'), seconds)
    returning id into queued;
  return queued;
end $$;

-- Automatic replays' own: a new broadcast of an automatic channel is heard as it's suggested, while the
-- month's streams last. False when they're spent.
create function public.queue_vod_hearing(key text, channel uuid, vod text, stream jsonb, seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  owner uuid;
begin
  perform private.check_scan_key(key);
  select c.user_id into owner from public.vod_channels c where c.id = channel;
  if owner is null or vod !~ '^\d{1,15}$' or seconds is null or seconds not between 1 and 48 * 3600 then
    return false;
  end if;
  if exists (select 1 from public.vod_streams s where s.channel_id = channel and s.vod = vod) then
    return true;
  end if;
  if not private.take_vod_stream(owner, vod, false) then
    return false;
  end if;
  insert into public.vod_streams (user_id, channel_id, vod, stream, seconds)
    values (owner, channel, vod, coalesce(stream, '{}'), seconds)
    on conflict on constraint vod_streams_channel_id_vod_key do nothing;
  return true;
end $$;

-- The longest-waiting stream, or one whose hold ran out, now held by `holder` for five minutes. One stream per
-- person is heard at a time.
create function public.claim_vod_stream(key text, holder text)
returns table (id uuid, user_id uuid, channel_id uuid, vod text, seconds integer, heard_s integer, attempts integer, stream jsonb, settings jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked uuid;
begin
  perform private.check_scan_key(key);
  if coalesce(holder, '') = '' then
    raise exception 'Say who holds it.' using errcode = '22023';
  end if;
  update public.vod_streams s set state = 'failed', error = 'This stream couldn''t be heard. Try again.', holder = null, held_until = null, finished_at = now()
    where s.state in ('hearing', 'finding') and s.held_until < now() and s.attempts >= 3;
  select s.id into picked from public.vod_streams s
    where (s.state = 'waiting' or (s.state in ('hearing', 'finding') and s.held_until < now()))
      and not exists (select 1 from public.vod_streams o where o.user_id = s.user_id and o.state in ('hearing', 'finding') and o.held_until >= now() and o.id <> s.id)
    order by s.queued_at, s.id
    limit 1
    for update skip locked;
  if picked is null then
    return;
  end if;
  return query
    update public.vod_streams s
      set state = case when s.state = 'finding' then 'finding' else 'hearing' end, holder = claim_vod_stream.holder,
        held_until = now() + interval '5 minutes', attempts = s.attempts + 1
      from public.vod_channels c
      where s.id = picked and c.id = s.channel_id
      returning s.id, s.user_id, s.channel_id, s.vod, s.seconds, s.heard_s, s.attempts, s.stream, c.settings;
end $$;

-- Keeps the hold for five more minutes and notes how far it's heard; false once the stream isn't this holder's.
create function public.hold_vod_stream(key text, stream uuid, holder text, heard_s integer, finding boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.check_scan_key(key);
  update public.vod_streams s
    set held_until = now() + interval '5 minutes', heard_s = least(s.seconds, greatest(s.heard_s, coalesce(heard_s, 0))),
      state = case when finding then 'finding' else s.state end
    where s.id = stream and s.state in ('hearing', 'finding') and s.holder = holder;
  return found;
end $$;

-- A stream heard: its moments, and where its talking starts. With the channel's waiting screen cut (the default),
-- its first suggested part starts there. With `failure`, it failed and can be queued again.
create function public.finish_vod_stream(key text, stream uuid, holder text, starts_s integer, moments jsonb, failure text)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked public.vod_streams;
  cut boolean;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_streams s where s.id = stream and s.state in ('hearing', 'finding') and s.holder = holder for update;
  if not found then
    return false;
  end if;
  if failure is not null then
    update public.vod_streams s set state = 'failed', error = left(failure, 500), holder = null, held_until = null, finished_at = now() where s.id = stream;
    return true;
  end if;
  update public.vod_streams s
    set state = 'ready', heard_s = s.seconds, starts_s = least(s.seconds, greatest(0, finish_vod_stream.starts_s)),
      holder = null, held_until = null, finished_at = now(), error = null
    where s.id = stream;
  insert into public.vod_moments (user_id, stream_id, start_s, end_s, title, reason)
    select picked.user_id, stream, m.start_s, m.end_s, m.title, m.reason from private.read_vod_moments(moments, picked.seconds, 30) m;
  select coalesce(c.settings ->> 'waiting', 'cut') = 'cut' into cut from public.vod_channels c where c.id = picked.channel_id;
  if cut and coalesce(finish_vod_stream.starts_s, 0) >= 60 then
    update public.vod_parts p set start_s = finish_vod_stream.starts_s
      where p.channel_id = picked.channel_id and p.vod = picked.vod and p.start_s = 0 and p.state in ('suggested', 'dismissed')
        and p.end_s - finish_vod_stream.starts_s >= 60
        and not exists (select 1 from public.vod_parts o where o.channel_id = p.channel_id and o.vod = p.vod and o.start_s = finish_vod_stream.starts_s and o.end_s = p.end_s);
  end if;
  return true;
end $$;

-- The moments in `moments` ([{ start, end, title, reason }]) that fit a stream of `seconds`, at most `most`.
create function private.read_vod_moments(moments jsonb, seconds integer, most integer)
returns table (start_s integer, end_s integer, title text, reason text)
language sql immutable set search_path = '' as $$
  select (m ->> 'start')::integer, (m ->> 'end')::integer, left(btrim(m ->> 'title'), 100), left(coalesce(m ->> 'reason', ''), 300)
  from jsonb_array_elements(case when jsonb_typeof(moments) = 'array' then moments else '[]'::jsonb end) with ordinality as x(m, n)
  where n <= most
    and jsonb_typeof(m) = 'object'
    and coalesce(m ->> 'start', '') ~ '^\d{1,6}$' and coalesce(m ->> 'end', '') ~ '^\d{1,6}$'
    and (m ->> 'start')::integer < (m ->> 'end')::integer and (m ->> 'end')::integer <= seconds
    and (m ->> 'end')::integer - (m ->> 'start')::integer <= 12 * 3600
    and char_length(btrim(coalesce(m ->> 'title', ''))) > 0;
$$;

-- A question about a heard stream, by the person it's for: counts it against the day's 20, and answers what
-- services/clips needs to find it. Errors once it isn't theirs, isn't heard yet, or they've asked enough today.
create function public.ask_vod_stream(key text, stream uuid, person uuid)
returns table (id uuid, vod text, seconds integer, stream_facts jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked public.vod_streams;
  today date := (now() at time zone 'utc')::date;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_streams s where s.id = ask_vod_stream.stream and s.user_id = person for update;
  if not found then
    raise exception 'That stream is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  if picked.state <> 'ready' then
    raise exception 'This stream is still being heard. Ask once it''s done.' using errcode = '55000';
  end if;
  if picked.asked_on = today and picked.asked >= 20 then
    raise exception 'You''ve asked about this stream 20 times today. Ask again tomorrow.' using errcode = '54000';
  end if;
  update public.vod_streams s set asked = case when s.asked_on = today then s.asked + 1 else 1 end, asked_on = today where s.id = picked.id;
  return query select picked.id, picked.vod, picked.seconds, picked.stream;
end $$;

-- The moments found for a question, kept with it. Returns them as saved.
create function public.add_vod_moments(key text, stream uuid, person uuid, asked text, moments jsonb)
returns setof public.vod_moments
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked public.vod_streams;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_streams s where s.id = stream and s.user_id = person;
  if not found then
    raise exception 'That stream is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  if char_length(btrim(coalesce(asked, ''))) not between 1 and 200 then
    raise exception 'Ask for a moment in a few words.' using errcode = '22023';
  end if;
  if (select count(*) from public.vod_moments m where m.stream_id = stream) >= 200 then
    raise exception 'This stream has as many moments as it can keep.' using errcode = '54000';
  end if;
  return query
    insert into public.vod_moments (user_id, stream_id, start_s, end_s, title, reason, asked)
      select person, stream, m.start_s, m.end_s, m.title, m.reason, btrim(asked) from private.read_vod_moments(moments, picked.seconds, 3) m
      returning *;
end $$;

revoke execute on function private.take_vod_stream(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function private.read_vod_moments(jsonb, integer, integer) from public, anon, authenticated;
revoke execute on function public.hear_vod_stream(uuid, text, jsonb, integer) from public, anon;
grant execute on function public.hear_vod_stream(uuid, text, jsonb, integer) to authenticated;
revoke execute on function public.queue_vod_hearing(text, uuid, text, jsonb, integer) from public;
grant execute on function public.queue_vod_hearing(text, uuid, text, jsonb, integer) to anon, authenticated;
revoke execute on function public.claim_vod_stream(text, text) from public;
grant execute on function public.claim_vod_stream(text, text) to anon, authenticated;
revoke execute on function public.hold_vod_stream(text, uuid, text, integer, boolean) from public;
grant execute on function public.hold_vod_stream(text, uuid, text, integer, boolean) to anon, authenticated;
revoke execute on function public.finish_vod_stream(text, uuid, text, integer, jsonb, text) from public;
grant execute on function public.finish_vod_stream(text, uuid, text, integer, jsonb, text) to anon, authenticated;
revoke execute on function public.ask_vod_stream(text, uuid, uuid) from public;
grant execute on function public.ask_vod_stream(text, uuid, uuid) to anon, authenticated;
revoke execute on function public.add_vod_moments(text, uuid, uuid, text, jsonb) from public;
grant execute on function public.add_vod_moments(text, uuid, uuid, text, jsonb) to anon, authenticated;

commit;
