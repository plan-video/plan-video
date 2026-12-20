-- How much of a long upload the network has so far, 0 to 1, so the dashboard can show it.
-- Apply this before updating the dashboard, which reads it. Safe to run again.

alter table public.post_deliveries add column if not exists progress real check (progress >= 0 and progress <= 1);
