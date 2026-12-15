-- Why someone left a stream without taking any of its clips, asked once per person in Clip Studio and set on
-- every found clip of that stream: moments = the moments weren't good, cut = they start or end in the wrong
-- place, not_mine = it isn't their stream, looking = they were only looking around. Null when not asked or
-- skipped.
--
-- Apply once in the SQL editor, before the site that sends it.

alter table public.clip_feedback
  add column if not exists why text check (why in ('moments', 'cut', 'not_mine', 'looking'));

grant insert (why), update (why) on table public.clip_feedback to authenticated;
