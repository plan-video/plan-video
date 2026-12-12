-- The Twitch chat bot (services/twitch/live.mjs) asks, with the service role, whether a channel's owner is
-- still let in before it clips with their login.

grant execute on function public.agent_let_in(uuid) to service_role;
