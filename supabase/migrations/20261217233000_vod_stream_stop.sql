-- Stops a stream being heard for its moments, by the person it's for. One that hadn't started yet gives its
-- stream back to the month's allowance, unless a part of it was sent to be published. What was heard stays in
-- R2, so hearing it again carries on from there. services/clips loses its hold and stops after the piece under way.

begin;

create function public.stop_vod_stream(stream uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  picked public.vod_streams;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into picked from public.vod_streams s
    where s.id = stream and s.user_id = me and s.state in ('waiting', 'hearing', 'finding')
    for update;
  if not found then
    return false;
  end if;
  if picked.state = 'waiting' and not exists (select 1 from public.vod_parts p where p.user_id = me and p.vod = picked.vod and p.post is not null) then
    perform pg_advisory_xact_lock(hashtextextended('vod_usage:' || me::text, 0));
    delete from public.vod_usage u
      where u.user_id = me and u.vod = picked.vod and u.month = date_trunc('month', now() at time zone 'utc')::date
        and u.created_at >= picked.queued_at;
  end if;
  delete from public.vod_streams s where s.id = picked.id;
  return true;
end $$;

revoke execute on function public.stop_vod_stream(uuid) from public, anon;
grant execute on function public.stop_vod_stream(uuid) to authenticated;

commit;
