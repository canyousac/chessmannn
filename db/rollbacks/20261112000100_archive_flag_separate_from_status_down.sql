-- PROPOSED ONLY. Reverts 20261112000100. Aborts unchanged when a row is
-- archived only by the new flag: legacy can represent that only by
-- overwriting its lifecycle status, which this rollback refuses to do.
begin;
do $$
begin
  if exists (select 1 from public.events where archived_at is not null and status <> 'archived')
     or exists (select 1 from public.tournaments where archived_at is not null and status <> 'archived') then
    raise exception 'rollback refused: rows archived without legacy status; restore them first';
  end if;
end $$;
drop index if exists public.events_org_archived_idx;
drop index if exists public.tournaments_org_archived_idx;
alter table public.events drop column if exists archived_by, drop column if exists archived_at;
alter table public.tournaments drop column if exists archived_by, drop column if exists archived_at;
commit;
