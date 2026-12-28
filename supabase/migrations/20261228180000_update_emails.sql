-- Emails sent once to everyone with Product updates on in Settings → Emails, like the What's new email. Each
-- one is a campaign, sent by the publisher's scripts/send-update.mjs, which notes each person here so nobody
-- gets a campaign twice. Apply once in the SQL editor.
--
-- Written only by the publisher, with the service role.

create table public.update_emails (
  campaign text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempts integer not null default 0,
  -- When it was emailed, or let go after too many tries.
  sent_at timestamptz,
  primary key (campaign, user_id)
);

alter table public.update_emails enable row level security;
revoke all on table public.update_emails from anon, authenticated;
grant select, insert, update on table public.update_emails to service_role;

-- People still due a campaign's email.
create or replace function public.publisher_update_emails_due(campaign text, max_attempts integer, size integer)
returns table (user_id uuid, email text, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.email, coalesce(e.attempts, 0)
  from auth.users u
  left join public.user_data d on d.id = u.id
  left join public.update_emails e on e.campaign = publisher_update_emails_due.campaign and e.user_id = u.id
  where u.last_sign_in_at is not null
    and u.deleted_at is null
    and coalesce(u.email, '') <> ''
    and coalesce(d.product_updates_enabled, true)
    and (e.user_id is null or (e.sent_at is null and e.attempts < publisher_update_emails_due.max_attempts))
  order by u.created_at, u.id
  limit publisher_update_emails_due.size;
$$;

revoke all on function public.publisher_update_emails_due(text, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_update_emails_due(text, integer, integer) to service_role;
