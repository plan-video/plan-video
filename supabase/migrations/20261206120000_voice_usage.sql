-- Characters each person has had read aloud as voiceovers, by calendar month
-- (UTC), so services/transcribe can hold each plan to its monthly minutes.
-- People read their own rows; only add_voice_characters writes, and only ever
-- adds.

create table public.voice_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  month date not null,
  characters integer not null default 0 check (characters >= 0),
  primary key (user_id, month)
);

alter table public.voice_usage enable row level security;

create policy "Users read their own voice usage"
  on public.voice_usage
  for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.voice_usage from anon;
revoke insert, update, delete, truncate, references, trigger on table public.voice_usage from authenticated;

-- Adds to the caller's count for this month and returns the new total. One
-- request carries at most 1,000 characters.
create or replace function public.add_voice_characters(amount integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.';
  end if;
  if amount is null or amount <= 0 or amount > 1000 then
    raise exception 'That many characters can''t be counted.';
  end if;
  insert into public.voice_usage (user_id, month, characters)
    values ((select auth.uid()), date_trunc('month', now() at time zone 'utc')::date, amount)
    on conflict (user_id, month) do update set characters = public.voice_usage.characters + excluded.characters
    returning characters into total;
  return total;
end $$;

revoke execute on function public.add_voice_characters(integer) from public, anon;
grant execute on function public.add_voice_characters(integer) to authenticated;
