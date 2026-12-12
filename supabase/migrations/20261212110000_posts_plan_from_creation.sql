-- A new post is looked over from when it was saved, never from before: runs due before it existed
-- were never missed, and anyone can save a series that starts years back.
create or replace function public.posts_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.version <> old.version then
    insert into public.post_schedule (owner_id, post_id, next_run_at, planned_through)
    values (new.owner_id, new.id, clock_timestamp(), clock_timestamp())
    on conflict (owner_id, post_id) do update set next_run_at = excluded.next_run_at;
  end if;
  -- A deleted post keeps nothing, its thumbnail included.
  if new.deleted_at is not null and (tg_op = 'INSERT' or old.deleted_at is null) then
    delete from public.post_thumbnails where owner_id = new.owner_id and post_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.posts_after_write() from public, anon, authenticated;
