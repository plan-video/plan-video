-- Auto-publish's own settings, in vod_channels.settings -> 'auto': which categories go up, the shortest stream that does,
-- and when. What's left out is suggested as dismissed, and a video meant for later is cut at once and scheduled, as
-- Twitch may have deleted the stream by then.
--
-- Apply in the SQL editor before deploying services/clips, then the web app.

begin;

-- When an Auto-publish part goes out, as queue_vod_part takes it: `after` hours past the stream's end, or the next time
-- it's `at` in the setting's own time zone. Null for as soon as it's cut.
create function private.vod_part_at(picked public.vod_parts, settings jsonb)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  auto jsonb := settings -> 'auto';
  zone text := coalesce(auto ->> 'timeZone', (select s.payload ->> 'timeZone' from public.account_state s where s.user_id = picked.user_id), 'UTC');
  due timestamp;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then
    zone := 'UTC';
  end if;
  if coalesce(auto ->> 'at', '') ~ '^([01]\d|2[0-3]):[0-5]\d$' then
    due := date_trunc('day', now() at time zone zone) + (auto ->> 'at')::interval;
    if due <= now() at time zone zone then
      due := due + interval '1 day';
    end if;
  elsif coalesce(auto ->> 'after', '') ~ '^[1-9]\d{0,2}$' then
    due := (private.vod_part_streamed(picked)
      + make_interval(secs => case when jsonb_typeof(picked.stream -> 'seconds') = 'number' then (picked.stream ->> 'seconds')::double precision else 0 end, hours => (auto ->> 'after')::integer)) at time zone zone;
    if due <= now() at time zone zone then
      return null;
    end if;
  else
    return null;
  end if;
  return jsonb_build_object('day', to_char(due, 'YYYY-MM-DD'), 'start', to_char(due, 'HH24:MI'), 'timeZone', zone);
end $$;

-- A new broadcast's parts, waiting in To publish, or marked to go out by themselves when Auto-publish was on
-- before the broadcast ended, the stream isn't split by hand, and none of it was sent already. Those its settings leave
-- out (`out`, from publishParts in services/clips/vods.mjs) start out dismissed, to bring back and publish by hand.
create or replace function public.suggest_vod_parts(key text, channel uuid, vod text, stream jsonb, parts jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked public.vod_channels;
  ended timestamptz := now();
  publishing boolean;
  added integer;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_channels c where c.id = channel;
  if not found then
    return 0;
  end if;
  if coalesce(stream ->> 'createdAt', '') ~ '^\d{4}-\d{2}-\d{2}T' then
    ended := (stream ->> 'createdAt')::timestamptz
      + make_interval(secs => case when jsonb_typeof(stream -> 'seconds') = 'number' then (stream ->> 'seconds')::double precision else 0 end);
  end if;
  publishing := coalesce(picked.publish is not null and ended >= picked.publish_from, false)
    and coalesce(picked.settings ->> 'split', 'whole') <> 'manual'
    and not exists (select 1 from public.vod_parts p where p.channel_id = channel and p.vod = vod and p.state in ('waiting', 'cutting', 'done'));
  insert into public.vod_parts (user_id, channel_id, vod, stream, start_s, end_s, label, state, auto)
    select picked.user_id, channel, vod, coalesce(stream, '{}'), (p ->> 'start')::integer, (p ->> 'end')::integer, left(coalesce(p ->> 'label', ''), 100),
        case when publishing and p -> 'out' = 'true' then 'dismissed' else 'suggested' end,
        publishing and (p -> 'out') is distinct from 'true'
    from jsonb_array_elements(case when jsonb_typeof(parts) = 'array' then parts else '[]'::jsonb end) with ordinality as x(p, n)
    where n <= 50
    on conflict on constraint vod_parts_channel_id_vod_start_s_end_s_key do nothing;
  get diagnostics added = row_count;
  update public.vod_channels c set seen_vod = vod where c.id = channel
    and (c.seen_vod is null or c.seen_vod::bigint < vod::bigint);
  return added;
end $$;

-- Queues Auto-publish's ready parts (`wanted` ones, when given) as the person would from New post. `drawn` are the
-- ones services/clips put a thumbnail up for. One that can't be sent (no YouTube channel picked, the month's streams
-- used) stays in To publish with the reason.
create or replace function public.publish_vod_parts(key text, wanted uuid[] default null, drawn uuid[] default '{}')
returns integer
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked public.vod_parts;
  channel public.vod_channels;
  settings jsonb;
  facts jsonb;
  title text;
  account text;
  queued integer := 0;
begin
  perform private.check_scan_key(key);
  for picked in
    select * from public.vod_parts p
    where private.vod_part_due(p) and (wanted is null or p.id = any(wanted))
    order by p.created_at, p.start_s
    limit 100
    for update of p skip locked
  loop
    begin
      select * into channel from public.vod_channels c where c.id = picked.channel_id;
      -- Turned off since, or some of the stream was sent by hand meanwhile.
      if channel.publish is null or exists (
        select 1 from public.vod_parts o
        where o.channel_id = picked.channel_id and o.vod = picked.vod and not o.auto and o.state in ('waiting', 'cutting', 'done')
      ) then
        update public.vod_parts p set auto = false where p.id = picked.id;
        continue;
      end if;
      settings := channel.settings;
      account := settings ->> 'account';
      if coalesce(account, '') !~ '^[A-Za-z0-9_:.@-]{1,200}$' then
        raise exception 'Pick a YouTube channel in this streamer''s VOD Studio settings, then publish it.' using errcode = '22023';
      end if;

      facts := private.vod_part_facts(picked, channel);
      title := private.fill_vod_template(coalesce(settings ->> 'title', '{title} | {part}'), facts ->> 'title', facts ->> 'game', facts ->> 'date', facts ->> 'part', facts ->> 'channel');
      title := left(btrim(regexp_replace(title, '[<>]', '', 'g')), 100);
      if title = '' then
        title := left(btrim(regexp_replace(facts ->> 'title', '[<>]', '', 'g')), 100);
      end if;

      perform private.queue_vod_part(picked.user_id, picked.id, jsonb_build_object(
        'title', coalesce(nullif(title, ''), 'Stream'),
        'description', left(private.fill_vod_template(coalesce(settings ->> 'description', ''), facts ->> 'title', facts ->> 'game', facts ->> 'date', facts ->> 'part', facts ->> 'channel'), 5000),
        'privacy', channel.publish,
        'madeForKids', false,
        'tags', '[]'::jsonb,
        'account', account,
        'at', private.vod_part_at(picked, settings),
        'thumbnail', picked.id = any(coalesce(drawn, '{}'))
      ));
      queued := queued + 1;
    exception when others then
      update public.vod_parts p set auto = false, error = left(sqlerrm, 500) where p.id = picked.id;
    end;
  end loop;
  return queued;
end $$;

revoke execute on function private.vod_part_at(public.vod_parts, jsonb) from public, anon, authenticated;

commit;
