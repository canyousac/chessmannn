-- FIDE import scope (India-only first, full international list later).
--
-- Records which scope each import run used so lookup can say "not found in
-- the imported India-only list" instead of implying a player does not exist.
-- Existing runs default to 'ALL' (the previous behaviour). No change to the
-- live fide_rating_list schema or to fide_activate_import().

alter table public.fide_import_runs
  add column if not exists scope text not null default 'ALL';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fide_import_runs_scope_check'
  ) then
    alter table public.fide_import_runs
      add constraint fide_import_runs_scope_check check (scope in ('IND', 'ALL'));
  end if;
end $$;

-- Scope of the list currently live (latest completed run), or null if none.
-- Exposes only the scope code, never run details or who started it.
create or replace function public.fide_active_list_scope()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select scope
    from public.fide_import_runs
   where status = 'completed'
   order by finished_at desc nulls last
   limit 1;
$$;

revoke all on function public.fide_active_list_scope() from public;
grant execute on function public.fide_active_list_scope() to anon, authenticated, service_role;

-- Down:
-- drop function if exists public.fide_active_list_scope();
-- alter table public.fide_import_runs drop constraint if exists fide_import_runs_scope_check;
-- alter table public.fide_import_runs drop column if exists scope;
