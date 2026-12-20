-- VOD Studio parts up to YouTube's 12 hours, with a limit on what one stream sends. Each part sent counts its
-- length against its stream, failed and deleted ones included, so cutting and uploading a stream again and again
-- runs out. A finished part's post carries its length (vod.seconds), for the publisher to ask YouTube, before
-- uploading one over 15 minutes, whether the channel is verified to take it.
--
-- Apply in the SQL editor before deploying the web app and services/publisher that read it.

begin;

create table public.vod_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  vod text not null,
  seconds integer not null default 0 check (seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, vod)
);

alter table public.vod_sent enable row level security;
create policy "Users read what their streams have sent" on public.vod_sent
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.vod_sent from anon;
revoke insert, update, delete on public.vod_sent from authenticated;

create or replace function private.queue_vod_part(person uuid, part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked_part public.vod_parts;
  level integer;
  trial boolean;
  allowance integer;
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

  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = person;
  allowance := private.vod_allowance(level, trial);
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
  return jsonb_build_object('post', public.vod_post_id(part), 'allowance', allowance);
end $$;

create or replace function public.finish_vod_part(key text, part uuid, holder text, bytes bigint, failure text)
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
    'vod', jsonb_build_object('part', picked_part.id, 'stream', picked_part.vod, 'seconds', picked_part.end_s - picked_part.start_s)
  );
  insert into public.posts (owner_id, id, workspace_id, data) values (picked_part.user_id, picked_part.post_id, workspace, data);
  update public.vod_parts p
    set state = 'done', bytes = finish_vod_part.bytes, progress = 1, holder = null, held_until = null, finished_at = now(), error = null
    where p.id = part;
  return picked_part.post_id;
end $$;

commit;
