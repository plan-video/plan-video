-- What the live chat bot says in chat once it has made a clip, as the streamer wrote it in Clip Studio.
-- `{link}` becomes the clip's link and `{user}` the viewer who asked; null is the default, "Clipped! {link}".
-- Checked again by services/twitch (one line, no leading / or ., at most 200 letters).

alter table public.twitch_channels
  add column reply text check (reply is null or char_length(reply) between 1 and 200);
