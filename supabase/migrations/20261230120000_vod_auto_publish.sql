-- VOD Studio's Auto-publish: each stream of a streamer that ends after it's turned on goes to YouTube by itself, as
-- public, unlisted or private, with the streamer's title, description and YouTube channel, and the thumbnail template
-- picked for it (settings.autoThumbnail) or YouTube's own. Its parts are queued once the stream is no longer being
-- heard, so a cut waiting screen is cut first: services/clips reads due_vod_parts, draws their thumbnails, then calls
-- publish_vod_parts.
--
-- Apply in the SQL editor before deploying services/clips, then the web app.

begin;

-- Null while it's off. `publish_from` is when it was turned on: streams that ended before then stay suggestions.
alter table public.vod_channels
  add column publish text check (publish in ('public', 'unlisted', 'private')),
  add column publish_from timestamptz;
grant update (publish) on public.vod_channels to authenticated;

-- Made by Auto-publish and sent by itself, unless the person dismisses it first or sending it fails (then `error` says why).
alter table public.vod_parts add column auto boolean not null default false;
-- A suggested part's error is now shown, so a cutting error left on one brought back from Dismissed goes.
update public.vod_parts set error = null where state = 'suggested' and error is not null;

create function private.vod_channels_publish_from()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.publish is null then
    new.publish_from := null;
  elsif tg_op = 'INSERT' or old.publish is null then
    new.publish_from := now();
  else
    new.publish_from := old.publish_from;
  end if;
  return new;
end $$;

create trigger vod_channels_publish_from before insert or update on public.vod_channels
  for each row execute function private.vod_channels_publish_from();

drop function public.automatic_vod_channels(text);

-- Channels services/clips looks at for new broadcasts: heard with Auto-scan (`automatic`), sent with Auto-publish.
create function public.automatic_vod_channels(key text)
returns table (id uuid, user_id uuid, twitch_login text, settings jsonb, seen_vod text, automatic boolean, publish text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.check_scan_key(key);
  return query select c.id, c.user_id, c.twitch_login, c.settings, c.seen_vod, c.automatic, c.publish
    from public.vod_channels c where c.automatic or c.publish is not null order by c.id;
end $$;

-- A new broadcast's parts, waiting in To publish, or marked to go out by themselves when Auto-publish was on
-- before the broadcast ended, the stream isn't split by hand, and none of it was sent already.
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
  insert into public.vod_parts (user_id, channel_id, vod, stream, start_s, end_s, label, auto)
    select picked.user_id, channel, vod, coalesce(stream, '{}'), (p ->> 'start')::integer, (p ->> 'end')::integer, left(coalesce(p ->> 'label', ''), 100), publishing
    from jsonb_array_elements(case when jsonb_typeof(parts) = 'array' then parts else '[]'::jsonb end) with ordinality as x(p, n)
    where n <= 50
    on conflict on constraint vod_parts_channel_id_vod_start_s_end_s_key do nothing;
  get diagnostics added = row_count;
  update public.vod_channels c set seen_vod = vod where c.id = channel
    and (c.seen_vod is null or c.seen_vod::bigint < vod::bigint);
  return added;
end $$;

-- A channel's title or description with {title}, {game}, {date}, {part} and {channel} filled in, as fillTemplate in
-- apps/web/src/lib/vod-rules.ts. The stream's own title goes in last, so braces in it are left as they are.
create function private.fill_vod_template(template text, title text, game text, day text, part text, channel text)
returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(
    replace(replace(replace(replace(replace(coalesce(template, ''), '{channel}', channel), '{part}', part), '{date}', day), '{game}', game), '{title}', title),
    '[ \t]+', ' ', 'g'), '\s*[-–—|·]\s*$', ''), '^\s*[-–—|·]\s*', ''));
$$;

-- An Auto-publish part that's ready to go: its stream isn't being heard (any more).
create function private.vod_part_due(p public.vod_parts)
returns boolean
language sql stable set search_path = '' as $$
  select p.auto and p.state = 'suggested'
    and not exists (select 1 from public.vod_streams s where s.channel_id = p.channel_id and s.vod = p.vod and s.state in ('waiting', 'hearing', 'finding'));
$$;

-- What {title}, {game}, {date}, {part} and {channel} become for a part, as factsOf in
-- apps/web/src/components/vods/vod-shared.ts, in English and the person's time zone.
create function private.vod_part_facts(picked public.vod_parts, channel public.vod_channels)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  zone text;
  day text := '';
  siblings integer;
  before integer;
begin
  zone := coalesce((select s.payload ->> 'timeZone' from public.account_state s where s.user_id = picked.user_id), 'UTC');
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then
    zone := 'UTC';
  end if;
  if coalesce(picked.stream ->> 'createdAt', '') ~ '^\d{4}-\d{2}-\d{2}T' then
    day := to_char((picked.stream ->> 'createdAt')::timestamptz at time zone zone, 'Mon FMDD, YYYY');
  end if;
  select count(*), count(*) filter (where o.start_s < picked.start_s or (o.start_s = picked.start_s and o.id < picked.id))
    into siblings, before
    from public.vod_parts o where o.channel_id = picked.channel_id and o.vod = picked.vod and o.state <> 'dismissed';
  return jsonb_build_object(
    'title', coalesce(nullif(btrim(picked.stream ->> 'title'), ''), 'Stream'),
    'game', coalesce(nullif(picked.label, ''), picked.stream ->> 'game', ''),
    'date', day,
    'part', case when siblings > 1 then 'Part ' || (before + 1) else '' end,
    'channel', coalesce(nullif(channel.twitch_name, ''), channel.twitch_login));
end $$;

