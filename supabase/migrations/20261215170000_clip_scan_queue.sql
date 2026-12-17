-- Clip Studio's queue: each person's stream scans, run one at a time by services/clips, also while no page is open.
-- Once no page is open the person's sign-in runs out, so clips names the person itself with SCAN_KEY
-- (20261211150000_scan_key.sql), and transcribe and the agent take its word for who the scan is for.

begin;

create table public.clip_scan_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request jsonb not null check (octet_length(request::text) <= 32768),
  state text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'failed')),
  -- What a finished scan found, until a page saves it to the person's Clip Studio.
  result jsonb,
  error jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index clip_scan_queue_next on public.clip_scan_queue (created_at) where state = 'waiting';
create index clip_scan_queue_person on public.clip_scan_queue (user_id, created_at);

alter table public.clip_scan_queue enable row level security;

create policy "Users read their own queued scans"
  on public.clip_scan_queue
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- A running scan is stopped through clips, which ends its row.
create policy "Users remove their own queued scans"
  on public.clip_scan_queue
  for delete
  to authenticated
  using (user_id = (select auth.uid()) and state <> 'running');

-- Adds a scan to the person's queue and returns its id. Clips checks their plan first.
create function public.queue_clip_scan(key text, person uuid, request jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  added uuid;
begin
  perform private.check_scan_key(key);
  if person is null then
    raise exception 'Say whose scan it is.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('clip_scan_queue:' || person::text, 0));
  if (select count(*) from public.clip_scan_queue q where q.user_id = person and q.state in ('waiting', 'running')) >= 10 then
    raise exception 'The queue is full.' using errcode = 'P0001', hint = 'queue_full';
  end if;
  insert into public.clip_scan_queue (user_id, request) values (person, request) returning id into added;
  return added;
end $$;

-- The person's longest-waiting scan, marked running; none while one runs or nothing waits.
create function public.claim_clip_scan(key text, person uuid)
returns setof public.clip_scan_queue
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  perform pg_advisory_xact_lock(hashtextextended('clip_scan_queue:' || person::text, 0));
  if exists (select 1 from public.clip_scan_queue q where q.user_id = person and q.state = 'running') then
    return;
  end if;
  return query
    update public.clip_scan_queue q set state = 'running', started_at = now()
    where q.id = (
      select w.id from public.clip_scan_queue w
      where w.user_id = person and w.state = 'waiting'
      order by w.created_at, w.id
      limit 1
    )
    returning q.*;
end $$;

-- Everyone with a scan waiting, for clips to pick their queues up again after it starts.
create function public.queued_people(key text)
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  return query select distinct q.user_id from public.clip_scan_queue q where q.state = 'waiting';
end $$;

-- Keeps what a scan found, or why it failed, for the person's next page; neither removes it (a stopped scan).
create function public.finish_clip_scan(key text, scan uuid, clips jsonb, failure jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  if clips is null and failure is null then
    delete from public.clip_scan_queue q where q.id = scan;
    return;
  end if;
  update public.clip_scan_queue q
    set state = case when clips is null then 'failed' else 'done' end, result = clips, error = failure, finished_at = now()
    where q.id = scan;
end $$;

-- What a scan found, or why it failed, leaves after two days if no page of the person's came for it. Clips runs this each hour.
create function public.clear_old_clip_scans(key text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  cleared integer;
begin
  perform private.check_scan_key(key);
  delete from public.clip_scan_queue q where q.state in ('done', 'failed') and q.finished_at < now() - interval '48 hours';
  get diagnostics cleared = row_count;
  return cleared;
end $$;

-- Scans that were running when clips stopped start again from the beginning.
create function public.requeue_clip_scans(key text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  moved integer;
begin
  perform private.check_scan_key(key);
  update public.clip_scan_queue q set state = 'waiting', started_at = null where q.state = 'running';
  get diagnostics moved = row_count;
  return moved;
end $$;

-- What transcribe and the agent need to know of the person a scan is for, in place of their sign-in.
create function public.scan_person(key text, person uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  known jsonb;
begin
  perform private.check_scan_key(key);
  select jsonb_build_object(
      'access_level', d.access_level,
      'trial_until', d.trial_until,
      'bonus_scans', d.bonus_scans,
      'has_access', exists (select 1 from public.waitlist w where w.email = lower(u.email) and w.invited_at is not null)
    )
    into known
    from auth.users u left join public.user_data d on d.id = u.id
    where u.id = person;
  return known;
end $$;

-- Seconds of stream listening the person has used: this month's on a plan, or all of them before paying.
create function public.scan_seconds_used(key text, person uuid, unpaid boolean)
returns numeric
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  if unpaid then
    return coalesce((select s.seconds from public.trial_scan_seconds s where s.user_id = person), 0);
  end if;
  return coalesce((select s.seconds from public.scan_usage s where s.user_id = person and s.month = date_trunc('month', now() at time zone 'utc')::date), 0);
end $$;

-- add_scan_seconds and add_trial_scan_seconds for the person named; returns the new total.
create function public.add_scan_seconds_for(key text, person uuid, amount numeric, unpaid boolean)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  total numeric;
begin
  perform private.check_scan_key(key);
  if person is null then
    raise exception 'Say whose scan it is.' using errcode = '22023';
  end if;
  if amount is null or amount <= 0 or amount > 7200 then
    raise exception 'That amount of audio can''t be counted.';
  end if;
  if unpaid then
    insert into public.trial_scan_seconds (user_id, seconds) values (person, amount)
      on conflict (user_id) do update set seconds = public.trial_scan_seconds.seconds + excluded.seconds
      returning seconds into total;
  else
    insert into public.scan_usage (user_id, month, seconds)
      values (person, date_trunc('month', now() at time zone 'utc')::date, amount)
      on conflict (user_id, month) do update set seconds = public.scan_usage.seconds + excluded.seconds
      returning seconds into total;
  end if;
  return total;
end $$;

-- note_clips_ready for the person named, so clips found with no page open still email them.
create function public.note_clips_ready_for(key text, person uuid, broadcast text, stream_title text, stream_channel text, clip_count integer, best_titles text[], page_open boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  choice text;
begin
  perform private.check_scan_key(key);
  if person is null then
    raise exception 'Say whose scan it is.' using errcode = '22023';
  end if;
  if coalesce(clip_count, 0) < 1 or coalesce(broadcast, '') = '' then
    return;
  end if;
  choice := coalesce((select d.clips_ready_email from public.user_data d where d.id = person), 'always');
  if choice = 'never' or (choice = 'closed' and coalesce(page_open, false)) then
    return;
  end if;
  if exists (
    select 1 from public.clip_ready_emails e
    where e.user_id = person and e.stream = left(broadcast, 100) and e.created_at > now() - interval '1 hour'
  ) then
    return;
  end if;
  if (select count(*) from public.clip_ready_emails e where e.user_id = person and e.created_at > now() - interval '1 day') >= 10 then
    return;
  end if;
  insert into public.clip_ready_emails (user_id, stream, title, channel, clips, best)
  values (
    person,
    left(broadcast, 100),
    left(coalesce(stream_title, ''), 200),
    left(coalesce(stream_channel, ''), 100),
    least(clip_count, 100),
    coalesce(array(select left(t, 120) from unnest(best_titles[1:3]) t where coalesce(t, '') <> ''), '{}')
  );
end $$;

revoke execute on function public.queue_clip_scan(text, uuid, jsonb) from public;
grant execute on function public.queue_clip_scan(text, uuid, jsonb) to anon, authenticated;
revoke execute on function public.claim_clip_scan(text, uuid) from public;
grant execute on function public.claim_clip_scan(text, uuid) to anon, authenticated;
revoke execute on function public.queued_people(text) from public;
grant execute on function public.queued_people(text) to anon, authenticated;
revoke execute on function public.finish_clip_scan(text, uuid, jsonb, jsonb) from public;
grant execute on function public.finish_clip_scan(text, uuid, jsonb, jsonb) to anon, authenticated;
revoke execute on function public.clear_old_clip_scans(text) from public;
grant execute on function public.clear_old_clip_scans(text) to anon, authenticated;
revoke execute on function public.requeue_clip_scans(text) from public;
grant execute on function public.requeue_clip_scans(text) to anon, authenticated;
revoke execute on function public.scan_person(text, uuid) from public;
grant execute on function public.scan_person(text, uuid) to anon, authenticated;
revoke execute on function public.scan_seconds_used(text, uuid, boolean) from public;
grant execute on function public.scan_seconds_used(text, uuid, boolean) to anon, authenticated;
revoke execute on function public.add_scan_seconds_for(text, uuid, numeric, boolean) from public;
grant execute on function public.add_scan_seconds_for(text, uuid, numeric, boolean) to anon, authenticated;
revoke execute on function public.note_clips_ready_for(text, uuid, text, text, text, integer, text[], boolean) from public;
grant execute on function public.note_clips_ready_for(text, uuid, text, text, text, integer, text[], boolean) to anon, authenticated;

commit;
