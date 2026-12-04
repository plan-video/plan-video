-- One free trial per card, and how much of Clip Studio a trial has used.
--
-- Billing keeps the Stripe fingerprint of each trial's card (the same for the
-- same card number on any customer, never the number itself), so a new account
-- paying with that card gets no second trial. Kept apart from auth.users so it
-- outlives a deleted account.

create table private.trial_cards (
  card_fingerprint text primary key,
  stripe_subscription text not null,
  created_at timestamptz not null default now()
);

alter table private.trial_cards enable row level security;

-- True when the card is new, or already belongs to this subscription's trial.
create or replace function public.billing_claim_trial_card(key text, card text, subscription text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_billing_key(key);
  if coalesce(card, '') = '' or coalesce(subscription, '') = '' then
    raise exception 'A card and a subscription are needed.' using errcode = '22023';
  end if;
  insert into private.trial_cards (card_fingerprint, stripe_subscription) values (card, subscription)
    on conflict (card_fingerprint) do nothing;
  return exists (select 1 from private.trial_cards c where c.card_fingerprint = card and c.stripe_subscription = subscription);
end $$;

revoke execute on function public.billing_claim_trial_card(text, text, text) from public, anon, authenticated;
grant execute on function public.billing_claim_trial_card(text, text, text) to anon;

-- Streams scanned for clips before paying (Free's one, then a free trial's);
-- services/clips stops at FREE_SCANS and TRIAL_SCANS. People read their own rows; only count_trial_scan adds, and
-- nothing removes one, so the count can't be reset.
create table public.trial_clip_scans (
  user_id uuid not null references auth.users (id) on delete cascade,
  stream text not null check (char_length(stream) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (user_id, stream)
);

alter table public.trial_clip_scans enable row level security;

create policy "Users read their own trial clip scans"
  on public.trial_clip_scans
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Returns how many streams the caller has scanned in the trial.
create or replace function public.count_trial_scan(broadcast text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.';
  end if;
  insert into public.trial_clip_scans (user_id, stream) values ((select auth.uid()), broadcast)
    on conflict (user_id, stream) do nothing;
  select count(*) into total from public.trial_clip_scans s where s.user_id = (select auth.uid());
  return total;
end $$;

revoke execute on function public.count_trial_scan(text) from public, anon;
grant execute on function public.count_trial_scan(text) to authenticated;

-- Seconds of stream heard for Clip Studio before paying, apart from captions;
-- services/transcribe stops at FREE_SCAN_SECONDS, or TRIAL_SCAN_SECONDS in a trial. People read
-- their own row; only add_trial_scan_seconds writes, and only ever adds.
create table public.trial_scan_seconds (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seconds numeric not null default 0 check (seconds >= 0)
);

alter table public.trial_scan_seconds enable row level security;

create policy "Users read their own trial scan seconds"
  on public.trial_scan_seconds
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Adds to the caller's count and returns the new total. One request carries at
-- most about an hour of audio, so more than two is refused.
create or replace function public.add_trial_scan_seconds(amount numeric)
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
  insert into public.trial_scan_seconds (user_id, seconds) values ((select auth.uid()), amount)
    on conflict (user_id) do update set seconds = public.trial_scan_seconds.seconds + excluded.seconds
    returning seconds into total;
  return total;
end $$;

revoke execute on function public.add_trial_scan_seconds(numeric) from public, anon;
grant execute on function public.add_trial_scan_seconds(numeric) to authenticated;
