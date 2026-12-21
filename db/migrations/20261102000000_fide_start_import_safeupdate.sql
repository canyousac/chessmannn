-- Fix: fide_start_import failed on Supabase with
--   21000 "DELETE requires a WHERE clause"
-- Supabase API requests run with the pg-safeupdate guard, which rejects a
-- DELETE without WHERE even inside a function. The stale-staging cleanup is
-- the only such statement; it now has an explicit WHERE. Behaviour is
-- otherwise identical (same signature, grants, stale-run handling and the
-- one-running-import unique index).

create or replace function public.fide_start_import(p_list_period date, p_started_by uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run_id uuid;
begin
  update public.fide_import_runs
     set status = 'failed',
         error = 'Import did not finish within 2 hours and was marked failed.',
         finished_at = now()
   where status = 'running'
     and created_at < now() - interval '2 hours';

  -- Clear staging left by finished/failed runs only; a run still 'running'
  -- keeps its rows (the insert below then fails on the unique index).
  delete from public.fide_rating_list_staging s
   where not exists (
     select 1 from public.fide_import_runs r
      where r.id = s.run_id and r.status = 'running'
   );

  insert into public.fide_import_runs (list_period, started_by)
  values (p_list_period, p_started_by)
  returning id into v_run_id;

  return v_run_id;
end $$;

revoke all on function public.fide_start_import(date, uuid) from public, anon, authenticated;
grant execute on function public.fide_start_import(date, uuid) to service_role;

-- Down: re-run the fide_start_import definition from 20261030000000_fide_import_workflow.sql.
