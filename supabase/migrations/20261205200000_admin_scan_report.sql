-- Clip Studio's transcription for the admin page: it comes out of the same ElevenLabs
-- hours as Auto-captions. Free and trial seconds are only kept as a running total.
create or replace function public.admin_scan_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'scan_seconds_month', (
      select coalesce(sum(seconds), 0) from public.scan_usage
      where month = date_trunc('month', now() at time zone 'utc')::date
    ),
    'trial_scan_seconds', (select coalesce(sum(seconds), 0) from public.trial_scan_seconds)
  );
$$;

revoke execute on function public.admin_scan_report() from public, anon, authenticated;
grant execute on function public.admin_scan_report() to service_role;
