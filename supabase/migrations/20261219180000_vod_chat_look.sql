-- The clips service draws a part's chat in its channel's chat look (vod_channels.settings.chat, read by
-- apps/web/src/lib/vod-chat-draw.ts), so claiming a part hands it over too.
begin;

drop function public.claim_vod_part(text, text, boolean);

-- With `plain`, a server already encoding a part with chat takes only parts without.
create function public.claim_vod_part(key text, holder text, plain boolean default false)
returns table (id uuid, user_id uuid, vod text, start_s integer, end_s integer, post_id text, upload_id text, attempts integer, workspace_id text, chat boolean, chat_look jsonb)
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
      returning p.id, p.user_id, p.vod, p.start_s, p.end_s, p.post_id, p.upload_id, p.attempts, c.workspace_id, p.chat, c.settings -> 'chat';
end $$;

revoke execute on function public.claim_vod_part(text, text, boolean) from public;
grant execute on function public.claim_vod_part(text, text, boolean) to anon, authenticated;

commit;
