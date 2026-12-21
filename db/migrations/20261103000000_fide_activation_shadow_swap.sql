-- Fix: fide_activate_import died with 57014 "canceling statement due to
-- statement timeout" (production run 0d0bbfc5, 211,803 India rows).
--
-- Root cause: PostgREST calls each RPC as ONE top-level statement, and the
-- authenticator role's 8s statement_timeout is armed when that statement
-- starts; it cannot be extended from inside the function (a function-level
-- SET only applies to later client commands). The bulk INSERT ... SELECT
-- maintained the GIN trigram index row-by-row and could not finish within
-- 8s on the free tier. The DELETE was not the culprit: fide_fail_import
-- deleted the same 211,803 staging rows within the same budget seconds later.
--
-- New design: batches build the next list directly in
-- fide_rating_list_next (same schema as the live table, trigram index
-- included), so all expensive work is spread across the ~100 small batch
-- statements that already fit the budget. Activation becomes validation plus
-- a metadata-only swap (drop old table, rename new one) inside the same
-- single transaction, so search keeps serving the previous list until the
-- new list has validated, and any failure still rolls back atomically.

-- Shadow table: identical schema to the live list. No anon/authenticated
-- grants and a deny-all read policy keep the half-built list private;
-- service-role functions write it after verifying an academy admin.
create table if not exists public.fide_rating_list_next (
  fide_id bigint primary key,
  name text not null,
  federation text,
  sex text,
  title text,
  std_rating int,
  rapid_rating int,
  blitz_rating int,
  birth_year int,
  list_period date,
  imported_at timestamptz not null default now()
);

create index if not exists fide_rating_list_next_name_trgm_idx
  on public.fide_rating_list_next using gin (lower(name) gin_trgm_ops);

alter table public.fide_rating_list_next enable row level security;
grant all on public.fide_rating_list_next to service_role;
drop policy if exists "fide_rating_list_next_pending" on public.fide_rating_list_next;
create policy "fide_rating_list_next_pending" on public.fide_rating_list_next
  for select to anon, authenticated using (false);

-- Start a run: (re)create an empty shadow, then take the single-running-run
-- slot. The shadow is truncated only AFTER the run row exists, so an active
-- import's shadow can never be wiped by a concurrent start attempt (the
-- fide_import_runs_one_running unique index rejects the second run first).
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

  -- Clear legacy staging left by finished/failed runs only.
  delete from public.fide_rating_list_staging s
   where not exists (
     select 1 from public.fide_import_runs r
       where r.id = s.run_id and r.status = 'running'
   );

  insert into public.fide_import_runs (list_period, started_by)
  values (p_list_period, p_started_by)
  returning id into v_run_id;

  -- This run now owns the only 'running' slot, so the shadow belongs to it.
  create table if not exists public.fide_rating_list_next (
    fide_id bigint primary key,
    name text not null,
    federation text,
    sex text,
    title text,
    std_rating int,
    rapid_rating int,
    blitz_rating int,
    birth_year int,
    list_period date,
    imported_at timestamptz not null default now()
  );
  create index if not exists fide_rating_list_next_name_trgm_idx
    on public.fide_rating_list_next using gin (lower(name) gin_trgm_ops);
  alter table public.fide_rating_list_next enable row level security;
  grant all on public.fide_rating_list_next to service_role;
  drop policy if exists "fide_rating_list_next_pending" on public.fide_rating_list_next;
  create policy "fide_rating_list_next_pending" on public.fide_rating_list_next
    for select to anon, authenticated using (false);
  truncate public.fide_rating_list_next;

  return v_run_id;
end $$;

-- Activate: validate the shadow, then swap it into place. Every statement
-- here is metadata-only (counts, drop, renames, grants), so the whole call
-- stays far under the Client API statement budget at any list size. The
-- function is one transaction: a refusal or crash leaves the previous live
-- list, its index, its policy and the shadow exactly as they were.
create or replace function public.fide_activate_import(p_run_id uuid, p_min_rows int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.fide_import_runs%rowtype;
  v_staged int;
  v_live int;
begin
  select * into v_run from public.fide_import_runs where id = p_run_id for update;
  if not found or v_run.status <> 'running' then
    raise exception 'Import run % is not running', p_run_id;
  end if;

  select count(*) into v_staged from public.fide_rating_list_next;
  select count(*) into v_live from public.fide_rating_list;

  if v_staged < p_min_rows then
    raise exception 'Staged list has only % rows (minimum %); refusing to replace the live list.', v_staged, p_min_rows;
  end if;
  if v_live > 0 and v_staged < (v_live * 4 / 5) then
    raise exception 'Staged list has % rows versus % live rows (>20%% shrink); refusing to replace.', v_staged, v_live;
  end if;

  -- Metadata-only atomic swap: the old relation carries its index, policy
  -- and grants away; the renamed shadow keeps its own (built during upload).
  drop table public.fide_rating_list;
  alter table public.fide_rating_list_next rename to fide_rating_list;
  alter index public.fide_rating_list_next_pkey rename to fide_rating_list_pkey;
  alter index public.fide_rating_list_next_name_trgm_idx rename to fide_rating_list_name_trgm_idx;
  drop policy if exists "fide_rating_list_next_pending" on public.fide_rating_list;
  create policy "fide_rating_list_read" on public.fide_rating_list
    for select to anon, authenticated using (true);
  grant select on public.fide_rating_list to anon, authenticated;

  update public.fide_import_runs
     set status = 'completed',
         rows_imported = v_staged,
         rows_duplicates = greatest(v_run.rows_received - v_staged, 0),
         finished_at = now()
   where id = p_run_id;

  return jsonb_build_object(
    'imported', v_staged,
    'duplicates', greatest(v_run.rows_received - v_staged, 0)
  );
end $$;

-- Abort/fail: mark the run failed and drop the shadow; the live table is
-- never touched.
create or replace function public.fide_fail_import(p_run_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.fide_import_runs
     set status = 'failed', error = left(coalesce(p_error, 'Import aborted.'), 500), finished_at = now()
   where id = p_run_id and status = 'running';
  drop table if exists public.fide_rating_list_next;
end $$;

-- The shadow is the staging area now; it may not exist between imports.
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
    'staging_bytes', case when to_regclass('public.fide_rating_list_next') is null
                          then 0
                          else pg_total_relation_size('public.fide_rating_list_next') end,
    'live_rows', (select count(*) from public.fide_rating_list)
  );
$$;

revoke all on function public.fide_start_import(date, uuid) from public, anon, authenticated;
revoke all on function public.fide_activate_import(uuid, int) from public, anon, authenticated;
revoke all on function public.fide_fail_import(uuid, text) from public, anon, authenticated;
revoke all on function public.fide_storage_report() from public, anon, authenticated;
grant execute on function public.fide_start_import(date, uuid) to service_role;
grant execute on function public.fide_activate_import(uuid, int) to service_role;
grant execute on function public.fide_fail_import(uuid, text) to service_role;
grant execute on function public.fide_storage_report() to service_role;

-- Down: re-run the function definitions from 20261030000000_fide_import_workflow.sql,
-- 20261031000000_fide_storage_preflight.sql and 20261102000000_fide_start_import_safeupdate.sql,
-- then drop table if exists public.fide_rating_list_next;
