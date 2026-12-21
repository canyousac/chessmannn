-- Browser-driven FIDE rating list import (admin page, no terminal).
--
-- The FIDE combined rating list ZIP (~43 MB, ~318 MB decompressed) is too
-- large for a serverless request body or function memory, so the admin page
-- decompresses and parses it in the browser and sends parsed rows in batches.
-- Batches land in fide_rating_list_staging; fide_activate_import() swaps them
-- into the live fide_rating_list in ONE transaction, so player search keeps
-- serving the previous list until the new import is complete and validated.
-- A failed import never touches the live table.

create table if not exists public.fide_import_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  list_period date not null,
  started_by uuid not null references auth.users (id) on delete cascade,
  rows_received int not null default 0,
  rows_imported int,
  rows_rejected int,
  rows_duplicates int,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

-- Only one import may run at a time; the insert in fide_start_import fails
-- with a unique violation while another run is active.
create unique index if not exists fide_import_runs_one_running
  on public.fide_import_runs ((status)) where status = 'running';

create table if not exists public.fide_rating_list_staging (
  run_id uuid not null references public.fide_import_runs (id) on delete cascade,
  fide_id bigint not null,
  name text not null,
  federation text,
  sex text,
  title text,
  std_rating int,
  rapid_rating int,
  blitz_rating int,
  birth_year int,
  primary key (run_id, fide_id)
);

alter table public.fide_import_runs enable row level security;
alter table public.fide_rating_list_staging enable row level security;

-- No anon/authenticated grants: every read and write goes through server
-- functions that verify academy-admin first and then use the service role.
grant all on public.fide_import_runs to service_role;
grant all on public.fide_rating_list_staging to service_role;

-- Start a run: runs stuck 'running' for over 2 hours are marked failed (the
-- browser tab died mid-import), stale staging rows are cleared, and the new
-- run is inserted. The partial unique index turns a concurrent start into an
-- error instead of a second live import.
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

  delete from public.fide_rating_list_staging;

  insert into public.fide_import_runs (list_period, started_by)
  values (p_list_period, p_started_by)
  returning id into v_run_id;

  return v_run_id;
end $$;

-- Progress accounting for each accepted batch; refuses runs that are no
-- longer running so a retried/aborted import cannot keep writing.
create or replace function public.fide_note_progress(p_run_id uuid, p_rows int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.fide_import_runs
     set rows_received = rows_received + p_rows
   where id = p_run_id and status = 'running';
  if not found then
    raise exception 'Import run % is not running', p_run_id;
  end if;
end $$;

-- Activate: validate the staged data, then swap it into the live table in a
-- single transaction (this function IS the transaction). Search keeps reading
-- the old list until the commit; any failure rolls everything back.
create or replace function public.fide_activate_import(p_run_id uuid, p_min_rows int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run public.fide_import_runs%rowtype;
  v_staging int;
  v_live int;
begin
  select * into v_run from public.fide_import_runs where id = p_run_id for update;
  if not found or v_run.status <> 'running' then
    raise exception 'Import run % is not running', p_run_id;
  end if;

  select count(*) into v_staging from public.fide_rating_list_staging where run_id = p_run_id;
  select count(*) into v_live from public.fide_rating_list;

  if v_staging < p_min_rows then
    raise exception 'Staged list has only % rows (minimum %); refusing to replace the live list.', v_staging, p_min_rows;
  end if;
  if v_live > 0 and v_staging < (v_live * 4 / 5) then
    raise exception 'Staged list has % rows versus % live rows (>20%% shrink); refusing to replace.', v_staging, v_live;
  end if;

  truncate public.fide_rating_list;
  insert into public.fide_rating_list
    (fide_id, name, federation, sex, title, std_rating, rapid_rating, blitz_rating, birth_year, list_period)
  select fide_id, name, federation, sex, title, std_rating, rapid_rating, blitz_rating, birth_year, v_run.list_period
    from public.fide_rating_list_staging
   where run_id = p_run_id;

  delete from public.fide_rating_list_staging where run_id = p_run_id;

  update public.fide_import_runs
     set status = 'completed',
         rows_imported = v_staging,
         rows_duplicates = greatest(v_run.rows_received - v_staging, 0),
         finished_at = now()
   where id = p_run_id;

  return jsonb_build_object(
    'imported', v_staging,
    'duplicates', greatest(v_run.rows_received - v_staging, 0)
  );
end $$;

-- Abort/fail: mark the run failed and drop its staged rows; the live table is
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
  delete from public.fide_rating_list_staging where run_id = p_run_id;
end $$;

revoke all on function public.fide_start_import(date, uuid) from public, anon, authenticated;
revoke all on function public.fide_note_progress(uuid, int) from public, anon, authenticated;
revoke all on function public.fide_activate_import(uuid, int) from public, anon, authenticated;
revoke all on function public.fide_fail_import(uuid, text) from public, anon, authenticated;
grant execute on function public.fide_start_import(date, uuid) to service_role;
grant execute on function public.fide_note_progress(uuid, int) to service_role;
grant execute on function public.fide_activate_import(uuid, int) to service_role;
grant execute on function public.fide_fail_import(uuid, text) to service_role;

-- Down:
-- drop function if exists public.fide_fail_import(uuid, text);
-- drop function if exists public.fide_activate_import(uuid, int);
-- drop function if exists public.fide_note_progress(uuid, int);
-- drop function if exists public.fide_start_import(date, uuid);
-- drop table if exists public.fide_rating_list_staging;
-- drop table if exists public.fide_import_runs;
