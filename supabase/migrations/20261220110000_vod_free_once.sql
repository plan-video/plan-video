-- Free sends one stream to try, ever, as Clip Studio's Free finds clips in one; paid plans and a trial
-- count each calendar month (UTC). Every count goes through take_vod_stream, publishing included.
begin;

create or replace function private.take_vod_stream(person uuid, vod text, refuse boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  level integer;
  trial boolean;
  allowance integer;
  ever boolean;
  month date := date_trunc('month', now() at time zone 'utc')::date;
begin
  perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || person::text, 0));
  select d.access_level, coalesce(d.trial_until > now(), false) into level, trial from public.user_data d where d.id = person;
  ever := coalesce(level, 1) <= 1 and not coalesce(trial, false);
  if exists (select 1 from public.vod_usage u where u.user_id = person and (ever or u.month = month) and u.vod = take_vod_stream.vod) then
    return true;
  end if;
  allowance := private.vod_allowance(level, trial);
  if (select count(distinct u.vod) from public.vod_usage u where u.user_id = person and (ever or u.month = month)) >= allowance then
    if not refuse then
      return false;
    elsif ever then
      raise exception 'You''ve sent your free stream.'
        using errcode = 'P0001', hint = 'vod_free_spent', detail = allowance::text;
    end if;
    raise exception 'You''ve sent this month''s % streams.', allowance
      using errcode = 'P0001', hint = 'vod_month_spent', detail = allowance::text;
  end if;
  insert into public.vod_usage (user_id, month, vod) values (person, month, take_vod_stream.vod);
  return true;
end $$;

create or replace function public.queue_vod_part(part uuid, post jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  picked_part public.vod_parts;
  level integer;
  trial boolean;
  allowance integer;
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
  perform private.take_vod_stream(me, picked_part.vod, true);

  update public.vod_parts p
    set state = 'waiting', post = queue_vod_part.post, post_id = public.vod_post_id(p.id), queued_at = now(),
      error = null, progress = null, bytes = null, holder = null, held_until = null, attempts = 0
    where p.id = part;
  return jsonb_build_object('post', public.vod_post_id(part), 'allowance', allowance);
end $$;

commit;
