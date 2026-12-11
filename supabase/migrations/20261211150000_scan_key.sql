-- Only services/clips claims a connection for Free's stream scan. Called directly, anyone signed in could
-- claim other people's addresses and spend their free scan for a week, so the claim now needs SCAN_KEY,
-- which clips also sends to transcribe. Only its SHA-256 is kept, in private.service_keys as 'scans':
--   node services/clips/scripts/scan-key.mjs
-- prints the SCAN_KEY line for clips.env and transcribe.env, and the SQL for the SQL editor.

create or replace function private.check_scan_key(key text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if key is null or not exists (
    select 1 from private.service_keys k
    where k.name = 'scans' and k.hash = sha256(convert_to(key, 'UTF8'))
  ) then
    raise exception 'Wrong scan key.' using errcode = '42501';
  end if;
end $$;

revoke execute on function private.check_scan_key(text) from public, anon, authenticated;

drop function public.claim_free_scan_network(text);

-- True when no other account claimed `address` in the last 7 days; the caller's own claim lets them scan again.
create function public.claim_free_scan_network(key text, address text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  hashed bytea;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  perform private.check_scan_key(key);
  if coalesce(address, '') = '' or char_length(address) > 64 then
    raise exception 'An address is needed.' using errcode = '22023';
  end if;
  select sha256(convert_to(s.salt || address, 'UTF8')) into hashed from private.free_scan_salt s;
  -- Two accounts claiming the same connection at once: the second waits and then sees the first.
  perform pg_advisory_xact_lock(hashtextextended(encode(hashed, 'hex'), 0));
  delete from private.free_scan_networks n where n.created_at < now() - interval '7 days';
  if exists (select 1 from private.free_scan_networks n where n.network = hashed and n.user_id <> me) then
    return false;
  end if;
  insert into private.free_scan_networks (network, user_id) values (hashed, me)
    on conflict (network, user_id) do nothing;
  return true;
end $$;

revoke execute on function public.claim_free_scan_network(text, text) from public, anon;
grant execute on function public.claim_free_scan_network(text, text) to authenticated;
