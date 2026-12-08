-- Settings → Email preferences → Clips ready: email after every scan, only when no
-- plan.video page saw it finish, or never. services/clips says whether a page was open.
-- Apply once in the SQL editor, after 20261208140000_clip_ready_emails.sql.

begin;

alter table public.user_data
  add column if not exists clips_ready_email text not null default 'always'
    check (clips_ready_email in ('always', 'closed', 'never'));

create or replace function public.set_clips_ready_email(choice text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if choice is null or choice not in ('always', 'closed', 'never') then
    raise exception 'Pick always, closed or never.' using errcode = '22023';
  end if;
  insert into public.user_data (id) values (auth.uid()) on conflict (id) do nothing;
  update public.user_data set clips_ready_email = choice where id = auth.uid();
end;
$$;

revoke all on function public.set_clips_ready_email(text) from public, anon;
grant execute on function public.set_clips_ready_email(text) to authenticated;

-- A new argument, so the old signature goes: two would make PostgREST's call ambiguous.
drop function if exists public.note_clips_ready(text, text, text, integer, text[]);

create or replace function public.note_clips_ready(broadcast text, stream_title text, stream_channel text, clip_count integer, best_titles text[], page_open boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := (select auth.uid());
  choice text;
begin
  if person is null then
    raise exception 'Sign in first.';
  end if;
  if coalesce(clip_count, 0) < 1 or coalesce(broadcast, '') = '' then
    return;
  end if;
  choice := coalesce((select d.clips_ready_email from public.user_data d where d.id = person), 'always');
  if choice = 'never' or (choice = 'closed' and coalesce(page_open, false)) then
    return;
  end if;
  if exists (
    select 1 from public.clip_ready_emails e
    where e.user_id = person and e.stream = left(broadcast, 100) and e.created_at > now() - interval '1 hour'
  ) then
    return;
  end if;
  if (select count(*) from public.clip_ready_emails e where e.user_id = person and e.created_at > now() - interval '1 day') >= 10 then
    return;
  end if;
  insert into public.clip_ready_emails (user_id, stream, title, channel, clips, best)
  values (
    person,
    left(broadcast, 100),
    left(coalesce(stream_title, ''), 200),
    left(coalesce(stream_channel, ''), 100),
    least(clip_count, 100),
    coalesce(array(select left(t, 120) from unnest(best_titles[1:3]) t where coalesce(t, '') <> ''), '{}')
  );
end $$;

revoke execute on function public.note_clips_ready(text, text, text, integer, text[], boolean) from public, anon;
grant execute on function public.note_clips_ready(text, text, text, integer, text[], boolean) to authenticated;

commit;
