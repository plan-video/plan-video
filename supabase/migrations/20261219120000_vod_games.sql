-- The games (matches) played in a heard stream, found from its picture by services/clips (vod-games.mjs). They're
-- moments of their own kind, with a win or loss when one was seen, and `games_at` says when a stream was last
-- looked at for them, so a stream with none found can be told from one never looked at.

begin;

alter table public.vod_moments
  add column kind text not null default 'moment' check (kind in ('moment', 'game')),
  add column result text check (result in ('won', 'lost'));

alter table public.vod_streams add column games_at timestamptz;

-- A heard stream to look at for its games, by the person it's for: what services/clips needs to find them.
-- Errors once it isn't theirs or isn't heard yet. Looking costs no stream from the month's allowance.
create function public.games_vod_stream(key text, stream uuid, person uuid)
returns table (id uuid, vod text, seconds integer, stream_facts jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked public.vod_streams;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_streams s where s.id = games_vod_stream.stream and s.user_id = person;
  if not found then
    raise exception 'That stream is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  if picked.state <> 'ready' then
    raise exception 'This stream is still being heard. Its games come with it.' using errcode = '55000';
  end if;
  return query select picked.id, picked.vod, picked.seconds, picked.stream;
end $$;

-- A stream's games ([{ start, end, title, reason, result }]), in place of any found before. Returns them as saved.
create function public.put_vod_games(key text, stream uuid, person uuid, games jsonb)
returns setof public.vod_moments
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  picked public.vod_streams;
begin
  perform private.check_scan_key(key);
  select * into picked from public.vod_streams s where s.id = stream and s.user_id = person for update;
  if not found then
    raise exception 'That stream is no longer in VOD Studio.' using errcode = 'P0002';
  end if;
  delete from public.vod_moments m where m.stream_id = stream and m.kind = 'game';
  update public.vod_streams s set games_at = now() where s.id = stream;
  return query
    insert into public.vod_moments (user_id, stream_id, start_s, end_s, title, reason, kind, result)
      select person, stream, (g ->> 'start')::integer, (g ->> 'end')::integer, left(btrim(g ->> 'title'), 100), left(coalesce(g ->> 'reason', ''), 300), 'game',
        case when g ->> 'result' in ('won', 'lost') then g ->> 'result' end
      from jsonb_array_elements(case when jsonb_typeof(games) = 'array' then games else '[]'::jsonb end) with ordinality as x(g, n)
      where n <= 30
        and jsonb_typeof(g) = 'object'
        and coalesce(g ->> 'start', '') ~ '^\d{1,6}$' and coalesce(g ->> 'end', '') ~ '^\d{1,6}$'
        and (g ->> 'start')::integer < (g ->> 'end')::integer and (g ->> 'end')::integer <= picked.seconds
        and (g ->> 'end')::integer - (g ->> 'start')::integer <= 12 * 3600
        and char_length(btrim(coalesce(g ->> 'title', ''))) > 0
      returning *;
end $$;

revoke execute on function public.games_vod_stream(text, uuid, uuid) from public;
grant execute on function public.games_vod_stream(text, uuid, uuid) to anon, authenticated;
revoke execute on function public.put_vod_games(text, uuid, uuid, jsonb) from public;
grant execute on function public.put_vod_games(text, uuid, uuid, jsonb) to anon, authenticated;

commit;
