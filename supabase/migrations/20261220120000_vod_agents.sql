-- VOD Studio for agents at /mcp (services/mcp), whose token names nobody in auth.uid(): what the page reads of
-- VOD Studio, and its save, queue and hear, for the person agent_person() finds. The page's functions and these
-- share one body each, now in private and given the person.
--
-- Apply in the SQL editor before deploying services/mcp and services/clips that call them.

begin;

create function private.save_vod_part(person uuid, channel uuid, vod text, stream jsonb, part uuid, start_s integer, end_s integer, label text)
returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  saved uuid;
begin
  if person is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vod_channels c where c.id = channel and c.user_id = person) then
    raise exception 'That channel isn''t in VOD Studio.' using errcode = 'P0002';
  end if;
  if part is null then
    if (select count(*) from public.vod_parts p where p.channel_id = channel and p.vod = vod) >= 50 then
      raise exception 'A stream has at most 50 parts.' using errcode = '54000';
    end if;
    insert into public.vod_parts (user_id, channel_id, vod, stream, start_s, end_s, label)
    values (person, channel, vod, coalesce(stream, '{}'), start_s, end_s, coalesce(label, ''))
    on conflict on constraint vod_parts_channel_id_vod_start_s_end_s_key do update
      set state = case when public.vod_parts.state = 'dismissed' then 'suggested' else public.vod_parts.state end, label = excluded.label
    returning id into saved;
    return saved;
  end if;
  update public.vod_parts p
    set start_s = save_vod_part.start_s, end_s = save_vod_part.end_s, label = coalesce(save_vod_part.label, ''),
      stream = coalesce(save_vod_part.stream, p.stream)
    where p.id = part and p.user_id = person and p.state in ('suggested', 'dismissed', 'failed')
    returning p.id into saved;
  if saved is null then
    raise exception 'That part is already on its way.' using errcode = '55000';
  end if;
  return saved;
end $$;

create or replace function public.save_vod_part(channel uuid, vod text, stream jsonb, part uuid, start_s integer, end_s integer, label text)
returns uuid
language sql security definer set search_path = '' as $$
  select private.save_vod_part((select auth.uid()), channel, vod, stream, part, start_s, end_s, label);
$$;

create function private.queue_vod_part(person uuid, part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked_part public.vod_parts;
  level integer;
  trial boolean;
  allowance integer;
  month date := date_trunc('month', now() at time zone 'utc')::date;
  used integer;
  asked_at jsonb := post -> 'at';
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

  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = person;
  allowance := private.vod_allowance(level, trial);
  perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || person::text, 0));
  if not exists (select 1 from public.vod_usage u where u.user_id = person and u.month = month and u.vod = picked_part.vod) then
    select count(*) into used from public.vod_usage u where u.user_id = person and u.month = month;
    if used >= allowance then
      raise exception 'You''ve sent this month''s % streams.', allowance
        using errcode = 'P0001', hint = 'vod_month_spent', detail = allowance::text;
    end if;
    insert into public.vod_usage (user_id, month, vod) values (person, month, picked_part.vod);
  end if;

  update public.vod_parts p
    set state = 'waiting', post = queue_vod_part.post, post_id = public.vod_post_id(p.id), queued_at = now(),
      error = null, progress = null, bytes = null, holder = null, held_until = null, attempts = 0
    where p.id = part;
  return jsonb_build_object('post', public.vod_post_id(part), 'allowance', allowance);
end $$;

create or replace function public.queue_vod_part(part uuid, post jsonb)
returns jsonb
language sql security definer set search_path = '' as $$
  select private.queue_vod_part((select auth.uid()), part, post);
$$;

