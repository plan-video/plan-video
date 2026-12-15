-- What clip_feedback couldn't tell apart: someone trying Clip Studio on a big streamer's broadcast, and a
-- creator who looked at the clips of their own stream and didn't like them.
--
-- kind: why the finder picked the clip. command = chat typed a clip command, said = the streamer said a
-- clip word, kills = a Valorant multi-kill, viewers = viewers had clipped it, picked = chosen from chat and
-- loudness. channel: the stream's channel name on its network, lowercase. own: the channel is one the person
-- added to Clip Studio's channels or connected for the Twitch chat bot. watched: seconds the clip played in
-- the clip editor, in all. Rows from before this have none of them.
--
-- Apply once in the SQL editor, before the site that sends them.

alter table public.clip_feedback
  add column if not exists kind text check (kind in ('command', 'said', 'kills', 'viewers', 'picked')),
  add column if not exists channel text check (char_length(channel) between 1 and 100),
  add column if not exists own boolean,
  add column if not exists watched real check (watched >= 0);

grant insert (kind, channel, own, watched) on table public.clip_feedback to authenticated;
grant update (own, watched) on table public.clip_feedback to authenticated;
