-- VOD Studio's two emails. A part that couldn't be cut is a YouTube upload that won't go out at its time, so it
-- joins the "Post problems" email (publisher_notices): held a few minutes, dropped if the part was sent again
-- meanwhile, and off with that switch. An automatic channel's new stream gets one email once it's heard, while
-- its parts wait for the person; Settings → Emails → VOD Studio turns that off. Neither trigger can stop a part
-- or a channel from saving. Apply after 20261219120000_vod_games.sql.

begin;

alter table public.user_data
  add column if not exists vod_review_enabled boolean not null default true;

create or replace function public.set_email_preference(preference text, enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if enabled is null then
    raise exception 'Pick on or off.' using errcode = '22023';
  end if;
  if preference not in ('product_updates_enabled', 'marketing_announcements_enabled', 'post_alerts_enabled', 'founder_notes_enabled', 'vod_review_enabled') then
    raise exception 'Unknown email preference.' using errcode = '22023';
  end if;

  -- Accounts made before handle_new_user get their row here.
  insert into public.user_data (id) values (auth.uid()) on conflict (id) do nothing;

  if preference = 'product_updates_enabled' then
    update public.user_data set product_updates_enabled = enabled where id = auth.uid();
  elsif preference = 'marketing_announcements_enabled' then
    update public.user_data set marketing_announcements_enabled = enabled where id = auth.uid();
  elsif preference = 'founder_notes_enabled' then
    update public.user_data set founder_notes_enabled = enabled where id = auth.uid();
  elsif preference = 'vod_review_enabled' then
    update public.user_data set vod_review_enabled = enabled where id = auth.uid();
  else
    update public.user_data set post_alerts_enabled = enabled where id = auth.uid();
  end if;
end;
$$;

revoke all on function public.set_email_preference(text, boolean) from public, anon;
grant execute on function public.set_email_preference(text, boolean) to authenticated;

-- A part that was on its way and failed, as a notice like a post that didn't go out.
create function private.note_vod_part_failed()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  zone text := coalesce(nullif(new.post -> 'at' ->> 'timeZone', ''), 'UTC');
  due timestamptz;
begin
  begin
    due := ((new.post -> 'at' ->> 'day') || ' ' || (new.post -> 'at' ->> 'start'))::timestamp at time zone zone;
  exception when others then
    due := null;
  end;
  begin
    insert into public.publisher_notices (user_id, key, kind, detail)
    values (
      new.user_id,
      format('vod-failed:%s:%s', new.id, now()),
      'failed',
      jsonb_build_object(
        'vod_part', new.id,
        'post_id', new.post_id,
        'post', left(coalesce(nullif(new.post ->> 'title', ''), nullif(new.label, ''), new.stream ->> 'title', ''), 80),
        'platform', 'youtube',
        'connection', coalesce(nullif(new.post ->> 'account', ''), 'none'),
        'due', due,
        'zone', zone,
        'error', left(coalesce(new.error, ''), 400)
      )
    )
    on conflict (user_id, key) do nothing;
  exception when others then
    raise warning 'VOD part % failed without a notice: %', new.id, sqlerrm;
  end;
  return new;
end $$;

create trigger vod_parts_failed_notice
  after update of state on public.vod_parts
  for each row
  when (new.state = 'failed' and old.state in ('waiting', 'cutting'))
  execute function private.note_vod_part_failed();

-- An automatic channel's new broadcast with parts waiting, emailed once (publisher_vod_review_due).
create table public.vod_review_emails (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.vod_channels (id) on delete cascade,
  vod text not null check (vod ~ '^\d{1,15}$'),
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz,
  unique (channel_id, vod)
);

create index vod_review_emails_waiting on public.vod_review_emails (created_at) where sent_at is null;

alter table public.vod_review_emails enable row level security;
revoke all on table public.vod_review_emails from anon, authenticated;
grant select, insert, update, delete on table public.vod_review_emails to service_role;

-- suggest_vod_parts moves seen_vod on after adding a broadcast's parts. A channel's first look (seen_vod null)
-- isn't emailed: the person just turned automatic replays on and is looking.
create function private.note_vod_review()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if exists (select 1 from public.vod_parts p where p.channel_id = new.id and p.vod = new.seen_vod and p.state = 'suggested') then
      insert into public.vod_review_emails (user_id, channel_id, vod) values (new.user_id, new.id, new.seen_vod)
      on conflict (channel_id, vod) do nothing;
    end if;
  exception when others then
    raise warning 'Channel % has a new broadcast without an email: %', new.id, sqlerrm;
  end;
  return new;
end $$;

create trigger vod_channels_new_broadcast
  after update of seen_vod on public.vod_channels
  for each row
  when (old.seen_vod is not null and new.seen_vod is distinct from old.seen_vod and new.automatic)
  execute function private.note_vod_review();

-- New broadcasts noted before `ready_before` with parts still waiting, once their hearing is over (three hours
-- at most), for people who haven't turned the email off.
create function public.publisher_vod_review_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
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
    select count(*) as parts from public.vod_parts p where p.channel_id = e.channel_id and p.vod = e.vod and p.state = 'suggested'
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

revoke all on function public.publisher_vod_review_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_vod_review_due(timestamptz, timestamptz, integer, integer) to service_role;

commit;
