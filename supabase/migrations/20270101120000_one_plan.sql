-- One plan: Creator, sold by how many streams a month it has. Clip Studio and VOD Studio share them, and a stream
-- used in both counts once. Plans bought before it (Pro, Agency and the first Creator) leave user_data.streams
-- empty and keep their own number in each studio. Every paid plan now includes team members.
--
-- Apply in the SQL editor before deploying services/billing, services/clips, services/transcribe and the web app.

begin;

alter table public.user_data add column if not exists streams integer check (streams > 0);

-- Billing writes it through its own key, apart from billing_set_plan, so the plan still syncs from a billing service deployed before this.
create function public.billing_set_streams(key text, customer text, streams integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  perform private.check_billing_key(key);
  if coalesce(customer, '') = '' or streams <= 0 then
    raise exception 'Not a plan.' using errcode = '22023';
  end if;
  update public.user_data u set streams = billing_set_streams.streams where u.stripe_customer_id = customer;
  return found;
end $$;

revoke execute on function public.billing_set_streams(text, text, integer) from public, anon, authenticated;
grant execute on function public.billing_set_streams(text, text, integer) to anon;

-- Whether both studios count against the same streams. A free trial keeps its own few in each.
create function private.shares_streams(person uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select d.access_level = 2 and d.streams is not null and not coalesce(d.trial_until > now(), false)
    from public.user_data d where d.id = person
  ), false);
$$;

-- Whether VOD Studio's streams count forever, as Free's one to try does.
create function private.sends_once(person uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select d.access_level <= 1 and not coalesce(d.trial_until > now(), false) from public.user_data d where d.id = person
  ), true);
$$;

-- How many streams VOD Studio sends. monthOfStreams in apps/web/src/lib/vod-studio.ts must match.
create function private.vod_allowance_of(person uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select case
    when private.shares_streams(person) then (select d.streams + d.bonus_scans from public.user_data d where d.id = person)
    else private.vod_allowance(
      (select d.access_level from public.user_data d where d.id = person),
      coalesce((select d.trial_until > now() from public.user_data d where d.id = person), false)
    )
  end;
$$;

-- The streams counted against it.
create function private.counted_vod_streams(person uuid)
returns setof text
language sql stable security definer set search_path = '' as $$
  select u.vod from public.vod_usage u
    where u.user_id = person and (private.sends_once(person) or u.month = date_trunc('month', now() at time zone 'utc')::date)
  union
  select s.stream from public.clip_scans s
    where s.user_id = person and s.month = date_trunc('month', now() at time zone 'utc')::date and private.shares_streams(person);
$$;

revoke execute on function private.shares_streams(uuid), private.sends_once(uuid), private.vod_allowance_of(uuid), private.counted_vod_streams(uuid)
  from public, anon, authenticated;

create or replace function private.take_vod_stream(person uuid, vod text, refuse boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  allowance integer;
  ever boolean;
  month date := date_trunc('month', now() at time zone 'utc')::date;
begin
  perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || person::text, 0));
  ever := private.sends_once(person);
  if exists (select 1 from public.vod_usage u where u.user_id = person and (ever or u.month = month) and u.vod = take_vod_stream.vod) then
    return true;
  end if;
  allowance := private.vod_allowance_of(person);
  -- One found clips in already is counted, so sending it takes no other.
  if not exists (select 1 from private.counted_vod_streams(person) c (stream) where c.stream = take_vod_stream.vod)
    and (select count(*) from private.counted_vod_streams(person)) >= allowance then
    if not refuse then
      return false;
    elsif ever then
      raise exception 'You''ve sent your free stream.'
        using errcode = 'P0001', hint = 'vod_free_spent', detail = allowance::text;
    end if;
    raise exception 'You''ve used this month''s % streams.', allowance
      using errcode = 'P0001', hint = 'vod_month_spent', detail = allowance::text;
  end if;
  insert into public.vod_usage (user_id, month, vod) values (person, month, take_vod_stream.vod);
  return true;
end $$;

