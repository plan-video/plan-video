-- "Your videos are on YouTube": one email per stream once VOD Studio's videos of it are up, Auto-published or sent by
-- hand. Settings → Emails → Videos on YouTube turns it off. It only reads the publisher's deliveries, so nothing here
-- can hold up a post.
--
-- Apply in the SQL editor before deploying the publisher and the web app.

begin;

alter table public.user_data
  add column if not exists vod_posted_enabled boolean not null default true;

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
  if preference not in ('product_updates_enabled', 'marketing_announcements_enabled', 'post_alerts_enabled', 'founder_notes_enabled', 'vod_review_enabled', 'vod_posted_enabled') then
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
  elsif preference = 'vod_posted_enabled' then
    update public.user_data set vod_posted_enabled = enabled where id = auth.uid();
  else
    update public.user_data set post_alerts_enabled = enabled where id = auth.uid();
  end if;
end;
$$;

revoke all on function public.set_email_preference(text, boolean) from public, anon;
grant execute on function public.set_email_preference(text, boolean) to authenticated;

-- The videos already emailed about, or tried.
create table public.vod_posted_emails (
  part_id uuid primary key references public.vod_parts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

create index vod_posted_emails_person on public.vod_posted_emails (user_id);

alter table public.vod_posted_emails enable row level security;
revoke all on table public.vod_posted_emails from anon, authenticated;
grant select, insert, update, delete on table public.vod_posted_emails to service_role;

-- Each stream's videos that are up since `since` and not emailed yet. A public one is uploaded hours ahead and is
-- "sent" from then on, but private until its time, so it counts once that has come. They wait for the stream's other
-- videos on their way within the hour, three hours at most.
create function public.publisher_vod_posted_due(since timestamptz, max_attempts integer, size integer)
returns table (parts uuid[], user_id uuid, email text, channel_id uuid, vod text, channel text, title text, account text, videos jsonb, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  with up as (
    select
      p.id, p.user_id, p.channel_id, p.vod, p.start_s, p.stream ->> 'title' as title, d.connection_id,
      greatest(d.updated_at, d.due_at) as since_when,
      coalesce(e.attempts, 0) as attempts,
      jsonb_build_object(
        'title', coalesce(nullif(o.data -> 'youtube' ->> 'title', ''), p.post ->> 'title', ''),
        'privacy', coalesce(nullif(o.data -> 'youtube' ->> 'privacy', ''), p.post ->> 'privacy', 'public'),
        'seconds', p.end_s - p.start_s,
        'url', d.url,
        'note', d.error
      ) as video
    from public.vod_parts p
    join public.post_deliveries d on d.user_id = p.user_id and d.post_id = p.post_id
      and d.platform = 'youtube' and d.occurrence = 'once' and d.state = 'sent'
    left join public.posts o on o.owner_id = p.user_id and o.id = p.post_id
    left join public.vod_posted_emails e on e.part_id = p.id
    where p.state = 'done'
      and d.url is not null
      and d.updated_at >= since
      and d.due_at <= now()
      and e.sent_at is null
      and coalesce(e.attempts, 0) < max_attempts
  ),
  streams as (
    select
      array_agg(u.id order by u.start_s, u.id) as parts,
      u.user_id, u.channel_id, u.vod,
      min(u.since_when) as first_up,
      (array_agg(u.title order by u.start_s, u.id))[1] as title,
      -- Said only when they all went to the same one.
      case when count(distinct u.connection_id) = 1 then min(u.connection_id) end as connection_id,
      jsonb_agg(u.video order by u.start_s, u.id) as videos,
      max(u.attempts) as attempts
    from up u
    group by u.user_id, u.channel_id, u.vod
  )
  select
    s.parts, s.user_id, a.email, s.channel_id, s.vod,
    coalesce(nullif(c.twitch_name, ''), c.twitch_login),
    coalesce(s.title, ''),
    coalesce(public.publisher_account(s.user_id, s.connection_id) ->> 'handle', ''),
    s.videos,
    s.attempts
  from streams s
  join public.vod_channels c on c.id = s.channel_id
  join auth.users a on a.id = s.user_id
  left join public.user_data u on u.id = s.user_id
  where coalesce(u.vod_posted_enabled, true)
    and a.deleted_at is null
    and coalesce(a.email, '') <> ''
    and (
      s.first_up < now() - interval '3 hours'
      or not exists (
        select 1
        from public.vod_parts p
        left join public.post_deliveries d on d.user_id = p.user_id and d.post_id = p.post_id and d.platform = 'youtube' and d.occurrence = 'once'
        where p.channel_id = s.channel_id and p.vod = s.vod
          and (
            p.state in ('waiting', 'cutting')
            or (p.state = 'suggested' and p.auto)
            -- Just cut: the publisher hasn't picked its post up yet.
            or (p.state = 'done' and d.id is null and p.finished_at > now() - interval '10 minutes')
            or (p.state = 'done' and d.state in ('queued', 'sending', 'processing') and d.due_at < now() + interval '1 hour')
            or (p.state = 'done' and d.state = 'sent' and d.due_at > now() and d.due_at < now() + interval '1 hour')
          )
      )
    )
  order by s.first_up
  limit size;
$$;

revoke all on function public.publisher_vod_posted_due(timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_vod_posted_due(timestamptz, integer, integer) to service_role;

commit;
