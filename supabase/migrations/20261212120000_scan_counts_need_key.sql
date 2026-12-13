-- Only services/clips counts a finished scan. Called directly, anyone signed in could count streams they never
-- scanned, and clips lets a counted stream scan again without checking the plan, so counting now needs SCAN_KEY
-- (see 20261211150000_scan_key.sql). Clips names the person itself: their sign-in can run out during a long scan.

drop function public.count_trial_scan(text);
drop function public.count_clip_scan(text);

-- Returns how many streams the person has scanned before paying.
create function public.count_trial_scan(key text, person uuid, broadcast text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := person;
  total integer;
begin
  perform private.check_scan_key(key);
  if me is null then
    raise exception 'Say whose scan it is.' using errcode = '22023';
  end if;
  insert into public.trial_clip_scans (user_id, stream) values (me, broadcast)
    on conflict (user_id, stream) do nothing;
  select count(*) into total from public.trial_clip_scans s where s.user_id = me;
  return total;
end $$;

-- Returns how many streams the person has scanned this month.
create function public.count_clip_scan(key text, person uuid, broadcast text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := person;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  total integer;
begin
  perform private.check_scan_key(key);
  if me is null then
    raise exception 'Say whose scan it is.' using errcode = '22023';
  end if;
  insert into public.clip_scans (user_id, month, stream) values (me, this_month, broadcast)
    on conflict (user_id, month, stream) do nothing;
  select count(*) into total from public.clip_scans s where s.user_id = me and s.month = this_month;
  return total;
end $$;

revoke execute on function public.count_trial_scan(text, uuid, text) from public;
grant execute on function public.count_trial_scan(text, uuid, text) to anon, authenticated;
revoke execute on function public.count_clip_scan(text, uuid, text) from public;
grant execute on function public.count_clip_scan(text, uuid, text) to anon, authenticated;
