-- Free sends 1 stream to YouTube, once (private.take_vod_stream counts it ever). vodStreams in apps/web/src/lib/plans.ts must match.
create or replace function private.vod_allowance(level integer, trial boolean)
returns integer
language sql immutable set search_path = '' as $$
  select case when trial then least(5, x) else x end
  from (select case greatest(1, least(4, coalesce(level, 1))) when 1 then 1 when 2 then 30 when 3 then 100 else 200 end as x) a;
$$;
