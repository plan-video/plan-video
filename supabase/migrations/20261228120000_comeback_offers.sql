-- The offer emailed once when someone's free trial ends without a payment: money off their
-- first months (COMEBACK in services/billing/handler.mjs), taken off at checkout for a week.
-- The publisher sends it and notes it here; billing reads it at checkout. Apply once in the SQL
-- editor; until then the publisher logs that the function is missing and sends none, and
-- checkout carries on without the discount.

create table public.comeback_offers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries. The offer runs from here.
  sent_at timestamptz
);

alter table public.comeback_offers enable row level security;
revoke all on table public.comeback_offers from anon, authenticated;
grant select, insert, update on table public.comeback_offers to service_role;

-- People whose trial started between `since` and `ready_before` (the publisher counts back the
-- trial's 7 days), who never paid, are on Free with nothing owed, and haven't had the email.
-- trial_until is set while a trial runs and while its first charge is owed, and cleared once the
-- subscription ends, so someone whose card is still being retried waits until Stripe gives up.
create or replace function public.publisher_comeback_offers_due(since timestamptz, ready_before timestamptz, max_attempts integer, size integer)
returns table (user_id uuid, email text, name text, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
         coalesce(o.attempts, 0)
  from public.user_data d
  join auth.users u on u.id = d.id
  left join public.comeback_offers o on o.user_id = u.id
  where d.trial_started_at >= since
    and d.trial_started_at <= ready_before
    and d.trial_until is null
    and d.first_paid_at is null
    and coalesce(d.access_level, 1) <= 1
    and d.founder_notes_enabled
    and d.marketing_announcements_enabled
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.admins a where a.user_id = u.id)
    and (o.user_id is null or (o.sent_at is null and o.attempts < max_attempts))
  order by d.trial_started_at
  limit size;
$$;

revoke all on function public.publisher_comeback_offers_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_comeback_offers_due(timestamptz, timestamptz, integer, integer) to service_role;

-- The day the email names as the last, or null when there's no offer open. Checkout takes it a
-- day longer, so it holds to the end of that day wherever someone lives. Paying once ends it.
create or replace function public.billing_comeback_offer(key text, person uuid)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  until timestamptz;
begin
  perform private.check_billing_key(key);
  select o.sent_at + interval '7 days' into until
  from public.comeback_offers o
  join public.user_data d on d.id = o.user_id
  where o.user_id = person
    and o.sent_at > now() - interval '8 days'
    and d.first_paid_at is null;
  return until;
end $$;

revoke execute on function public.billing_comeback_offer(text, uuid) from public, anon, authenticated;
-- Billing calls it with the publishable key; the billing key is what lets it in.
grant execute on function public.billing_comeback_offer(text, uuid) to anon;
