-- Outside agents (services/mcp) find clips in a stream with Clip Studio's find_clips. The scan runs in
-- services/clips with the connector's own token, which reaches the transcribe and agent services as a
-- person's sign-in does. Connector tokens name nobody to the tables, so these functions read and count a
-- person's plan and Clip Studio allowance for them, as clip_scans, trial_clip_scans, scan_usage and
-- trial_scan_seconds do for the app's own sign-in. Each finds the person through connector_identity.
-- Agents can't caption: caption_usage has no such function.
--
-- Apply in the SQL editor before deploying services/clips, services/transcribe, services/agent and
-- services/mcp that call them. Until then find_clips answers that plan.video is being updated.

-- What the Clip Studio services need of the person: their plan, whether they're let in, and the team
-- whose day their spend counts on (an accepted place in a workspace on a team plan, as my_team says).
create or replace function public.agent_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  person uuid := public.agent_person();
  plan record;
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  select d.access_level, d.trial_until into plan from public.user_data d where d.id = person;
  return jsonb_build_object(
    'person', person,
    'level', plan.access_level,
    'trialUntil', plan.trial_until,
    'letIn', public.agent_let_in(person),
    'team', (
      select m.owner_id
      from public.workspace_members m
      where m.user_id = person
        and m.owner_id <> person
        and public.owner_has_workspace(m.owner_id, m.workspace_id)
        and public.team_plan(m.owner_id)
      order by m.joined_at
      limit 1
    )
  );
end;
$$;

-- The streams counted for the person: this calendar month's (UTC) on a paid plan, and all of them before paying.
create or replace function public.agent_clip_scans()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  person uuid := public.agent_person();
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'month', coalesce((
      select jsonb_agg(s.stream order by s.created_at)
      from public.clip_scans s
      where s.user_id = person and s.month = date_trunc('month', now() at time zone 'utc')::date
    ), '[]'::jsonb),
    'trial', coalesce((
      select jsonb_agg(s.stream order by s.created_at)
      from public.trial_clip_scans s
      where s.user_id = person
    ), '[]'::jsonb)
  );
end;
$$;

-- count_clip_scan, or count_trial_scan when `trial`, for the person. Returns how many are counted.
create or replace function public.agent_count_clip_scan(broadcast text, trial boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid := public.agent_person();
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  total integer;
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  if trial then
    insert into public.trial_clip_scans (user_id, stream) values (person, broadcast)
      on conflict (user_id, stream) do nothing;
    select count(*) into total from public.trial_clip_scans s where s.user_id = person;
  else
    insert into public.clip_scans (user_id, month, stream) values (person, this_month, broadcast)
      on conflict (user_id, month, stream) do nothing;
    select count(*) into total from public.clip_scans s where s.user_id = person and s.month = this_month;
  end if;
  return total;
end;
$$;

-- Seconds of stream heard for the person: this month's on a paid plan (`monthly`), or all of them before paying.
create or replace function public.agent_scan_seconds(monthly boolean)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  person uuid := public.agent_person();
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  if monthly then
    return coalesce((
      select u.seconds from public.scan_usage u
      where u.user_id = person and u.month = date_trunc('month', now() at time zone 'utc')::date
    ), 0);
  end if;
  return coalesce((select t.seconds from public.trial_scan_seconds t where t.user_id = person), 0);
end;
$$;

-- add_scan_seconds, or add_trial_scan_seconds when not `monthly`, for the person. Returns the new total.
create or replace function public.agent_add_scan_seconds(amount numeric, monthly boolean)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid := public.agent_person();
  total numeric;
begin
  if person is null then
    raise exception 'Your plan.video sign-in has ended. Connect again.' using errcode = '28000';
  end if;
  if amount is null or amount <= 0 or amount > 7200 then
    raise exception 'That amount of audio can''t be counted.';
  end if;
  if monthly then
    insert into public.scan_usage (user_id, month, seconds)
      values (person, date_trunc('month', now() at time zone 'utc')::date, amount)
      on conflict (user_id, month) do update set seconds = public.scan_usage.seconds + excluded.seconds
      returning seconds into total;
  else
    insert into public.trial_scan_seconds (user_id, seconds) values (person, amount)
      on conflict (user_id) do update set seconds = public.trial_scan_seconds.seconds + excluded.seconds
      returning seconds into total;
  end if;
  return total;
end;
$$;

revoke all on function public.agent_plan() from public, anon;
revoke all on function public.agent_clip_scans() from public, anon;
revoke all on function public.agent_count_clip_scan(text, boolean) from public, anon;
revoke all on function public.agent_scan_seconds(boolean) from public, anon;
revoke all on function public.agent_add_scan_seconds(numeric, boolean) from public, anon;
grant execute on function public.agent_plan() to authenticated;
grant execute on function public.agent_clip_scans() to authenticated;
grant execute on function public.agent_count_clip_scan(text, boolean) to authenticated;
grant execute on function public.agent_scan_seconds(boolean) to authenticated;
grant execute on function public.agent_add_scan_seconds(numeric, boolean) to authenticated;

-- As in 20261127120000_agent_tools.sql, with these functions let through.
create or replace function public.refuse_app_tokens()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'client_id', '') <> ''
    and coalesce(current_setting('request.path', true), '') not in (
      '/rpc/connector_identity',
      '/rpc/agent_context',
      '/rpc/agent_posts',
      '/rpc/agent_save_post',
      '/rpc/agent_delete_post',
      '/rpc/agent_ask_approval',
      '/rpc/agent_copy_files',
      '/rpc/agent_plan',
      '/rpc/agent_clip_scans',
      '/rpc/agent_count_clip_scan',
      '/rpc/agent_scan_seconds',
      '/rpc/agent_add_scan_seconds'
    ) then
    raise exception 'This token is only for the plan.video connector.' using errcode = 'PT403';
  end if;
end;
$$;

notify pgrst, 'reload config';
