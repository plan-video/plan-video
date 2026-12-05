-- The admin page's conversion counts: who started a free trial and who paid, by
-- the week they signed up, and the checkouts Stripe refused.
--
-- Billing works both dates out again from the customer's Stripe subscriptions
-- and invoices on every sync, so they're written through its key, like the plan.

alter table public.user_data add column if not exists trial_started_at timestamptz;
alter table public.user_data add column if not exists first_paid_at timestamptz;

-- A null leaves a date already written alone.
create or replace function public.billing_set_conversion(key text, customer text, trial_started timestamptz, paid timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  if coalesce(customer, '') = '' then
    raise exception 'A customer is needed.' using errcode = '22023';
  end if;
  update public.user_data u
    set trial_started_at = coalesce(trial_started, u.trial_started_at),
        first_paid_at = coalesce(paid, u.first_paid_at)
    where u.stripe_customer_id = customer;
  return found;
end $$;

create table if not exists private.checkout_failures (
  at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  plan text check (char_length(plan) <= 20),
  message text check (char_length(message) <= 500)
);
alter table private.checkout_failures enable row level security;
revoke all on table private.checkout_failures from public, anon, authenticated;

create or replace function public.billing_checkout_failed(key text, person uuid, plan text, message text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  insert into private.checkout_failures (user_id, plan, message)
    values (person, left(plan, 20), left(message, 500));
  delete from private.checkout_failures where at < now() - interval '90 days';
end $$;

revoke execute on function public.billing_set_conversion(text, text, timestamptz, timestamptz),
  public.billing_checkout_failed(text, uuid, text, text) from public, anon, authenticated;
-- Billing calls them with the publishable key; the billing key is what lets it in.
grant execute on function public.billing_set_conversion(text, text, timestamptz, timestamptz),
  public.billing_checkout_failed(text, uuid, text, text) to anon;

-- Weeks start on Monday, UTC. Admins are left out of every count.
create or replace function public.admin_conversion_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select u.id, u.created_at,
      exists (select 1 from public.social_tokens t where t.user_id = u.id) as connected,
      exists (select 1 from public.post_deliveries p where p.user_id = u.id and p.state = 'sent') as posted,
      d.trial_started_at is not null as trial,
      d.first_paid_at is not null as paid,
      d.trial_until, d.trial_started_at, d.first_paid_at, coalesce(d.access_level, 1) as level
    from auth.users u
    left join public.user_data d on d.id = u.id
    where u.deleted_at is null and not exists (select 1 from public.admins a where a.user_id = u.id)
  ),
  weeks as (
    select generate_series(
      date_trunc('week', now() at time zone 'utc') - interval '7 weeks',
      date_trunc('week', now() at time zone 'utc'),
      interval '1 week'
    ) as week
  )
  select jsonb_build_object(
    'weeks', (
      select jsonb_agg(w order by w.week desc) from (
        select weeks.week::date as week,
          count(p.id) as signed_up,
          count(p.id) filter (where p.connected) as connected,
          count(p.id) filter (where p.posted) as posted,
          count(p.id) filter (where p.trial) as trial,
          count(p.id) filter (where p.paid) as paid
        from weeks
        left join people p on p.created_at at time zone 'utc' >= weeks.week and p.created_at at time zone 'utc' < weeks.week + interval '1 week'
        group by weeks.week
      ) w
    ),
    'total', (
      select jsonb_build_object(
        'signed_up', count(*),
        'connected', count(*) filter (where connected),
        'posted', count(*) filter (where posted),
        'trial', count(*) filter (where trial),
        'paid', count(*) filter (where paid)
      ) from people
    ),
    'trials_running', (select count(*) from people where trial_until > now()),
    'trials_ending_week', (select count(*) from people where trial_until > now() and trial_until <= now() + interval '7 days'),
    'trials_ended_unpaid', (select count(*) from people where trial and not paid and (trial_until is null or trial_until <= now())),
    'paying', (select count(*) from people where paid and level > 1),
    'checkout_failures_week', (select count(*) from private.checkout_failures where at > now() - interval '7 days'),
    'checkout_failures_month', (select count(*) from private.checkout_failures where at > now() - interval '30 days'),
    'checkout_failure_last', (
      select jsonb_build_object('at', at, 'plan', plan, 'message', message)
      from private.checkout_failures order by at desc limit 1
    )
  );
$$;

revoke execute on function public.admin_conversion_report() from public, anon, authenticated;
grant execute on function public.admin_conversion_report() to service_role;
