-- The email someone gets when Clip Studio finishes a scan while no page of theirs
-- is open. services/clips notes the scan here under the person's own sign-in; the
-- publisher emails it and marks it sent. Apply once in the SQL editor; until then
-- the clips service's note fails quietly and the publisher logs that the
-- function is missing and sends none.

create table public.clip_ready_emails (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The broadcast's id as the dashboard keeps it, for the email's link.
  stream text not null check (char_length(stream) between 1 and 100),
  title text not null default '' check (char_length(title) <= 200),
  channel text not null default '' check (char_length(channel) <= 100),
  clips integer not null check (clips between 1 and 100),
  -- The best few clips' titles.
  best text[] not null default '{}' check (cardinality(best) <= 3),
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

create index clip_ready_emails_user_created on public.clip_ready_emails (user_id, created_at desc);
create index clip_ready_emails_waiting on public.clip_ready_emails (created_at) where sent_at is null;

alter table public.clip_ready_emails enable row level security;
revoke all on table public.clip_ready_emails from anon, authenticated;
grant select, insert, update on table public.clip_ready_emails to service_role;

-- Anyone signed in can call this, but it only ever emails their own address:
-- once a stream an hour, and 10 a day at most.
create or replace function public.note_clips_ready(broadcast text, stream_title text, stream_channel text, clip_count integer, best_titles text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := (select auth.uid());
begin
  if person is null then
    raise exception 'Sign in first.';
  end if;
  if coalesce(clip_count, 0) < 1 or coalesce(broadcast, '') = '' then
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

revoke execute on function public.note_clips_ready(text, text, text, integer, text[]) from public, anon;
grant execute on function public.note_clips_ready(text, text, text, integer, text[]) to authenticated;

-- Scans noted since `since` and not yet emailed.
create or replace function public.publisher_clips_ready_due(since timestamptz, max_attempts integer, size integer)
returns table (id bigint, user_id uuid, email text, stream text, title text, channel text, clips integer, best text[], attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.user_id, u.email, e.stream, e.title, e.channel, e.clips, e.best, e.attempts
  from public.clip_ready_emails e
  join auth.users u on u.id = e.user_id
  where e.created_at >= since
    and e.sent_at is null
    and e.attempts < max_attempts
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
  order by e.created_at
  limit size;
$$;

revoke all on function public.publisher_clips_ready_due(timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_clips_ready_due(timestamptz, integer, integer) to service_role;
