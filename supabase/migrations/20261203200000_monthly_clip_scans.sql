-- How much of Clip Studio a paid plan has used this calendar month (UTC).
--
-- Streams scanned for clips: services/clips stops at SCANS_BY_LEVEL, and a
-- stream already counted this month scans again for free. Seconds of stream
-- heard for those scans: services/transcribe keeps them apart from captions.
-- People read their own rows; only count_clip_scan and add_scan_seconds write,
-- and only ever add.

create table public.clip_scans (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,
  stream text not null check (char_length(stream) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (user_id, month, stream)
);

alter table public.clip_scans enable row level security;

create policy "Users read their own clip scans"
  on public.clip_scans
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Returns how many streams the caller has scanned this month.
create or replace function public.count_clip_scan(broadcast text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  total integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.';
  end if;
  insert into public.clip_scans (user_id, month, stream) values ((select auth.uid()), this_month, broadcast)
    on conflict (user_id, month, stream) do nothing;
  select count(*) into total from public.clip_scans s where s.user_id = (select auth.uid()) and s.month = this_month;
  return total;
end $$;

revoke execute on function public.count_clip_scan(text) from public, anon;
grant execute on function public.count_clip_scan(text) to authenticated;

create table public.scan_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,
  seconds numeric not null default 0 check (seconds >= 0),
  primary key (user_id, month)
);

alter table public.scan_usage enable row level security;

create policy "Users read their own scan usage"
  on public.scan_usage
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Adds to the caller's count for this month and returns the new total. One
-- request carries at most about an hour of audio, so more than two is refused.
create or replace function public.add_scan_seconds(amount numeric)
returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  total numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.';
  end if;
  if amount is null or amount <= 0 or amount > 7200 then
    raise exception 'That amount of audio can''t be counted.';
  end if;
  insert into public.scan_usage (user_id, month, seconds)
    values ((select auth.uid()), date_trunc('month', now() at time zone 'utc')::date, amount)
    on conflict (user_id, month) do update set seconds = public.scan_usage.seconds + excluded.seconds
    returning seconds into total;
  return total;
end $$;

revoke execute on function public.add_scan_seconds(numeric) from public, anon;
grant execute on function public.add_scan_seconds(numeric) to authenticated;
