-- The rule outlives a move to a plan without a team, where it no longer applies.
create or replace function public.members_need_approval(owner uuid, workspace text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.team_plan(owner) and coalesce((
    select r.members_need_approval from public.workspace_rules r where r.owner_id = owner and r.workspace_id = workspace
  ), false);
$$;

-- A preview link is enough to approve, except where members need approval: a member can always
-- open their own post's link signed out, so there only a signed-in owner or admin decides.
create or replace function public.may_review_by_link(owner uuid, workspace text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.members_need_approval(owner, workspace) then coalesce(public.workspace_role(owner, workspace), '') in ('owner', 'admin')
    else coalesce(public.workspace_role(owner, workspace), '') <> 'member'
  end;
$$;
revoke all on function public.may_review_by_link(uuid, text) from public, anon, authenticated;

create or replace function public.review_post_preview(preview uuid, decision text, name text, note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  shared public.post_previews;
  workspace text;
  clean_name text := left(btrim(coalesce(name, '')), 80);
  clean_note text := btrim(coalesce(note, ''));
  result jsonb;
begin
  select * into shared from public.post_previews where id = preview;
  if not found then
    raise exception 'This preview is no longer shared.' using errcode = 'P0002';
  end if;
  if clean_name = '' then
    raise exception 'Add your name.' using errcode = '22023';
  end if;
  if char_length(clean_note) > 2000 then
    raise exception 'Comments can be up to 2,000 characters.' using errcode = '22023';
  end if;
  select p.workspace_id into workspace from public.posts p where p.owner_id = shared.owner_id and p.id = shared.post_id;
  if not public.may_review_by_link(shared.owner_id, workspace) then
    raise exception 'Only the workspace''s owner and admins can approve posts.' using errcode = '42501';
  end if;
  if public.preview_busy(preview) then
    raise exception 'Too many comments on this preview. Try again later.' using errcode = '54000';
  end if;

  result := public.apply_post_review(shared.owner_id, shared.post_id, decision, clean_name, 'link', clean_note);
  if not (result ->> 'same')::boolean then
    insert into public.post_preview_comments (preview_id, author_name, author_id, body, kind)
    values (preview, clean_name, auth.uid(), clean_note, decision);
  end if;
  return result - 'same';
end;
$$;

create or replace function public.get_post_preview(preview uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'snapshot', p.snapshot,
    'updatedAt', p.updated_at,
    'isOwner', p.owner_id = auth.uid() or coalesce(public.workspace_role(p.owner_id, p.snapshot ->> 'workspaceId'), '') in ('admin', 'member'),
    'status', live.data ->> 'status',
    'approval', live.data -> 'approval',
    'canReview', public.may_review_by_link(p.owner_id, live.workspace_id),
    'teamApproves', public.members_need_approval(p.owner_id, live.workspace_id),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'parentId', c.parent_id,
        'name', c.author_name,
        'byOwner', c.author_id is not null and (
          c.author_id = p.owner_id
          or exists (
            select 1 from public.workspace_members m
            where m.owner_id = p.owner_id and m.workspace_id = p.snapshot ->> 'workspaceId' and m.user_id = c.author_id
          )
        ),
        'body', c.body,
        'kind', c.kind,
        'resolvedAt', c.resolved_at,
        'createdAt', c.created_at
      ) order by c.created_at)
      from public.post_preview_comments c
      where c.preview_id = p.id
    ), '[]'::jsonb)
  )
  from public.post_previews p
  left join public.posts live on live.owner_id = p.owner_id and live.id = p.post_id and live.deleted_at is null
  where p.id = preview;
$$;
