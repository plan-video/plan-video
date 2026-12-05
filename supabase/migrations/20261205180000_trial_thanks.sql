-- The founder's thank-you note someone gets a few minutes after starting a free
-- trial. The publisher sends it and notes it here, so each person gets it once.
-- Apply once in the SQL editor, after 20261205120000_conversion.sql; until then
-- the publisher logs that the function is missing and sends none.
--
-- Written only by the publisher, with the service role.

create table public.trial_thanks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

alter table public.trial_thanks enable row level security;
revoke all on table public.trial_thanks from anon, authenticated;
grant select, insert, update on table public.trial_thanks to service_role;

-- Trials running or started before this was applied were thanked by hand, or are too old
-- to. trial_until catches running ones whose start billing hasn't written yet.
insert into public.trial_thanks (user_id, attempts, sent_at)
select d.id, 0, now() from public.user_data d where d.trial_started_at is not null or d.trial_until is not null
on conflict (user_id) do nothing;

-- People whose free trial started between `since` and `ready_before`, is still
-- running, and who haven't had the note yet. trial_until going null or past
-- means the trial was refused or ended, so no thanks for it.
create or replace function public.publisher_trial_thanks_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
returns table (user_id uuid, email text, name text, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         coalesce(t.attempts, 0)
  from public.user_data d
  join auth.users u on u.id = d.id
  left join public.trial_thanks t on t.user_id = u.id
  where d.trial_started_at >= since
    and d.trial_started_at <= ready_before
    and d.trial_until > now()
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and (t.user_id is null or (t.sent_at is null and t.attempts < max_attempts))
  order by d.trial_started_at
  limit size;
$$;

revoke all on function public.publisher_trial_thanks_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_trial_thanks_due(timestamptz, timestamptz, integer, integer) to service_role;
