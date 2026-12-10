-- Free's stream scan goes to one account per connection a week, so new accounts made from the same
-- place don't each bring another. services/clips claims the connection before a Free account's first scan.
-- Addresses are kept only as salted hashes, and only for 7 days.
create table private.free_scan_salt (
  only_row boolean primary key default true check (only_row),
  salt text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);

insert into private.free_scan_salt default values;

create table private.free_scan_networks (
  network bytea not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (network, user_id)
);

create index free_scan_networks_created_at on private.free_scan_networks (created_at);

alter table private.free_scan_salt enable row level security;
alter table private.free_scan_networks enable row level security;

-- True when no other account claimed `address` in the last 7 days; the caller's own claim lets them scan again.
create or replace function public.claim_free_scan_network(address text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  hashed bytea;
begin
  if me is null then
    raise exception 'Sign in first.';
  end if;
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

revoke execute on function public.claim_free_scan_network(text) from public, anon;
grant execute on function public.claim_free_scan_network(text) to authenticated;
