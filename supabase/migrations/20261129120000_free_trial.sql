-- When a paid plan's free trial ends, while it's still a trial. The publisher
-- and captions give less during a trial; people only read their own row.
-- Billing writes it through its own key, apart from billing_set_plan, so the
-- plan still syncs from a billing service deployed before this migration.

alter table public.user_data add column if not exists trial_until timestamptz;

create or replace function public.billing_set_trial(key text, customer text, until timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  if coalesce(customer, '') = '' then
    raise exception 'A customer is needed.' using errcode = '22023';
  end if;
  update public.user_data u set trial_until = until where u.stripe_customer_id = customer;
  return found;
end $$;

revoke execute on function public.billing_set_trial(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.billing_set_trial(text, text, timestamptz) to anon;