-- As before, with the allowance from vod_allowance_of.
create or replace function private.queue_vod_part(person uuid, part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked_part public.vod_parts;
  asked_at jsonb := post -> 'at';
  part_seconds integer;
  sent integer;
begin
  if person is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into picked_part from public.vod_parts p where p.id = part and p.user_id = person for update;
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

  perform private.take_vod_stream(person, picked_part.vod, true);

  -- LONGEST_PART in apps/web/src/lib/vod-rules.ts: YouTube's 12 hours, less a minute.
  part_seconds := picked_part.end_s - picked_part.start_s;
  if part_seconds > 12 * 3600 - 60 then
    raise exception 'A part can be up to 12 hours, the longest video YouTube takes. Make it shorter, or two parts.'
      using errcode = '22023', hint = 'vod_part_long';
  end if;
  -- take_vod_stream holds the person's lock, so two sends at once can't both take the last hours.
  sent := coalesce((select s.seconds from public.vod_sent s where s.user_id = person and s.vod = picked_part.vod), 0);
  if sent + part_seconds > 24 * 3600 then
    raise exception 'A stream sends up to 24 hours of video, and this one has % minutes left.', (24 * 3600 - sent) / 60
      using errcode = 'P0001', hint = 'vod_stream_hours', detail = (24 * 3600 - sent)::text;
  end if;
  insert into public.vod_sent as s (user_id, vod, seconds) values (person, picked_part.vod, part_seconds)
    on conflict (user_id, vod) do update set seconds = s.seconds + excluded.seconds, updated_at = now();

  update public.vod_parts p
    set state = 'waiting', post = queue_vod_part.post, post_id = public.vod_post_id(p.id), queued_at = now(),
      error = null, progress = null, bytes = null, holder = null, held_until = null, attempts = 0
    where p.id = part;
  return jsonb_build_object('post', public.vod_post_id(part), 'allowance', private.vod_allowance_of(person));
end $$;

-- As before, with the streams from vod_allowance_of and counted_vod_streams.
create or replace function public.agent_vod_studio(workspace text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  person uuid := private.vod_agent(workspace, false);
  channels uuid[];
  streams uuid[];
begin
  select coalesce(array_agg(c.id), '{}') into channels from public.vod_channels c where c.user_id = person and c.workspace_id = workspace;
  select coalesce(array_agg(s.id), '{}') into streams from public.vod_streams s where s.channel_id = any(channels);
  return jsonb_build_object(
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'twitch_login', c.twitch_login, 'twitch_name', c.twitch_name, 'automatic', c.automatic,
        'settings', jsonb_strip_nulls(jsonb_build_object(
          'account', c.settings -> 'account', 'title', c.settings -> 'title', 'description', c.settings -> 'description',
          'privacy', c.settings -> 'privacy', 'thumbnail', coalesce(jsonb_typeof(c.settings -> 'thumbnail'), 'object') <> 'null'))
      ) order by c.created_at)
      from public.vod_channels c where c.id = any(channels)
    ), '[]'),
    'parts', coalesce((
      select jsonb_agg(to_jsonb(p) - 'user_id' - 'post' - 'holder' - 'held_until' - 'upload_id' - 'attempts' order by p.created_at desc)
      from (select * from public.vod_parts p where p.channel_id = any(channels) order by p.created_at desc limit 500) p
    ), '[]'),
    'streams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'channel_id', s.channel_id, 'vod', s.vod, 'stream', s.stream, 'seconds', s.seconds, 'state', s.state,
        'heard_s', s.heard_s, 'starts_s', s.starts_s, 'error', s.error, 'games_at', s.games_at, 'created_at', s.created_at
      ) order by s.created_at desc)
      from public.vod_streams s where s.id = any(streams)
    ), '[]'),
    'moments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'stream_id', m.stream_id, 'start_s', m.start_s, 'end_s', m.end_s, 'title', m.title, 'reason', m.reason,
        'asked', m.asked, 'kind', m.kind, 'result', m.result, 'dismissed', m.dismissed, 'created_at', m.created_at
      ) order by m.created_at)
      from (select * from public.vod_moments m where m.stream_id = any(streams) and not m.dismissed order by m.created_at desc limit 1000) m
    ), '[]'),
    'allowance', private.vod_allowance_of(person),
    'ever', private.sends_once(person),
    'counted', coalesce((select jsonb_agg(c.stream) from private.counted_vod_streams(person) c (stream)), '[]')
  );
end $$;

-- As before, with the plan's shared streams.
create or replace function public.scan_person(key text, person uuid)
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
      'streams', d.streams,
      'has_access', exists (select 1 from public.waitlist w where w.email = lower(u.email) and w.invited_at is not null)
    )
    into known
    from auth.users u left join public.user_data d on d.id = u.id
    where u.id = person;
  return known;
end $$;

-- Whether an account's plan includes team members: every paid one.
create or replace function public.team_plan(owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select access_level from public.user_data where id = owner), 1) >= 2;
$$;

-- invite_workspace_member as it is, refusing with words that fit.
do $$
declare
  body text := pg_get_functiondef('public.invite_workspace_member(uuid, text, text, text)'::regprocedure);
  old constant text := 'Team members come with Pro and Agency.';
begin
  if position(old in body) = 0 then
    raise exception 'invite_workspace_member has changed: say there that team members come with a paid plan.';
  end if;
  execute replace(body, old, 'Team members come with a paid plan.');
end $$;

commit;