-- When a part's stream started, or when the part was made if that isn't known.
create function private.vod_part_streamed(p public.vod_parts)
returns timestamptz
language sql stable set search_path = '' as $$
  select case when coalesce(p.stream ->> 'createdAt', '') ~ '^\d{4}-\d{2}-\d{2}T' then (p.stream ->> 'createdAt')::timestamptz else p.created_at end;
$$;

-- Auto-publish's parts that are ready, with what their thumbnails are drawn from: the part, its facts, its turn
-- among the channel's videos (turnOf in apps/web/src/lib/vod-thumbnail.ts) and the channel.
create function public.due_vod_parts(key text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.check_scan_key(key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'part', jsonb_build_object('id', p.id, 'user_id', p.user_id, 'channel_id', p.channel_id, 'vod', p.vod, 'start_s', p.start_s, 'end_s', p.end_s, 'label', p.label, 'stream', p.stream),
      'facts', private.vod_part_facts(p, c),
      'turn', (select count(*) from public.vod_parts o where o.channel_id = p.channel_id
        and (private.vod_part_streamed(o), o.start_s) < (private.vod_part_streamed(p), p.start_s)),
      'channel', jsonb_build_object('id', c.id, 'twitch_login', c.twitch_login, 'twitch_name', c.twitch_name, 'twitch_picture', c.twitch_picture, 'settings', c.settings)
    ) order by p.created_at, p.start_s)
    from (select * from public.vod_parts p where private.vod_part_due(p) order by p.created_at, p.start_s limit 100) p
    join public.vod_channels c on c.id = p.channel_id and c.publish is not null
  ), '[]'::jsonb);
end $$;

-- Queues Auto-publish's ready parts (`wanted` ones, when given) as the person would from New post. `drawn` are the
-- ones services/clips put a thumbnail up for. One that can't be sent (no YouTube channel picked, the month's streams
-- used) stays in To publish with the reason.
create function public.publish_vod_parts(key text, wanted uuid[] default null, drawn uuid[] default '{}')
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
        'thumbnail', picked.id = any(coalesce(drawn, '{}'))
      ));
      queued := queued + 1;
    exception when others then
      update public.vod_parts p set auto = false, error = left(sqlerrm, 500) where p.id = picked.id;
    end;
  end loop;
  return queued;
end $$;

-- Dismissing a part, or bringing one back, leaves it for the person: Auto-publish no longer sends it.
create or replace function public.dismiss_vod_parts(parts uuid[], dismissed boolean)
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
    set state = case when dismissed then 'dismissed' else 'suggested' end, auto = false,
      error = case when dismissed then p.error end
    where p.id = any(parts) and p.user_id = me and p.state in (case when dismissed then 'suggested' else 'dismissed' end, case when dismissed then 'failed' else 'dismissed' end);
  get diagnostics moved = row_count;
  return moved;
end $$;

-- An Auto-publish channel's new broadcast is emailed too, for when its parts couldn't go out by themselves.
drop trigger vod_channels_new_broadcast on public.vod_channels;
create trigger vod_channels_new_broadcast
  after update of seen_vod on public.vod_channels
  for each row
  when (old.seen_vod is not null and new.seen_vod is distinct from old.seen_vod and (new.automatic or new.publish is not null))
  execute function private.note_vod_review();

-- As before, but parts on their way by themselves aren't waiting for anyone.
create or replace function public.publisher_vod_review_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
returns table (id bigint, user_id uuid, email text, channel_id uuid, vod text, channel text, title text, parts integer, moments integer, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id,
    e.user_id,
    u.email,
    e.channel_id,
    e.vod,
    coalesce(nullif(c.twitch_name, ''), c.twitch_login),
    coalesce((select p.stream ->> 'title' from public.vod_parts p where p.channel_id = e.channel_id and p.vod = e.vod order by p.start_s limit 1), ''),
    waiting.parts::integer,
    (select count(*) from public.vod_moments m join public.vod_streams s on s.id = m.stream_id
      where s.channel_id = e.channel_id and s.vod = e.vod and not m.dismissed and m.kind = 'moment')::integer,
    e.attempts
  from public.vod_review_emails e
  join public.vod_channels c on c.id = e.channel_id
  join auth.users u on u.id = e.user_id
  left join public.user_data d on d.id = e.user_id
  cross join lateral (
    select count(*) as parts from public.vod_parts p where p.channel_id = e.channel_id and p.vod = e.vod and p.state = 'suggested' and not p.auto
  ) waiting
  where e.sent_at is null
    and e.attempts < max_attempts
    and e.created_at >= since
    and e.created_at <= ready_before
    and waiting.parts > 0
    and coalesce(d.vod_review_enabled, true)
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and (
      e.created_at < now() - interval '3 hours'
      or not exists (
        select 1 from public.vod_streams s
        where s.channel_id = e.channel_id and s.vod = e.vod and s.state in ('waiting', 'hearing', 'finding')
      )
    )
  order by e.created_at
  limit size;
$$;

revoke execute on function private.vod_channels_publish_from() from public, anon, authenticated;
revoke execute on function private.fill_vod_template(text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.automatic_vod_channels(text) from public;
grant execute on function public.automatic_vod_channels(text) to anon, authenticated;
revoke execute on function private.vod_part_due(public.vod_parts) from public, anon, authenticated;
revoke execute on function private.vod_part_streamed(public.vod_parts) from public, anon, authenticated;
revoke execute on function private.vod_part_facts(public.vod_parts, public.vod_channels) from public, anon, authenticated;
revoke execute on function public.due_vod_parts(text) from public;
grant execute on function public.due_vod_parts(text) to anon, authenticated;
revoke execute on function public.publish_vod_parts(text, uuid[], uuid[]) from public;
grant execute on function public.publish_vod_parts(text, uuid[], uuid[]) to anon, authenticated;

commit;
