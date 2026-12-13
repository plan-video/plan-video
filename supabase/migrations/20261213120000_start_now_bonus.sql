-- Extra Clip Studio streams a month for someone who started a plan without
-- its free trial, for as long as that plan lasts. Billing writes it through
-- its own key, apart from billing_set_plan, so the plan still syncs from a
-- billing service deployed before this migration. People only read their own row.

alter table public.user_data add column if not exists bonus_scans integer not null default 0;

create or replace function public.billing_set_bonus(key text, customer text, scans integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  if coalesce(customer, '') = '' then
    raise exception 'A customer is needed.' using errcode = '22023';
  end if;
  update public.user_data u set bonus_scans = greatest(0, coalesce(scans, 0)) where u.stripe_customer_id = customer;
  return found;
end $$;

revoke execute on function public.billing_set_bonus(text, text, integer) from public, anon, authenticated;
grant execute on function public.billing_set_bonus(text, text, integer) to anon;
