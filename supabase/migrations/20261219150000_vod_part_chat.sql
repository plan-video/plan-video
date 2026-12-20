-- A VOD part can have its stream's chat drawn on its video. The clips service then encodes it again instead of
-- copying it, so each server takes one such part at a time.
begin;

alter table public.vod_parts add column chat boolean not null default false;

grant update (chat) on public.vod_parts to authenticated;
create policy "Users choose chat on their own parts not yet sent" on public.vod_parts
  for update to authenticated
  using (user_id = (select auth.uid()) and state in ('suggested', 'dismissed', 'failed'))
  with check (user_id = (select auth.uid()) and state in ('suggested', 'dismissed', 'failed'));

drop function public.claim_vod_part(text, text);

-- With `plain`, a server already encoding a part with chat takes only parts without.
create function public.claim_vod_part(key text, holder text, plain boolean default false)
returns table (id uuid, user_id uuid, vod text, start_s integer, end_s integer, post_id text, upload_id text, attempts integer, workspace_id text, chat boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  picked uuid;
begin
  perform private.check_scan_key(key);
  if coalesce(holder, '') = '' then
    raise exception 'Say who holds it.' using errcode = '22023';
  end if;
  update public.vod_parts p set state = 'failed', error = 'This part couldn''t be cut. Try again.', holder = null, held_until = null, finished_at = now()
    where p.state = 'cutting' and p.held_until < now() and p.attempts >= 3;
  select p.id into picked from public.vod_parts p
    where (p.state = 'waiting' or (p.state = 'cutting' and p.held_until < now()))
      and not (coalesce(claim_vod_part.plain, false) and p.chat)
      and not exists (select 1 from public.vod_parts o where o.user_id = p.user_id and o.state = 'cutting' and o.held_until >= now() and o.id <> p.id)
    order by p.queued_at, p.id
    limit 1
    for update skip locked;
  if picked is null then
    return;
  end if;
  return query
    update public.vod_parts p
      set state = 'cutting', holder = claim_vod_part.holder, held_until = now() + interval '5 minutes', attempts = p.attempts + 1
      from public.vod_channels c
      where p.id = picked and c.id = p.channel_id
      returning p.id, p.user_id, p.vod, p.start_s, p.end_s, p.post_id, p.upload_id, p.attempts, c.workspace_id, p.chat;
end $$;

revoke execute on function public.claim_vod_part(text, text, boolean) from public;
grant execute on function public.claim_vod_part(text, text, boolean) to anon, authenticated;

commit;
