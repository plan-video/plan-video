-- One "clips are ready" email for a queue of streams, not one per stream: a person's finished scans wait
-- while more of theirs are still queued or running, then go out together. Two hours at most, so a stuck
-- queue doesn't hold the news for good. Apply before deploying the publisher that calls it; the old
-- publisher_clips_ready_due stays for the publisher running now.

create or replace function public.publisher_clips_ready_batches(since timestamptz, max_attempts integer, size integer)
returns table (ids bigint[], user_id uuid, email text, streams jsonb, attempts integer)
language sql
stable
security definer
set search_path = public
as $$
  with waiting as (
    select e.*
    from public.clip_ready_emails e
    where e.created_at >= since
      and e.sent_at is null
      and e.attempts < max_attempts
  ),
  ready as (
    select w.user_id
    from waiting w
    group by w.user_id
    having min(w.created_at) < now() - interval '2 hours'
      or not exists (
        select 1 from public.clip_scan_queue q
        where q.user_id = w.user_id and q.state in ('waiting', 'running')
      )
  )
  select
    array_agg(w.id order by w.created_at, w.id),
    w.user_id,
    u.email,
    jsonb_agg(jsonb_build_object('stream', w.stream, 'title', w.title, 'channel', w.channel, 'clips', w.clips, 'best', to_jsonb(w.best)) order by w.created_at, w.id),
    max(w.attempts)
  from waiting w
  join ready r on r.user_id = w.user_id
  join auth.users u on u.id = w.user_id
  where u.deleted_at is null
    and coalesce(u.email, '') <> ''
  group by w.user_id, u.email
  order by min(w.created_at)
  limit size;
$$;

revoke all on function public.publisher_clips_ready_batches(timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.publisher_clips_ready_batches(timestamptz, integer, integer) to service_role;
