-- Agents' list_posts and publish_post give the link to each sent post, as the
-- dashboard does. create or replace keeps the grants from 20261127120000.

create or replace function public.agent_posts(
  owner uuid,
  workspace text,
  post_id text default null,
  status text default null,
  from_day text default null,
  to_day text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.agent_scope(owner, workspace);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'version', p.version, 'data', p.data, 'deliveries', coalesce(d.latest, '{}'::jsonb)) order by p.id)
    from public.posts p
    left join lateral (
      select jsonb_object_agg(l.platform, jsonb_strip_nulls(jsonb_build_object('state', l.state, 'error', l.error, 'url', l.url))) as latest
      from (
        select distinct on (r.platform) r.platform, r.state, r.error, r.url
        from public.post_deliveries r
        where r.user_id = p.owner_id and r.workspace_id = p.workspace_id and r.post_id = p.id
        order by r.platform, r.due_at desc, r.created_at desc
      ) l
    ) d on true
    where p.owner_id = agent_posts.owner
      and p.workspace_id = agent_posts.workspace
      and p.deleted_at is null
      and (agent_posts.post_id is null or p.id = agent_posts.post_id)
      and (agent_posts.status is null or p.status = agent_posts.status)
      and (from_day is null or p.data ->> 'day' >= from_day)
      and (to_day is null or p.data ->> 'day' <= to_day)
  ), '[]'::jsonb);
end;
$$;
