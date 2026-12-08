-- The email someone gets on day 2 of a free trial if they haven't clipped a
-- stream in it yet. The publisher sends it and notes it here, so each person
-- gets it once. Apply once in the SQL editor, after 20261205180000_trial_thanks.sql;
-- until then the publisher logs that the function is missing and sends none.
--
-- Written only by the publisher, with the service role.

create table public.trial_nudges (
  user_id uuid primary key references auth.users (id) on delete cascade,
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

alter table public.trial_nudges enable row level security;
revoke all on table public.trial_nudges from anon, authenticated;
grant select, insert, update on table public.trial_nudges to service_role;

-- People whose free trial started between `since` and `ready_before`, is still
-- running, who haven't found clips in any stream since it started, and who
-- haven't had the email yet. A free scan from before the trial doesn't count.
create or replace function public.publisher_trial_nudges_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
returns table (user_id uuid, email text, name text, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         coalesce(n.attempts, 0)
  from public.user_data d
  join auth.users u on u.id = d.id
  left join public.trial_nudges n on n.user_id = u.id
  where d.trial_started_at >= since
    and d.trial_started_at <= ready_before
    and d.trial_until > now()
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.trial_clip_scans s where s.user_id = u.id and s.created_at >= d.trial_started_at)
    and (n.user_id is null or (n.sent_at is null and n.attempts < max_attempts))
  order by d.trial_started_at
  limit size;
$$;

revoke all on function public.publisher_trial_nudges_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_trial_nudges_due(timestamptz, timestamptz, integer, integer) to service_role;
