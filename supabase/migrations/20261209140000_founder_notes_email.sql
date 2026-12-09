-- Settings → Emails → Notes from the founder: the trial thank-you, the trial's
-- day-2 note and the note after leaving Checkout skip people who turned it off.
-- On unless turned off. Apply once in the SQL editor, after 20261208170000_clips_ready_choice.sql.

begin;

alter table public.user_data
  add column if not exists founder_notes_enabled boolean not null default true;

create or replace function public.set_email_preference(preference text, enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if enabled is null then
    raise exception 'Pick on or off.' using errcode = '22023';
  end if;
  if preference not in ('product_updates_enabled', 'marketing_announcements_enabled', 'post_alerts_enabled', 'founder_notes_enabled') then
    raise exception 'Unknown email preference.' using errcode = '22023';
  end if;

  -- Accounts made before handle_new_user get their row here.
  insert into public.user_data (id) values (auth.uid()) on conflict (id) do nothing;

  if preference = 'product_updates_enabled' then
    update public.user_data set product_updates_enabled = enabled where id = auth.uid();
  elsif preference = 'marketing_announcements_enabled' then
    update public.user_data set marketing_announcements_enabled = enabled where id = auth.uid();
  elsif preference = 'founder_notes_enabled' then
    update public.user_data set founder_notes_enabled = enabled where id = auth.uid();
  else
    update public.user_data set post_alerts_enabled = enabled where id = auth.uid();
  end if;
end;
$$;

revoke all on function public.set_email_preference(text, boolean) from public, anon;
grant execute on function public.set_email_preference(text, boolean) to authenticated;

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
    and d.founder_notes_enabled
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and (t.user_id is null or (t.sent_at is null and t.attempts < max_attempts))
  order by d.trial_started_at
  limit size;
$$;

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
    and d.founder_notes_enabled
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.trial_clip_scans s where s.user_id = u.id and s.created_at >= d.trial_started_at)
    and (n.user_id is null or (n.sent_at is null and n.attempts < max_attempts))
  order by d.trial_started_at
  limit size;
$$;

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
    and coalesce(d.founder_notes_enabled, true)
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and not exists (select 1 from public.admins a where a.user_id = u.id)
  order by c.opened_at
  limit size;
$$;

revoke all on function public.publisher_trial_thanks_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_trial_thanks_due(timestamptz, timestamptz, integer, integer) to service_role;
revoke all on function public.publisher_trial_nudges_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_trial_nudges_due(timestamptz, timestamptz, integer, integer) to service_role;
revoke all on function public.publisher_checkout_notes_due(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_checkout_notes_due(timestamptz, timestamptz, integer, integer) to service_role;

commit;
