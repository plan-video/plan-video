-- The founder's short note to someone who opened Stripe Checkout and left without
-- starting a trial or plan. Billing notes each Checkout it opens; the publisher
-- emails a few hours later and notes it here, so each person gets it once ever.
-- Apply once in the SQL editor; until then billing's note is dropped quietly and
-- the publisher logs that the function is missing and sends none.

create table public.checkout_notes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The last time billing opened a Checkout for them.
  opened_at timestamptz not null default now(),
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz
);

alter table public.checkout_notes enable row level security;
revoke all on table public.checkout_notes from anon, authenticated;
grant select, insert, update on table public.checkout_notes to service_role;

create or replace function public.billing_checkout_opened(key text, person uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  insert into public.checkout_notes (user_id, opened_at) values (person, now())
    on conflict (user_id) do update set opened_at = excluded.opened_at;
end $$;

revoke execute on function public.billing_checkout_opened(text, uuid) from public, anon, authenticated;
-- Billing calls it with the publishable key; the billing key is what lets it in.
grant execute on function public.billing_checkout_opened(text, uuid) to anon;

-- People whose last Checkout opened between `since` and `ready_before`, who still
-- have no plan or trial, and who haven't had the note. Admins test Checkout, so
-- they're left out.
create or replace function public.publisher_checkout_notes_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
returns table (user_id uuid, email text, name text, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         c.attempts
  from public.checkout_notes c
  join auth.users u on u.id = c.user_id
  left join public.user_data d on d.id = u.id
  where c.opened_at >= since
    and c.opened_at <= ready_before
    and c.sent_at is null
    and c.attempts < max_attempts
    and coalesce(d.access_level, 1) <= 1
    and (d.trial_until is null or d.trial_until <= now())
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.admins a where a.user_id = u.id)
  order by c.opened_at
  limit size;
$$;

revoke all on function public.publisher_checkout_notes_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_checkout_notes_due(timestamptz, timestamptz, integer, integer) to service_role;
