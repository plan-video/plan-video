-- Asked before signing in. Once the app is open everyone may sign in, so it says yes to anyone instead of
-- whether an address is on a paying team.

create or replace function public.is_invited(address text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not coalesce((select g.invite_only from public.invite_gate g where g.only_row), true)
  or exists (
    select 1
    from public.waitlist
    where email = lower(trim(address))
      and invited_at is not null
  ) or exists (
    select 1
    from public.workspace_members
    where email = lower(trim(address))
      and public.team_plan(owner_id)
  );
$$;
