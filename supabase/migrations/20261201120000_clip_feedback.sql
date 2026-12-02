-- What people do with the clips Clip Studio finds, so the finder can learn which ones are worth it.
--
-- A row per found clip: where in which stream it was found and how the finder rated it, then whether
-- the person made it into a video, downloaded or scheduled it, or removed it. A clip that was posted
-- gets its post's numbers a week after it went out, from the publisher (the only one that can write
-- them). Rows go with the account.
--
-- Apply once in the SQL editor, before the site and publisher that use it.

create table if not exists public.clip_feedback (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_.-]{1,100}$'),
  source text not null check (source in ('twitch', 'kick', 'youtube')),
  video text not null check (video ~ '^[A-Za-z0-9_-]{1,100}$'),
  -- Broadcast seconds as found, and the finder's place, score and marks for it.
  found_start real not null check (found_start >= 0),
  found_end real not null check (found_end > found_start),
  rank smallint check (rank between 0 and 500),
  score smallint check (score between 0 and 100),
  marks jsonb check (marks is null or (jsonb_typeof(marks) = 'object' and octet_length(marks::text) <= 500)),
  -- What the person ended with.
  clip_start real not null check (clip_start >= 0),
  clip_end real not null check (clip_end > clip_start),
  made boolean not null default false,
  downloaded boolean not null default false,
  scheduled boolean not null default false,
  removed boolean not null default false,
  -- The editor project made from it, which a post names as its projectId.
  project_key text check (char_length(project_key) <= 300),
  -- Its post's totals across networks, a week after it went out. Only the publisher writes these.
  views bigint check (views >= 0),
  likes bigint check (likes >= 0),
  comments bigint check (comments >= 0),
  measured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists clip_feedback_waiting on public.clip_feedback (updated_at) where scheduled and measured_at is null;

alter table public.clip_feedback enable row level security;

revoke all on table public.clip_feedback from anon;
revoke all on table public.clip_feedback from authenticated;
grant select on table public.clip_feedback to authenticated;
grant insert (user_id, id, source, video, found_start, found_end, rank, score, marks, clip_start, clip_end, made, downloaded, scheduled, removed, project_key, updated_at)
  on table public.clip_feedback to authenticated;
grant update (clip_start, clip_end, made, downloaded, scheduled, removed, project_key, updated_at)
  on table public.clip_feedback to authenticated;
grant all on table public.clip_feedback to service_role;

drop policy if exists "People read their own clip feedback" on public.clip_feedback;
create policy "People read their own clip feedback"
  on public.clip_feedback for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "People add their own clip feedback" on public.clip_feedback;
create policy "People add their own clip feedback"
  on public.clip_feedback for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "People change their own clip feedback" on public.clip_feedback;
create policy "People change their own clip feedback"
  on public.clip_feedback for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
