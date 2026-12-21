-- FIDE import storage preflight.
--
-- Reports the real database size and the current FIDE table footprint so the
-- import can refuse to start (or stop mid-way) before staging + atomic
-- activation would push the project past its database-size quota (Supabase
-- Free: 500 MB, after which the project turns read-only). Read-only; callable
-- only by the service role after the server verified an academy admin.

create or replace function public.fide_storage_report()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'live_bytes', pg_total_relation_size('public.fide_rating_list'),
    'staging_bytes', pg_total_relation_size('public.fide_rating_list_staging'),
    'live_rows', (select count(*) from public.fide_rating_list)
  );
$$;

revoke all on function public.fide_storage_report() from public, anon, authenticated;
grant execute on function public.fide_storage_report() to service_role;

-- Down:
-- drop function if exists public.fide_storage_report();
