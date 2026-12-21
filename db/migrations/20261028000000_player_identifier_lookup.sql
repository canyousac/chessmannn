-- Smart player identifier lookup (FIDE / AICF / KSCA).
--
-- FIDE: a local mirror of FIDE's official public rating list
-- (https://ratings.fide.com/download_lists.phtml), loaded by
-- scripts/import-fide-list.ts with the service role. FIDE offers no public
-- query API; the downloadable list is the authoritative published source.
-- AICF / KSCA: no public lookup service exists, so no table is created; those
-- IDs stay manual entries until an authorized source is available.

create extension if not exists pg_trgm;

create table if not exists public.fide_rating_list (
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

create index if not exists fide_rating_list_name_trgm_idx
  on public.fide_rating_list using gin (lower(name) gin_trgm_ops);

alter table public.fide_rating_list enable row level security;

-- Public data published by FIDE: readable by anyone (needed on public
-- registration forms). Writes are service-role only (no policies).
grant select on public.fide_rating_list to anon, authenticated;
grant all on public.fide_rating_list to service_role;

drop policy if exists "fide_rating_list_read" on public.fide_rating_list;
create policy "fide_rating_list_read" on public.fide_rating_list
  for select to anon, authenticated using (true);

-- One FIDE ID per player within an organization. Created only when existing
-- data has no duplicates, so the migration never fails on legacy rows; the
-- server-side check in player create/update enforces the rule regardless.
do $$
begin
  if not exists (
    select 1 from public.players
     where player_type = 'fide' and external_id is not null and btrim(external_id) <> ''
     group by organization_id, btrim(external_id)
    having count(*) > 1
  ) then
    create unique index if not exists players_org_fide_external_id_uniq
      on public.players (organization_id, btrim(external_id))
      where player_type = 'fide' and external_id is not null and btrim(external_id) <> '';
  else
    raise notice 'Duplicate FIDE IDs exist; unique index players_org_fide_external_id_uniq skipped.';
  end if;
end $$;

-- Down:
-- drop index if exists public.players_org_fide_external_id_uniq;
-- drop table if exists public.fide_rating_list;
