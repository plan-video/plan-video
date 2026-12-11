-- The note someone on Free gets when the Twitch channel they used their free
-- scan on finishes its next stream, with the free trial as the way to clip it.
-- The publisher checks each person's channel at most every 10 minutes, notes the
-- check here, and sends the email once. Apply once in the SQL editor; until
-- then the publisher logs that the function is missing and sends none.
--
-- Written only by the publisher, with the service role.

create table public.next_stream_emails (
  user_id uuid primary key references auth.users (id) on delete cascade,
  checked_at timestamptz,
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

alter table public.next_stream_emails enable row level security;
revoke all on table public.next_stream_emails from anon, authenticated;
grant select, insert, update on table public.next_stream_emails to service_role;

-- People on Free who could still start a trial, whose latest free scan was of a
-- Twitch broadcast (a numeric id) after `since`, who weren't checked after
-- `checked_before`, and who haven't had the email yet.
create or replace function public.publisher_next_streams_due(since timestamptz, checked_before timestamptz, max_attempts integer, size integer)
returns table (user_id uuid, email text, name text, stream text, scanned_at timestamptz, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         s.stream, s.created_at,
         coalesce(n.attempts, 0)
  from public.user_data d
  join auth.users u on u.id = d.id
  join lateral (
    select t.stream, t.created_at from public.trial_clip_scans t
    where t.user_id = u.id
    order by t.created_at desc
    limit 1
  ) s on true
  left join public.next_stream_emails n on n.user_id = u.id
  where coalesce(d.access_level, 1) <= 1
    and d.trial_started_at is null
    and d.first_paid_at is null
    and d.founder_notes_enabled
    and s.created_at >= since
    and s.stream ~ '^[0-9]{6,12}$'
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.admins a where a.user_id = u.id)
    and (n.user_id is null or (n.sent_at is null and n.attempts < max_attempts and (n.checked_at is null or n.checked_at < checked_before)))
  order by n.checked_at nulls first, s.created_at desc
  limit size;
$$;

revoke all on function public.publisher_next_streams_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_next_streams_due(timestamptz, timestamptz, integer, integer) to service_role;