create function private.hear_vod_stream(person uuid, channel uuid, vod text, stream jsonb, seconds integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  found_stream public.vod_streams;
  heard_before boolean;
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
  heard_before := found;
  if heard_before and found_stream.state <> 'failed' then
    return found_stream.id;
  end if;
  perform private.take_vod_stream(person, vod, true);
  if heard_before then
    update public.vod_streams s set state = 'waiting', error = null, attempts = 0, holder = null, held_until = null, queued_at = now()
      where s.id = found_stream.id;
    return found_stream.id;
  end if;
  insert into public.vod_streams (user_id, channel_id, vod, stream, seconds)
    values (person, channel, vod, coalesce(stream, '{}'), seconds)
    returning id into queued;
  return queued;
end $$;

create or replace function public.hear_vod_stream(channel uuid, vod text, stream jsonb, seconds integer)
returns uuid
language sql security definer set search_path = '' as $$
  select private.hear_vod_stream((select auth.uid()), channel, vod, stream, seconds);
$$;

-- The agent's person, in one of their own workspaces: VOD Studio isn't in shared ones.
create function private.vod_agent(workspace text, writing boolean)
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  person uuid := public.agent_person();
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  if workspace is null or not public.owner_has_workspace(person, workspace) then
    raise exception 'VOD Studio works in your own workspaces. Switch to one of yours in plan.video, then try again.' using errcode = '42501';
  end if;
  if writing and not public.agent_let_in(person) then
    raise exception 'This account hasn''t been let in yet.' using errcode = '42501';
  end if;
  return person;
end $$;

create function private.vod_channel_in(person uuid, workspace text, channel uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.vod_channels c where c.id = channel and c.user_id = person and c.workspace_id = workspace) then
    raise exception 'That channel isn''t in VOD Studio.' using errcode = 'P0002';
  end if;
end $$;

-- What the page reads of VOD Studio in this workspace, and the month's streams. A channel's thumbnail template
-- stays out: only whether it uses one (no design saved yet is the default one; null is YouTube's).
create function public.agent_vod_studio(workspace text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  person uuid := private.vod_agent(workspace, false);
  channels uuid[];
  streams uuid[];
  level integer;
  trial boolean;
begin
  select coalesce(array_agg(c.id), '{}') into channels from public.vod_channels c where c.user_id = person and c.workspace_id = workspace;
  select coalesce(array_agg(s.id), '{}') into streams from public.vod_streams s where s.channel_id = any(channels);
  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = person;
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
    'allowance', private.vod_allowance(level, trial),
    'counted', coalesce((
      select jsonb_agg(u.vod) from public.vod_usage u
      where u.user_id = person and u.month = date_trunc('month', now() at time zone 'utc')::date
    ), '[]')
  );
end $$;

create function public.agent_save_vod_part(workspace text, channel uuid, vod text, stream jsonb, part uuid, start_s integer, end_s integer, label text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := private.vod_agent(workspace, true);
begin
  perform private.vod_channel_in(person, workspace, channel);
  return private.save_vod_part(person, channel, vod, stream, part, start_s, end_s, label);
end $$;

create function public.agent_queue_vod_part(workspace text, part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := private.vod_agent(workspace, true);
begin
  if not exists (
    select 1 from public.vod_parts p join public.vod_channels c on c.id = p.channel_id
    where p.id = part and p.user_id = person and c.workspace_id = workspace
  ) then
    raise exception 'That part is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  return private.queue_vod_part(person, part, post);
end $$;

create function public.agent_hear_vod_stream(workspace text, channel uuid, vod text, stream jsonb, seconds integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := private.vod_agent(workspace, true);
begin
  perform private.vod_channel_in(person, workspace, channel);
  return private.hear_vod_stream(person, channel, vod, stream, seconds);
end $$;

-- For services/clips, asked with the connector's token before it copies a picture of the workspace's media
-- library to be a part's thumbnail: where the picture is, and the post the part becomes.
create function public.agent_vod_thumbnail(workspace text, part uuid, media text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  person uuid := private.vod_agent(workspace, true);
  picked public.vod_parts;
begin
  select p.* into picked from public.vod_parts p join public.vod_channels c on c.id = p.channel_id
    where p.id = part and p.user_id = person and c.workspace_id = workspace;
  if not found then
    raise exception 'That part is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  if picked.state not in ('suggested', 'dismissed', 'failed') then
    raise exception 'That part is already on its way.' using errcode = '55000';
  end if;
  if media is null or media !~ '^[A-Za-z0-9_-]{1,100}$' or not exists (
    select 1 from public.account_state a, jsonb_array_elements(case when jsonb_typeof(a.payload -> 'slices' -> workspace -> 'library') = 'array' then a.payload -> 'slices' -> workspace -> 'library' else '[]' end) l
    where a.user_id = person and l ->> 'id' = media and l -> 'cloud' ->> 'key' = format('media/%s/%s', person, media)
  ) then
    raise exception 'That picture is no longer in the media library.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('person', person, 'from', format('media/%s/%s', person, media), 'post', public.vod_post_id(part));
end $$;

revoke execute on function private.save_vod_part(uuid, uuid, text, jsonb, uuid, integer, integer, text) from public, anon, authenticated;
revoke execute on function private.queue_vod_part(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function private.hear_vod_stream(uuid, uuid, text, jsonb, integer) from public, anon, authenticated;
revoke execute on function private.vod_agent(text, boolean) from public, anon, authenticated;
revoke execute on function private.vod_channel_in(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.agent_vod_studio(text) from public, anon;
revoke execute on function public.agent_save_vod_part(text, uuid, text, jsonb, uuid, integer, integer, text) from public, anon;
revoke execute on function public.agent_queue_vod_part(text, uuid, jsonb) from public, anon;
revoke execute on function public.agent_hear_vod_stream(text, uuid, text, jsonb, integer) from public, anon;
revoke execute on function public.agent_vod_thumbnail(text, uuid, text) from public, anon;
grant execute on function public.agent_vod_studio(text) to authenticated;
grant execute on function public.agent_save_vod_part(text, uuid, text, jsonb, uuid, integer, integer, text) to authenticated;
grant execute on function public.agent_queue_vod_part(text, uuid, jsonb) to authenticated;
grant execute on function public.agent_hear_vod_stream(text, uuid, text, jsonb, integer) to authenticated;
grant execute on function public.agent_vod_thumbnail(text, uuid, text) to authenticated;

-- As in 20261127120000_agent_tools.sql, with these functions let through.
create or replace function public.refuse_app_tokens()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'client_id', '') <> ''
    and coalesce(current_setting('request.path', true), '') not in (
      '/rpc/connector_identity',
      '/rpc/agent_context',
      '/rpc/agent_posts',
      '/rpc/agent_save_post',
      '/rpc/agent_delete_post',
      '/rpc/agent_ask_approval',
      '/rpc/agent_copy_files',
      '/rpc/agent_vod_studio',
      '/rpc/agent_save_vod_part',
      '/rpc/agent_queue_vod_part',
      '/rpc/agent_hear_vod_stream',
      '/rpc/agent_vod_thumbnail'
    ) then
    raise exception 'This token is only for the plan.video connector.' using errcode = 'PT403';
  end if;
end;
$$;

notify pgrst, 'reload config';

commit;
