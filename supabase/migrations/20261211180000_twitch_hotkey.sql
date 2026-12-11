-- The streamer's clip hotkey: a random value whose MAC (keyed by services/twitch's TOKEN_KEY) is the secret
-- part of their hotkey link, so the link itself is never stored. Null while the hotkey is off; a new value
-- is a new link, and the old one stops working.

alter table public.twitch_channels
  add column hotkey text check (hotkey is null or hotkey ~ '^[A-Za-z0-9_-]{16,64}$');
