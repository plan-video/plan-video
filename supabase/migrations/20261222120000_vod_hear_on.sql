-- A stream that's still live is heard as far as it has got, and heard on from there once there's more of it. Until
-- now each was heard once. `found_s` is how far its moments have been found: the moments found so far stay when
-- hearing the rest is stopped or fails, and the stream, counted when it was first heard, isn't counted again.

begin;

alter table public.vod_streams add column found_s integer not null default 0 check (found_s >= 0);
update public.vod_streams set found_s = seconds where state = 'ready';

-- Queues a stream again now that it's `seconds` long. True when it was heard before or is still in line, so there's
-- nothing left to queue; false when it failed or was never heard. Less than a minute more isn't worth hearing.
-- Hearing on isn't counted, so a person who asks gets it once every 15 minutes a stream.
create function private.hear_vod_on(found_stream public.vod_streams, stream jsonb, seconds integer, asked boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  wait integer := ceil(extract(epoch from found_stream.queued_at + interval '15 minutes' - now()));
begin
  if found_stream.id is null or found_stream.state = 'failed' then
    return false;
  end if;
  if asked and found_stream.state = 'ready' and seconds >= found_stream.seconds + 60 and wait > 0 then
    raise exception 'This stream was listened to a few minutes ago. The rest can be heard in % min.', ceil(wait / 60.0)
      using errcode = 'P0001', hint = 'vod_heard_lately', detail = wait::text;
  end if;
  if (found_stream.state = 'ready' and seconds >= found_stream.seconds + 60) or (found_stream.state = 'waiting' and seconds > found_stream.seconds) then
    update public.vod_streams s
      set state = 'waiting', seconds = hear_vod_on.seconds, stream = s.stream || coalesce(hear_vod_on.stream, '{}'), error = null, attempts = 0,
        holder = null, held_until = null, queued_at = case when s.state = 'waiting' then s.queued_at else now() end
      where s.id = found_stream.id;
  end if;
  return true;
end $$;

create or replace function private.hear_vod_stream(person uuid, channel uuid, vod text, stream jsonb, seconds integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  found_stream public.vod_streams;
  queued uuid;
begin
  if person is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vod_channels c where c.id = channel and c.user_id = person) then
    raise exception 'That channel isn''t in VOD Studio.' using errcode = 'P0002';
  end if;
  if vod !~ '^\d{1,15}$' or seconds is null or seconds not between 1 and 48 * 3600 then
    raise exception 'That isn''t a broadcast to hear.' using errcode = '22023';
  end if;
  select * into found_stream from public.vod_streams s where s.channel_id = channel and s.vod = vod for update;
  if private.hear_vod_on(found_stream, stream, seconds, true) then
    return found_stream.id;
  end if;
  perform private.take_vod_stream(person, vod, true);
  if found_stream.id is not null then
    update public.vod_streams s
      set state = 'waiting', seconds = greatest(s.seconds, hear_vod_stream.seconds), stream = s.stream || coalesce(hear_vod_stream.stream, '{}'),
        error = null, attempts = 0, holder = null, held_until = null, queued_at = now()
      where s.id = found_stream.id;
    return found_stream.id;
  end if;
  insert into public.vod_streams (user_id, channel_id, vod, stream, seconds)
    values (person, channel, vod, coalesce(stream, '{}'), seconds)
    returning id into queued;
  return queued;
end $$;

-- Automatic replays' own, once a broadcast is over: heard whole, or on from where it was heard while it was live.
-- Null while that is still going on: the rest can only be queued after it.
create or replace function public.queue_vod_hearing(key text, channel uuid, vod text, stream jsonb, seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  owner uuid;
  found_stream public.vod_streams;
begin
  perform private.check_scan_key(key);
  select c.user_id into owner from public.vod_channels c where c.id = channel;
  if owner is null or vod !~ '^\d{1,15}$' or seconds is null or seconds not between 1 and 48 * 3600 then
    return false;
  end if;
  select * into found_stream from public.vod_streams s where s.channel_id = channel and s.vod = vod for update;
  if found_stream.state in ('hearing', 'finding') and seconds >= found_stream.seconds + 60 then
    return null;
  end if;
  if found_stream.id is not null then
    perform private.hear_vod_on(found_stream, stream, seconds, false);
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

-- As before, and says how far the moments were found. Its answer has a new column, so it's made anew.
drop function public.claim_vod_stream(text, text);
create function public.claim_vod_stream(key text, holder text)
returns table (id uuid, user_id uuid, channel_id uuid, vod text, seconds integer, heard_s integer, attempts integer, stream jsonb, settings jsonb, found_s integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked uuid;
begin
  perform private.check_scan_key(key);
  if coalesce(holder, '') = '' then
    raise exception 'Say who holds it.' using errcode = '22023';
  end if;
  perform private.end_vod_hearing(s.id, 'This stream couldn''t be heard. Try again.') from public.vod_streams s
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
      returning s.id, s.user_id, s.channel_id, s.vod, s.seconds, s.heard_s, s.attempts, s.stream, c.settings, s.found_s;
end $$;

-- Ends a hearing that didn't get done: failed, or back to what was found before with why the rest wasn't.
create function private.end_vod_hearing(stream uuid, failure text)
returns void
language sql security definer set search_path = '' as $$
  update public.vod_streams s
    set state = case when s.found_s > 0 then 'ready' else 'failed' end,
      seconds = case when s.found_s > 0 then s.found_s else s.seconds end,
      heard_s = case when s.found_s > 0 then s.found_s else s.heard_s end,
      error = left(failure, 500), holder = null, held_until = null, finished_at = now()
    where s.id = end_vod_hearing.stream;
$$;

create or replace function public.finish_vod_stream(key text, stream uuid, holder text, starts_s integer, moments jsonb, failure text)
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
    perform private.end_vod_hearing(stream, failure);
    return true;
  end if;
  update public.vod_streams s
    set state = 'ready', heard_s = s.seconds, found_s = s.seconds, starts_s = least(s.seconds, greatest(0, finish_vod_stream.starts_s)),
      holder = null, held_until = null, finished_at = now(), error = null
    where s.id = stream;
  -- A moment cut off where the stream had got to gives way to the same one seen to its end.
  delete from public.vod_moments o
    using private.read_vod_moments(moments, picked.seconds, 30) m
    where picked.found_s > 0 and o.stream_id = stream and o.kind = 'moment' and o.asked is null and not o.dismissed
      and 2 * (least(o.end_s, m.end_s) - greatest(o.start_s, m.start_s)) >= o.end_s - o.start_s;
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

-- Stopped while the rest was being heard, a stream goes back to what was found before.
create or replace function public.stop_vod_stream(stream uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  picked public.vod_streams;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into picked from public.vod_streams s
    where s.id = stream and s.user_id = me and s.state in ('waiting', 'hearing', 'finding')
    for update;
  if not found then
    return false;
  end if;
  if picked.found_s > 0 then
    update public.vod_streams s set state = 'ready', seconds = s.found_s, heard_s = s.found_s, holder = null, held_until = null where s.id = picked.id;
    return true;
  end if;
  if picked.state = 'waiting' and not exists (select 1 from public.vod_parts p where p.user_id = me and p.vod = picked.vod and p.post is not null) then
    perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || me::text, 0));
    delete from public.vod_usage u
      where u.user_id = me and u.vod = picked.vod and u.month = date_trunc('month', now() at time zone 'utc')::date
        and u.created_at >= picked.queued_at;
  end if;
  delete from public.vod_streams s where s.id = picked.id;
  return true;
end $$;

revoke execute on function private.hear_vod_on(public.vod_streams, jsonb, integer, boolean) from public, anon, authenticated;
revoke execute on function private.end_vod_hearing(uuid, text) from public, anon, authenticated;
revoke execute on function public.claim_vod_stream(text, text) from public;
grant execute on function public.claim_vod_stream(text, text) to anon, authenticated;

commit;
